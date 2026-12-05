import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { extractZip, WORKSPACE_ZIP_POLICY } from "./infra/zip.js";

const directories: string[] = [];
const applications: FastifyInstance[] = [];
const registries: Database.Database[] = [];

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((database) => database.close());
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-ws-backup-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  applications.push(app);
  await app.ready();
  return { app, directory, registry };
}

async function createProject(app: FastifyInstance, name: string, slug: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: JSON.stringify({ name, slug }),
    headers: { "content-type": "application/json" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().project as { id: string; name: string; path: string };
}

async function createItem(app: FastifyInstance, projectId: string, title: string) {
  const res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/items`,
    payload: JSON.stringify({ title, kind: "task" }),
    headers: { "content-type": "application/json" },
  });
  expect(res.statusCode).toBe(201);
  return res.json().item as { id: string; key: string };
}

async function uploadAttachment(
  app: FastifyInstance,
  projectId: string,
  itemKey: string,
  filename: string,
  content: string,
) {
  const boundary = "----kboardTestBoundary";
  const payload = [
    `--${boundary}`,
    `Content-Disposition: form-data; name="file"; filename="${filename}"`,
    "Content-Type: text/plain",
    "",
    content,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const res = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/items/${itemKey}/attachments`,
    payload,
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  });
  expect(res.statusCode).toBe(201);
  return res.json().attachment as { id: string; name: string };
}

describe("workspace full backup & restore API", () => {
  it("一键全量备份打包全部活跃与归档项目、附件与注册表，记录缺失项目并支持流式下载与校验", async () => {
    const { app, directory } = await setup();
    const p1 = await createProject(app, "主研发看板", "core-dev");
    const p2 = await createProject(app, "历史归档项目", "legacy-proj");
    const p3 = await createProject(app, "已缺失项目", "missing-proj");

    const item1 = await createItem(app, p1.id, "实现工作区全量备份");
    await uploadAttachment(app, p1.id, item1.key, "spec.txt", "hello-full-backup");
    await createItem(app, p2.id, "历史遗留任务");

    // 创建跨项目星图连线
    const linkRes = await app.inject({
      method: "POST",
      url: "/api/v1/graph/links",
      payload: JSON.stringify({
        sourceType: "project",
        sourceProjectId: p1.id,
        targetType: "project",
        targetProjectId: p2.id,
        kind: "project_depends",
        note: "依赖关系",
      }),
      headers: { "content-type": "application/json" },
    });
    expect(linkRes.statusCode).toBe(201);

    // 归档 p2、物理删除 p3 并重扫标记 missing
    await app.inject({ method: "POST", url: `/api/v1/projects/${p2.id}/archive` });
    await rm(join(directory, "projects", "missing-proj"), { recursive: true, force: true });
    await app.inject({ method: "POST", url: "/api/v1/projects/rescan" });

    // 执行一键全量备份
    const exportedRes = await app.inject({
      method: "POST",
      url: "/api/v1/backups/workspace",
      payload: JSON.stringify({ includeAttachments: true }),
      headers: { "content-type": "application/json" },
    });
    expect(exportedRes.statusCode).toBe(201);
    const exported = exportedRes.json() as {
      name: string;
      size: number;
      summary: {
        projectCount: number;
        activeProjectCount: number;
        archivedProjectCount: number;
        skippedMissingCount: number;
        totalItems: number;
        totalAttachments: number;
      };
      skippedProjects: Array<{ id: string }>;
    };
    expect(exported.name).toMatch(/^kboard-full-\d{8}-\d{6}-[a-f0-9]{8}\.kbwkp\.zip$/);
    expect(exported.summary.projectCount).toBe(2);
    expect(exported.summary.activeProjectCount).toBe(1);
    expect(exported.summary.archivedProjectCount).toBe(1);
    expect(exported.summary.skippedMissingCount).toBe(1);
    expect(exported.summary.totalItems).toBe(2);
    expect(exported.summary.totalAttachments).toBe(1);
    expect(exported.skippedProjects.map((s) => s.id)).toEqual([p3.id]);

    // 列表返回刚创建的全量备份
    const listRes = await app.inject({ method: "GET", url: "/api/v1/backups/workspace" });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().backups).toHaveLength(1);
    expect(listRes.json().backups[0].verified).toBe(true);

    // 校验通过
    const verifyRes = await app.inject({
      method: "POST",
      url: `/api/v1/backups/workspace/${encodeURIComponent(exported.name)}/verify`,
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json()).toMatchObject({ ok: true, projectCount: 2 });

    // 流式下载返回合法 ZIP 并包含预期条目
    const downloadRes = await app.inject({
      method: "GET",
      url: `/api/v1/backups/workspace/${encodeURIComponent(exported.name)}/download`,
    });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers["content-type"]).toContain("application/zip");
    expect(downloadRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(downloadRes.headers["content-disposition"]).toContain(exported.name);

    const downloadedZip = join(directory, "downloaded.zip");
    const extractDir = join(directory, "extracted");
    await writeFile(downloadedZip, downloadRes.rawPayload);
    const entries = await extractZip(downloadedZip, extractDir, WORKSPACE_ZIP_POLICY);
    expect(entries).toEqual(
      expect.arrayContaining([
        "manifest.json",
        "workspace.json",
        "registry.db",
        "README.md",
        "projects/core-dev/project.json",
        "projects/core-dev/project.db",
        "projects/legacy-proj/project.json",
        "projects/legacy-proj/project.db",
      ]),
    );
    expect(entries.some((name) => name.startsWith("projects/core-dev/attachments/"))).toBe(true);
  });

  it("全量备份恢复闭环：修改与删除项目后能完整恢复所有项目、附件和跨项目连线，且一次性令牌不可重放", async () => {
    const { app, directory } = await setup();
    const p1 = await createProject(app, "Alpha", "alpha");
    const p2 = await createProject(app, "Beta", "beta");
    const item = await createItem(app, p1.id, "原始重要任务");
    const att = await uploadAttachment(app, p1.id, item.key, "doc.txt", "precious-content");
    await app.inject({
      method: "POST",
      url: "/api/v1/graph/links",
      payload: JSON.stringify({
        sourceType: "project",
        sourceProjectId: p1.id,
        targetType: "project",
        targetProjectId: p2.id,
        kind: "project_depends",
      }),
      headers: { "content-type": "application/json" },
    });

    // 创建全量备份
    const exported = (
      await app.inject({
        method: "POST",
        url: "/api/v1/backups/workspace",
        payload: JSON.stringify({ includeAttachments: true }),
        headers: { "content-type": "application/json" },
      })
    ).json() as { name: string };

    // 破坏当前工作区：删除 p1、新增 p3
    await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${p1.id}`,
      payload: JSON.stringify({ confirmName: "Alpha" }),
      headers: { "content-type": "application/json" },
    });
    await createProject(app, "Temp Project", "temp-proj");

    // 预演恢复
    const previewRes = await app.inject({
      method: "POST",
      url: "/api/v1/backups/workspace/restore/preview",
      payload: JSON.stringify({ name: exported.name }),
      headers: { "content-type": "application/json" },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json() as {
      token: string;
      backup: { projectCount: number; totalItems: number };
      current: { projectCount: number; totalItems: number };
    };
    expect(preview.backup.projectCount).toBe(2);
    expect(preview.backup.totalItems).toBe(1);
    expect(preview.current.totalItems).toBe(0);

    // 执行恢复
    const restoreRes = await app.inject({
      method: "POST",
      url: "/api/v1/backups/workspace/restore",
      payload: JSON.stringify({ name: exported.name, token: preview.token }),
      headers: { "content-type": "application/json" },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().restored).toBe(true);

    // 确认项目、条目、附件与跨项目连线全部恢复
    const projectsAfter = (await app.inject({ method: "GET", url: "/api/v1/projects" })).json()
      .projects as Array<{ id: string }>;
    expect(projectsAfter.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort());

    const itemAfter = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${p1.id}/items/${item.key}`,
    });
    expect(itemAfter.statusCode).toBe(200);
    expect(itemAfter.json().item.title).toBe("原始重要任务");

    const attAfter = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${p1.id}/attachments/${att.id}`,
    });
    expect(attAfter.statusCode).toBe(200);
    expect(attAfter.body).toBe("precious-content");

    const linksAfter = (await app.inject({ method: "GET", url: "/api/v1/graph/links" })).json()
      .links as unknown[];
    expect(linksAfter).toHaveLength(1);

    // 保留了 .projects.pre-restore-* 回滚目录
    const rootEntries = await readdir(directory);
    expect(rootEntries.some((entry) => entry.startsWith(".projects.pre-restore-"))).toBe(true);

    // 一次性 token 不可重放
    const replay = await app.inject({
      method: "POST",
      url: "/api/v1/backups/workspace/restore",
      payload: JSON.stringify({ name: exported.name, token: preview.token }),
      headers: { "content-type": "application/json" },
    });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().code).toBe("RESTORE_TOKEN_INVALID");
  });

  it("全量备份防篡改、路径穿越防护、删除及单项目备份下载", async () => {
    const { app, directory } = await setup();
    const p1 = await createProject(app, "Security", "security");
    const item = await createItem(app, p1.id, "任务 A");
    await uploadAttachment(app, p1.id, item.key, "a.txt", "payload");

    // 单项目备份下载
    const projBackup = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${p1.id}/backups`,
        payload: JSON.stringify({ includeAttachments: true }),
        headers: { "content-type": "application/json" },
      })
    ).json() as { name: string };
    const projDownload = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${p1.id}/backups/${encodeURIComponent(projBackup.name)}/download`,
    });
    expect(projDownload.statusCode).toBe(200);
    expect(projDownload.headers["content-type"]).toContain("application/zip");
    expect(projDownload.rawPayload.length).toBeGreaterThan(100);

    // 全量备份不含附件选项
    const noAtt = (
      await app.inject({
        method: "POST",
        url: "/api/v1/backups/workspace",
        payload: JSON.stringify({ includeAttachments: false }),
        headers: { "content-type": "application/json" },
      })
    ).json() as { name: string; summary: { totalAttachments: number } };
    expect(noAtt.summary.totalAttachments).toBe(0);

    // 路径穿越被拒
    const traversal = await app.inject({
      method: "GET",
      url: "/api/v1/backups/workspace/..%2Fregistry.db/download",
    });
    expect(traversal.statusCode).toBe(404);

    // 篡改归档内容触发校验失败
    const archivePath = join(directory, "_workspace_backups", noAtt.name);
    const bytes = await readFile(archivePath);
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
    await writeFile(archivePath, bytes);
    const badVerify = await app.inject({
      method: "POST",
      url: `/api/v1/backups/workspace/${encodeURIComponent(noAtt.name)}/verify`,
    });
    expect(badVerify.statusCode).toBe(400);

    // 删除全量备份
    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/backups/workspace/${encodeURIComponent(noAtt.name)}`,
    });
    expect(delRes.statusCode).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/backups/workspace" })).json().backups,
    ).toHaveLength(0);
  });
});
