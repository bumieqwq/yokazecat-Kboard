import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { CURRENT_SCHEMA_VERSION } from "./repos/project-db.js";
import { openDatabase } from "./infra/database.js";

const directories: string[] = [];
const applications: FastifyInstance[] = [];
const registries: Database.Database[] = [];

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((database) => database.close());
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-sprint-release-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  applications.push(app);
  await app.ready();
  const response = await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "测试项目", slug: "test" } });
  return { app, directory, projectId: response.json().project.id as string };
}

async function createSprint(app: FastifyInstance, projectId: string, name = "第一迭代") {
  return app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints`, payload: { name } });
}

async function createRelease(app: FastifyInstance, projectId: string, name = "1.0.0") {
  return app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/releases`, payload: { name } });
}

async function createItem(app: FastifyInstance, projectId: string, payload: object = { title: "测试条目", kind: "task" }) {
  return app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items`, payload });
}

describe("迭代与版本 API", () => {
  it("创建迭代后返回默认状态并在列表中可见", async () => {
    const { app, projectId } = await setup();
    const created = await createSprint(app, projectId);
    expect(created.statusCode).toBe(201);
    expect(created.json().sprint).toMatchObject({ name: "第一迭代", status: "planned", itemCount: 0 });
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints` })).json().sprints).toHaveLength(1);
  });

  it("同一项目的迭代重名返回稳定冲突码", async () => {
    const { app, projectId } = await setup();
    await createSprint(app, projectId);
    const response = await createSprint(app, projectId);
    expect([response.statusCode, response.json().code]).toEqual([409, "SPRINT_NAME_TAKEN"]);
  });

  it("更新迭代名称、状态和日期", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const response = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { name: "第二迭代", status: "active", startDate: "2026-12-01", endDate: "2026-12-15" } });
    expect(response.json().sprint).toMatchObject({ name: "第二迭代", status: "active", startDate: "2026-12-01", endDate: "2026-12-15" });
  });

  it("创建条目时挂载迭代并支持详情和列表过滤", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const item = (await createItem(app, projectId, { title: "迭代任务", kind: "task", sprintId: sprint.id })).json().item;
    const detail = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` });
    const filtered = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items?sprintId=${sprint.id}` });
    expect(detail.json().item.sprint).toEqual({ id: sprint.id, name: sprint.name });
    expect(filtered.json().items.map((entry: { key: string }) => entry.key)).toEqual([item.key]);
  });

  it("显式传 null 摘除迭代且过滤不再命中", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const item = (await createItem(app, projectId, { title: "待摘除", kind: "task", sprintId: sprint.id })).json().item;
    const patched = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/items/${item.key}`, payload: { version: 1, sprintId: null } });
    const filtered = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items?sprintId=${sprint.id}` });
    expect(patched.json().item.sprintId).toBeNull();
    expect(filtered.json().items).toHaveLength(0);
  });

  it("拒绝其他项目的迭代和版本且不写入关联", async () => {
    const { app, projectId } = await setup();
    await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "第二项目", slug: "second" } });
    const secondId = (await app.inject({ method: "GET", url: "/api/v1/projects" })).json().projects.find((project: { path: string }) => project.path.endsWith("second")).id as string;
    const foreignSprint = (await createSprint(app, secondId)).json().sprint;
    const foreignRelease = (await createRelease(app, secondId)).json().release;
    const rejectedCreate = await createItem(app, projectId, { title: "无效关联", kind: "task", sprintId: foreignSprint.id });
    const item = (await createItem(app, projectId)).json().item;
    const rejectedPatch = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/items/${item.key}`, payload: { version: 1, releaseId: foreignRelease.id } });
    expect([rejectedCreate.statusCode, rejectedCreate.json().code, rejectedPatch.statusCode, rejectedPatch.json().code]).toEqual([400, "VALIDATION_FAILED", 400, "VALIDATION_FAILED"]);
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` })).json().item.releaseId).toBeNull();
  });

  it("非法迭代状态和超长名称均返回参数错误", async () => {
    const { app, projectId } = await setup();
    expect((await createSprint(app, projectId, "x".repeat(65))).statusCode).toBe(400);
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const response = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { status: "paused" } });
    expect([response.statusCode, response.json().code]).toEqual([400, "VALIDATION_FAILED"]);
  });

  it("创建和更新版本并检查重名与发布状态", async () => {
    const { app, projectId } = await setup();
    const release = (await createRelease(app, projectId)).json().release;
    const duplicate = await createRelease(app, projectId);
    const updated = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/releases/${release.id}`, payload: { status: "released", targetDate: "2026-12-20", releasedAt: "2026-12-20T12:00:00.000Z" } });
    expect([duplicate.statusCode, duplicate.json().code]).toEqual([409, "RELEASE_NAME_TAKEN"]);
    expect(updated.json().release).toMatchObject({ status: "released", targetDate: "2026-12-20", releasedAt: "2026-12-20T12:00:00.000Z" });
  });

  it("迭代开始时写入开始时间和 active 状态", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const response = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/start` });
    expect(response.json().sprint).toMatchObject({ status: "active" });
    expect(response.json().sprint.startDate).toBeTruthy();
  });

  it("重复开始返回冲突且状态不变", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const url = `/api/v1/projects/${projectId}/sprints/${sprint.id}/start`;
    await app.inject({ method: "POST", url });
    const response = await app.inject({ method: "POST", url });
    expect([response.statusCode, response.json().code]).toEqual([409, "SPRINT_NOT_PLANNED"]);
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints` })).json().sprints[0].status).toBe("active");
  });

  it("同项目不能同时开始第二个迭代", async () => {
    const { app, projectId } = await setup();
    const first = (await createSprint(app, projectId)).json().sprint;
    const second = (await createSprint(app, projectId, "第二迭代")).json().sprint;
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${first.id}/start` });
    const conflict = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${second.id}/start` });
    expect([conflict.statusCode, conflict.json().code]).toEqual([409, "SPRINT_ALREADY_ACTIVE"]);
  });

  it("完成迭代并将未关闭条目结转到待排期", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const item = (await createItem(app, projectId, { title: "结转任务", kind: "task", sprintId: sprint.id })).json().item;
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/start` });
    const response = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/complete`, payload: { carryTo: null } });
    expect(response.json()).toMatchObject({ completed: { status: "completed" }, carried: 1, closed: 0 });
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` })).json().item.sprintId).toBeNull();
  });

  it("结转活动包含旧迭代与新迭代标识", async () => {
    const { app, projectId, directory } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const next = (await createSprint(app, projectId, "下一迭代")).json().sprint;
    const item = (await createItem(app, projectId, { title: "活动记录", kind: "task", sprintId: sprint.id })).json().item;
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/start` });
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/complete`, payload: { carryTo: next.id } });
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    const activity = db.prepare("SELECT data FROM activities WHERE item_id=? AND verb='item.updated'").get(item.id) as { data: string };
    expect(JSON.parse(activity.data)).toEqual({ sprintId: next.id, previousSprintId: sprint.id });
    db.close();
  });

  it("日期缺失时燃尽接口返回参数错误", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const response = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/burndown` });
    expect([response.statusCode, response.json().code]).toEqual([400, "VALIDATION_FAILED"]);
  });

  it("燃尽图包含起止日期两端并给未估点条目记零", async () => {
    const { app, projectId, directory } = await setup();
    const sprint = (await createSprint(app, projectId, "有日期迭代")).json().sprint;
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { startDate: "2026-12-01", endDate: "2026-12-03" } });
    await createItem(app, projectId, { title: "无估点", kind: "task", sprintId: sprint.id });
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    db.prepare("UPDATE items SET created_at='2026-12-01T08:00:00.000Z' WHERE sprint_id=?").run(sprint.id);
    db.close();
    const response = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/burndown` });
    expect(response.json().days).toHaveLength(3);
    expect(response.json().totals).toEqual({ count: 1, points: 0, missingEstimate: 1 });
    expect(response.json().days.at(-1)).toMatchObject({ idealCount: 0, idealPoints: 0 });
  });

  it("条目估点在创建列表详情和更新响应中可见", async () => {
    const { app, projectId } = await setup();
    const created = await createItem(app, projectId, { title: "估点工作", kind: "task", estimatePts: 8 });
    const item = created.json().item;
    expect(item.estimatePts).toBe(8);
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items` })).json().items[0].estimatePts).toBe(8);
    const patched = await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/items/${item.key}`, payload: { version: 1, estimatePts: 13 } });
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` })).json().item.estimatePts).toBe(13);
    expect(patched.json().item.estimatePts).toBe(13);
  });

  it("估点拒绝负数和超过一千", async () => {
    const { app, projectId } = await setup();
    expect((await createItem(app, projectId, { title: "负数", kind: "task", estimatePts: -1 })).statusCode).toBe(400);
    expect((await createItem(app, projectId, { title: "超限", kind: "task", estimatePts: 1001 })).statusCode).toBe(400);
  });

  it("版本发布仅执行一次并重复请求返回冲突", async () => {
    const { app, projectId } = await setup();
    const release = (await createRelease(app, projectId)).json().release;
    const url = `/api/v1/projects/${projectId}/releases/${release.id}/release`;
    const first = await app.inject({ method: "POST", url });
    const second = await app.inject({ method: "POST", url });
    expect(first.json().release).toMatchObject({ status: "released" });
    expect(first.json().release.releasedAt).toBeTruthy();
    expect([second.statusCode, second.json().code]).toEqual([409, "RELEASE_ALREADY_RELEASED"]);
  });

  it("里程碑支持创建改名状态更新与删除", async () => {
    const { app, projectId } = await setup();
    const base = `/api/v1/projects/${projectId}/milestones`;
    const created = await app.inject({ method: "POST", url: base, payload: { name: "公开测试" } });
    const id = created.json().milestone.id as string;
    const updated = await app.inject({ method: "PATCH", url: `${base}/${id}`, payload: { name: "正式发布", status: "reached" } });
    expect(updated.json().milestone).toMatchObject({ name: "正式发布", status: "reached" });
    expect((await app.inject({ method: "DELETE", url: `${base}/${id}` })).statusCode).toBe(204);
  });

  it("里程碑重名返回稳定冲突码", async () => {
    const { app, projectId } = await setup();
    const url = `/api/v1/projects/${projectId}/milestones`;
    await app.inject({ method: "POST", url, payload: { name: "同名节点" } });
    const conflict = await app.inject({ method: "POST", url, payload: { name: "同名节点" } });
    expect([conflict.statusCode, conflict.json().code]).toEqual([409, "MILESTONE_NAME_TAKEN"]);
  });

  it("空项目报表返回空集合且包含缺失估点口径", async () => {
    const { app, projectId } = await setup();
    const velocity = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/reports/velocity` });
    const distribution = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/reports/distribution` });
    expect(velocity.json().sprints).toEqual([]);
    expect(distribution.json()).toMatchObject({ byKind: [], byPriority: [], bySeverity: [], missingEstimate: 0 });
  });

  it("吞吐周桶从本地周一开始", async () => {
    const { app, projectId, directory } = await setup();
    const item = (await createItem(app, projectId, { title: "周一完成", kind: "task", statusId: "completed", estimatePts: 2 })).json().item;
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    db.prepare("UPDATE items SET closed_at='2026-12-07T12:00:00.000Z',created_at='2026-12-07T10:00:00.000Z' WHERE id=?").run(item.id);
    db.close();
    const result = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/reports/throughput?from=2026-12-07&to=2026-12-13` });
    expect(result.json().points).toEqual([{ week: "2026-12-07", completedCount: 1, completedPoints: 2, missingEstimate: 0 }]);
  });

  it("关闭条目在关闭当日仍计入燃尽且次日递减", async () => {
    const { app, projectId, directory } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { startDate: "2026-12-01", endDate: "2026-12-03" } });
    const item = (await createItem(app, projectId, { title: "已关闭任务", kind: "task", statusId: "completed", sprintId: sprint.id, estimatePts: 5 })).json().item;
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    db.prepare("UPDATE items SET created_at='2026-12-01T08:00:00.000Z',closed_at='2026-12-02T12:00:00.000Z' WHERE id=?").run(item.id);
    db.close();
    const result = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/burndown` });
    expect(result.json().days.map((day: { remainingCount: number }) => day.remainingCount)).toEqual([1, 1, 0]);
    expect(result.json().totals).toEqual({ count: 1, points: 5, missingEstimate: 0 });
  });

  it("变更日志按类型分组并按关闭时间升序", async () => {
    const { app, projectId, directory } = await setup();
    const release = (await createRelease(app, projectId)).json().release;
    const feature = (await createItem(app, projectId, { title: "新增能力", kind: "feature", statusId: "completed", releaseId: release.id })).json().item;
    const bug = (await createItem(app, projectId, { title: "修复问题", kind: "bug", statusId: "completed", releaseId: release.id })).json().item;
    const task = (await createItem(app, projectId, { title: "内部调整", kind: "task", statusId: "completed", releaseId: release.id })).json().item;
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    db.prepare("UPDATE items SET closed_at=CASE id WHEN ? THEN '2026-12-03T00:00:00.000Z' WHEN ? THEN '2026-12-01T00:00:00.000Z' ELSE '2026-12-02T00:00:00.000Z' END WHERE id IN (?,?,?)").run(feature.id, bug.id, feature.id, bug.id, task.id);
    db.close();
    const response = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/releases/${release.id}/changelog` });
    expect(response.json().groups.added.map((entry: { key: string }) => entry.key)).toEqual([feature.key]);
    expect(response.json().groups.fixed.map((entry: { key: string }) => entry.key)).toEqual([bug.key]);
    expect(response.json().groups.changed.map((entry: { key: string }) => entry.key)).toEqual([task.key]);
  });

  it("里程碑可按版本过滤", async () => {
    const { app, projectId } = await setup();
    const release = (await createRelease(app, projectId)).json().release;
    const url = `/api/v1/projects/${projectId}/milestones`;
    await app.inject({ method: "POST", url, payload: { name: "版本节点", releaseId: release.id } });
    await app.inject({ method: "POST", url, payload: { name: "未关联节点" } });
    const result = await app.inject({ method: "GET", url: `${url}?releaseId=${release.id}` });
    expect(result.json().milestones.map((entry: { name: string }) => entry.name)).toEqual(["版本节点"]);
  });

  it("速度报表同时统计承诺和完成的数量与点数", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const item = (await createItem(app, projectId, { title: "完成工作", kind: "task", statusId: "completed", sprintId: sprint.id, estimatePts: 3 })).json().item;
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { status: "completed", startDate: "2026-12-01", endDate: "2026-12-31" } });
    const result = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/reports/velocity` });
    expect(result.json().sprints[0]).toMatchObject({ committedCount: 1, committedPoints: 3, completedCount: 1, completedPoints: 3, missingEstimate: 0 });
    expect(item.key).toBeTruthy();
  });

  it("完成迭代后速度报表保留已结转条目的承诺范围", async () => {
    const { app, projectId, directory } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}`, payload: { startDate: "2026-12-01", endDate: "2026-12-02" } });
    const closed = (await createItem(app, projectId, { title: "已关闭", kind: "task", statusId: "completed", sprintId: sprint.id, estimatePts: 3 })).json().item;
    const carriedA = (await createItem(app, projectId, { title: "结转一", kind: "task", sprintId: sprint.id, estimatePts: 5 })).json().item;
    const carriedB = (await createItem(app, projectId, { title: "结转二", kind: "task", sprintId: sprint.id, estimatePts: 8 })).json().item;
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    db.prepare("UPDATE items SET created_at='2026-12-02T10:00:00.000Z',closed_at='2026-12-02T12:00:00.000Z' WHERE id=?").run(closed.id);
    db.prepare("UPDATE items SET created_at='2026-12-02T10:00:00.000Z' WHERE id IN (?,?)").run(carriedA.id, carriedB.id);
    db.close();
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/start` });
    const completed = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/sprints/${sprint.id}/complete`, payload: { carryTo: null } });
    expect(completed.json()).toMatchObject({ carried: 2, closed: 1 });
    const result = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/reports/velocity` });
    expect(result.json().sprints[0]).toMatchObject({ committedCount: 3, committedPoints: 16, completedCount: 1, completedPoints: 3, carriedCount: 2, missingEstimate: 0 });
  });

  it("条目支持挂载、过滤和摘除版本", async () => {
    const { app, projectId } = await setup();
    const release = (await createRelease(app, projectId)).json().release;
    const item = (await createItem(app, projectId, { title: "发布任务", kind: "task", releaseId: release.id })).json().item;
    const filtered = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items?releaseId=${release.id}` });
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/items/${item.key}`, payload: { version: 1, releaseId: null } });
    const detail = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` });
    const afterDetach = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items?releaseId=${release.id}` });
    expect(filtered.json().items).toHaveLength(1);
    expect(detail.json().item.release).toBeNull();
    expect(afterDetach.json().items).toHaveLength(0);
  });

  it("迭代和版本计数排除已归档条目", async () => {
    const { app, projectId } = await setup();
    const sprint = (await createSprint(app, projectId)).json().sprint;
    const release = (await createRelease(app, projectId)).json().release;
    await createItem(app, projectId, { title: "有效条目", kind: "task", sprintId: sprint.id, releaseId: release.id });
    const archived = (await createItem(app, projectId, { title: "归档条目", kind: "task", sprintId: sprint.id, releaseId: release.id })).json().item;
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items/${archived.key}/archive` });
    const sprints = (await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/sprints` })).json().sprints;
    const releases = (await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/releases` })).json().releases;
    expect([sprints[0].itemCount, releases[0].itemCount]).toEqual([1, 1]);
  });

  it("v5 项目库懒迁移后保留条目并记录最新 schema 版本", async () => {
    const { app, directory, projectId } = await setup();
    const item = (await createItem(app, projectId, { title: "迁移保留", kind: "task" })).json().item;
    const filename = join(directory, "projects", "test", "project.db");
    const database = openDatabase(filename);
    database.exec(
      "DROP TABLE roadmap_items; DROP TABLE roadmaps; DROP INDEX idx_items_start_date; ALTER TABLE items DROP COLUMN start_date; DROP TABLE doc_attachments; DROP TABLE doc_item_links; DROP TRIGGER project_docs_fts_ai; DROP TRIGGER project_docs_fts_ad; DROP TRIGGER project_docs_fts_au; DROP TABLE project_docs_fts; DROP TABLE project_docs; DROP INDEX idx_items_module; ALTER TABLE items DROP COLUMN module_id; DROP TABLE modules; DROP TABLE item_relations; DROP TABLE github_sync_logs; DROP TABLE github_item_links; DROP TABLE github_sync_config; DROP TABLE recurring_rules; DROP TABLE agent_change_snapshots; DROP TABLE item_references; DROP INDEX idx_items_parent; ALTER TABLE items DROP COLUMN parent_id; DROP TABLE attachments; DROP TABLE automation_rules; DROP TABLE item_templates; DROP TABLE item_field_values; DROP TABLE custom_fields; DROP TABLE milestones; ALTER TABLE sprints DROP COLUMN goal; ALTER TABLE releases DROP COLUMN notes; DROP TRIGGER items_fts_ai; DROP TRIGGER items_fts_ad; DROP TRIGGER items_fts_au; DROP TABLE items_fts; DROP INDEX idx_saved_views_name; DROP TABLE saved_views; DROP INDEX idx_items_sprint; DROP INDEX idx_items_release; ALTER TABLE items DROP COLUMN sprint_id; ALTER TABLE items DROP COLUMN release_id; ALTER TABLE sprints DROP COLUMN status; ALTER TABLE sprints DROP COLUMN start_date; ALTER TABLE sprints DROP COLUMN end_date; ALTER TABLE sprints DROP COLUMN created_at; ALTER TABLE releases DROP COLUMN status; ALTER TABLE releases DROP COLUMN target_date; ALTER TABLE releases DROP COLUMN released_at; ALTER TABLE releases DROP COLUMN created_at;",
    );
    database.pragma("user_version = 5");
    database.prepare("UPDATE meta SET value='5' WHERE key='schema_version'").run();
    database.close();
    const response = await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/${item.key}` });
    expect(response.statusCode).toBe(200);
    expect(response.json().item.title).toBe("迁移保留");
    const migrated = openDatabase(filename);
    expect(Number(migrated.pragma("user_version", { simple: true }))).toBe(CURRENT_SCHEMA_VERSION);
    migrated.close();
  });
});
