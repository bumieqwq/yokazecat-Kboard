import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createServicesContainer } from "./composition/container.js";
import type { Clock } from "./infra/clock.js";
import { openDatabase } from "./infra/database.js";

class FixedClock implements Clock {
  public constructor(private current: Date) {}
  public now(): Date {
    return new Date(this.current.getTime());
  }
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function createHttpEnv(options: { disabledModules?: string[]; now?: Date } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "kboard-v212-http-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const clock = new FixedClock(options.now ?? new Date("2026-12-07T10:00:00.000Z"));
  const app = createApp({
    registry,
    workspaceRoot: dir,
    clock,
    logger: false,
    serveWeb: false,
    ...(options.disabledModules ? { disabledModules: options.disabledModules } : {}),
  });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, registry, app, clock };
}

describe("v2.12.0 Phase D: 跨项目全局搜索（G1）与通知中心（G3 / mod.notifications）", () => {
  it("GET /api/v1/search 跨项目扇出检索、单项目过滤与 10 项目性能达标", async () => {
    const { app } = await createHttpEnv();

    const pids: string[] = [];
    for (let i = 1; i <= 10; i += 1) {
      const prefix = `BIZ${String.fromCharCode(64 + i)}`;
      const pRes = await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: `业务线${i}`, slug: `biz-${i}`, keyPrefix: prefix },
      });
      expect(pRes.statusCode).toBe(201);
      const pid = (pRes.json() as { project: { id: string } }).project.id;
      pids.push(pid);
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: {
          title: i <= 2 ? `统一认证网关升级-${i}` : `常规迭代任务-${i}`,
          kind: "feature",
          priority: 2,
        },
      });
    }

    const started = performance.now();
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/search?q=${encodeURIComponent("统一认证网关")}`,
    });
    const elapsedMs = performance.now() - started;
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      scope: string;
      searchedProjects: number;
      items: Array<{ projectId: string; projectName: string; projectColor: string; title: string }>;
    };
    expect(body.scope).toBe("workspace");
    expect(body.searchedProjects).toBe(10);
    expect(body.items).toHaveLength(2);
    expect(body.items.every((item) => item.projectName.startsWith("业务线") && item.projectColor.startsWith("#"))).toBe(true);
    expect(elapsedMs).toBeLessThan(800);

    // 单项目过滤
    const singleRes = await app.inject({
      method: "GET",
      url: `/api/v1/search?q=${encodeURIComponent("统一认证网关")}&projectId=${pids[0]}`,
    });
    expect(singleRes.statusCode).toBe(200);
    expect((singleRes.json() as { items: unknown[] }).items).toHaveLength(1);
  });

  it("到期/超期/SLA 扫描幂等去重、阻塞解除与 Agent 事件通知、已读/清理与插件隔离", async () => {
    const fixedNow = new Date("2026-12-07T10:00:00.000Z");
    const { app } = await createHttpEnv({ now: fixedNow });

    const pid = (
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "支付核心", slug: "pay-core", keyPrefix: "PAY" },
        })
      ).json() as { project: { id: string } }
    ).project.id;

    // 1. 创建超期条目 + 今日到期条目 + 阻塞关系 PAY-1 -> PAY-2
    const overdueItem = (
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "历史对账修复", kind: "task", priority: 1 },
        })
      ).json() as { item: { key: string; version: number } }
    ).item;
    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/items/${overdueItem.key}`,
      payload: { version: overdueItem.version, dueDate: "2026-12-05" },
    });

    const todayItem = (
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "当日发版验收", kind: "feature", priority: 2 },
        })
      ).json() as { item: { key: string; version: number } }
    ).item;
    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${pid}/items/${todayItem.key}`,
      payload: { version: todayItem.version, dueDate: "2026-12-07" },
    });

    // 建立阻塞：overdueItem blocks todayItem
    const relRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/items/${overdueItem.key}/relations`,
      payload: { targetKey: todayItem.key, kind: "blocks" },
    });
    expect(relRes.statusCode).toBe(201);

    // 2. 扫描到期与超期：首次应生成 2 条，二次扫描应幂等去重为 0 条
    const scan1 = (
      await app.inject({ method: "POST", url: "/api/v1/notifications/scan" })
    ).json() as { created: number; scannedProjects: number };
    expect(scan1).toEqual({ created: 2, scannedProjects: 1 });

    const scan2 = (
      await app.inject({ method: "POST", url: "/api/v1/notifications/scan" })
    ).json() as { created: number; scannedProjects: number };
    expect(scan2.created).toBe(0);

    // 3. 将阻塞方移入已完成 -> 应自动触发「阻塞已解除」通知
    const moveRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pid}/items/${overdueItem.key}/move`,
      payload: { statusId: "completed" },
    });
    expect(moveRes.statusCode).toBe(200);

    const listRes = (
      await app.inject({ method: "GET", url: "/api/v1/notifications" })
    ).json() as {
      notifications: Array<{ id: string; category: string; itemKey: string | null; readAt: string | null }>;
      unreadCount: number;
      total: number;
    };
    expect(listRes.unreadCount).toBe(3);
    expect(listRes.notifications.some((n) => n.category === "overdue" && n.itemKey === overdueItem.key)).toBe(true);
    expect(listRes.notifications.some((n) => n.category === "due_soon" && n.itemKey === todayItem.key)).toBe(true);
    expect(listRes.notifications.some((n) => n.category === "blocker" && n.itemKey === todayItem.key)).toBe(true);

    // 4. 单条已读、全部已读、清空已读
    const firstId = listRes.notifications[0]!.id;
    const readOne = await app.inject({ method: "POST", url: `/api/v1/notifications/${firstId}/read` });
    expect(readOne.statusCode).toBe(200);

    const readAll = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/read-all",
      payload: {},
    });
    expect((readAll.json() as { updated: number }).updated).toBe(2);

    const cleared = await app.inject({ method: "POST", url: "/api/v1/notifications/clear-read" });
    expect((cleared.json() as { deleted: number }).deleted).toBe(3);

    // 5. MCP Agent 写操作自动触发 agent 类别通知
    const svcDir = await mkdtemp(join(tmpdir(), "kboard-v212-mcp-"));
    await mkdir(join(svcDir, "projects"), { recursive: true });
    const svcReg = openDatabase(join(svcDir, "registry.db"));
    const container = createServicesContainer({ registry: svcReg, workspaceRoot: svcDir });
    cleanups.push(async () => {
      container.dispose();
      svcReg.close();
      await rm(svcDir, { recursive: true, force: true });
    });
    const tok = await container.tokenService!.create({ name: "agent-alpha", scope: "write", projects: "*" });
    const verified = await container.tokenService!.verify(tok.token);
    const mcpPid = (
      (await container.mcpToolService!.call(
        "kb_project",
        { action: "create", name: "Agent 协同项目", slug: "agent-proj" },
        verified,
      )) as { project: { id: string } }
    ).project.id;
    await container.mcpToolService!.call(
      "kb_item",
      { action: "create", projectId: mcpPid, title: "由 Agent 自动规划的任务", kind: "task" },
      verified,
    );
    const agentNotifs = container.notificationService!.list({ category: "agent" });
    expect(agentNotifs.notifications).toHaveLength(1);
    expect(agentNotifs.notifications[0]!.title).toContain("Agent 创建了条目");

    // 6. 插件禁用隔离：mod.notifications 关闭后 HTTP 返回 404
    const disabled = await createHttpEnv({ disabledModules: ["mod.notifications"] });
    const disabledRes = await disabled.app.inject({ method: "GET", url: "/api/v1/notifications" });
    expect(disabledRes.statusCode).toBe(404);
  });
});
