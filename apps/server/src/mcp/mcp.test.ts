import Database from "better-sqlite3";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DomainError } from "@kboard/shared";
import { MCP_AVAILABLE_ACTIONS, MCP_TOOLS } from "./tools.js";
import { McpToolService, type McpServices } from "./service.js";
import { McpTokenRepo } from "../repos/mcp-token-repo.js";
import { McpAuditRepo } from "../repos/mcp-audit-repo.js";
import { McpTokenService } from "../services/mcp-token-service.js";
import { createApp } from "../app.js";
import { openDatabase } from "../infra/database.js";
import { resolveWorkspace } from "../infra/workspace.js";
import { RegistryRepo } from "../repos/registry-repo.js";
import { ProjectStore } from "../repos/project-store.js";
import { ProjectDbRepo } from "../repos/project-db.js";
import { ProjectService } from "../services/project-service.js";
import { ItemRepo } from "../repos/item-repo.js";
import { ItemService } from "../services/item-service.js";
import { ActivityRepo } from "../repos/activity-repo.js";
import { EventBus } from "../infra/event-bus.js";
import { SlaRepo } from "../repos/sla-repo.js";
import { systemClock } from "../infra/clock.js";
import { closeFixtures, createFixture, exportBackup } from "../backup-test-support.js";
import { M5Repo } from "../repos/m5-repo.js";
import { M5Service } from "../services/m5-service.js";
import { SprintRepo } from "../repos/sprint-repo.js";
import { SprintService } from "../services/sprint-service.js";

const databases: Database.Database[] = [];
afterEach(() => databases.splice(0).forEach((database) => database.close()));

function setup() {
  const db = new Database(":memory:"); databases.push(db);
  db.exec(`CREATE TABLE mcp_tokens(id TEXT PRIMARY KEY,name TEXT NOT NULL,secret_hash TEXT NOT NULL,scope TEXT NOT NULL,projects TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT,last_used_at TEXT,use_count INTEGER NOT NULL DEFAULT 0,revoked_at TEXT);
    CREATE TABLE mcp_audit(id TEXT PRIMARY KEY,token_id TEXT,tool TEXT NOT NULL,action TEXT,project_id TEXT,target TEXT,ok INTEGER NOT NULL,error_code TEXT,duration_ms INTEGER NOT NULL,params TEXT,created_at TEXT NOT NULL);`);
  const tokenRepo = new McpTokenRepo(db); const tokenService = new McpTokenService(tokenRepo);
  const record = { id: "p_a", path: "projects/a", name: "项目甲", state: "active" as const, createdAt: "2026-01-01", lastOpenedAt: null };
  let actor: unknown;
  let patches = 0;
  const services = {
    projects: { list: () => [record], get: async () => ({ project: record, manifest: { statuses: [] } }) },
    items: {
      create: (_projectId: string, input: unknown, incomingActor: unknown) => { actor = incomingActor; return { id: "i1", key: "KB-1", ...input as object }; },
      getDetail: () => ({ key: "KB-1", labels: [] }), get: () => ({ key: "KB-1", version: 1 }), list: () => [], patch: () => { patches += 1; return {}; }, move: () => ({}), archive: () => undefined,
    },
    collaboration: { commentsFor: () => [], createComment: () => ({ id: "c1" }), checklistFor: () => [], addChecklist: () => ({ id: "cl1" }), listLabels: () => [] },
    search: { search: () => ({ items: [] }) },
    sprints: { list: () => [], start: (_pid: string, _id: string, incomingActor: unknown) => { actor = incomingActor; return {}; }, complete: () => ({}), burndown: () => ({ points: [] }) },
    releases: { list: () => [], release: () => ({}), changelog: () => ({ entries: [] }) },
    m5: { milestones: () => [], createMilestone: () => ({ id: "milestone-1" }), velocity: () => ({ sprints: [] }), distribution: () => ({ byKind: [] }) },
    views: { list: () => [] },
  } as unknown as McpServices;
  const warnings: string[] = [];
  const service = new McpToolService(services, tokenService, new McpAuditRepo(db), (warning) => warnings.push(warning));
  return { db, tokenRepo, tokenService, service, actor: () => actor, patches: () => patches, warnings, record };
}

async function createToken(context: ReturnType<typeof setup>, scope: "read" | "write" | "admin" = "write", projects: "*" | string[] = "*") {
  const created = await context.tokenService.create({ name: "测试代理", scope, projects });
  return { ...created, verified: await context.tokenService.verify(created.token) };
}

describe("MCP 工具面与令牌", () => {
  it("注册恰好 20 个工具", () => { expect(MCP_TOOLS).toHaveLength(20); });
  it("工具名称互不重复", () => { expect(new Set(MCP_TOOLS.map(([name]) => name)).size).toBe(20); });
  it("每个工具都有非空描述", () => { expect(MCP_TOOLS.every(([, description]) => description.length > 0)).toBe(true); });
  it("列出工具时包含完整名称和描述", () => { expect(setup().service.listTools()).toHaveLength(20); });
  it("项目速览返回项目与状态枚举", async () => { const c = setup(); const result = await c.service.call("kb_context", {}, null) as { projects: Array<{ statuses: string[] }> }; expect(result.projects[0]?.statuses).toContain("started"); });
  it("schema 自省列出 kind 枚举", async () => { const c = setup(); const result = await c.service.call("kb_schema", {}, null) as { enums: { kind: string[] } }; expect(result.enums.kind).toContain("bug"); });
  it("条目创建传入 Agent actor 与 token 名", async () => { const c = setup(); const token = await createToken(c); await c.service.call("kb_item", { action: "create", projectId: "p_a", title: "代理创建", kind: "task" }, token.verified); expect(c.actor()).toMatchObject({ type: "agent", id: "测试代理" }); });
  it("迭代开始通过 MCP 传入 Agent actor", async () => { const c = setup(); const token = await createToken(c); await c.service.call("kb_sprint", { action: "start", projectId: "p_a", id: "sprint-1" }, token.verified); expect(c.actor()).toMatchObject({ type: "agent", id: "测试代理" }); });
  it("sla 动作返回 totals 与 byProject", async () => { const c = setup(); const token = await createToken(c, "read"); const services = { reports: { sla: () => ({ totals: { bugs: 0 }, byProject: [] }) } } as unknown as McpServices; const service = new McpToolService({ ...({} as McpServices), ...services }, c.tokenService, new McpAuditRepo(c.db)); await expect(service.call("kb_metrics", { action: "sla", projectId: "p_a" }, token.verified)).resolves.toMatchObject({ totals: { bugs: 0 }, byProject: [] }); });
  it("MCP restore 要求 admin 且默认 dry_run，显式 dry_run=false 才恢复", async () => {
    const fixture = await createFixture("kanban-mcp-restore-");
    try {
      const tokenService = new McpTokenService(new McpTokenRepo(fixture.registry));
      const writeCreated = await tokenService.create({ name: "普通写代理", scope: "write", projects: [fixture.projectId] });
      const writeToken = await tokenService.verify(writeCreated.token);
      const adminCreated = await tokenService.create({ name: "恢复代理", scope: "admin", projects: [fixture.projectId] });
      const adminToken = await tokenService.verify(adminCreated.token);
      const repo = new RegistryRepo(fixture.registry);
      const m5 = new M5Service(new M5Repo(fixture.projects), systemClock);
      const sprints = new SprintService(new SprintRepo(fixture.projects), systemClock);
      const service = new McpToolService({
        projects: { get: async () => ({ project: {}, manifest: { slug: "alpha" } }) } as unknown as McpServices["projects"],
        m5,
        sprints,
        backups: fixture.backups,
      } as unknown as McpServices, tokenService, new McpAuditRepo(fixture.registry));
      const sprint = sprints.create(fixture.projectId, { name: "代理迭代" });
      const started = await service.call("kb_sprint", { action: "start", projectId: fixture.projectId, id: sprint.id }, writeToken) as { status: string };
      expect(started.status).toBe("active");
      const milestone = await service.call("kb_planning", { action: "milestone.create", projectId: fixture.projectId, name: "发布节点" }, writeToken) as { id: string };
      expect(fixture.database.prepare("SELECT name FROM milestones WHERE id=?").get(milestone.id)).toMatchObject({ name: "发布节点" });
      expect(fixture.database.prepare("SELECT COUNT(*) AS count FROM activities").get()).toMatchObject({ count: 0 });
      const backup = await exportBackup(fixture);
      fixture.database.prepare("UPDATE items SET title='修改后' WHERE id='item-1'").run();
      fixture.database.close();
      await fixture.app.close();
      await expect(service.call("kb_backup", { action: "restore", projectId: fixture.projectId, backupName: backup.name, dry_run: false }, writeToken)).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
      const preview = await service.call("kb_backup", { action: "restore", projectId: fixture.projectId, backupName: backup.name }, adminToken);
      expect(preview).toMatchObject({ dry_run: true, projectId: fixture.projectId, backupName: backup.name, counts: { items: 1 } });
      const result = await service.call("kb_backup", { action: "restore", projectId: fixture.projectId, backupName: backup.name, dry_run: false }, adminToken);
      expect(result).toMatchObject({ dry_run: false, projectId: fixture.projectId, slug: "alpha", counts: { items: 1 } });
      const restored = openDatabase(join(fixture.root, "projects", "alpha", "project.db"));
      try { expect((restored.prepare("SELECT title FROM items WHERE id='item-1'").get() as { title: string }).title).toBe("原始标题"); }
      finally { restored.close(); }
      expect(repo.get(fixture.projectId)?.state).toBe("active");
    } finally { await closeFixtures(); }
  });
  it("只读令牌拒绝 kb_backup export 与 kb_git sync", async () => {
    const c = setup();
    const readToken = await createToken(c, "read");
    const service = new McpToolService({
      ...({} as McpServices),
      backups: { list: async () => [], export: async () => ({}), verify: async () => ({}), preview: async () => ({}), restore: async () => ({}) },
      git: { sync: async () => ({}), commits: () => [], status: async () => ({}) },
    }, c.tokenService, new McpAuditRepo(c.db));
    await expect(service.call("kb_backup", { action: "export", projectId: "p_a" }, readToken.verified)).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
    await expect(service.call("kb_git", { action: "sync", projectId: "p_a" }, readToken.verified)).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });
  });
  it("异步工具抛错时审计记录 ok=0 且包含正确错误码", async () => {
    const c = setup();
    const token = await createToken(c);
    const service = new McpToolService({
      ...({} as McpServices),
      attachments: {
        list: () => [],
        upload: async () => { throw new DomainError("ITEM_NOT_FOUND", "条目不存在"); },
        delete: async () => ({ name: "", size: 0 }),
      },
    }, c.tokenService, new McpAuditRepo(c.db));
    const encoded = Buffer.from("boom").toString("base64");
    await expect(service.call("kb_attachment", { action: "upload", projectId: "p_a", key: "KB-404", name: "fail.txt", mime: "text/plain", data: encoded }, token.verified)).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" });
    const row = c.db.prepare("SELECT ok,error_code FROM mcp_audit ORDER BY rowid DESC LIMIT 1").get() as { ok: number; error_code: string | null };
    expect(row).toEqual({ ok: 0, error_code: "ITEM_NOT_FOUND" });
  });
  it("只读令牌拒绝条目创建", async () => { const c = setup(); const token = await createToken(c, "read"); await expect(c.service.call("kb_item", { action: "create", projectId: "p_a", title: "禁止" }, token.verified)).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" }); });
  it("无令牌不能写入", async () => { const c = setup(); await expect(c.service.call("kb_item", { action: "archive", projectId: "p_a", key: "KB-1" }, null)).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" }); });
  it("写令牌可执行只读查询", async () => { const c = setup(); const token = await createToken(c); await expect(c.service.call("kb_item", { action: "get", projectId: "p_a", key: "KB-1" }, token.verified)).resolves.toMatchObject({ key: "KB-1" }); });
  it("项目白名单拒绝其他项目", async () => { const c = setup(); const token = await createToken(c, "write", ["p_a"]); await expect(c.service.call("kb_item", { action: "get", projectId: "p_b", key: "KB-1" }, token.verified)).rejects.toMatchObject({ code: "FORBIDDEN_PROJECT" }); });
  it("未实现动作抛出 NOT_IMPLEMENTED 并列出动作", async () => { const c = setup(); const token = await createToken(c); await expect(c.service.call("kb_link", { action: "create", projectId: "p_a" }, token.verified)).rejects.toMatchObject({ code: "NOT_IMPLEMENTED", availableActions: [] }); });
  it("未知工具动作错误保留可用动作", async () => { const c = setup(); const token = await createToken(c); await expect(c.service.call("kb_item", { action: "restore", projectId: "p_a" }, token.verified)).rejects.toMatchObject({ code: "NOT_IMPLEMENTED", availableActions: MCP_AVAILABLE_ACTIONS.kb_item }); });
  it("每次成功工具调用写入审计", async () => { const c = setup(); await c.service.call("kb_schema", {}, null); expect((c.db.prepare("SELECT count(*) AS count FROM mcp_audit").get() as { count: number }).count).toBe(1); });
  it("审计摘要剔除正文", async () => { const c = setup(); await c.service.call("kb_schema", { body: "不可入审计" }, null); const row = c.db.prepare("SELECT params FROM mcp_audit").get() as { params: string }; expect(row.params).not.toContain("不可入审计"); });
  it("附件 upload/delete 分发并在审计中剔除 base64，只留文件名和大小", async () => {
    const c = setup(); const token = await createToken(c);
    const calls: string[] = [];
    const service = new McpToolService({ ...({} as McpServices), attachments: {
      list: () => [],
      upload: async (_pid, key, input) => { calls.push(`upload:${key}:${input.name}:${input.data.toString("utf8")}`); return { id: "att-1", name: input.name }; },
      delete: async (_pid, id) => { calls.push(`delete:${id}`); return { name: "note.txt", size: 14 }; },
    } }, c.tokenService, new McpAuditRepo(c.db));
    const secret = Buffer.from("secret payload").toString("base64");
    await service.call("kb_attachment", { action: "upload", projectId: "p_a", key: "KB-1", name: "note.txt", mime: "text/plain", data: secret }, token.verified);
    await service.call("kb_attachment", { action: "delete", projectId: "p_a", attachmentId: "att-1" }, token.verified);
    expect(calls).toEqual(["upload:KB-1:note.txt:secret payload", "delete:att-1"]);
    const rows = c.db.prepare("SELECT action,params FROM mcp_audit ORDER BY rowid").all() as Array<{ action: string; params: string }>;
    expect(rows[0]?.params).toContain('"name":"note.txt"');
    expect(rows[0]?.params).toContain('"size":14');
    expect(rows[1]?.params).toContain('"name":"note.txt"');
    expect(rows[1]?.params).toContain('"size":14');
    expect(rows.map((row) => row.params).join(" ")).not.toContain(secret);
  });
  it("附件 MCP upload 拒绝非法 base64", async () => {
    const c = setup(); const token = await createToken(c);
    const service = new McpToolService({ ...({} as McpServices), attachments: {
      list: () => [], upload: async () => ({}), delete: async () => ({ name: "", size: 0 }),
    } }, c.tokenService, new McpAuditRepo(c.db));
    await expect(service.call("kb_attachment", { action: "upload", projectId: "p_a", key: "KB-1", name: "note.txt", mime: "text/plain", data: "!!!" }, token.verified)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
  it("审计写失败只记录警告且不影响工具结果", async () => { const c = setup(); c.db.exec("DROP TABLE mcp_audit"); await expect(c.service.call("kb_schema", {}, null)).resolves.toBeDefined(); expect(c.warnings).toHaveLength(1); });
  it("令牌格式为 kb_12位_32位", async () => { const c = setup(); const token = await c.tokenService.create({ name: "格式", scope: "read" }); expect(token.token).toMatch(/^kb_[a-f0-9]{12}_[a-f0-9]{32}$/); });
  it("数据库只保存盐与 scrypt 哈希", async () => { const c = setup(); const token = await c.tokenService.create({ name: "哈希", scope: "read" }); const row = c.db.prepare("SELECT secret_hash FROM mcp_tokens").get() as { secret_hash: string }; expect(row.secret_hash).not.toContain(token.token); expect(row.secret_hash).toContain(":"); });
  it("校验返回令牌 scope 与项目范围", async () => { const c = setup(); const token = await createToken(c, "admin", ["p_a"]); expect(token.verified).toMatchObject({ scope: "admin", projects: ["p_a"] }); });
  it("过期令牌被拒绝", async () => { const c = setup(); const created = await c.tokenService.create({ name: "过期", scope: "read", expiresAt: "2000-01-01T00:00:00.000Z" }); await expect(c.tokenService.verify(created.token)).rejects.toMatchObject({ code: "TOKEN_INVALID" }); });
  it("吊销令牌被拒绝", async () => { const c = setup(); const created = await c.tokenService.create({ name: "吊销", scope: "read" }); c.tokenService.revoke(created.tokenId); await expect(c.tokenService.verify(created.token)).rejects.toMatchObject({ code: "TOKEN_INVALID" }); });
  it("令牌验证使用稳定的领域错误", async () => { const c = setup(); await expect(c.tokenService.verify("bad")).rejects.toBeInstanceOf(DomainError); });
  it("批量更新默认 dry_run 且不调用写服务", async () => { const c = setup(); const token = await createToken(c); const result = await c.service.call("kb_bulk", { action: "bulk_update", projectId: "p_a", keys: ["KB-1"], changes: { title: "预览" } }, token.verified); expect(result).toMatchObject({ dry_run: true }); expect(c.patches()).toBe(0); });
  it("真实项目中创建令牌、发现工具、读取上下文并记录 Agent 活动", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kboard-mcp-"));
    const registry = new Database(join(directory, "registry.db"));
    const app = createApp({ registry, workspaceRoot: directory, logger: false });
    try {
      await app.ready();
      const createdProject = await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "MCP 验证", slug: "mcp-check", keyPrefix: "MC" } });
      const projectId = createdProject.json().project.id as string;
      const registryRepo = new RegistryRepo(registry); const projectStore = new ProjectStore(resolveWorkspace(directory));
      const projectDb = new ProjectDbRepo(registryRepo, projectStore); const projectService = new ProjectService(registryRepo, projectStore, projectDb);
      const tokenService = new McpTokenService(new McpTokenRepo(registry));
      const createdToken = await tokenService.create({ name: "手工验证", scope: "write", projects: [projectId] });
      const verified = await tokenService.verify(createdToken.token);
      const mcp = new McpToolService({
        projects: projectService,
        items: new ItemService(new ItemRepo(projectDb), systemClock, new ActivityRepo(), new EventBus(), new SlaRepo(projectDb)),
        collaboration: {} as McpServices["collaboration"], search: {} as McpServices["search"],
        sprints: { list: () => [] } as unknown as McpServices["sprints"], releases: {} as McpServices["releases"],
        m5: {} as McpServices["m5"], views: {} as McpServices["views"],
      }, tokenService, new McpAuditRepo(registry));
      expect(mcp.listTools()).toHaveLength(20);
      const context = await mcp.call("kb_context", {}, verified) as { projects: unknown[] };
      expect(context.projects).toHaveLength(1);
      const item = await mcp.call("kb_item", { action: "create", projectId, title: "Agent 条目", kind: "task" }, verified) as { key: string };
      expect(item.key).toBe("MC-1");
      const projectDatabase = openDatabase(join(directory, "projects", "mcp-check", "project.db"));
      try {
        const activity = projectDatabase.prepare("SELECT actor_type,actor_id FROM activities WHERE verb='item.created'").get() as { actor_type: string; actor_id: string };
        expect(activity).toEqual({ actor_type: "agent", actor_id: "mcp:手工验证" });
      } finally { projectDatabase.close(); }
    } finally {
      await app.close(); registry.close(); await rm(directory, { recursive: true, force: true });
    }
  });
});
