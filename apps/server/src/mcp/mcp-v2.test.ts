import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createApp } from "../app.js";
import { createServicesContainer, type ServicesContainer } from "../composition/container.js";
import { openDatabase } from "../infra/database.js";
import type { VerifiedMcpToken } from "../services/mcp-token-service.js";
import { MCP_TOOLS } from "./tools.js";

interface TestEnv {
  dir: string;
  registry: Database.Database;
  container: ServicesContainer;
  app?: FastifyInstance;
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function createEnv(options: { disabledModules?: string[]; withApp?: boolean } = {}): Promise<TestEnv> {
  const dir = await mkdtemp(join(tmpdir(), "kboard-mcp-v2-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const container = createServicesContainer({
    registry,
    workspaceRoot: dir,
    ...(options.disabledModules ? { disabledModules: options.disabledModules } : {}),
  });
  let app: FastifyInstance | undefined;
  if (options.withApp) {
    app = createApp({ registry, workspaceRoot: dir, logger: false });
    await app.ready();
  }
  const env: TestEnv = { dir, registry, container, ...(app ? { app } : {}) };
  cleanups.push(async () => {
    if (app) await app.close();
    container.dispose();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return env;
}

async function issue(
  env: TestEnv,
  name: string,
  scope: "read" | "write" | "admin",
  projects: "*" | string[] = "*",
): Promise<{ tokenId: string; plain: string; verified: VerifiedMcpToken }> {
  const created = await env.container.tokenService!.create({ name, scope, projects });
  const verified = await env.container.tokenService!.verify(created.token);
  return { tokenId: created.tokenId, plain: created.token, verified };
}

describe("v2.9.0 Phase A：MCP v2 工具面、真撤销与审计观测台", () => {
  it("kb_search 支持 workspace 跨项目检索并严格按令牌项目范围隔离", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const admin = await issue(env, "admin-ws", "admin", "*");

    const p1 = (
      (await mcp.call("kb_project", { action: "create", name: "核心网关", slug: "gw-a" }, admin.verified)) as {
        project: { id: string };
      }
    ).project.id;
    const p2 = (
      (await mcp.call("kb_project", { action: "create", name: "计费中心", slug: "bill-b" }, admin.verified)) as {
        project: { id: string };
      }
    ).project.id;

    await mcp.call("kb_item", { action: "create", projectId: p1, title: "星图鉴权性能优化", kind: "feature" }, admin.verified);
    await mcp.call("kb_item", { action: "create", projectId: p2, title: "星图账单缓存刷新", kind: "task" }, admin.verified);

    // 全工作区检索应跨两项目命中
    const allRes = (await mcp.call(
      "kb_search",
      { action: "search", scope: "workspace", query: "星图" },
      admin.verified,
    )) as { scope: string; items: Array<{ projectId: string; title: string }>; searchedProjects: number };
    expect(allRes.scope).toBe("workspace");
    expect(allRes.searchedProjects).toBe(2);
    expect(allRes.items).toHaveLength(2);

    // 受限令牌仅授权 p1，不应泄露 p2 条目
    const p1Only = await issue(env, "reader-p1", "read", [p1]);
    const scopedRes = (await mcp.call(
      "kb_search",
      { action: "search", scope: "workspace", query: "星图" },
      p1Only.verified,
    )) as { items: Array<{ projectId: string }>; searchedProjects: number };
    expect(scopedRes.searchedProjects).toBe(1);
    expect(scopedRes.items).toHaveLength(1);
    expect(scopedRes.items[0]?.projectId).toBe(p1);
  });

  it("kb_graph 支持星图查询与上下游阻塞链 BFS 分析，并遵守令牌项目隔离", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issue(env, "graph-agent", "write", "*");

    const p1 = (
      (await mcp.call("kb_project", { action: "create", name: "底座服务", slug: "base-svc" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;
    const p2 = (
      (await mcp.call("kb_project", { action: "create", name: "前端门户", slug: "web-portal" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;

    const i1 = (
      (await mcp.call("kb_item", { action: "create", projectId: p1, title: "底座鉴权接口" }, writer.verified)) as {
        key: string;
      }
    ).key;
    const i2 = (
      (await mcp.call("kb_item", { action: "create", projectId: p1, title: "网关中间件接入" }, writer.verified)) as {
        key: string;
      }
    ).key;
    const i3 = (
      (await mcp.call("kb_item", { action: "create", projectId: p2, title: "门户登录页联调" }, writer.verified)) as {
        key: string;
      }
    ).key;

    // i1 blocks i2（项目内）；i2 blocks i3（跨项目）
    await mcp.call("kb_link", { action: "create", projectId: p1, key: i1, targetKey: i2, kind: "blocks" }, writer.verified);
    await mcp.call(
      "kb_link",
      {
        action: "create",
        sourceType: "item",
        sourceProjectId: p1,
        sourceItemKey: i2,
        targetType: "item",
        targetProjectId: p2,
        targetItemKey: i3,
        kind: "blocks",
      },
      writer.verified,
    );

    const graphRes = (await mcp.call("kb_graph", { action: "get" }, writer.verified)) as {
      stats: { projectCount: number; itemCount: number };
    };
    expect(graphRes.stats.projectCount).toBe(2);
    expect(graphRes.stats.itemCount).toBe(3);

    // 从 i3 追溯上游应发现 i2 (depth 1) 与 i1 (depth 2)
    const blockerRes = (await mcp.call(
      "kb_graph",
      { action: "blockers", projectId: p2, key: i3 },
      writer.verified,
    )) as {
      isBlocked: boolean;
      upstreamBlockers: Array<{ depth: number; activeBlocker: boolean; node: { key?: string } }>;
      downstreamImpacted: unknown[];
    };
    expect(blockerRes.isBlocked).toBe(true);
    expect(blockerRes.upstreamBlockers.map((b) => [b.node.key, b.depth, b.activeBlocker])).toEqual([
      [i2, 1, true],
      [i1, 2, true],
    ]);

    // 从 i1 追踪下游影响应发现 i2 (depth 1) 与 i3 (depth 2)
    const impactRes = (await mcp.call(
      "kb_graph",
      { action: "blockers", projectId: p1, key: i1 },
      writer.verified,
    )) as {
      isBlocked: boolean;
      downstreamImpacted: Array<{ depth: number; node: { key?: string } }>;
    };
    expect(impactRes.isBlocked).toBe(false);
    expect(impactRes.downstreamImpacted.map((d) => [d.node.key, d.depth])).toEqual([
      [i2, 1],
      [i3, 2],
    ]);

    // 仅授权 p1 的令牌查图时不应出现 p2 节点
    const p1Reader = await issue(env, "graph-p1-only", "read", [p1]);
    const restricted = (await mcp.call("kb_graph", { action: "get" }, p1Reader.verified)) as {
      projects: Array<{ id: string }>;
      nodes: Array<{ projectId: string }>;
    };
    expect(restricted.projects.map((p) => p.id)).toEqual([p1]);
    expect(restricted.nodes.every((n) => n.projectId === p1)).toBe(true);
  });

  it("kb_dashboard / kb_recurring / kb_trash 完整闭环及 admin+dry_run 危险守卫", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issue(env, "ops-writer", "write", "*");
    const admin = await issue(env, "ops-admin", "admin", "*");

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "运维中台", slug: "ops-hub" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;

    // 1. kb_dashboard today
    const urgent = (await mcp.call(
      "kb_item",
      { action: "create", projectId: pid, title: "P1 证书续期", priority: 1, statusId: "started" },
      writer.verified,
    )) as { key: string };
    const today = (await mcp.call("kb_dashboard", { action: "today" }, writer.verified)) as {
      summary: { activeProjects: number; inProgressCount: number; highPriorityCount: number };
    };
    expect(today.summary.activeProjects).toBe(1);
    expect(today.summary.inProgressCount).toBe(1);
    expect(today.summary.highPriorityCount).toBe(1);

    // 2. kb_recurring CRUD + run_now
    const createdRule = (await mcp.call(
      "kb_recurring",
      {
        action: "create",
        projectId: pid,
        name: "每周安全巡检",
        frequency: "weekly",
        interval: 1,
        dayOfWeek: 1,
        titleTemplate: "周度巡检 {{date}}",
        defaultPriority: 2,
      },
      writer.verified,
    )) as { rule: { id: string; name: string } };
    expect(createdRule.rule.name).toBe("每周安全巡检");

    const listedRules = (await mcp.call("kb_recurring", { action: "list", projectId: pid }, writer.verified)) as {
      rules: Array<{ id: string }>;
    };
    expect(listedRules.rules).toHaveLength(1);

    const updatedRule = (await mcp.call(
      "kb_recurring",
      { action: "update", projectId: pid, id: createdRule.rule.id, name: "双周安全巡检", interval: 2 },
      writer.verified,
    )) as { rule: { name: string; intervalValue: number } };
    expect(updatedRule.rule).toMatchObject({ name: "双周安全巡检", intervalValue: 2 });

    const ran = (await mcp.call(
      "kb_recurring",
      { action: "run_now", projectId: pid, id: createdRule.rule.id },
      writer.verified,
    )) as { item: { key: string; title: string } };
    expect(ran.item.title).toContain("周度巡检");

    await mcp.call("kb_recurring", { action: "delete", projectId: pid, id: createdRule.rule.id }, writer.verified);
    const afterDel = (await mcp.call("kb_recurring", { action: "list", projectId: pid }, writer.verified)) as {
      rules: unknown[];
    };
    expect(afterDel.rules).toHaveLength(0);

    // 3. kb_trash list / restore / purge(admin + dry_run) / empty(admin + dry_run)
    await mcp.call("kb_item", { action: "archive", projectId: pid, key: urgent.key }, writer.verified);
    await mcp.call("kb_item", { action: "archive", projectId: pid, key: ran.item.key }, writer.verified);

    const trashList = (await mcp.call("kb_trash", { action: "list", projectId: pid }, writer.verified)) as {
      items: Array<{ key: string }>;
    };
    expect(trashList.items).toHaveLength(2);

    await mcp.call("kb_trash", { action: "restore", projectId: pid, key: urgent.key }, writer.verified);

    // write 令牌禁止 purge / empty
    await expect(
      mcp.call("kb_trash", { action: "purge", projectId: pid, key: ran.item.key, dry_run: false }, writer.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
    await expect(
      mcp.call("kb_trash", { action: "empty", projectId: pid, dry_run: false }, writer.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });

    // admin 默认 dry_run 预览，不实际删除
    const purgePreview = (await mcp.call(
      "kb_trash",
      { action: "purge", projectId: pid, key: ran.item.key },
      admin.verified,
    )) as { dry_run: boolean; key: string };
    expect(purgePreview).toMatchObject({ dry_run: true, key: ran.item.key });

    const emptyPreview = (await mcp.call("kb_trash", { action: "empty", projectId: pid }, admin.verified)) as {
      dry_run: boolean;
      count: number;
    };
    expect(emptyPreview).toMatchObject({ dry_run: true, count: 1 });

    // 显式 dry_run: false 执行彻底清理
    const purged = (await mcp.call(
      "kb_trash",
      { action: "purge", projectId: pid, key: ran.item.key, dry_run: false },
      admin.verified,
    )) as { dry_run: boolean; purged: boolean };
    expect(purged).toMatchObject({ dry_run: false, purged: true });
    const afterPurge = (await mcp.call("kb_trash", { action: "list", projectId: pid }, admin.verified)) as {
      items: unknown[];
    };
    expect(afterPurge.items).toHaveLength(0);
  });

  it("kb_activity changes + undo 支持 dry_run 预览、真实事务回滚与防重复回滚", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issue(env, "undo-agent", "write", "*");

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "回滚测试", slug: "undo-proj" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;

    const created = (await mcp.call(
      "kb_item",
      { action: "create", projectId: pid, title: "初始标题", priority: 3 },
      writer.verified,
    )) as { key: string; version: number };

    await mcp.call(
      "kb_item",
      { action: "update", projectId: pid, key: created.key, version: created.version, title: "误改后的标题", priority: 1 },
      writer.verified,
    );

    const changesRes = (await mcp.call(
      "kb_activity",
      { action: "changes", projectId: pid },
      writer.verified,
    )) as { changes: Array<{ id: string; verb: string; itemKey: string; rolledBackAt: string | null }> };
    expect(changesRes.changes.length).toBeGreaterThanOrEqual(2);
    const latestUpdate = changesRes.changes.find((c) => c.verb === "item.updated");
    expect(latestUpdate).toBeDefined();

    // 预览回滚（不改真实条目）
    const preview = (await mcp.call(
      "kb_activity",
      { action: "undo", projectId: pid, key: created.key, dry_run: true },
      writer.verified,
    )) as { dry_run: boolean; willRollbackTo: { title: string; priority: number } };
    expect(preview.dry_run).toBe(true);
    expect(preview.willRollbackTo).toMatchObject({ title: "初始标题", priority: 3 });

    // 执行真实回滚（按 key 自动选中最近未回滚快照）
    const rolled = (await mcp.call(
      "kb_activity",
      { action: "undo", projectId: pid, key: created.key },
      writer.verified,
    )) as { dry_run: boolean; item: { title: string; priority: number }; change: { id: string; rolledBackAt: string | null } };
    expect(rolled.dry_run).toBe(false);
    expect(rolled.item).toMatchObject({ title: "初始标题", priority: 3 });
    expect(rolled.change.rolledBackAt).not.toBeNull();

    // 对同一 changeId 重复回滚应明确报错
    await expect(
      mcp.call("kb_activity", { action: "undo", projectId: pid, id: rolled.change.id }, writer.verified),
    ).rejects.toMatchObject({ code: "AGENT_CHANGE_ALREADY_ROLLED_BACK" });
  });

  it("禁用可选模块时对应 MCP 工具自动隐藏并拒绝调用", async () => {
    const env = await createEnv({ disabledModules: ["mod.graph", "mod.recurring", "mod.trash"] });
    const mcp = env.container.mcpToolService!;
    const names = mcp.listTools().map((t) => t.name);
    expect(names).toHaveLength(MCP_TOOLS.length - 3);
    expect(names).not.toContain("kb_graph");
    expect(names).not.toContain("kb_recurring");
    expect(names).not.toContain("kb_trash");

    await expect(mcp.call("kb_graph", { action: "get" }, null)).rejects.toMatchObject({
      code: "MODULE_DISABLED",
    });
  });

  it("GET /api/v1/mcp/audit 支持多维筛选、KPI 汇总与参数脱敏校验", async () => {
    const env = await createEnv({ withApp: true });
    const app = env.app!;
    const mcp = env.container.mcpToolService!;
    const token = await issue(env, "audit-bot", "write", "*");

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "审计验证项目", slug: "audit-proj" }, token.verified)) as {
        project: { id: string };
      }
    ).project.id;

    await mcp.call(
      "kb_item",
      { action: "create", projectId: pid, title: "正常写入", body: "绝密正文不得入审计" },
      token.verified,
    );
    await expect(
      mcp.call("kb_item", { action: "get", projectId: pid, key: "NO-999" }, token.verified),
    ).rejects.toThrow();

    const res = await app.inject({ method: "GET", url: "/api/v1/mcp/audit" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      total: number;
      entries: Array<{ tokenName: string | null; projectName: string | null; tool: string; ok: boolean; params: string | null }>;
      summary: { totalCount: number; successCount: number; errorCount: number; successRate: number; topTools: unknown[] };
    };
    expect(body.total).toBe(3);
    expect(body.summary.totalCount).toBe(3);
    expect(body.summary.successCount).toBe(2);
    expect(body.summary.errorCount).toBe(1);
    expect(body.summary.topTools.length).toBeGreaterThan(0);
    expect(body.entries.every((e) => e.tokenName === "audit-bot")).toBe(true);
    expect(body.entries.some((e) => e.projectName === "审计验证项目")).toBe(true);
    expect(body.entries.map((e) => e.params ?? "").join(" ")).not.toContain("绝密正文不得入审计");

    // 仅筛选失败调用
    const errRes = await app.inject({ method: "GET", url: "/api/v1/mcp/audit?status=error&tool=kb_item" });
    expect(errRes.statusCode).toBe(200);
    const errBody = errRes.json() as { total: number; entries: Array<{ ok: boolean; errorCode: string | null }> };
    expect(errBody.total).toBe(1);
    expect(errBody.entries[0]?.ok).toBe(false);
    expect(errBody.entries[0]?.errorCode).toBe("ITEM_NOT_FOUND");
  });
});
