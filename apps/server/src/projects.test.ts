import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { openDatabase } from "./infra/database.js";

const directories: string[] = [];
const applications: FastifyInstance[] = [];
const registries: Database.Database[] = [];

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((database) => database.close());
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-m1-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  applications.push(app);
  await app.ready();
  return { app, directory, registry };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

async function create(
  app: App,
  body: object = { name: "Alpha Project", slug: "alpha" },
) {
  return app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

async function rescan(app: App) {
  return (
    await app.inject({ method: "POST", url: "/api/v1/projects/rescan" })
  ).json() as { added: number; missing: number; restored: number };
}

async function readManifest(directory: string, slug: string) {
  return JSON.parse(
    await readFile(join(directory, "projects", slug, "project.json"), "utf8"),
  ) as { id: string; name: string; slug: string };
}

describe("project workspace API", () => {
  it("读取旧 ic: 图标清单时回退为默认图标", async () => {
    const { app, directory } = await setup();
    const created = await create(app);
    const filename = join(directory, "projects", "alpha", "project.json");
    const manifest = JSON.parse(await readFile(filename, "utf8")) as { icon: string };
    manifest.icon = "ic:home";
    await writeFile(filename, JSON.stringify(manifest));

    const projectId = (created.json() as { project: { id: string } }).project.id;
    const detail = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}` });
    expect((detail.json() as { manifest: { icon: string } }).manifest.icon).toBe("iconoven:folder-open");
  });

  it("创建项目时生成目录结构，且三处 id 一致", async () => {
    const { app, directory } = await setup();
    const response = await create(app);
    const result = response.json() as {
      project: { id: string };
      manifest: { id: string };
    };

    expect(response.statusCode).toBe(201);
    expect(await readdir(join(directory, "projects", "alpha"))).toEqual(
      expect.arrayContaining(["project.json", "project.db", "attachments"]),
    );

    const manifest = await readManifest(directory, "alpha");
    const projectDb = openDatabase(join(directory, "projects", "alpha", "project.db"));
    const meta = projectDb
      .prepare("SELECT value FROM meta WHERE key='project_id'")
      .get() as { value: string };
    projectDb.close();

    expect(manifest.id).toBe(result.project.id);
    expect(result.manifest.id).toBe(result.project.id);
    expect(meta.value).toBe(result.project.id);
  });

  it("未提供 slug 时由名称生成合法 slug", async () => {
    const { app } = await setup();
    const response = await create(app, { name: "Space Name" });

    expect(response.statusCode).toBe(201);
    expect(response.json().manifest.slug).toBe("space-name");
  });

  it("slug 冲突返回 409，且不留下第二个目录", async () => {
    const { app, directory } = await setup();
    await create(app);
    const response = await create(app, { name: "Another", slug: "alpha" });

    expect(response.statusCode).toBe(409);
    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(await readdir(join(directory, "projects"))).toEqual(["alpha"]);
  });

  it("磁盘上已存在同名目录（即使未注册）也拒绝创建", async () => {
    const { app, directory } = await setup();
    await mkdir(join(directory, "projects", "orphan"));
    const response = await create(app, { name: "Orphan Project", slug: "orphan" });

    expect(response.statusCode).toBe(409);
    expect(await readdir(join(directory, "projects", "orphan"))).toEqual([]);
  });

  it.each([
    { name: "" },
    { name: "x".repeat(101) },
    { name: "Bad!", slug: "../escape" },
    { name: "Bad Icon", icon: "smile" },
  ])("非法输入返回 400：$name / $slug", async (body) => {
    const { app } = await setup();
    expect((await create(app, body)).statusCode).toBe(400);
  });

  it("列表返回项目与状态计数", async () => {
    const { app } = await setup();
    await create(app);
    await create(app, { name: "Beta", slug: "beta" });
    await create(app, { name: "Gamma", slug: "gamma" });

    const body = (await app.inject({ method: "GET", url: "/api/v1/projects" })).json();

    expect(body.projects).toHaveLength(3);
    expect(body.counts).toEqual({ total: 3, active: 3, missing: 0 });
  });

  it("改名只改显示名，slug 与目录名保持不变", async () => {
    const { app, directory } = await setup();
    const created = await create(app);
    const id = created.json().project.id as string;

    const patched = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${id}`,
      payload: { name: "Renamed" },
    });

    expect(patched.statusCode).toBe(200);
    expect(await readdir(join(directory, "projects", "alpha"))).toContain("project.json");
    expect(await readManifest(directory, "alpha")).toEqual(
      expect.objectContaining({ name: "Renamed", slug: "alpha" }),
    );
  });

  it("归档后从默认列表消失，但可按状态查询", async () => {
    const { app } = await setup();
    const created = await create(app);
    const id = created.json().project.id as string;

    expect(
      (await app.inject({ method: "POST", url: `/api/v1/projects/${id}/archive` }))
        .statusCode,
    ).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/projects" })).json().projects,
    ).toHaveLength(0);
    expect(
      (
        await app.inject({ method: "GET", url: "/api/v1/projects?state=archived" })
      ).json().projects,
    ).toHaveLength(1);
  });

  it("未知项目返回稳定的 404 problem+json", async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/projects/unknown",
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("PROJECT_NOT_FOUND");
  });

  it("框架层的 4xx 不会被吞成 500", async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/projects/rescan",
      payload: "<unsupported />",
      headers: { "content-type": "application/xml" },
    });

    expect(response.statusCode).toBe(415);
    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
  });

  it("未知路由返回 problem+json 404", async () => {
    const { app } = await setup();
    const response = await app.inject({ method: "GET", url: "/no-such-route" });

    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("NOT_FOUND");
  });
});

describe("project scanner", () => {
  it("发现被拷入工作区的项目目录", async () => {
    const { app, directory } = await setup();
    await create(app);

    const source = join(directory, "projects", "alpha");
    const target = join(directory, "projects", "copied");
    await cp(source, target, { recursive: true });

    const newId = "p_01J00000000000000000000000";
    const manifest = await readManifest(directory, "alpha");
    await writeFile(
      join(target, "project.json"),
      JSON.stringify({ ...manifest, id: newId, slug: "copied" }),
    );
    const copiedDb = openDatabase(join(target, "project.db"));
    copiedDb
      .prepare("UPDATE meta SET value = ? WHERE key = 'project_id'")
      .run(newId);
    copiedDb.close();

    expect(await rescan(app)).toEqual({ added: 1, missing: 0, restored: 0 });
  });

  it("清单与项目库 id 不一致时拒绝收录", async () => {
    const { app, directory } = await setup();
    await create(app);

    const source = join(directory, "projects", "alpha");
    const target = join(directory, "projects", "copied");
    await cp(source, target, { recursive: true });

    const manifest = await readManifest(directory, "alpha");
    await writeFile(
      join(target, "project.json"),
      JSON.stringify({ ...manifest, id: "p_01J00000000000000000000001", slug: "copied" }),
    );

    expect(await rescan(app)).toEqual({ added: 0, missing: 0, restored: 0 });
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/projects" })).json().projects,
    ).toHaveLength(1);
  });

  it("目录被删除后标记 missing，但保留注册表记录", async () => {
    const { app, directory, registry } = await setup();
    const created = await create(app);
    await rm(join(directory, "projects", "alpha"), { recursive: true });

    expect((await rescan(app)).missing).toBe(1);
    expect(
      registry
        .prepare("SELECT state FROM projects WHERE id=?")
        .get(created.json().project.id),
    ).toEqual({ state: "missing" });
  });

  it("目录被改名后修复注册表路径，id 不变", async () => {
    const { app, directory, registry } = await setup();
    const created = await create(app);
    await rename(join(directory, "projects", "alpha"), join(directory, "projects", "renamed"));

    expect((await rescan(app)).added).toBe(0);
    expect(
      registry
        .prepare("SELECT path FROM projects WHERE id=?")
        .get(created.json().project.id),
    ).toEqual({ path: "projects/renamed" });
  });

  it("忽略损坏目录，且不影响健康项目", async () => {
    const { app, directory } = await setup();
    await create(app);
    await mkdir(join(directory, "projects", "broken"));

    expect(
      (await app.inject({ method: "POST", url: "/api/v1/projects/rescan" })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/projects" })).json().projects,
    ).toHaveLength(1);
  });

  it("50 个项目全量扫描小于 1.5 秒", async () => {
    const { app } = await setup();
    for (let index = 0; index < 50; index += 1) {
      await create(app, { name: `Project ${index}`, slug: `project-${index}` });
    }

    const start = performance.now();
    await app.inject({ method: "POST", url: "/api/v1/projects/rescan" });

    expect(performance.now() - start).toBeLessThan(1500);
  });

  it("删除项目需名称二次确认，成功后清理目录、历史回滚目录、注册表和跨项目连线并释放 slug", async () => {
    const { app, directory, registry } = await setup();
    const alpha = (await create(app, { name: "Alpha Project", slug: "alpha" })).json().project as {
      id: string;
      name: string;
    };
    const beta = (await create(app, { name: "Beta Project", slug: "beta" })).json().project as {
      id: string;
      name: string;
    };

    // 制造同级 pre-restore 目录与跨项目连线
    await mkdir(join(directory, "projects", "alpha.pre-restore-1700000000000"));
    const linkRes = await app.inject({
      method: "POST",
      url: "/api/v1/graph/links",
      payload: JSON.stringify({
        sourceType: "project",
        sourceProjectId: alpha.id,
        targetType: "project",
        targetProjectId: beta.id,
        kind: "project_depends",
      }),
      headers: { "content-type": "application/json" },
    });
    expect(linkRes.statusCode).toBe(201);

    // 确认名不匹配被拒
    const wrongConfirm = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${alpha.id}`,
      payload: JSON.stringify({ confirmName: "Wrong Name" }),
      headers: { "content-type": "application/json" },
    });
    expect(wrongConfirm.statusCode).toBe(400);
    expect(wrongConfirm.json().code).toBe("PROJECT_DELETE_CONFIRM_MISMATCH");

    // 正常删除
    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${alpha.id}`,
      payload: JSON.stringify({ confirmName: alpha.name }),
      headers: { "content-type": "application/json" },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({
      deleted: true,
      projectId: alpha.id,
      backupName: null,
      vaultDeleted: false,
    });

    // 目录与 pre-restore 目录均已清除，注册表与跨项目连线已级联删除
    const remainingDirs = await readdir(join(directory, "projects"));
    expect(remainingDirs).toEqual(["beta"]);
    expect(registry.prepare("SELECT * FROM projects WHERE id=?").get(alpha.id)).toBeUndefined();
    expect(registry.prepare("SELECT * FROM workspace_links").all()).toHaveLength(0);

    // 释放后的 slug 可重新创建
    const recreated = await create(app, { name: "Alpha New", slug: "alpha" });
    expect(recreated.statusCode).toBe(201);
  });

  it("删除项目前可向保险库留存备份，且能从保险库完整恢复", async () => {
    const { app } = await setup();
    const created = (await create(app, { name: "Vault Guard", slug: "vault-guard" })).json()
      .project as { id: string; name: string };

    const itemRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${created.id}/items`,
      payload: JSON.stringify({ title: "删除前待保护条目", kind: "task" }),
      headers: { "content-type": "application/json" },
    });
    expect(itemRes.statusCode).toBe(201);

    // backupBeforeDelete 与 deleteVaultBackups 互斥
    const conflict = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${created.id}`,
      payload: JSON.stringify({
        confirmName: created.name,
        backupBeforeDelete: true,
        deleteVaultBackups: true,
      }),
      headers: { "content-type": "application/json" },
    });
    expect(conflict.statusCode).toBe(400);

    // 删除前自动留存保险库
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${created.id}`,
      payload: JSON.stringify({
        confirmName: created.name,
        backupBeforeDelete: true,
      }),
      headers: { "content-type": "application/json" },
    });
    expect(deleted.statusCode).toBe(200);
    const body = deleted.json() as { backupName: string | null };
    expect(body.backupName).toBeTruthy();

    // 在保险库可见且可恢复为新项目
    const vaultList = (
      await app.inject({ method: "GET", url: "/api/v1/vault/backups" })
    ).json() as { backups: Array<{ projectId: string; name: string; projectName: string | null }> };
    expect(vaultList.backups).toHaveLength(1);
    expect(vaultList.backups[0]?.projectName).toBe("Vault Guard");

    const preview = (
      await app.inject({
        method: "POST",
        url: "/api/v1/vault/restore/preview",
        payload: JSON.stringify({
          projectId: created.id,
          backupName: body.backupName,
        }),
        headers: { "content-type": "application/json" },
      })
    ).json() as { token: string };

    const restored = await app.inject({
      method: "POST",
      url: "/api/v1/vault/restore",
      payload: JSON.stringify({
        projectId: created.id,
        backupName: body.backupName,
        token: preview.token,
        newName: "Vault Guard Restored",
        slug: "vault-guard",
      }),
      headers: { "content-type": "application/json" },
    });
    expect(restored.statusCode).toBe(201);
    expect(restored.json().counts.items).toBe(1);
  });

  it("支持删除已归档或目录缺失项目，并可选择同步清理保险库", async () => {
    const { app, directory } = await setup();
    const archivedProj = (await create(app, { name: "Archived Proj", slug: "arch" })).json()
      .project as { id: string; name: string };
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${archivedProj.id}/backups`,
      payload: JSON.stringify({ includeAttachments: true }),
      headers: { "content-type": "application/json" },
    });
    await app.inject({ method: "POST", url: `/api/v1/projects/${archivedProj.id}/archive` });

    const delArchived = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${archivedProj.id}`,
      payload: JSON.stringify({
        confirmName: archivedProj.name,
        deleteVaultBackups: true,
      }),
      headers: { "content-type": "application/json" },
    });
    expect(delArchived.statusCode).toBe(200);
    expect(delArchived.json().vaultDeleted).toBe(true);
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/vault/backups" })).json().backups,
    ).toHaveLength(0);

    const missingProj = (await create(app, { name: "Missing Proj", slug: "miss" })).json()
      .project as { id: string; name: string };
    await rm(join(directory, "projects", "miss"), { recursive: true, force: true });
    await rescan(app);

    const delMissing = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${missingProj.id}`,
      payload: JSON.stringify({ confirmName: missingProj.name }),
      headers: { "content-type": "application/json" },
    });
    expect(delMissing.statusCode).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/projects" })).json().projects,
    ).toHaveLength(0);
  });
});
