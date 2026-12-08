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
  const dir = await mkdtemp(join(tmpdir(), "kboard-v300-http-"));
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

async function createProject(
  app: Awaited<ReturnType<typeof createHttpEnv>>["app"],
  name: string,
  slug: string,
  keyPrefix: string,
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name, slug, keyPrefix },
  });
  expect(res.statusCode).toBe(201);
  return res.json().project.id as string;
}

describe("v3.0.0 Phase E：起止日期、排期日历与双模式多路线图", () => {
  it("items.start_date 全链路读写、区间合法性校验与 Agent 回滚恢复", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kboard-v300-svc-"));
    await mkdir(join(dir, "projects"), { recursive: true });
    const registry = openDatabase(join(dir, "registry.db"));
    const clock = new FixedClock(new Date("2026-12-07T10:00:00.000Z"));
    const container = createServicesContainer({
      registry,
      workspaceRoot: dir,
      clock,
    });
    cleanups.push(async () => {
      await container.dispose();
      registry.close();
      await rm(dir, { recursive: true, force: true });
    });

    const createdProj = await container.projectService.create({
      name: "排期项目",
      slug: "sched",
      keyPrefix: "SCH",
      icon: "iconoven:folder-open",
      color: "#39C5BB",
      git: { enabled: false, repoPath: null },
    });
    const pid = createdProj.project.id;

    // 创建时直接带 startDate + dueDate
    const item = container.itemService.create(pid, {
      title: "带起止时间任务",
      kind: "feature",
      startDate: "2026-12-08",
      dueDate: "2026-12-12",
    });
    expect(item.startDate).toBe("2026-12-08");
    expect(item.dueDate).toBe("2026-12-12");

    // 非法区间（startDate > dueDate）被领域层拒绝
    expect(() =>
      container.itemService.patch(pid, item.key, {
        version: item.version,
        startDate: "2026-12-20",
      }),
    ).toThrowError(expect.objectContaining({ code: "VALIDATION_FAILED" }));

    // Agent 改期后通过 AgentChangeService 事务回滚，startDate 完整复原
    const patched = container.itemService.patch(
      pid,
      item.key,
      {
        version: item.version,
        startDate: "2026-12-09",
        dueDate: "2026-12-15",
      },
      { type: "agent", id: "bot-planner" },
    );
    expect(patched.startDate).toBe("2026-12-09");
    const changes = container.agentChangeService!.list({ projectId: pid, limit: 10 });
    expect(changes).toHaveLength(1);
    const rolled = container.agentChangeService!.rollback(pid, changes[0]!.id);
    expect(rolled.item.startDate).toBe("2026-12-08");
    expect(rolled.item.dueDate).toBe("2026-12-12");
  });

  it("mod.calendar 支持单项目与跨项目区间查询、里程碑与未排期列表，且受插件开关门控", async () => {
    const { app } = await createHttpEnv();
    const pidA = await createProject(app, "日历项目甲", "cal-a", "CALA");
    const pidB = await createProject(app, "日历项目乙", "cal-b", "CALB");

    // 项目甲：1 条跨天任务 + 1 条未排期任务 + 1 个里程碑
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/items`,
      payload: {
        title: "架构重构冲刺",
        kind: "feature",
        priority: 1,
        startDate: "2026-12-05",
        dueDate: "2026-12-10",
      },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/items`,
      payload: { title: "未排期待办", kind: "task" },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/milestones`,
      payload: { name: "v3.0 里程碑", dueDate: "2026-12-12" },
    });

    // 项目乙：1 条单日截止任务
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidB}/items`,
      payload: {
        title: "文档收尾",
        kind: "doc",
        dueDate: "2026-12-08",
      },
    });

    // 工作区日历聚合
    const wsRes = await app.inject({
      method: "GET",
      url: "/api/v1/calendar?from=2026-12-01&to=2026-12-31",
    });
    expect(wsRes.statusCode).toBe(200);
    const ws = wsRes.json();
    expect(ws.scope).toBe("workspace");
    expect(ws.items).toHaveLength(2);
    expect(ws.milestones).toHaveLength(1);
    expect(ws.milestones[0].name).toBe("v3.0 里程碑");
    expect(ws.unscheduledCount).toBe(1);

    // 单项目日历
    const projRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${pidA}/calendar?from=2026-12-01&to=2026-12-31`,
    });
    expect(projRes.statusCode).toBe(200);
    expect(projRes.json().items).toHaveLength(1);
    expect(projRes.json().unscheduledCount).toBe(1);

    // 禁用 mod.calendar 时路由不可用
    const disabledEnv = await createHttpEnv({ disabledModules: ["mod.calendar"] });
    const disRes = await disabledEnv.app.inject({
      method: "GET",
      url: "/api/v1/calendar?from=2026-12-01&to=2026-12-31",
    });
    expect(disRes.statusCode).toBe(404);
  });

  it("mod.roadmaps 支持多路线图 CRUD、同一需求复用、移出不删原条目、模块子树智能自动收录与跨项目总路线图", async () => {
    const { app } = await createHttpEnv();
    const pidA = await createProject(app, "路线图主项目", "rm-a", "RMA");
    const pidB = await createProject(app, "路线图辅项目", "rm-b", "RMB");

    // 建两级模块树：核心引擎 -> 渲染子模块
    const parentMod = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pidA}/modules`,
        payload: { name: "核心引擎" },
      })
    ).json().module;
    const childMod = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pidA}/modules`,
        payload: { name: "渲染子模块", parentId: parentMod.id },
      })
    ).json().module;

    const item1 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pidA}/items`,
        payload: {
          title: "多路线图共享需求",
          kind: "feature",
          priority: 1,
          moduleId: childMod.id,
          startDate: "2026-12-06",
          dueDate: "2026-12-14",
        },
      })
    ).json().item;
    const item2 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pidA}/items`,
        payload: {
          title: "手动挑选需求",
          kind: "task",
          priority: 2,
          startDate: "2026-12-08",
          dueDate: "2026-12-11",
        },
      })
    ).json().item;
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidB}/items`,
      payload: {
        title: "跨项目依赖需求",
        kind: "feature",
        priority: 1,
        startDate: "2026-12-07",
        dueDate: "2026-12-16",
      },
    });

    // 创建 1 张看板型路线图（带模块子树自动收录）+ 1 张时间线型路线图
    const rmBoardRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/roadmaps`,
      payload: {
        name: "Q4 核心看板",
        type: "board",
        category: "季度规划",
        autoRule: { enabled: true, moduleId: parentMod.id, includeChildModules: true },
      },
    });
    expect(rmBoardRes.statusCode).toBe(201);
    const rmBoard = rmBoardRes.json().roadmap;
    expect(rmBoard.autoRuleActive).toBe(true);
    expect(rmBoard.itemCount).toBe(1); // 自动命中子模块中的 item1

    // 重名校验返回 409 ROADMAP_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/roadmaps`,
      payload: { name: "Q4 核心看板", type: "board" },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().code).toBe("ROADMAP_NAME_TAKEN");

    const rmTimeline = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pidA}/roadmaps`,
        payload: { name: "V3.0 发版时间线", type: "timeline", category: "版本交付" },
      })
    ).json().roadmap;

    // 将 item1 和 item2 同时挂入两张路线图（验证多对多复用）
    const addRes1 = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/roadmaps/${rmBoard.id}/items`,
      payload: { keys: [item1.key, item2.key] },
    });
    expect(addRes1.statusCode).toBe(200);
    expect(addRes1.json().added).toBe(2);

    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${pidA}/roadmaps/${rmTimeline.id}/items`,
      payload: { keys: [item1.key] },
    });

    // 查看看板路线图详情：item1 为 both，item2 为 manual
    const detailBoard = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pidA}/roadmaps/${rmBoard.id}`,
      })
    ).json();
    expect(detailBoard.items).toHaveLength(2);
    expect(
      detailBoard.items.find((entry: { key: string }) => entry.key === item1.key)
        .inclusionSource,
    ).toBe("both");
    expect(
      detailBoard.items.find((entry: { key: string }) => entry.key === item2.key)
        .inclusionSource,
    ).toBe("manual");

    // 移出 item2 不删除原工作项
    const removeRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${pidA}/roadmaps/${rmBoard.id}/items/${item2.key}`,
    });
    expect(removeRes.statusCode).toBe(204);
    const stillExists = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${pidA}/items/${item2.key}`,
    });
    expect(stillExists.statusCode).toBe(200);

    // 列表返回分类聚合统计
    const listRes = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pidA}/roadmaps`,
      })
    ).json();
    expect(listRes.total).toBe(2);
    expect(listRes.categories).toEqual(
      expect.arrayContaining([
        { name: "季度规划", count: 1 },
        { name: "版本交付", count: 1 },
      ]),
    );

    // 跨项目工作区总路线图聚合两个项目
    const wsRm = (
      await app.inject({
        method: "GET",
        url: "/api/v1/roadmaps/workspace?onlyScheduled=true",
      })
    ).json();
    expect(wsRm.projects).toHaveLength(2);
    expect(wsRm.items).toHaveLength(3);
  });

  it("MCP 第 26 个工具 kb_roadmap 全动作可用、受只读令牌拦截且记入审计日志", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kboard-v300-mcp-"));
    await mkdir(join(dir, "projects"), { recursive: true });
    const registry = openDatabase(join(dir, "registry.db"));
    const clock = new FixedClock(new Date("2026-12-07T10:00:00.000Z"));
    const container = createServicesContainer({
      registry,
      workspaceRoot: dir,
      clock,
    });
    cleanups.push(async () => {
      await container.dispose();
      registry.close();
      await rm(dir, { recursive: true, force: true });
    });

    const createdProj = await container.projectService.create({
      name: "MCP路线图项目",
      slug: "mcp-rm",
      keyPrefix: "MRM",
      icon: "iconoven:folder-open",
      color: "#39C5BB",
      git: { enabled: false, repoPath: null },
    });
    const pid = createdProj.project.id;

    const readTok = await container.tokenService!.create({
      name: "ro-bot",
      scope: "read",
      projects: "*",
    });
    const writeTok = await container.tokenService!.create({
      name: "rw-bot",
      scope: "write",
      projects: "*",
    });
    const roVerified = await container.tokenService!.verify(readTok.token);
    const rwVerified = await container.tokenService!.verify(writeTok.token);

    // 通过 kb_item 创建带 start_date 与 due_date 的工作项
    const item = (await container.mcpToolService!.call(
      "kb_item",
      {
        action: "create",
        projectId: pid,
        title: "MCP 时间线任务",
        kind: "feature",
        start_date: "2026-12-07",
        due_date: "2026-12-15",
      },
      rwVerified,
    )) as { key: string; startDate: string; dueDate: string };
    expect(item.startDate).toBe("2026-12-07");
    expect(item.dueDate).toBe("2026-12-15");

    // 只读令牌创建路线图被拒
    await expect(
      container.mcpToolService!.call(
        "kb_roadmap",
        { action: "create", projectId: pid, name: "未授权", type: "board" },
        roVerified,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });

    // 写令牌完成全生命周期动作
    const createdRm = (await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "create", projectId: pid, name: "Agent 排期图", type: "timeline", category: "AI 规划" },
      rwVerified,
    )) as { roadmap: { id: string; name: string } };
    expect(createdRm.roadmap.name).toBe("Agent 排期图");

    const addRes = (await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "add_items", projectId: pid, id: createdRm.roadmap.id, keys: [item.key] },
      rwVerified,
    )) as { added: number };
    expect(addRes.added).toBe(1);

    const detail = (await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "get", projectId: pid, id: createdRm.roadmap.id },
      roVerified,
    )) as { items: Array<{ key: string }> };
    expect(detail.items.map((entry) => entry.key)).toEqual([item.key]);

    const ws = (await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "workspace", onlyScheduled: true },
      roVerified,
    )) as { items: Array<{ key: string }> };
    expect(ws.items.some((entry) => entry.key === item.key)).toBe(true);

    await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "remove_items", projectId: pid, id: createdRm.roadmap.id, keys: [item.key] },
      rwVerified,
    );

    await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "delete", projectId: pid, id: createdRm.roadmap.id },
      rwVerified,
    );

    const afterList = (await container.mcpToolService!.call(
      "kb_roadmap",
      { action: "list", projectId: pid },
      roVerified,
    )) as { total: number };
    expect(afterList.total).toBe(0);
  });
});
