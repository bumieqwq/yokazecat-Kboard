import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeFixtures, createFixture } from "./backup-test-support.js";

const run = promisify(execFile);
const folders: string[] = [];
function prepareItemSequence(fixture: Awaited<ReturnType<typeof createFixture>>): void {
  fixture.database.prepare("UPDATE counters SET value=1 WHERE name='item_seq'").run();
}
afterEach(async () => {
  await closeFixtures();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

describe("SLA 与 Git API 集成", () => {
  it("创建阻断缺陷后从创建时刻显示两个截止时间", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const created = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "阻断问题", kind: "bug", severity: 1 } });
    expect(created.statusCode, JSON.stringify(created.json())).toBe(201);
    const item = created.json().item;
    expect(item.slaResponseDue).toBe("2026-12-02T04:00:00.000Z");
    expect(item.slaResolveDue).toBe("2026-12-03T00:00:00.000Z");
    const detail = await fixture.app.inject({ method: "GET", url: `/api/v1/projects/${fixture.projectId}/items/${item.key}` });
    expect(detail.json().item.sla.severity).toBe(1);
  });
  it("非缺陷和未分级缺陷都不返回 SLA", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const task = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "任务", kind: "task" } });
    const bug = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "未分级", kind: "bug" } });
    expect(task.json().item.severity).toBeNull();
    expect(bug.json().item.slaResponseDue).toBeNull();
  });
  it("更新严重度时按原创建时间重算", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const item = (await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "问题", kind: "bug", severity: 2 } })).json().item;
    fixture.advance(60 * 60 * 1000);
    const response = await fixture.app.inject({ method: "PATCH", url: `/api/v1/projects/${fixture.projectId}/items/${item.key}`, payload: { severity: 1, version: item.version } });
    expect(response.json().item.slaResponseDue).toBe("2026-12-02T04:00:00.000Z");
  });
  it("首次评论会写入首响时间", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const item = (await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "问题", kind: "bug", severity: 1 } })).json().item;
    const response = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items/${item.key}/comments`, payload: { body: "已收到" } });
    expect(response.statusCode).toBe(201);
    expect(fixture.database.prepare("SELECT first_response_at AS value FROM items WHERE key=?").get(item.key)).toEqual({ value: "2026-12-02T00:00:00.000Z" });
  });
  it("首次进入 started 会写入首响时间", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const item = (await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "问题", kind: "bug", severity: 1 } })).json().item;
    const response = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items/${item.key}/move`, payload: { statusId: "started" } });
    expect(response.statusCode).toBe(200);
    expect(fixture.database.prepare("SELECT first_response_at AS value FROM items WHERE key=?").get(item.key)).toEqual({ value: "2026-12-02T00:00:00.000Z" });
  });
  it("更新策略后返回新值并拒绝越界分钟数", async () => {
    const fixture = await createFixture();
    const url = `/api/v1/projects/${fixture.projectId}/sla-policy`;
    const updated = await fixture.app.inject({ method: "PUT", url, payload: { severity: 1, responseMinutes: 60, resolveMinutes: 120 } });
    expect(updated.json().policy.responseMinutes).toBe(60);
    const invalid = await fixture.app.inject({ method: "PUT", url, payload: { severity: 1, responseMinutes: 0, resolveMinutes: 120 } });
    expect([invalid.statusCode, invalid.json().code]).toEqual([400, "SLA_POLICY_INVALID"]);
  });
  it("未配置 Git 时同步返回稳定错误且条目仍可读取", async () => {
    const fixture = await createFixture();
    const response = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/git/sync` });
    expect([response.statusCode, response.json().code]).toEqual([400, "GIT_NOT_CONFIGURED"]);
    expect((await fixture.app.inject({ method: "GET", url: `/api/v1/projects/${fixture.projectId}/items` })).statusCode).toBe(200);
  });
  it("临时仓库含 KEY 的提交可同步并重复同步不重复", async () => {
    const fixture = await createFixture();
    const repo = await mkdtemp(join(tmpdir(), "kanban-sync-"));
    folders.push(repo);
    await run("git", ["init", repo], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "config", "user.name", "离线测试"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "config", "user.email", "test@example.invalid"], { shell: false, windowsHide: true });
    await writeFile(join(repo, "change.txt"), "test");
    await run("git", ["-C", repo, "add", "change.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "commit", "-m", "KB-1 修复缺陷"], { shell: false, windowsHide: true });
    await writeFile(join(repo, "note.txt"), "unlinked");
    await run("git", ["-C", repo, "add", "note.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "commit", "-m", "更新构建说明"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "checkout", "-b", "KB-1-feature"], { shell: false, windowsHide: true });
    await fixture.app.inject({ method: "PATCH", url: `/api/v1/projects/${fixture.projectId}`, payload: { git: { enabled: true, repoPath: repo } } });
    const endpoint = `/api/v1/projects/${fixture.projectId}/git/sync`;
    const firstSync = await fixture.app.inject({ method: "POST", url: endpoint });
    expect(firstSync.json()).toMatchObject({ scanned: 2, linked: 2, skipped: 1 });
    const secondSync = await fixture.app.inject({ method: "POST", url: endpoint });
    expect(secondSync.json()).toMatchObject({ scanned: 0, linked: 0, skipped: 0 });
    const commits = await fixture.app.inject({ method: "GET", url: `/api/v1/projects/${fixture.projectId}/items/KB-1/commits` });
    expect(commits.json().commits).toHaveLength(2);
    expect(commits.json().commits).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "commit", title: "KB-1 修复缺陷" }),
      expect.objectContaining({ kind: "branch", branch: "KB-1-feature" }),
    ]));
  });
  it("分支头变化后更新唯一分支引用及时间", async () => {
    const fixture = await createFixture();
    const repo = await mkdtemp(join(tmpdir(), "kanban-sync-"));
    folders.push(repo);
    await run("git", ["init", repo], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "config", "user.name", "离线测试"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "config", "user.email", "test@example.invalid"], { shell: false, windowsHide: true });
    await writeFile(join(repo, "change.txt"), "first");
    await run("git", ["-C", repo, "add", "change.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "commit", "-m", "KB-1 初始提交"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "branch", "KB-1-feature"], { shell: false, windowsHide: true });
    await fixture.app.inject({ method: "PATCH", url: `/api/v1/projects/${fixture.projectId}`, payload: { git: { enabled: true, repoPath: repo } } });
    const endpoint = `/api/v1/projects/${fixture.projectId}/git/sync`;
    await fixture.app.inject({ method: "POST", url: endpoint });
    const first = fixture.database.prepare("SELECT sha,committed_at AS committedAt FROM git_refs WHERE item_id='item-1' AND kind='branch'").get() as { sha: string; committedAt: string };
    expect(first.sha).toBe("branch:KB-1-feature");
    fixture.advance(60_000);
    await writeFile(join(repo, "change.txt"), "second");
    await run("git", ["-C", repo, "add", "change.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", repo, "commit", "-m", "KB-1 后续提交"], { shell: false, windowsHide: true });
    await fixture.app.inject({ method: "POST", url: endpoint });
    const branches = fixture.database.prepare("SELECT sha,committed_at AS committedAt FROM git_refs WHERE item_id='item-1' AND kind='branch'").all() as Array<{ sha: string; committedAt: string }>;
    expect(branches).toHaveLength(1);
    expect(branches[0]?.sha).toBe("branch:KB-1-feature");
    expect(branches[0]?.committedAt).not.toBe(first.committedAt);
  });
  it("归档后的超期缺陷不再出现在超期列表", async () => {
    const fixture = await createFixture();
    prepareItemSequence(fixture);
    const item = (await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items`, payload: { title: "超期缺陷", kind: "bug", severity: 1 } })).json().item;
    fixture.database.prepare("UPDATE items SET sla_resolve_due=? WHERE key=?").run("2026-12-01T00:00:00.000Z", item.key);
    const overdueUrl = `/api/v1/projects/${fixture.projectId}/sla/overdue`;
    expect((await fixture.app.inject({ method: "GET", url: overdueUrl })).json().items.map((entry: { key: string }) => entry.key)).toContain(item.key);
    await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/items/${item.key}/archive` });
    expect((await fixture.app.inject({ method: "GET", url: overdueUrl })).json().items.map((entry: { key: string }) => entry.key)).not.toContain(item.key);
  });
  it("无效仓库路径返回 GIT_REPO_INVALID", async () => {
    const fixture = await createFixture();
    await fixture.app.inject({ method: "PATCH", url: `/api/v1/projects/${fixture.projectId}`, payload: { git: { enabled: true, repoPath: join(fixture.root, "missing") } } });
    const response = await fixture.app.inject({ method: "POST", url: `/api/v1/projects/${fixture.projectId}/git/sync` });
    expect([response.statusCode, response.json().code]).toEqual([400, "GIT_REPO_INVALID"]);
  });
});
