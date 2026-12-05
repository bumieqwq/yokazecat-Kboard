import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createServicesContainer, type ServicesContainer } from "../composition/container.js";
import type { Clock } from "../infra/clock.js";
import { openDatabase } from "../infra/database.js";
import { MCP_AVAILABLE_ACTIONS, MCP_TOOLS } from "./tools.js";

const runExec = promisify(execFile);

class FixedClock implements Clock {
  public constructor(private current: Date) {}
  public now(): Date {
    return new Date(this.current.getTime());
  }
  public advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

interface Env {
  dir: string;
  registry: ReturnType<typeof openDatabase>;
  container: ServicesContainer;
  clock: FixedClock;
  extraDirs: string[];
}

const envs: Env[] = [];

afterEach(async () => {
  while (envs.length > 0) {
    const env = envs.pop();
    if (!env) continue;
    env.container.dispose();
    env.registry.close();
    await rm(env.dir, { recursive: true, force: true });
    for (const extra of env.extraDirs) {
      await rm(extra, { recursive: true, force: true });
    }
  }
});

async function createEnv(disabledModules?: string[]): Promise<Env> {
  const dir = await mkdtemp(join(tmpdir(), "kboard-mcp-full-"));
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const clock = new FixedClock(new Date("2026-12-05T08:00:00.000Z"));
  const container = createServicesContainer({
    registry,
    workspaceRoot: dir,
    clock,
    ...(disabledModules ? { disabledModules } : {}),
  });
  const env: Env = { dir, registry, container, clock, extraDirs: [] };
  envs.push(env);
  return env;
}

async function issueVerified(
  env: Env,
  name: string,
  scope: "read" | "write" | "admin",
  projects: "*" | string[] = "*",
) {
  const created = await env.container.tokenService!.create({ name, scope, projects });
  const verified = await env.container.tokenService!.verify(created.token);
  return { plain: created.token, tokenId: created.tokenId, verified };
}

describe("MCP 全套 20 工具全动作真实集成测试", () => {
  it("覆盖 kb_context / kb_schema / kb_project 全部 6 个动作及权限约束", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;

    expect(MCP_TOOLS).toHaveLength(20);
    expect(mcp.listTools()).toHaveLength(20);

    const admin = await issueVerified(env, "admin-all", "admin", "*");
    const writeAll = await issueVerified(env, "write-all", "write", "*");

    // kb_schema 自省
    const schema = (await mcp.call("kb_schema", {}, null)) as {
      fields: string[];
      enums: { kind: string[]; priority: number[]; severity: number[] };
    };
    expect(schema.fields).toEqual(
      expect.arrayContaining(["title", "body", "kind", "statusId", "priority", "severity", "sprintId", "releaseId"]),
    );
    expect(schema.enums.kind).toContain("bug");
    expect(schema.enums.priority).toEqual([0, 1, 2, 3, 4]);
    expect(schema.enums.severity).toEqual([1, 2, 3, 4]);

    // kb_project create（需 workspace 范围令牌）
    const createdProj = (await mcp.call(
      "kb_project",
      { action: "create", name: "核心看板", slug: "core-board", color: "#39C5BB" },
      writeAll.verified,
    )) as { project: { id: string; name: string } };
    const pid = createdProj.project.id;
    expect(createdProj.project.name).toBe("核心看板");

    // 单项目令牌禁止创建新项目
    const singleWrite = await issueVerified(env, "write-single", "write", [pid]);
    await expect(
      mcp.call("kb_project", { action: "create", name: "非法项目", slug: "bad-proj" }, singleWrite.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT" });

    // kb_project list / get / update
    const list = (await mcp.call("kb_project", { action: "list" }, singleWrite.verified)) as Array<{ id: string }>;
    expect(list.map((p) => p.id)).toEqual([pid]);

    const got = (await mcp.call("kb_project", { action: "get", projectId: pid }, singleWrite.verified)) as {
      project: { id: string };
      manifest: { slug: string };
    };
    expect(got.manifest.slug).toBe("core-board");

    const updated = (await mcp.call(
      "kb_project",
      { action: "update", projectId: pid, name: "核心看板 v2", color: "#7C6EF6" },
      singleWrite.verified,
    )) as { project: { name: string }; manifest: { color: string } };
    expect(updated.project.name).toBe("核心看板 v2");
    expect(updated.manifest.color).toBe("#7C6EF6");

    // kb_context 反映当前活跃迭代
    const sprint = (await mcp.call(
      "kb_sprint",
      { action: "create", projectId: pid, name: "Sprint 1", goal: "发布前验收" },
      singleWrite.verified,
    )) as { id: string };
    await mcp.call("kb_sprint", { action: "start", projectId: pid, id: sprint.id }, singleWrite.verified);

    const ctx = (await mcp.call("kb_context", { projectId: pid }, singleWrite.verified)) as {
      projects: Array<{ project: { name: string }; statuses: string[]; currentIteration: { id: string } | null }>;
    };
    expect(ctx.projects).toHaveLength(1);
    expect(ctx.projects[0]?.project.name).toBe("核心看板 v2");
    expect(ctx.projects[0]?.statuses).toContain("started");
    expect(ctx.projects[0]?.currentIteration?.id).toBe(sprint.id);

    // kb_project rescan 仅允许 admin 令牌
    await expect(
      mcp.call("kb_project", { action: "rescan" }, writeAll.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
    const rescan = (await mcp.call("kb_project", { action: "rescan" }, admin.verified)) as {
      added: number;
      missing: number;
      restored: number;
    };
    expect(rescan).toMatchObject({ added: 0, missing: 0, restored: 0 });

    // kb_project archive
    const archived = (await mcp.call("kb_project", { action: "archive", projectId: pid }, admin.verified)) as {
      archived: boolean;
    };
    expect(archived).toEqual({ archived: true });
  });

  it("覆盖 kb_item / kb_search / kb_comment / kb_checklist / kb_taxonomy / kb_view / kb_activity / kb_bulk 全动作", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issueVerified(env, "dev-agent", "write", "*");

    const createdProj = (await mcp.call(
      "kb_project",
      { action: "create", name: "全动作项目", slug: "full-ops" },
      writer.verified,
    )) as { project: { id: string } };
    const pid = createdProj.project.id;

    // 1. kb_taxonomy label.* & field.* 全 8 动作
    const lbl1 = (await mcp.call(
      "kb_taxonomy",
      { action: "label.create", projectId: pid, name: "后端", color: "#39C5BB" },
      writer.verified,
    )) as { id: string; name: string };
    const lbl2 = (await mcp.call(
      "kb_taxonomy",
      { action: "label.create", projectId: pid, name: "临时标签", color: "#999999" },
      writer.verified,
    )) as { id: string };
    await mcp.call(
      "kb_taxonomy",
      { action: "label.update", projectId: pid, id: lbl1.id, name: "后端核心", color: "#22AA99" },
      writer.verified,
    );
    const labelsBeforeDel = (await mcp.call(
      "kb_taxonomy",
      { action: "label.list", projectId: pid },
      writer.verified,
    )) as Array<{ id: string; name: string }>;
    expect(labelsBeforeDel.find((l) => l.id === lbl1.id)?.name).toBe("后端核心");
    await mcp.call("kb_taxonomy", { action: "label.delete", projectId: pid, id: lbl2.id }, writer.verified);

    const field = (await mcp.call(
      "kb_taxonomy",
      {
        action: "field.create",
        projectId: pid,
        key: "env_stage",
        name: "环境阶段",
        type: "select",
        options: ["dev", "staging", "prod"],
        required: false,
        position: 1,
      },
      writer.verified,
    )) as { id: string; key: string };
    expect(field.key).toBe("env_stage");
    await mcp.call(
      "kb_taxonomy",
      { action: "field.update", projectId: pid, id: field.id, name: "部署环境", options: ["dev", "prod"] },
      writer.verified,
    );
    const fields = (await mcp.call(
      "kb_taxonomy",
      { action: "field.list", projectId: pid },
      writer.verified,
    )) as Array<{ id: string; name: string }>;
    expect(fields.find((f) => f.id === field.id)?.name).toBe("部署环境");
    await mcp.call("kb_taxonomy", { action: "field.delete", projectId: pid, id: field.id }, writer.verified);
    expect(await mcp.call("kb_taxonomy", { action: "field.list", projectId: pid }, writer.verified)).toEqual([]);

    // 2. kb_item 全 10 动作 + 参数校验 + 乐观锁冲突
    const parent = (await mcp.call(
      "kb_item",
      {
        action: "create",
        projectId: pid,
        title: "登录鉴权史诗任务",
        kind: "feature",
        statusId: "unstarted",
        priority: 1,
        body: "实现完整的鉴权底座",
        estimatePts: 5,
      },
      writer.verified,
    )) as { id: string; key: string; version: number; priority: number; body: string; hints: string[] };
    expect(parent.priority).toBe(1);
    expect(parent.body).toBe("实现完整的鉴权底座");
    expect(parent.hints).toContain("kb_item get");

    const bug = (await mcp.call(
      "kb_item",
      {
        action: "create",
        projectId: pid,
        title: "支付超时故障",
        kind: "bug",
        severity: 1,
        priority: 1,
        body: "高峰期支付回调超时",
      },
      writer.verified,
    )) as { key: string; version: number; severity: number; slaResponseDue: string | null };
    expect(bug.severity).toBe(1);
    expect(bug.slaResponseDue).toBeTruthy();

    // 非法枚举校验
    await expect(
      mcp.call("kb_item", { action: "create", projectId: pid, title: "坏类型", kind: "invalid_kind" }, writer.verified),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", field: "kind" });
    await expect(
      mcp.call("kb_item", { action: "create", projectId: pid, title: "坏优先级", priority: 9 }, writer.verified),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", field: "priority" });

    // update 透传 title / body / priority / dueDate，并验证旧版本触发 ITEM_VERSION_CONFLICT
    const updatedBug = (await mcp.call(
      "kb_item",
      {
        action: "update",
        projectId: pid,
        key: bug.key,
        version: bug.version,
        title: "支付超时严重故障",
        body: "已定位到连接池耗尽",
        priority: 2,
        dueDate: "2026-12-10",
      },
      writer.verified,
    )) as { version: number; title: string; priority: number; dueDate: string | null };
    expect(updatedBug.version).toBe(bug.version + 1);
    expect(updatedBug.priority).toBe(2);
    expect(updatedBug.dueDate).toBe("2026-12-10");

    await expect(
      mcp.call(
        "kb_item",
        { action: "update", projectId: pid, key: bug.key, version: bug.version, title: "过时写入" },
        writer.verified,
      ),
    ).rejects.toMatchObject({ code: "ITEM_VERSION_CONFLICT" });

    // move / set_parent / set_labels / set_sprint / set_release / get / list / archive
    const moved = (await mcp.call(
      "kb_item",
      { action: "move", projectId: pid, key: bug.key, statusId: "started" },
      writer.verified,
    )) as { statusId: string };
    expect(moved.statusId).toBe("started");

    await mcp.call(
      "kb_item",
      { action: "set_parent", projectId: pid, key: bug.key, parentKey: parent.key },
      writer.verified,
    );
    const labelApplied = (await mcp.call(
      "kb_item",
      { action: "set_labels", projectId: pid, key: bug.key, labelIds: [lbl1.id] },
      writer.verified,
    )) as { labels: Array<{ id: string }> };
    expect(labelApplied.labels.map((l) => l.id)).toEqual([lbl1.id]);

    const sp = (await mcp.call(
      "kb_sprint",
      { action: "create", projectId: pid, name: "S1", startDate: "2026-12-01", endDate: "2026-12-14" },
      writer.verified,
    )) as { id: string };
    const rel = (await mcp.call(
      "kb_release",
      { action: "create", projectId: pid, name: "v1.0.0", targetDate: "2026-12-20" },
      writer.verified,
    )) as { id: string };
    await mcp.call("kb_item", { action: "set_sprint", projectId: pid, key: bug.key, sprintId: sp.id }, writer.verified);
    await mcp.call("kb_item", { action: "set_release", projectId: pid, key: bug.key, releaseId: rel.id }, writer.verified);

    const detail = (await mcp.call("kb_item", { action: "get", projectId: pid, key: bug.key }, writer.verified)) as {
      key: string;
      parentId: string | null;
      sprintId: string | null;
      releaseId: string | null;
      labels: Array<{ id: string }>;
    };
    expect(detail.parentId).toBe(parent.id);
    expect(detail.sprintId).toBe(sp.id);
    expect(detail.releaseId).toBe(rel.id);
    expect(detail.labels.map((l) => l.id)).toEqual([lbl1.id]);

    const items = (await mcp.call("kb_item", { action: "list", projectId: pid }, writer.verified)) as unknown[];
    expect(items).toHaveLength(2);

    // 3. kb_search 中文全文（1/2/3 字）+ 结构化过滤
    const searchZh3 = (await mcp.call(
      "kb_search",
      { action: "search", projectId: pid, query: "支付超时" },
      writer.verified,
    )) as Array<{ key: string }>;
    expect(searchZh3.map((i) => i.key)).toEqual([bug.key]);

    const searchZh2 = (await mcp.call(
      "kb_search",
      { action: "search", projectId: pid, query: "鉴权" },
      writer.verified,
    )) as Array<{ key: string }>;
    expect(searchZh2.map((i) => i.key)).toEqual([parent.key]);

    const searchFiltered = (await mcp.call(
      "kb_search",
      { action: "search", projectId: pid, filters: { kind: "bug", statusId: "started" } },
      writer.verified,
    )) as Array<{ key: string }>;
    expect(searchFiltered.map((i) => i.key)).toEqual([bug.key]);

    await expect(
      mcp.call("kb_search", { action: "search", projectId: pid, filters: { kind: "unknown" } }, writer.verified),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    // 4. kb_comment 全 4 动作
    const comment = (await mcp.call(
      "kb_comment",
      { action: "create", projectId: pid, key: bug.key, body: "初始排查记录" },
      writer.verified,
    )) as { id: string; body: string };
    await mcp.call(
      "kb_comment",
      { action: "update", projectId: pid, key: bug.key, id: comment.id, body: "更新排查结论" },
      writer.verified,
    );
    const comments = (await mcp.call(
      "kb_comment",
      { action: "list", projectId: pid, key: bug.key },
      writer.verified,
    )) as Array<{ id: string; body: string }>;
    expect(comments).toEqual([expect.objectContaining({ id: comment.id, body: "更新排查结论" })]);
    await mcp.call(
      "kb_comment",
      { action: "delete", projectId: pid, key: bug.key, id: comment.id },
      writer.verified,
    );
    expect(await mcp.call("kb_comment", { action: "list", projectId: pid, key: bug.key }, writer.verified)).toEqual([]);

    // 5. kb_checklist 全 4 动作
    const cl = (await mcp.call(
      "kb_checklist",
      { action: "add", projectId: pid, key: bug.key, content: "增加连接池上限测试" },
      writer.verified,
    )) as { id: string; done: boolean };
    expect(cl.done).toBe(false);
    const toggled = (await mcp.call(
      "kb_checklist",
      { action: "toggle", projectId: pid, key: bug.key, id: cl.id, done: true },
      writer.verified,
    )) as { done: boolean };
    expect(toggled.done).toBe(true);
    const clList = (await mcp.call(
      "kb_checklist",
      { action: "list", projectId: pid, key: bug.key },
      writer.verified,
    )) as Array<{ id: string; done: boolean }>;
    expect(clList).toHaveLength(1);
    await mcp.call("kb_checklist", { action: "remove", projectId: pid, key: bug.key, id: cl.id }, writer.verified);
    expect(await mcp.call("kb_checklist", { action: "list", projectId: pid, key: bug.key }, writer.verified)).toEqual([]);

    // 6. kb_view 全 4 动作
    const view = (await mcp.call(
      "kb_view",
      { action: "create", projectId: pid, name: "紧急缺陷视图", filters: { kind: "bug", priority: 2 } },
      writer.verified,
    )) as { id: string; name: string };
    await mcp.call(
      "kb_view",
      { action: "update", projectId: pid, id: view.id, name: "高优缺陷视图", filters: { kind: "bug" } },
      writer.verified,
    );
    const views = (await mcp.call("kb_view", { action: "list", projectId: pid }, writer.verified)) as Array<{
      id: string;
      name: string;
    }>;
    expect(views.find((v) => v.id === view.id)?.name).toBe("高优缺陷视图");
    await mcp.call("kb_view", { action: "delete", projectId: pid, id: view.id }, writer.verified);
    expect(await mcp.call("kb_view", { action: "list", projectId: pid }, writer.verified)).toEqual([]);

    // 7. kb_bulk：默认 dry_run=true 不写库，显式 dry_run=false 真实更新且审计脱敏 changes
    const dryRun = (await mcp.call(
      "kb_bulk",
      { action: "bulk_update", projectId: pid, keys: [parent.key, bug.key], changes: { priority: 3 } },
      writer.verified,
    )) as { dry_run: boolean; planned: Array<{ key: string }> };
    expect(dryRun.dry_run).toBe(true);
    expect(dryRun.planned).toHaveLength(2);
    expect(
      ((await mcp.call("kb_item", { action: "get", projectId: pid, key: parent.key }, writer.verified)) as { priority: number })
        .priority,
    ).toBe(1);

    const appliedBulk = (await mcp.call(
      "kb_bulk",
      {
        action: "bulk_update",
        projectId: pid,
        keys: [parent.key, bug.key],
        changes: { priority: 3 },
        dry_run: false,
      },
      writer.verified,
    )) as { dry_run: boolean; updated: Array<{ key: string; priority: number }> };
    expect(appliedBulk.dry_run).toBe(false);
    expect(appliedBulk.updated.every((u) => u.priority === 3)).toBe(true);

    // 8. kb_item archive & kb_activity list
    await mcp.call("kb_item", { action: "archive", projectId: pid, key: parent.key }, writer.verified);
    const activities = (await mcp.call("kb_activity", { action: "list", projectId: pid }, writer.verified)) as Array<{
      actorType: string;
      actorId: string | null;
      verb: string;
    }>;
    expect(activities.some((a) => a.actorType === "agent" && a.actorId === "mcp:dev-agent")).toBe(true);
    expect(activities.some((a) => a.verb === "item.archived")).toBe(true);

    // 验证审计记录脱敏了敏感字段 body / changes / token
    const auditRows = env.registry
      .prepare("SELECT tool, params FROM mcp_audit WHERE tool IN ('kb_item','kb_bulk')")
      .all() as Array<{ tool: string; params: string }>;
    expect(auditRows.every((r) => !r.params.includes("实现完整的鉴权底座"))).toBe(true);
    expect(auditRows.every((r) => !r.params.includes('"changes"'))).toBe(true);
  });

  it("覆盖 kb_sprint / kb_release / kb_planning / kb_metrics 全动作真实数据计算", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issueVerified(env, "agile-agent", "write", "*");

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "敏捷度量项目", slug: "agile-metrics" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;

    // kb_sprint: create -> list -> get -> start -> burndown -> complete
    const sprint = (await mcp.call(
      "kb_sprint",
      { action: "create", projectId: pid, name: "Iter-1", startDate: "2026-12-01", endDate: "2026-12-10", goal: "交付核心" },
      writer.verified,
    )) as { id: string };
    expect((await mcp.call("kb_sprint", { action: "list", projectId: pid }, writer.verified)) as unknown[]).toHaveLength(1);
    expect(await mcp.call("kb_sprint", { action: "get", projectId: pid, id: sprint.id }, writer.verified)).toMatchObject({
      id: sprint.id,
      name: "Iter-1",
    });
    await mcp.call("kb_sprint", { action: "start", projectId: pid, id: sprint.id }, writer.verified);

    // kb_release: create -> list -> get -> update -> release -> changelog
    const release = (await mcp.call(
      "kb_release",
      { action: "create", projectId: pid, name: "v2.0.0-rc1", targetDate: "2026-12-15" },
      writer.verified,
    )) as { id: string };
    expect((await mcp.call("kb_release", { action: "list", projectId: pid }, writer.verified)) as unknown[]).toHaveLength(1);
    expect(await mcp.call("kb_release", { action: "get", projectId: pid, id: release.id }, writer.verified)).toMatchObject({
      id: release.id,
    });
    const relUpdated = (await mcp.call(
      "kb_release",
      { action: "update", projectId: pid, id: release.id, name: "v2.0.0" },
      writer.verified,
    )) as { name: string };
    expect(relUpdated.name).toBe("v2.0.0");

    // kb_planning: milestone.create -> list -> update -> delete
    const milestone = (await mcp.call(
      "kb_planning",
      { action: "milestone.create", projectId: pid, name: "功能冻结", dueDate: "2026-12-12", releaseId: release.id },
      writer.verified,
    )) as { id: string };
    expect(
      (await mcp.call("kb_planning", { action: "milestone.list", projectId: pid }, writer.verified)) as unknown[],
    ).toHaveLength(1);
    const msUpdated = (await mcp.call(
      "kb_planning",
      { action: "milestone.update", projectId: pid, id: milestone.id, status: "reached" },
      writer.verified,
    )) as { status: string };
    expect(msUpdated.status).toBe("reached");
    await mcp.call("kb_planning", { action: "milestone.delete", projectId: pid, id: milestone.id }, writer.verified);
    expect(await mcp.call("kb_planning", { action: "milestone.list", projectId: pid }, writer.verified)).toEqual([]);

    // 准备真实条目（含已完成缺陷）供燃尽、发布、速率、吞吐、分布、SLA 统计
    const bug = (await mcp.call(
      "kb_item",
      {
        action: "create",
        projectId: pid,
        title: "修复高并发崩溃",
        kind: "bug",
        severity: 1,
        estimatePts: 3,
        sprintId: sprint.id,
        releaseId: release.id,
      },
      writer.verified,
    )) as { key: string };
    await mcp.call("kb_item", { action: "move", projectId: pid, key: bug.key, statusId: "completed" }, writer.verified);

    const burndown = (await mcp.call(
      "kb_sprint",
      { action: "burndown", projectId: pid, id: sprint.id },
      writer.verified,
    )) as { days: unknown[]; totals: { count: number; points: number } };
    expect(burndown.days.length).toBeGreaterThan(0);
    expect(burndown.totals).toMatchObject({ count: 1, points: 3 });

    const completedSprint = (await mcp.call(
      "kb_sprint",
      { action: "complete", projectId: pid, id: sprint.id },
      writer.verified,
    )) as { completed: { status: string }; closed: number };
    expect(completedSprint.completed.status).toBe("completed");
    expect(completedSprint.closed).toBe(1);

    const released = (await mcp.call(
      "kb_release",
      { action: "release", projectId: pid, id: release.id },
      writer.verified,
    )) as { status: string };
    expect(released.status).toBe("released");

    const changelog = (await mcp.call(
      "kb_release",
      { action: "changelog", projectId: pid, id: release.id },
      writer.verified,
    )) as { groups: { fixed: Array<{ title: string }> } };
    expect(changelog.groups.fixed.some((entry) => entry.title === "修复高并发崩溃")).toBe(true);

    // kb_metrics 全 5 动作
    const velocity = (await mcp.call("kb_metrics", { action: "velocity", projectId: pid }, writer.verified)) as {
      sprints: unknown[];
    };
    expect(velocity.sprints).toHaveLength(1);

    const distribution = (await mcp.call(
      "kb_metrics",
      { action: "distribution", projectId: pid },
      writer.verified,
    )) as { byKind: Array<{ name: string; count: number }> };
    expect(distribution.byKind.some((entry) => entry.name === "bug" && entry.count === 1)).toBe(true);

    const throughput = (await mcp.call(
      "kb_metrics",
      { action: "throughput", projectId: pid, startDate: "2026-12-01", endDate: "2026-12-31" },
      writer.verified,
    )) as { points: Array<{ completedCount: number }> };
    expect(throughput.points.reduce((sum, p) => sum + p.completedCount, 0)).toBe(1);

    const metricsBurndown = (await mcp.call(
      "kb_metrics",
      { action: "burndown", projectId: pid, id: sprint.id },
      writer.verified,
    )) as { days: unknown[] };
    expect(metricsBurndown.days.length).toBeGreaterThan(0);

    const sla = (await mcp.call(
      "kb_metrics",
      { action: "sla", projectId: pid, from: "2026-12-01", to: "2026-12-31" },
      writer.verified,
    )) as { totals: { bugs: number } };
    expect(sla.totals.bugs).toBe(1);
  });

  it("覆盖 kb_link 跨项目连线 CRUD、防环检测与单项目令牌防越权修复", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const allWriter = await issueVerified(env, "ws-writer", "write", "*");

    const pA = (
      (await mcp.call("kb_project", { action: "create", name: "项目A", slug: "proj-a" }, allWriter.verified)) as {
        project: { id: string };
      }
    ).project.id;
    const pB = (
      (await mcp.call("kb_project", { action: "create", name: "项目B", slug: "proj-b" }, allWriter.verified)) as {
        project: { id: string };
      }
    ).project.id;
    const pC = (
      (await mcp.call("kb_project", { action: "create", name: "项目C", slug: "proj-c" }, allWriter.verified)) as {
        project: { id: string };
      }
    ).project.id;

    const a1 = (
      (await mcp.call("kb_item", { action: "create", projectId: pA, title: "A1" }, allWriter.verified)) as { key: string }
    ).key;
    const b1 = (
      (await mcp.call("kb_item", { action: "create", projectId: pB, title: "B1" }, allWriter.verified)) as { key: string }
    ).key;

    // 正常建立项目间依赖与跨项目条目阻塞
    const projDep = (await mcp.call(
      "kb_link",
      {
        action: "create",
        sourceType: "project",
        sourceProjectId: pA,
        targetType: "project",
        targetProjectId: pB,
        kind: "project_depends",
        note: "A 依赖 B",
      },
      allWriter.verified,
    )) as { link: { id: string } };
    expect(projDep.link.id).toBeTruthy();

    // 反向项目依赖触发防环
    await expect(
      mcp.call(
        "kb_link",
        {
          action: "create",
          sourceType: "project",
          sourceProjectId: pB,
          targetType: "project",
          targetProjectId: pA,
          kind: "project_depends",
        },
        allWriter.verified,
      ),
    ).rejects.toMatchObject({ code: "RELATION_CYCLE" });

    // 建立跨项目条目阻塞 a1 -> b1
    const crossItem = (await mcp.call(
      "kb_link",
      {
        action: "create",
        projectId: pA,
        key: a1,
        targetProjectId: pB,
        targetKey: b1,
        kind: "blocks",
      },
      allWriter.verified,
    )) as { relation: { id: string; scope: string } };
    expect(crossItem.relation.scope).toBe("workspace");

    // 构造一条 B -> C 的项目依赖
    const bcDep = (await mcp.call(
      "kb_link",
      {
        action: "create",
        sourceType: "project",
        sourceProjectId: pB,
        targetType: "project",
        targetProjectId: pC,
        kind: "project_depends",
      },
      allWriter.verified,
    )) as { link: { id: string } };

    // 安全回归：仅限项目 A 的令牌不可越权列出、创建或删除涉及未授权项目的跨项目连线
    const onlyA = await issueVerified(env, "only-a", "write", [pA]);

    const visibleForA = (await mcp.call("kb_link", { action: "list" }, onlyA.verified)) as {
      links: Array<{ id: string }>;
    };
    expect(visibleForA.links).toEqual([]);

    // 省略 projectId 仅传 sourceProjectId=pB, targetProjectId=pA 必须被拒绝
    await expect(
      mcp.call(
        "kb_link",
        {
          action: "create",
          sourceType: "project",
          sourceProjectId: pB,
          targetType: "project",
          targetProjectId: pA,
          kind: "relates_to",
        },
        onlyA.verified,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT", field: "sourceProjectId" });

    // 尝试删除 B -> C 工作区连线必须被拒绝
    await expect(
      mcp.call("kb_link", { action: "delete", scope: "workspace", id: bcDep.link.id }, onlyA.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT" });

    // 全权令牌可正常删除工作区连线
    await expect(
      mcp.call("kb_link", { action: "delete", scope: "workspace", id: projDep.link.id }, allWriter.verified),
    ).resolves.toEqual({ deleted: true });
    await expect(
      mcp.call("kb_link", { action: "delete", scope: "workspace", id: bcDep.link.id }, allWriter.verified),
    ).resolves.toEqual({ deleted: true });
  });

  it("覆盖 kb_attachment / kb_backup / kb_git 真实磁盘与本地 Git 仓库操作", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const admin = await issueVerified(env, "ops-admin", "admin", "*");
    const writer = await issueVerified(env, "ops-writer", "write", "*");

    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "运维工具项目", slug: "ops-suite" }, admin.verified)) as {
        project: { id: string };
      }
    ).project.id;
    const item = (await mcp.call(
      "kb_item",
      { action: "create", projectId: pid, title: "原始附件与备份条目", kind: "task" },
      writer.verified,
    )) as { key: string; version: number };

    // 1. kb_attachment: upload -> list -> delete + 审计脱敏
    const content = Buffer.from("Kboard MCP attachment real payload").toString("base64");
    const uploaded = (await mcp.call(
      "kb_attachment",
      {
        action: "upload",
        projectId: pid,
        key: item.key,
        name: "spec.txt",
        mime: "text/plain",
        data: content,
      },
      writer.verified,
    )) as { id: string; name: string };
    expect(uploaded.name).toBe("spec.txt");

    const listedAtt = (await mcp.call(
      "kb_attachment",
      { action: "list", projectId: pid, key: item.key },
      writer.verified,
    )) as Array<{ id: string }>;
    expect(listedAtt.map((a) => a.id)).toContain(uploaded.id);

    // 超过 10MB 拒绝
    const oversized = "A".repeat(Math.ceil((10 * 1024 * 1024) / 3) * 4 + 4);
    await expect(
      mcp.call(
        "kb_attachment",
        { action: "upload", projectId: pid, key: item.key, name: "huge.bin", mime: "application/octet-stream", data: oversized },
        writer.verified,
      ),
    ).rejects.toMatchObject({ code: "ATTACHMENT_TOO_LARGE" });

    // 2. kb_backup: export -> list -> verify -> 修改数据 -> restore(dry_run=true) -> restore(dry_run=false)
    const exported = (await mcp.call("kb_backup", { action: "export", projectId: pid }, writer.verified)) as {
      name: string;
    };
    const backups = (await mcp.call("kb_backup", { action: "list", projectId: pid }, writer.verified)) as Array<{
      name: string;
    }>;
    expect(backups.some((b) => b.name === exported.name)).toBe(true);

    const verifiedBackup = (await mcp.call(
      "kb_backup",
      { action: "verify", projectId: pid, name: exported.name },
      writer.verified,
    )) as { ok: boolean };
    expect(verifiedBackup.ok).toBe(true);

    // 删除附件并改标题后，用备份恢复验证附件与标题一起回到备份点
    await mcp.call("kb_attachment", { action: "delete", projectId: pid, attachmentId: uploaded.id }, writer.verified);
    await mcp.call(
      "kb_item",
      { action: "update", projectId: pid, key: item.key, version: item.version, title: "被误改后的标题" },
      writer.verified,
    );

    const dryRestore = (await mcp.call(
      "kb_backup",
      { action: "restore", projectId: pid, backupName: exported.name },
      admin.verified,
    )) as { dry_run: boolean; counts: { items: number } };
    expect(dryRestore.dry_run).toBe(true);
    expect(dryRestore.counts.items).toBe(1);

    const realRestore = (await mcp.call(
      "kb_backup",
      { action: "restore", projectId: pid, backupName: exported.name, dry_run: false },
      admin.verified,
    )) as { dry_run: boolean; slug: string };
    expect(realRestore).toMatchObject({ dry_run: false, slug: "ops-suite" });

    const restoredItem = (await mcp.call(
      "kb_item",
      { action: "get", projectId: pid, key: item.key },
      admin.verified,
    )) as { title: string };
    expect(restoredItem.title).toBe("原始附件与备份条目");

    // 3. kb_git: 初始化本地临时 Git 仓库并验证 status / sync / commits
    const gitRepo = await mkdtemp(join(tmpdir(), "kboard-mcp-git-"));
    env.extraDirs.push(gitRepo);
    await runExec("git", ["init", gitRepo], { shell: false, windowsHide: true });
    await runExec("git", ["-C", gitRepo, "config", "user.name", "MCP Tester"], { shell: false, windowsHide: true });
    await runExec("git", ["-C", gitRepo, "config", "user.email", "mcp@example.invalid"], { shell: false, windowsHide: true });
    await writeFile(join(gitRepo, "app.ts"), "export const ok = true;\n");
    await runExec("git", ["-C", gitRepo, "add", "app.ts"], { shell: false, windowsHide: true });
    await runExec("git", ["-C", gitRepo, "commit", "-m", `${item.key} 集成 MCP Git 同步测试`], {
      shell: false,
      windowsHide: true,
    });

    await env.container.projectService.patch(pid, { git: { enabled: true, repoPath: gitRepo } });

    const gitStatus = (await mcp.call("kb_git", { action: "status", projectId: pid }, writer.verified)) as {
      configured: boolean;
      available: boolean;
    };
    expect(gitStatus).toMatchObject({ configured: true, available: true });

    const gitSync = (await mcp.call("kb_git", { action: "sync", projectId: pid }, writer.verified)) as {
      scanned: number;
      linked: number;
    };
    expect(gitSync.linked).toBeGreaterThanOrEqual(1);

    const commits = (await mcp.call(
      "kb_git",
      { action: "commits", projectId: pid, key: item.key },
      writer.verified,
    )) as Array<{ title: string }>;
    expect(commits.some((c) => c.title.includes(item.key))).toBe(true);
  });

  it("验证所有未实现动作契约（NOT_IMPLEMENTED + availableActions）与审计令牌脱敏", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issueVerified(env, "contract-agent", "write", "*");
    const pid = (
      (await mcp.call("kb_project", { action: "create", name: "契约检查", slug: "contract" }, writer.verified)) as {
        project: { id: string };
      }
    ).project.id;

    const unimplementedCases: Array<[keyof typeof MCP_AVAILABLE_ACTIONS, string]> = [
      ["kb_time", "log"],
      ["kb_metrics", "cfd"],
      ["kb_activity", "undo"],
      ["kb_planning", "module.list"],
      ["kb_backup", "import"],
      ["kb_git", "link"],
      ["kb_project", "restore"],
      ["kb_item", "delete"],
    ];

    for (const [tool, action] of unimplementedCases) {
      await expect(
        mcp.call(tool, { action, projectId: pid, target: writer.plain }, writer.verified),
      ).rejects.toMatchObject({
        code: "NOT_IMPLEMENTED",
        availableActions: [...MCP_AVAILABLE_ACTIONS[tool]],
      });
    }

    // 审计表中绝不出现明文令牌
    const allAudit = env.registry
      .prepare("SELECT target, params FROM mcp_audit")
      .all() as Array<{ target: string | null; params: string | null }>;
    const serialized = JSON.stringify(allAudit);
    expect(serialized).not.toContain(writer.plain);
  });

  it("验证 kb_project.delete 与 kb_backup.workspace.* 权限与执行闭环", async () => {
    const env = await createEnv();
    const mcp = env.container.mcpToolService!;
    const writer = await issueVerified(env, "ws-writer", "write", "*");
    const admin = await issueVerified(env, "ws-admin", "admin", "*");

    const created = (await mcp.call(
      "kb_project",
      { action: "create", name: "待删项目", slug: "to-delete" },
      writer.verified,
    )) as { project: { id: string; name: string } };
    const pid = created.project.id;
    const scopedAdmin = await issueVerified(env, "scoped-admin", "admin", [pid]);

    // 工作区全量备份拒绝非 * 范围令牌
    await expect(
      mcp.call("kb_backup", { action: "workspace.export" }, scopedAdmin.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT" });

    // write + * 令牌可执行 workspace.export / list / verify，但不能 workspace.delete
    const exported = (await mcp.call(
      "kb_backup",
      { action: "workspace.export", includeAttachments: true },
      writer.verified,
    )) as { name: string; summary: { projectCount: number } };
    expect(exported.summary.projectCount).toBe(1);

    const list = (await mcp.call(
      "kb_backup",
      { action: "workspace.list" },
      writer.verified,
    )) as Array<{ name: string }>;
    expect(list.some((entry) => entry.name === exported.name)).toBe(true);

    const verified = (await mcp.call(
      "kb_backup",
      { action: "workspace.verify", name: exported.name },
      writer.verified,
    )) as { ok: true };
    expect(verified.ok).toBe(true);

    await expect(
      mcp.call("kb_backup", { action: "workspace.delete", name: exported.name }, writer.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });

    const delBackup = (await mcp.call(
      "kb_backup",
      { action: "workspace.delete", name: exported.name },
      admin.verified,
    )) as { deleted: true };
    expect(delBackup.deleted).toBe(true);

    // kb_project delete 需要 admin + * 且 confirmName 匹配
    await expect(
      mcp.call("kb_project", { action: "delete", projectId: pid, confirmName: "待删项目" }, writer.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
    await expect(
      mcp.call("kb_project", { action: "delete", projectId: pid, confirmName: "待删项目" }, scopedAdmin.verified),
    ).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT" });
    await expect(
      mcp.call("kb_project", { action: "delete", projectId: pid, confirmName: "错误名称" }, admin.verified),
    ).rejects.toMatchObject({ code: "PROJECT_DELETE_CONFIRM_MISMATCH" });

    const delProject = (await mcp.call(
      "kb_project",
      { action: "delete", projectId: pid, confirmName: "待删项目", backupBeforeDelete: true },
      admin.verified,
    )) as { deleted: true; backupName: string | null };
    expect(delProject.deleted).toBe(true);
    expect(delProject.backupName).toBeTruthy();
  });
});
