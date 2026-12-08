import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createServicesContainer, type ServicesContainer } from "./composition/container.js";
import { openDatabase } from "./infra/database.js";

interface TestCtx {
  dir: string;
  registry: ReturnType<typeof openDatabase>;
  cleanup: () => Promise<void>;
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function createHttpEnv(): Promise<TestCtx & { app: ReturnType<typeof createApp> }> {
  const dir = await mkdtemp(join(tmpdir(), "kboard-modules-http-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const app = createApp({ registry, workspaceRoot: dir, logger: false, serveWeb: false });
  await app.ready();
  const cleanup = async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  };
  cleanups.push(cleanup);
  return { dir, registry, app, cleanup };
}

async function createServiceEnv(): Promise<TestCtx & { container: ServicesContainer }> {
  const dir = await mkdtemp(join(tmpdir(), "kboard-modules-mcp-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const container = createServicesContainer({ registry, workspaceRoot: dir });
  const cleanup = async () => {
    container.dispose();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  };
  cleanups.push(cleanup);
  return { dir, registry, container, cleanup };
}

describe("v2.10.0 Phase B: 多级功能模块树（HTTP + 递归查询 + 批量 + MCP + 回滚）", () => {
  it("HTTP CRUD、多级聚合计数、防环校验、递归筛选、批量归类与删除上移子模块", async () => {
    const { app } = await createHttpEnv();

    const projRes = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "商城重构", slug: "shop-v2" },
    });
    expect(projRes.statusCode).toBe(201);
    const pid = (projRes.json() as { project: { id: string } }).project.id;

    // 1. 创建三级模块树：商城首页 -> 商品详情 -> 评价区
    const mRootRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/modules`,
      payload: { name: "商城首页" },
    });
    expect(mRootRes.statusCode).toBe(201);
    const mRoot = (mRootRes.json() as { module: { id: string } }).module;

    const mChildRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/modules`,
      payload: { name: "商品详情", parentId: mRoot.id },
    });
    expect(mChildRes.statusCode).toBe(201);
    const mChild = (mChildRes.json() as { module: { id: string } }).module;

    const mGrandRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/modules`,
      payload: { name: "评价区", parentId: mChild.id },
    });
    expect(mGrandRes.statusCode).toBe(201);
    const mGrand = (mGrandRes.json() as { module: { id: string } }).module;

    // 2. 防环检测：禁止将父模块移入自身或其后代
    const selfCycleRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/modules/${mRoot.id}`,
      payload: { parentId: mRoot.id },
    });
    expect(selfCycleRes.statusCode).toBe(409);
    expect((selfCycleRes.json() as { code: string }).code).toBe("MODULE_CYCLE_DETECTED");

    const descendantCycleRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/modules/${mRoot.id}`,
      payload: { parentId: mGrand.id },
    });
    expect(descendantCycleRes.statusCode).toBe(409);
    expect((descendantCycleRes.json() as { code: string }).code).toBe("MODULE_CYCLE_DETECTED");

    // 3. 创建条目分布在不同层级 + 1 条未归类
    const i1 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "首页轮播图", kind: "feature", moduleId: mRoot.id },
      })
    ).json() as { item: { key: string; moduleId: string | null } };
    expect(i1.item.moduleId).toBe(mRoot.id);

    const i2 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "SKU 规格选择", kind: "feature", moduleId: mChild.id },
      })
    ).json() as { item: { key: string } };

    const i3 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "图文评价列表", kind: "task", moduleId: mGrand.id },
      })
    ).json() as { item: { key: string } };

    const iUnassigned = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "未归类杂项", kind: "chore" },
      })
    ).json() as { item: { key: string } };

    // 4. 校验聚合计数（itemCount vs totalItemCount）
    const listModsRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${pid}/modules`,
    });
    expect(listModsRes.statusCode).toBe(200);
    const listMods = listModsRes.json() as {
      modules: Array<{ id: string; directItemCount: number; totalItemCount: number }>;
      totalCount: number;
      unassignedCount: number;
    };
    expect(listMods.totalCount).toBe(4);
    expect(listMods.unassignedCount).toBe(1);
    const rootStat = listMods.modules.find((m) => m.id === mRoot.id)!;
    const childStat = listMods.modules.find((m) => m.id === mChild.id)!;
    const grandStat = listMods.modules.find((m) => m.id === mGrand.id)!;
    expect(rootStat).toMatchObject({ directItemCount: 1, totalItemCount: 3 });
    expect(childStat).toMatchObject({ directItemCount: 1, totalItemCount: 2 });
    expect(grandStat).toMatchObject({ directItemCount: 1, totalItemCount: 1 });

    // 5. 递归子树筛选与 __unassigned__ 筛选
    const filterRoot = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/items?moduleId=${mRoot.id}`,
      })
    ).json() as { items: Array<{ key: string }> };
    expect(filterRoot.items.map((x) => x.key).sort()).toEqual([i1.item.key, i2.item.key, i3.item.key].sort());

    const filterUnassigned = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/items?moduleId=__unassigned__`,
      })
    ).json() as { items: Array<{ key: string }> };
    expect(filterUnassigned.items.map((x) => x.key)).toEqual([iUnassigned.item.key]);

    // 6. 批量 set_module
    const bulkRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/items/bulk`,
      payload: {
        keys: [iUnassigned.item.key],
        action: "set_module",
        payload: { moduleId: mChild.id },
        dry_run: false,
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    const detailAfterBulk = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/items/${iUnassigned.item.key}`,
      })
    ).json() as { item: { moduleId: string | null; module: { id: string; name: string } | null } };
    expect(detailAfterBulk.item.moduleId).toBe(mChild.id);
    expect(detailAfterBulk.item.module?.name).toBe("商品详情");

    // 7. 删除中间节点 mChild：子节点 mGrand 上移至 mRoot，关联条目退回未归类
    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${pid}/modules/${mChild.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    const afterDelMods = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/modules`,
      })
    ).json() as {
      modules: Array<{ id: string; parentId: string | null; itemCount: number; totalItemCount: number }>;
      unassignedCount: number;
    };
    const grandAfter = afterDelMods.modules.find((m) => m.id === mGrand.id)!;
    expect(grandAfter.parentId).toBe(mRoot.id);
    expect(afterDelMods.unassignedCount).toBe(2); // i2 + iUnassigned
  });

  it("MCP kb_planning.module.*、kb_item.set_module 与 kb_activity.undo 还原 moduleId", async () => {
    const { container } = await createServiceEnv();
    const mcp = container.mcpToolService!;
    const createdToken = await container.tokenService!.create({ name: "mod-agent", scope: "write", projects: "*" });
    const verified = await container.tokenService!.verify(createdToken.token);

    const proj = (await mcp.call(
      "kb_project",
      { action: "create", name: "MCP 模块测试", slug: "mcp-mod" },
      verified,
    )) as { project: { id: string } };
    const pid = proj.project.id;

    // kb_planning module.create / list / update
    const m1 = (await mcp.call(
      "kb_planning",
      { action: "module.create", projectId: pid, name: "支付中心", description: "收银台" },
      verified,
    )) as { module: { id: string; name: string } };
    expect(m1.module.name).toBe("支付中心");

    const m2 = (await mcp.call(
      "kb_planning",
      { action: "module.create", projectId: pid, name: "微信支付", parentId: m1.module.id },
      verified,
    )) as { module: { id: string; parentId: string | null } };
    expect(m2.module.parentId).toBe(m1.module.id);

    await mcp.call(
      "kb_planning",
      { action: "module.update", projectId: pid, id: m2.module.id, name: "微信支付通道" },
      verified,
    );

    const listed = (await mcp.call(
      "kb_planning",
      { action: "module.list", projectId: pid },
      verified,
    )) as { modules: Array<{ id: string; name: string }> };
    expect(listed.modules.some((m) => m.id === m2.module.id && m.name === "微信支付通道")).toBe(true);

    // kb_item create + set_module + kb_activity.undo 回滚恢复原 moduleId
    const createdItem = (await mcp.call(
      "kb_item",
      { action: "create", projectId: pid, title: "接入扫码支付", kind: "feature", moduleId: m1.module.id },
      verified,
    )) as { key: string; moduleId: string | null };
    expect(createdItem.moduleId).toBe(m1.module.id);

    const movedMod = (await mcp.call(
      "kb_item",
      { action: "set_module", projectId: pid, key: createdItem.key, moduleId: m2.module.id },
      verified,
    )) as { moduleId: string | null };
    expect(movedMod.moduleId).toBe(m2.module.id);

    const changes = (await mcp.call(
      "kb_activity",
      { action: "changes", projectId: pid, limit: 10 },
      verified,
    )) as { changes: Array<{ id: string; itemKey: string; verb: string }> };
    const updateSnap = changes.changes.find((c) => c.itemKey === createdItem.key && c.verb === "item.updated");
    expect(updateSnap).toBeDefined();

    await mcp.call(
      "kb_activity",
      { action: "undo", projectId: pid, id: updateSnap!.id, dry_run: false },
      verified,
    );

    const afterUndo = (await mcp.call(
      "kb_item",
      { action: "get", projectId: pid, key: createdItem.key },
      verified,
    )) as { moduleId: string | null };
    expect(afterUndo.moduleId).toBe(m1.module.id);

    // kb_planning module.delete
    const delResult = (await mcp.call(
      "kb_planning",
      { action: "module.delete", projectId: pid, id: m2.module.id },
      verified,
    )) as { deleted: boolean };
    expect(delResult.deleted).toBe(true);
  });
});
