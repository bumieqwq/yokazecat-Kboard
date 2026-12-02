import { rm } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { afterEach, describe, expect, it } from "vitest";
import { closeFixtures, createFixture } from "./backup-test-support.js";
import { RegistryRepo } from "./repos/registry-repo.js";
import { InboxRepo } from "./repos/inbox-repo.js";
import { InboxService } from "./services/inbox-service.js";

afterEach(async () => closeFixtures());
const preparedFixtures = new WeakSet<object>();

async function createBug(fixture: Awaited<ReturnType<typeof createFixture>>, projectId: string, title: string, severity = 1) {
  if (projectId === fixture.projectId && !preparedFixtures.has(fixture)) {
    fixture.database.prepare("UPDATE counters SET value=1 WHERE name='item_seq'").run();
    preparedFixtures.add(fixture);
  }
  const response = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items`, payload: { title, kind: "bug", severity } });
  expect(response.statusCode).toBe(201);
  return response.json().item as { key: string; id: string; severity: number; createdAt: string };
}

async function createProject(fixture: Awaited<ReturnType<typeof createFixture>>, slug: string) {
  const response = await fixture.app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: `项目${slug}`, slug } });
  expect(response.statusCode).toBe(201);
  return response.json().project.id as string;
}

describe("缺陷收件箱与 SLA 报表", () => {
  it("1 跨项目聚合并附带项目名", async () => {
    const f = await createFixture(); const other = await createProject(f, "beta");
    await createBug(f, f.projectId, "甲缺陷"); await createBug(f, other, "乙缺陷");
    const result = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs" })).json();
    expect(result.items.map((item: { title: string; projectName: string }) => [item.title, item.projectName])).toEqual(expect.arrayContaining([["甲缺陷", "Alpha"], ["乙缺陷", "项目beta"]]));
  });
  it("2 默认排除已关闭缺陷", async () => {
    const f = await createFixture(); const item = await createBug(f, f.projectId, "关闭缺陷");
    f.database.prepare("UPDATE items SET closed_at=? WHERE key=?").run(f.now().toISOString(), item.key);
    const open = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?state=open&refresh=1" })).json();
    const all = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?state=all&refresh=1" })).json();
    expect(open.items.some((entry: { key: string }) => entry.key === item.key)).toBe(false);
    expect(all.items.some((entry: { key: string }) => entry.key === item.key)).toBe(true);
  });
  it("3 overdue 只返回超期条目", async () => {
    const f = await createFixture(); const overdue = await createBug(f, f.projectId, "超期"); await createBug(f, f.projectId, "正常");
    f.database.prepare("UPDATE items SET sla_response_due=?,sla_resolve_due=? WHERE key=?").run("2026-12-01T00:00:00.000Z", "2026-12-03T00:00:00.000Z", overdue.key);
    const items = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?state=overdue&refresh=1" })).json().items as Array<{ key: string }>;
    expect(items.map((entry) => entry.key)).toContain(overdue.key); expect(items).toHaveLength(1);
  });
  it("4 按严重度过滤", async () => {
    const f = await createFixture(); await createBug(f, f.projectId, "一级", 1); await createBug(f, f.projectId, "三级", 3);
    const items = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?severity=3&refresh=1" })).json().items as Array<{ severity: number }>;
    expect(items.map((entry) => entry.severity)).toEqual([3]);
  });
  it("5 按项目过滤", async () => {
    const f = await createFixture(); const other = await createProject(f, "gamma"); await createBug(f, f.projectId, "甲"); await createBug(f, other, "乙");
    const items = (await f.app.inject({ method: "GET", url: `/api/v1/inbox/bugs?projectId=${other}&refresh=1` })).json().items as Array<{ projectId: string }>;
    expect(items.map((entry) => entry.projectId)).toEqual([other]);
  });
  it("6 排序先按 SLA 严重度再按解决截止", async () => {
    const f = await createFixture(); const late = await createBug(f, f.projectId, "风险稍晚"); const early = await createBug(f, f.projectId, "风险较早"); const breached = await createBug(f, f.projectId, "已超期");
    f.database.prepare("UPDATE items SET sla_response_due=?,sla_resolve_due=? WHERE key=?").run("2026-12-02T03:00:00.000Z", "2026-12-03T00:00:00.000Z", late.key);
    f.database.prepare("UPDATE items SET sla_response_due=?,sla_resolve_due=? WHERE key=?").run("2026-12-02T03:00:00.000Z", "2026-12-02T12:00:00.000Z", early.key);
    f.database.prepare("UPDATE items SET sla_response_due=?,sla_resolve_due=? WHERE key=?").run("2026-12-01T00:00:00.000Z", "2026-12-04T00:00:00.000Z", breached.key);
    const keys = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" })).json().items.map((entry: { key: string }) => entry.key) as string[];
    expect(keys.slice(0, 3)).toEqual([breached.key, early.key, late.key]);
  });
  it("7 limit 最大截断 500", async () => {
    const f = await createFixture();
    for (let index = 0; index < 501; index += 1) await createBug(f, f.projectId, `缺陷${index}`);
    const response = await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?limit=500&refresh=1" });
    expect(response.json().items).toHaveLength(500);
    expect((await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?limit=501&refresh=1" })).json().items).toHaveLength(500);
  });
  it("8 单项目目录丢失仍返回其他项目并给 warning", async () => {
    const f = await createFixture(); const broken = await createProject(f, "lost"); await createBug(f, f.projectId, "幸存");
    await rm(join(f.root, "projects", "lost"), { recursive: true, force: true });
    const result = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" })).json();
    expect(result.items.some((entry: { title: string }) => entry.title === "幸存")).toBe(true);
    expect(result.warnings.some((entry: { projectId: string }) => entry.projectId === broken)).toBe(true);
  });
  it("9 五秒内缓存返回相同结果对象", async () => {
    const f = await createFixture(); await createBug(f, f.projectId, "首条");
    const first = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs" })).json();
    await createBug(f, f.projectId, "缓存期间新增");
    const second = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs" })).json();
    expect(second.items).toHaveLength(first.items.length);
  });
  it("10 refresh 绕过缓存重新扇出", async () => {
    const f = await createFixture(); await createBug(f, f.projectId, "首条");
    await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs" }); await createBug(f, f.projectId, "新条");
    expect((await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" })).json().items).toHaveLength(2);
  });
  it("11 报表正确统计缺陷、首响与关闭总数", async () => {
    const f = await createFixture(); const one = await createBug(f, f.projectId, "已响应"); const two = await createBug(f, f.projectId, "已关闭");
    f.database.prepare("UPDATE items SET first_response_at=?,closed_at=? WHERE key=?").run("2026-12-02T01:00:00.000Z", "2026-12-02T02:00:00.000Z", one.key);
    f.database.prepare("UPDATE items SET closed_at=? WHERE key=?").run("2026-12-02T03:00:00.000Z", two.key);
    const totals = (await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?from=2026-12-02&to=2026-12-02" })).json().totals;
    expect([totals.bugs, totals.responded, totals.resolved]).toEqual([2, 1, 2]);
  });
  it("12 按时和超时首响及解决样本按口径计数", async () => {
    const f = await createFixture(); const met = await createBug(f, f.projectId, "按时"); const breached = await createBug(f, f.projectId, "超时");
    f.database.prepare("UPDATE items SET first_response_at=?,closed_at=? WHERE key=?").run("2026-12-02T01:00:00.000Z", "2026-12-02T02:00:00.000Z", met.key);
    f.database.prepare("UPDATE items SET first_response_at=?,closed_at=? WHERE key=?").run("2026-12-02T05:00:00.000Z", "2026-12-03T01:00:00.000Z", breached.key);
    const totals = (await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?from=2026-12-02&to=2026-12-02" })).json().totals;
    expect([totals.responseMet, totals.responseBreached, totals.resolveMet, totals.resolveBreached]).toEqual([1, 1, 1, 1]);
  });
  it("13 平均分钟正确且无样本为 null", async () => {
    const f = await createFixture(); const item = await createBug(f, f.projectId, "有响应");
    f.database.prepare("UPDATE items SET first_response_at=? WHERE key=?").run("2026-12-02T01:30:00.000Z", item.key);
    const totals = (await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?from=2026-12-02&to=2026-12-02" })).json().totals;
    expect(totals.avgResponseMinutes).toBe(90); expect(totals.avgResolveMinutes).toBeNull();
  });
  it("14 日期范围外的缺陷不计入", async () => {
    const f = await createFixture(); await createBug(f, f.projectId, "范围内"); const old = await createBug(f, f.projectId, "范围外");
    f.database.prepare("UPDATE items SET created_at=? WHERE key=?").run("2026-10-01T00:00:00.000Z", old.key);
    expect((await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?from=2026-12-02&to=2026-12-02" })).json().totals.bugs).toBe(1);
  });
  it("14a 报表日期范围按本地日边界过滤", async () => {
    const f = await createFixture(); const todayBug = await createBug(f, f.projectId, "本地今天零点半"); const yesterdayBug = await createBug(f, f.projectId, "本地昨天晚间");
    const now = f.now();
    const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const todayStart = new Date(`${localToday}T00:00:00`);
    const yesterdayLate = new Date(todayStart.getTime() - 30 * 60 * 1000);
    const todayEarly = new Date(todayStart.getTime() + 30 * 60 * 1000);
    f.database.prepare("UPDATE items SET created_at=? WHERE key=?").run(yesterdayLate.toISOString(), yesterdayBug.key);
    f.database.prepare("UPDATE items SET created_at=? WHERE key=?").run(todayEarly.toISOString(), todayBug.key);
    const totals = (await f.app.inject({ method: "GET", url: `/api/v1/reports/sla?from=${localToday}&to=${localToday}` })).json().totals;
    expect(totals.bugs).toBe(1);
  });
  it("15 空项目返回空收件箱与零值报表", async () => {
    const f = await createFixture();
    expect((await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" })).json().items).toEqual([]);
    expect((await f.app.inject({ method: "GET", url: "/api/v1/reports/sla" })).json().totals.bugs).toBe(0);
  });
  it("16 项目恢复锁定时跳过并给 warning", async () => {
    const f = await createFixture(); const unlock = f.projects.lockForRestore(f.projectId);
    try {
      const service = new InboxService(new RegistryRepo(f.registry), new InboxRepo(f.projects), { now: f.now });
      expect(service.list({ state: "open", limit: 100, refresh: "1" }).warnings).toHaveLength(1);
    } finally { unlock(); }
  });
  it("17 十项目扇出在 800ms 内完成并打印实测时间", async () => {
    const f = await createFixture();
    for (let index = 0; index < 9; index += 1) await createProject(f, `perf-${index}`);
    const started = performance.now();
    const response = await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" });
    const elapsed = performance.now() - started;
    process.stdout.write(`十项目收件箱实测 ${elapsed.toFixed(2)} ms\n`);
    expect(response.statusCode).toBe(200); expect(elapsed).toBeLessThan(800);
  });
  it("18 严格 query schema 拒绝未知参数", async () => {
    const f = await createFixture();
    expect((await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?unexpected=1" })).statusCode).toBe(400);
    expect((await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?unexpected=1" })).statusCode).toBe(400);
  });
  it("19 两项目缺陷可见且修改严重度同步反映到收件箱与报表", async () => {
    const f = await createFixture(); const other = await createProject(f, "delta");
    const changed = await createBug(f, f.projectId, "需升级", 3); await createBug(f, other, "另一个项目", 2);
    const patch = await f.app.inject({ method: "PATCH", url: `/api/v1/projects/${f.projectId}/items/${changed.key}`, payload: { severity: 1, version: 1 } });
    expect(patch.statusCode).toBe(200);
    const inbox = (await f.app.inject({ method: "GET", url: "/api/v1/inbox/bugs?refresh=1" })).json().items as Array<{ projectId: string; key: string; severity: number }>;
    expect(inbox).toHaveLength(2); expect(inbox.find((entry) => entry.key === changed.key)?.severity).toBe(1);
    const report = (await f.app.inject({ method: "GET", url: "/api/v1/reports/sla?from=2026-12-02&to=2026-12-02" })).json();
    expect(report.bySeverity.map((entry: { severity: number }) => entry.severity)).toEqual([1, 2]);
  });
});
