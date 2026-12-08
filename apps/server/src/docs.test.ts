import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createServicesContainer, type ServicesContainer } from "./composition/container.js";
import { openDatabase } from "./infra/database.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function createHttpEnv(disabledModules?: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "kboard-docs-http-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const app = createApp({
    registry,
    workspaceRoot: dir,
    logger: false,
    serveWeb: false,
    ...(disabledModules ? { disabledModules } : {}),
  });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, registry, app };
}

async function createServiceEnv(disabledModules?: string[]): Promise<{
  dir: string;
  registry: ReturnType<typeof openDatabase>;
  container: ServicesContainer;
}> {
  const dir = await mkdtemp(join(tmpdir(), "kboard-docs-mcp-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const container = createServicesContainer({
    registry,
    workspaceRoot: dir,
    ...(disabledModules ? { disabledModules } : {}),
  });
  cleanups.push(async () => {
    container.dispose();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, registry, container };
}

function multipartPng(filename: string, data: Buffer): { boundary: string; payload: Buffer } {
  const boundary = "----kboardDocTestBoundary";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { boundary, payload: Buffer.concat([head, data, tail]) };
}

describe("v2.11.0 Phase C: 项目级轻量知识库 / ADR 笔记（mod.docs + kb_doc）", () => {
  it("HTTP CRUD、乐观锁、FTS5 全文/短词搜索、模块子树筛选、#KEY 双向互链与图片上传备份", async () => {
    const { app } = await createHttpEnv();

    const pid = (
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "知识库项目", slug: "docs-proj", keyPrefix: "DOC" },
        })
      ).json() as { project: { id: string } }
    ).project.id;

    // 模块树：后端架构 -> 存储引擎
    const rootMod = (
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/modules`,
          payload: { name: "后端架构" },
        })
      ).json() as { module: { id: string } }
    ).module;

    const childMod = (
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/modules`,
          payload: { name: "存储引擎", parentId: rootMod.id },
        })
      ).json() as { module: { id: string } }
    ).module;

    // 创建关联目标条目 DOC-1
    const item = (
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "分库迁移执行器", kind: "feature", moduleId: childMod.id },
        })
      ).json() as { item: { key: string; id: string } }
    ).item;

    // 1. 创建 ADR 文档并引用 #DOC-1
    const createAdrRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/docs`,
      payload: {
        title: "ADR-001 采用每项目独立 SQLite 架构",
        category: "adr",
        moduleId: childMod.id,
        pinned: true,
        body: `## 决策背景\n结合 #${item.key} 实现零冲突单项目分库打包。`,
      },
    });
    expect(createAdrRes.statusCode).toBe(201);
    const adrDoc = (
      createAdrRes.json() as {
        doc: {
          id: string;
          version: number;
          pinned: boolean;
          module: { id: string; name: string } | null;
          linkedItems: Array<{ key: string }>;
        };
      }
    ).doc;
    expect(adrDoc.version).toBe(1);
    expect(adrDoc.pinned).toBe(true);
    expect(adrDoc.module?.name).toBe("存储引擎");
    expect(adrDoc.linkedItems.map((x) => x.key)).toEqual([item.key]);

    // 创建未归类笔记
    const createNoteRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/docs`,
      payload: {
        title: "本地联调备忘",
        category: "note",
        body: "端口 3101 与 5173。",
      },
    });
    expect(createNoteRes.statusCode).toBe(201);
    const noteDoc = (createNoteRes.json() as { doc: { id: string } }).doc;

    // 2. 验证 ItemDetail.relatedDocs 双向反显
    const itemDetail = (
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${pid}/items/${item.key}`,
        })
      ).json() as { item: { relatedDocs: Array<{ id: string; title: string; category: string }> } }
    ).item;
    expect(itemDetail.relatedDocs).toHaveLength(1);
    expect(itemDetail.relatedDocs[0]).toMatchObject({
      id: adrDoc.id,
      title: "ADR-001 采用每项目独立 SQLite 架构",
      category: "adr",
    });

    // 3. FTS5 全文检索（>=3字）与短词 LIKE 检索（<3字）+ 递归模块子树过滤 + __unassigned__
    const ftsRes = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/docs?q=${encodeURIComponent("独立 SQLite")}`,
      })
    ).json() as { docs: Array<{ id: string }> };
    expect(ftsRes.docs.map((d) => d.id)).toEqual([adrDoc.id]);

    const shortRes = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/docs?q=${encodeURIComponent("联调")}`,
      })
    ).json() as { docs: Array<{ id: string }> };
    expect(shortRes.docs.map((d) => d.id)).toEqual([noteDoc.id]);

    const modTreeRes = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/docs?moduleId=${rootMod.id}`,
      })
    ).json() as { docs: Array<{ id: string }> };
    expect(modTreeRes.docs.map((d) => d.id)).toEqual([adrDoc.id]);

    const unassignedRes = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/docs?moduleId=__unassigned__`,
      })
    ).json() as { docs: Array<{ id: string }> };
    expect(unassignedRes.docs.map((d) => d.id)).toEqual([noteDoc.id]);

    // 4. 乐观锁校验与更新移除 #KEY 后反链自动解除
    const staleRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/docs/${adrDoc.id}`,
      payload: { version: 99, title: "过期版本" },
    });
    expect(staleRes.statusCode).toBe(409);
    expect((staleRes.json() as { code: string }).code).toBe("DOC_VERSION_CONFLICT");

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/docs/${adrDoc.id}`,
      payload: { version: 1, body: "已移除任务引用" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { doc: { version: number; linkedItems: unknown[] } }).doc).toMatchObject({
      version: 2,
      linkedItems: [],
    });
    const itemAfterUnlink = (
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${pid}/items/${item.key}`,
        })
      ).json() as { item: { relatedDocs: unknown[] } }
    ).item;
    expect(itemAfterUnlink.relatedDocs).toHaveLength(0);

    // 5. 文档图片附件上传、读取与项目备份导出成功
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    const { boundary, payload } = multipartPng("diagram.png", pngBytes);
    const uploadRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/docs/${adrDoc.id}/attachments`,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(uploadRes.statusCode).toBe(201);
    const attId = (uploadRes.json() as { attachment: { id: string } }).attachment.id;

    const serveRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${pid}/docs/attachments/${attId}/content`,
    });
    expect(serveRes.statusCode).toBe(200);
    expect(serveRes.headers["content-type"]).toContain("image/png");
    expect(serveRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(serveRes.rawPayload).toEqual(pngBytes);

    // 备份导出应顺利包含文档及 attachments/docs/ 图片
    const backupRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/backups`,
      payload: {},
    });
    expect(backupRes.statusCode).toBe(201);

    // 6. 归档、恢复与永久删除
    const archRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/docs/${noteDoc.id}/archive`,
    });
    expect(archRes.statusCode).toBe(200);
    const activeOnly = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/docs` })
    ).json() as { docs: Array<{ id: string }> };
    expect(activeOnly.docs.map((d) => d.id)).toEqual([adrDoc.id]);

    const restRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/docs/${noteDoc.id}/restore`,
    });
    expect(restRes.statusCode).toBe(200);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${pid}/docs/${adrDoc.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    // 删除后附件读取应返回 404
    const afterDelServe = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${pid}/docs/attachments/${attId}/content`,
    });
    expect(afterDelServe.statusCode).toBe(404);
  });

  it("MCP kb_doc 全 7 动作、只读令牌拦截与 mod.docs 禁用隔离", async () => {
    const { container } = await createServiceEnv();
    const mcp = container.mcpToolService!;

    const readTok = await container.tokenService!.create({ name: "doc-reader", scope: "read", projects: "*" });
    const reader = await container.tokenService!.verify(readTok.token);
    const writeTok = await container.tokenService!.create({ name: "doc-writer", scope: "write", projects: "*" });
    const writer = await container.tokenService!.verify(writeTok.token);

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "MCP 文档库", slug: "mcp-docs" }, writer)) as {
        project: { id: string };
      }
    ).project.id;

    // 只读令牌禁止写文档
    await expect(
      mcp.call("kb_doc", { action: "create", projectId: pid, title: "未授权文档" }, reader),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });

    // 写令牌完成 create / get / list / search / update / archive / restore
    const created = (await mcp.call(
      "kb_doc",
      {
        action: "create",
        projectId: pid,
        title: "ADR-002 异步事件总线规范",
        category: "adr",
        pinned: true,
        body: "所有写操作发布领域事件，便于 WS 与审计解耦。",
      },
      writer,
    )) as { doc: { id: string; version: number; category: string } };
    expect(created.doc.category).toBe("adr");

    const searched = (await mcp.call(
      "kb_doc",
      { action: "search", projectId: pid, query: "事件总线" },
      reader,
    )) as { docs: Array<{ id: string }> };
    expect(searched.docs.map((d) => d.id)).toEqual([created.doc.id]);

    const updated = (await mcp.call(
      "kb_doc",
      { action: "update", projectId: pid, id: created.doc.id, title: "ADR-002 事件总线规范（修订）" },
      writer,
    )) as { doc: { title: string; version: number } };
    expect(updated.doc).toMatchObject({ title: "ADR-002 事件总线规范（修订）", version: 2 });

    const fetched = (await mcp.call(
      "kb_doc",
      { action: "get", projectId: pid, id: created.doc.id },
      reader,
    )) as { doc: { title: string } };
    expect(fetched.doc.title).toBe("ADR-002 事件总线规范（修订）");

    await mcp.call("kb_doc", { action: "archive", projectId: pid, id: created.doc.id }, writer);
    const listActive = (await mcp.call("kb_doc", { action: "list", projectId: pid }, reader)) as {
      docs: unknown[];
    };
    expect(listActive.docs).toHaveLength(0);

    await mcp.call("kb_doc", { action: "restore", projectId: pid, id: created.doc.id }, writer);
    const listRestored = (await mcp.call("kb_doc", { action: "list", projectId: pid }, reader)) as {
      docs: Array<{ id: string }>;
    };
    expect(listRestored.docs.map((d) => d.id)).toEqual([created.doc.id]);

    // 验证 mod.docs 禁用时的插件隔离：HTTP 404 + MCP 隐藏 kb_doc 并返回 MODULE_DISABLED
    const disabledHttp = await createHttpEnv(["mod.docs"]);
    const dPid = (
      (
        await disabledHttp.app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "无文档项目", slug: "no-docs" },
        })
      ).json() as { project: { id: string } }
    ).project.id;
    const disabledDocsRes = await disabledHttp.app.inject({
      method: "GET",
      url: `/api/v1/projects/${dPid}/docs`,
    });
    expect(disabledDocsRes.statusCode).toBe(404);

    const disabledEnv = await createServiceEnv(["mod.docs"]);
    const disabledMcp = disabledEnv.container.mcpToolService!;
    expect(disabledMcp.listTools().some((t) => t.name === "kb_doc")).toBe(false);
    await expect(
      disabledMcp.call("kb_doc", { action: "list", projectId: dPid }, null),
    ).rejects.toMatchObject({ code: "MODULE_DISABLED" });
  });
});
