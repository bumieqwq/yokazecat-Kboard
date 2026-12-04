import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createServicesContainer } from "./composition/container.js";
import type { Clock } from "./infra/clock.js";
import { openDatabase } from "./infra/database.js";

class MutableClock implements Clock {
  public constructor(private current: Date) {}
  public now(): Date {
    return new Date(this.current.getTime());
  }
  public set(next: Date): void {
    this.current = next;
  }
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function setup(options: { now?: string; disabledModules?: string[] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "kboard-v24-"));
  const registry = openDatabase(join(dir, "registry.db"));
  const clock = new MutableClock(new Date(options.now ?? "2026-12-04T08:00:00.000Z"));
  const app = createApp({
    registry,
    workspaceRoot: dir,
    clock,
    logger: false,
    ...(options.disabledModules ? { disabledModules: options.disabledModules } : {}),
  });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });

  const projectRes = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name: "V24验收项目", slug: "v24-demo", keyPrefix: "VR", color: "#39C5BB" },
  });
  expect(projectRes.statusCode).toBe(201);
  const projectId = (projectRes.json() as { project: { id: string } }).project.id;
  return { app, clock, dir, registry, projectId };
}

describe("周期性任务插件 mod.recurring", () => {
  it("支持 CRUD、立即触发（含日期占位符与清单重置）及按时调度不重复", async () => {
    const { app, dir, registry, clock, projectId } = await setup();

    // 创建一个已到期的每日规则
    const createRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/recurring`,
      payload: {
        name: "每日巡检",
        frequency: "daily",
        intervalValue: 1,
        nextRunAt: "2026-12-04T07:00:00.000Z",
        titleTemplate: "每日巡检 {{date}} ({{week}})",
        kind: "chore",
        statusId: "unstarted",
        priority: 2,
        body: "检查核心指标",
        checklist: ["核对错误日志", "确认备份完成"],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdRule = (createRes.json() as { rule: { id: string; nextRunAt: string } }).rule;
    expect(createdRule.nextRunAt).toBe("2026-12-04T07:00:00.000Z");

    // 列表查询
    const listRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/recurring`,
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { rules: unknown[] }).rules).toHaveLength(1);

    // 通过容器触发到期扫描：只应生成 1 条并推进 nextRunAt
    const container = createServicesContainer({
      registry,
      workspaceRoot: dir,
      clock,
    });
    const firstBatch = container.recurringService!.runDueForProject(projectId);
    expect(firstBatch).toHaveLength(1);
    expect(firstBatch[0]!.title).toBe("每日巡检 2026-12-04 (2026-W49)");
    expect(firstBatch[0]!.priority).toBe(2);

    // 再次扫描不应重复生成
    const secondBatch = container.recurringService!.runDueForProject(projectId);
    expect(secondBatch).toHaveLength(0);
    container.dispose();

    // 验证检查清单全部重置为未完成
    const checklistRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/items/${firstBatch[0]!.key}/checklist`,
    });
    expect(checklistRes.statusCode).toBe(200);
    const checklist = (checklistRes.json() as { checklist: Array<{ content: string; done: boolean }> }).checklist;
    expect(checklist.map((c) => [c.content, c.done])).toEqual([
      ["核对错误日志", false],
      ["确认备份完成", false],
    ]);

    // 手动立即触发一次
    const runRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/recurring/${createdRule.id}/run`,
    });
    expect(runRes.statusCode).toBe(200);
    expect((runRes.json() as { item: { key: string } }).item.key).not.toBe(firstBatch[0]!.key);

    // 修改并删除规则
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/recurring/${createdRule.id}`,
      payload: { enabled: false, name: "每日巡检（暂停）" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { rule: { enabled: boolean; name: string } }).rule.enabled).toBe(false);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${projectId}/recurring/${createdRule.id}`,
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("after_complete 频率在源条目移至已完成时自动生成下一期并绑定新源条目", async () => {
    const { app, projectId } = await setup();

    const itemRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: "周度复盘", kind: "task" },
    });
    const sourceKey = (itemRes.json() as { item: { key: string } }).item.key;

    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${sourceKey}/checklist`,
      payload: { content: "汇总完成项" },
    });

    const ruleRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/recurring`,
      payload: {
        name: "完成后续周度复盘",
        frequency: "after_complete",
        sourceItemKey: sourceKey,
        titleTemplate: "周度复盘 {{date}}",
        kind: "task",
        statusId: "backlog",
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // 移动源条目到 completed 触发 after_complete
    const moveRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${sourceKey}/move`,
      payload: { statusId: "completed" },
    });
    expect(moveRes.statusCode).toBe(200);

    const itemsRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/items`,
    });
    const items = (itemsRes.json() as { items: Array<{ key: string; title: string; statusId: string }> }).items;
    expect(items).toHaveLength(2);
    const spawned = items.find((i) => i.key !== sourceKey)!;
    expect(spawned.title).toBe("周度复盘 2026-12-04");
    expect(spawned.statusId).toBe("backlog");

    // 规则的 sourceItemKey 已推进到新生成的条目
    const rulesRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/recurring`,
    });
    expect((rulesRes.json() as { rules: Array<{ sourceItemKey: string }> }).rules[0]!.sourceItemKey).toBe(
      spawned.key,
    );
  });

  it("禁用 mod.recurring 后周期路由返回 404 且核心条目不受影响", async () => {
    const { app, projectId } = await setup({ disabledModules: ["mod.recurring"] });

    const recRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/recurring`,
    });
    expect(recRes.statusCode).toBe(404);

    const itemRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: "核心可用", kind: "task" },
    });
    expect(itemRes.statusCode).toBe(201);
  });
});

describe("自动化规则定时触发与动作增强", () => {
  it("支持 schedule.due_soon / schedule.stale 与 move_status / set_sprint_active / apply_template_checklist 且 24h 内不重复执行", async () => {
    const { app, clock, projectId } = await setup({ now: "2026-12-04T08:00:00.000Z" });

    // 创建并启动一个活跃迭代
    const sprintRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/sprints`,
      payload: { name: "Sprint 1", startDate: "2026-12-01", endDate: "2026-12-14", goal: "交付" },
    });
    const sprintId = (sprintRes.json() as { sprint: { id: string } }).sprint.id;
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/sprints/${sprintId}/start`,
    });

    // 创建临期条目（明天截止）
    const dueItemRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: "临期交付任务", kind: "task" },
    });
    const dueItem = (dueItemRes.json() as { item: { key: string; version: number } }).item;
    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/items/${dueItem.key}`,
      payload: { version: dueItem.version, dueDate: "2026-12-05" },
    });

    // 创建停滞条目（把时间拨早 10 天后创建，再拨回）
    clock.set(new Date("2026-11-20T08:00:00.000Z"));
    const staleItemRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: "长期停滞任务", kind: "task" },
    });
    const staleKey = (staleItemRes.json() as { item: { key: string } }).item.key;
    clock.set(new Date("2026-12-04T08:00:00.000Z"));

    // 创建临期自动化规则：移动至进行中 + 归入活跃迭代
    const dueRuleRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/automation`,
      payload: {
        name: "临期自动进入进行中",
        trigger: "schedule.due_soon",
        condition: { all: [], withinHours: 48 },
        actions: [
          { type: "move_status", statusId: "started" },
          { type: "set_sprint_active" },
        ],
      },
    });
    expect(dueRuleRes.statusCode).toBe(201);

    // 创建停滞自动化规则：打标签 + 附加检查清单
    const staleRuleRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/automation`,
      payload: {
        name: "停滞超过 7 天提醒",
        trigger: "schedule.stale",
        condition: { all: [], staleDays: 7 },
        actions: [
          { type: "add_label", label: "停滞待跟进" },
          { type: "apply_template_checklist", items: ["确认阻塞原因", "重新评估排期"] },
        ],
      },
    });
    expect(staleRuleRes.statusCode).toBe(201);

    // 首次执行定时规则
    const run1 = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/automation/run-scheduled`,
    });
    expect(run1.statusCode).toBe(200);
    expect(run1.json()).toEqual({ matched: 2, actionsRun: 4 });

    // 验证临期条目已移动到 started 并进入活跃迭代
    const dueDetail = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${dueItem.key}` })
    ).json() as { item: { statusId: string; sprintId: string | null } };
    expect(dueDetail.item.statusId).toBe("started");
    expect(dueDetail.item.sprintId).toBe(sprintId);

    // 验证停滞条目已加标签和检查清单
    const staleDetail = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${staleKey}` })
    ).json() as { item: { labels: Array<{ name: string }> } };
    expect(staleDetail.item.labels.map((l) => l.name)).toContain("停滞待跟进");
    const staleChecklist = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${staleKey}/checklist` })
    ).json() as { checklist: Array<{ content: string }> };
    expect(staleChecklist.checklist.map((c) => c.content)).toEqual(["确认阻塞原因", "重新评估排期"]);

    // 24 小时内重复执行应幂等跳过
    const run2 = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/automation/run-scheduled`,
    });
    expect(run2.statusCode).toBe(200);
    expect(run2.json()).toEqual({ matched: 0, actionsRun: 0 });
  });
});

describe("Agent 协同可视化与变更回滚", () => {
  it("Agent 通过 MCP 修改条目后看板显示标记、审阅列表展示 diff，并可一键回滚且防止重复回滚", async () => {
    const { app, dir, registry, clock, projectId } = await setup();

    // 用户创建初始条目
    const createdRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: "用户原始标题", kind: "feature", body: "初始说明" },
    });
    const item = (createdRes.json() as { item: { key: string; version: number } }).item;

    // 模拟 MCP Agent 写入（使用带 agent actor 的容器调用）
    const container = createServicesContainer({
      registry,
      workspaceRoot: dir,
      clock,
    });
    const tokenCreated = await container.tokenService!.create({
      name: "claude-agent",
      scope: "write",
      projects: "*",
    });
    const verified = await container.tokenService!.verify(tokenCreated.token);

    await container.mcpToolService!.call(
      "kb_item",
      {
        action: "update",
        projectId,
        key: item.key,
        version: item.version,
        title: "Agent 优化后的标题",
        body: "Agent 补充的技术方案",
      },
      verified,
    );
    await container.mcpToolService!.call(
      "kb_item",
      {
        action: "move",
        projectId,
        key: item.key,
        statusId: "started",
      },
      verified,
    );
    container.dispose();

    // 看板快照应带 modifiedByAgent 标记
    const boardRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/board`,
    });
    const columns = (
      boardRes.json() as {
        columns: Array<{
          id: string;
          items: Array<{ key: string; modifiedByAgent?: boolean; lastAgentActor?: string | null }>;
        }>;
      }
    ).columns;
    const startedItem = columns.find((c) => c.id === "started")?.items.find((i) => i.key === item.key);
    expect(startedItem?.modifiedByAgent).toBe(true);
    expect(startedItem?.lastAgentActor).toBe("claude-agent");

    // GET /api/v1/mcp/changes 应返回 2 条快照（按时间倒序：move 在前，update 在后）
    const changesRes = await app.inject({
      method: "GET",
      url: `/api/v1/mcp/changes?projectId=${projectId}`,
    });
    expect(changesRes.statusCode).toBe(200);
    const changes = (
      changesRes.json() as {
        changes: Array<{
          id: string;
          verb: string;
          actorId: string;
          before: { title?: string; statusId?: string } | null;
          after: { title?: string; statusId?: string } | null;
          rolledBackAt: string | null;
        }>;
      }
    ).changes;
    expect(changes).toHaveLength(2);
    const moveChange = changes[0]!;
    const updateChange = changes[1]!;
    expect(moveChange.verb).toBe("item.moved");
    expect(moveChange.before?.statusId).toBe("backlog");
    expect(moveChange.after?.statusId).toBe("started");
    expect(updateChange.verb).toBe("item.updated");
    expect(updateChange.before?.title).toBe("用户原始标题");
    expect(updateChange.after?.title).toBe("Agent 优化后的标题");

    // 回滚 move 变更：状态回到 backlog
    const rb1 = await app.inject({
      method: "POST",
      url: `/api/v1/mcp/changes/${moveChange.id}/rollback`,
      payload: { projectId },
    });
    expect(rb1.statusCode).toBe(200);
    expect((rb1.json() as { item: { statusId: string } }).item.statusId).toBe("backlog");

    // 回滚 update 变更：标题回到用户原始标题
    const rb2 = await app.inject({
      method: "POST",
      url: `/api/v1/mcp/changes/${updateChange.id}/rollback`,
      payload: { projectId },
    });
    expect(rb2.statusCode).toBe(200);
    expect((rb2.json() as { item: { title: string } }).item.title).toBe("用户原始标题");

    // 重复回滚应返回 409 AGENT_CHANGE_ALREADY_ROLLED_BACK
    const rbDup = await app.inject({
      method: "POST",
      url: `/api/v1/mcp/changes/${updateChange.id}/rollback`,
      payload: { projectId },
    });
    expect(rbDup.statusCode).toBe(409);
    expect((rbDup.json() as { code: string }).code).toBe("AGENT_CHANGE_ALREADY_ROLLED_BACK");

    // 所有 Agent 变更均回滚后，条目 modifiedByAgent 应恢复为 false
    const detailAfter = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` })
    ).json() as { item: { modifiedByAgent?: boolean; title: string; statusId: string } };
    expect(detailAfter.item.title).toBe("用户原始标题");
    expect(detailAfter.item.statusId).toBe("backlog");
    expect(detailAfter.item.modifiedByAgent).toBe(false);
  });
});
