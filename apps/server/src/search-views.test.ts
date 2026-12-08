import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { CURRENT_SCHEMA_VERSION } from "./repos/project-db.js";
import { openDatabase } from "./infra/database.js";

const directories: string[] = [];
const apps: FastifyInstance[] = [];
const registries: Database.Database[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((database) => database.close());
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-search-views-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  apps.push(app);
  await app.ready();
  const one = await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "项目甲", slug: "alpha" } });
  const projectId = one.json().project.id as string;
  return { app, directory, projectId };
}

async function makeItem(app: FastifyInstance, projectId: string, title: string, body = "正文内容") {
  const response = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items`, payload: { title, body, kind: "task" } });
  expect(response.statusCode).toBe(201);
  return response.json().item as { id: string; key: string; title: string };
}

function search(app: FastifyInstance, projectId: string, query: string) {
  return app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/search${query ? `?${query}` : ""}` });
}

describe("搜索与保存视图 API", () => {
  it("三字中文可命中标题和正文", async () => {
    const { app, projectId } = await setup();
    const title = await makeItem(app, projectId, "登录超时重试");
    const body = await makeItem(app, projectId, "另一个问题", "支付回调丢单需要排查");
    const result = (await search(app, projectId, "q=登录超时")).json().items;
    const bodyResult = (await search(app, projectId, "q=%E6%94%AF%E4%BB%98%E5%9B%9E")).json().items;
    expect(result.map((item: { key: string }) => item.key)).toContain(title.key);
    expect(bodyResult.map((item: { key: string }) => item.key)).toContain(body.key);
  });

  it("两字中文回退 LIKE 并命中", async () => {
    const { app, projectId } = await setup();
    const item = await makeItem(app, projectId, "登录超时");
    expect((await search(app, projectId, "q=%E7%99%BB%E5%BD%95")).json().items[0].key).toBe(item.key);
  });

  it("英文查询命中", async () => {
    const { app, projectId } = await setup();
    const item = await makeItem(app, projectId, "authentication timeout");
    expect((await search(app, projectId, "q=authentication")).json().items[0].key).toBe(item.key);
  });

  it("引号和特殊字符安全处理", async () => {
    const { app, projectId } = await setup();
    await makeItem(app, projectId, '他说"你好"，检查 * MATCH');
    const response = await search(app, projectId, `q=${encodeURIComponent('他说"你好"')}`);
    expect(response.statusCode).toBe(200);
    expect(response.json().items).toHaveLength(1);
    expect((await search(app, projectId, `q=${encodeURIComponent('" OR *')}`)).statusCode).toBe(200);
  });

  it("状态和标签组合过滤采用 AND", async () => {
    const { app, projectId } = await setup();
    const item = await makeItem(app, projectId, "目标过滤条目");
    const label = (await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/labels`, payload: { name: "紧急", color: "#ff0000" } })).json().label;
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items/${item.key}/labels`, payload: { labelId: label.id, action: "attach" } });
    const both = await search(app, projectId, `statusId=backlog&labelId=${label.id}`);
    const wrong = await search(app, projectId, `statusId=started&labelId=${label.id}`);
    expect(both.json().items.map((row: { key: string }) => row.key)).toContain(item.key);
    expect(wrong.json().items).toHaveLength(0);
  });

  it("归档条目默认排除且可显式包含", async () => {
    const { app, projectId } = await setup();
    const item = await makeItem(app, projectId, "归档搜索词");
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items/${item.key}/archive` });
    expect((await search(app, projectId, "q=归档搜索")).json().items).toHaveLength(0);
    expect((await search(app, projectId, "q=归档搜索&includeArchived=true")).json().items).toHaveLength(1);
  });

  it("limit 截断到 200", async () => {
    const { app, projectId, directory } = await setup();
    const database = openDatabase(join(directory, "projects", "alpha", "project.db"));
    const now = new Date().toISOString();
    const insert = database.prepare("INSERT INTO items(id,seq,key,kind,title,body,status_id,priority,rank,version,created_at,updated_at) VALUES(?,?,?,?,?,'', 'backlog',0,?,1,?,?)");
    database.transaction(() => { for (let i = 1; i <= 205; i += 1) insert.run(`limit-${i}`, i, `LM-${i}`, "task", "limit测试", String(i).padStart(6, "0"), now, now); })();
    database.close();
    const result = await search(app, projectId, "q=limit%E6%B5%8B%E8%AF%95&limit=999");
    expect(result.statusCode).toBe(200);
    expect(result.json().items).toHaveLength(200);
  });

  it("标题更新后索引同步新旧词", async () => {
    const { app, projectId } = await setup();
    const item = await makeItem(app, projectId, "原始标题关键词");
    await app.inject({ method: "PATCH", url: `/api/v1/projects/${projectId}/items/${item.key}`, payload: { version: 1, title: "更新标题关键词" } });
    expect((await search(app, projectId, "q=%E6%9B%B4%E6%96%B0%E6%A0%87%E9%A2%98")).json().items).toHaveLength(1);
    expect((await search(app, projectId, "q=%E5%8E%9F%E5%A7%8B%E6%A0%87%E9%A2%98")).json().items).toHaveLength(0);
  });

  it("归档默认排除且物理删除同步清除索引", async () => {
    const { app, projectId, directory } = await setup();
    const item = await makeItem(app, projectId, "删除归档关键词");
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/items/${item.key}/archive` });
    expect((await search(app, projectId, "q=%E5%88%A0%E9%99%A4%E5%BD%92%E6%A1%A3")).json().items).toHaveLength(0);
    const database = openDatabase(join(directory, "projects", "alpha", "project.db"));
    database.prepare("INSERT INTO items(id,seq,key,kind,title,body,status_id,priority,rank,version,created_at,updated_at) VALUES('physical-delete-row',10001,'PD-10001','task','物理删除索引清理','', 'backlog',0,'zzzz',1,?,?)").run(new Date().toISOString(), new Date().toISOString());
    database.prepare("DELETE FROM items WHERE id='physical-delete-row'").run();
    database.close();
    expect((await search(app, projectId, "q=%E7%89%A9%E7%90%86%E5%88%A0%E9%99%A4%E7%B4%A2%E5%BC%95&includeArchived=true")).json().items).toHaveLength(0);
  });

  it("v6 旧库懒迁移到最新版本且历史条目可搜索", async () => {
    const { app, projectId, directory } = await setup();
    const item = await makeItem(app, projectId, "旧版本历史条目");
    const filename = join(directory, "projects", "alpha", "project.db");
    const database = openDatabase(filename);
    database.exec("DROP TABLE roadmap_items; DROP TABLE roadmaps; DROP INDEX idx_items_start_date; ALTER TABLE items DROP COLUMN start_date; DROP TABLE doc_attachments; DROP TABLE doc_item_links; DROP TRIGGER project_docs_fts_ai; DROP TRIGGER project_docs_fts_ad; DROP TRIGGER project_docs_fts_au; DROP TABLE project_docs_fts; DROP TABLE project_docs; DROP INDEX idx_items_module; ALTER TABLE items DROP COLUMN module_id; DROP TABLE modules; DROP TABLE item_relations; DROP TABLE github_sync_logs; DROP TABLE github_item_links; DROP TABLE github_sync_config; DROP TABLE recurring_rules; DROP TABLE agent_change_snapshots; DROP TABLE item_references; DROP INDEX idx_items_parent; ALTER TABLE items DROP COLUMN parent_id; DROP TABLE attachments; DROP TABLE automation_rules; DROP TABLE item_templates; DROP TABLE item_field_values; DROP TABLE custom_fields; DROP TABLE milestones; ALTER TABLE sprints DROP COLUMN goal; ALTER TABLE releases DROP COLUMN notes; DROP TRIGGER items_fts_ai; DROP TRIGGER items_fts_ad; DROP TRIGGER items_fts_au; DROP TABLE items_fts; DROP INDEX idx_saved_views_name; DROP TABLE saved_views;");
    database.pragma("user_version = 6");
    database.prepare("UPDATE meta SET value='6' WHERE key='schema_version'").run();
    database.close();
    expect((await search(app, projectId, "q=%E5%8E%86%E5%8F%B2%E6%9D%A1%E7%9B%AE")).json().items[0].key).toBe(item.key);
    const migrated = openDatabase(filename);
    expect(Number(migrated.pragma("user_version", { simple: true }))).toBe(CURRENT_SCHEMA_VERSION);
    migrated.close();
  });

  it("一万条记录搜索五次中位数低于 100ms", async () => {
    const { app, projectId, directory } = await setup();
    const database = openDatabase(join(directory, "projects", "alpha", "project.db"));
    const now = new Date().toISOString();
    const insert = database.prepare("INSERT INTO items(id,seq,key,kind,title,body,status_id,priority,rank,version,created_at,updated_at) VALUES(?,?,?,?,?,'', 'backlog',0,?,1,?,?)");
    database.transaction(() => {
      for (let i = 1; i <= 10000; i += 1) insert.run(`perf-${i}`, i, `PF-${i}`, "task", i % 100 === 0 ? "性能验证查询目标" : `性能样本条目 ${i}`, String(i).padStart(6, "0"), now, now);
    })();
    database.pragma("optimize");
    database.close();
    const durations: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const started = performance.now();
      const response = await search(app, projectId, "q=%E6%80%A7%E8%83%BD%E9%AA%8C%E8%AF%81%E6%9F%A5%E8%AF%A2");
      expect(response.statusCode).toBe(200);
      durations.push(performance.now() - started);
    }
    const median = durations.sort((a, b) => a - b)[2]!;
    process.stdout.write(`10k 搜索中位数: ${median.toFixed(2)}ms\n`);
    expect(median).toBeLessThan(100);
  });

  it("创建和列表返回视图名称与 query", async () => {
    const { app, projectId } = await setup();
    const created = await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/views`, payload: { name: "我的搜索", query: { q: "登录", kind: "bug", limit: 20 } } });
    expect(created.statusCode).toBe(201);
    expect(created.json().view).toMatchObject({ name: "我的搜索", query: { q: "登录", kind: "bug", limit: 20 } });
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/views` })).json().views).toHaveLength(1);
  });

  it("视图重名返回 409 与稳定错误码", async () => {
    const { app, projectId } = await setup();
    const route = `/api/v1/projects/${projectId}/views`;
    await app.inject({ method: "POST", url: route, payload: { name: "重复" } });
    const duplicate = await app.inject({ method: "POST", url: route, payload: { name: "重复" } });
    expect([duplicate.statusCode, duplicate.json().code]).toEqual([409, "VIEW_NAME_TAKEN"]);
  });

  it("视图更新、排序和删除生效", async () => {
    const { app, projectId } = await setup();
    const route = `/api/v1/projects/${projectId}/views`;
    const view = (await app.inject({ method: "POST", url: route, payload: { name: "待改" } })).json().view;
    const updated = await app.inject({ method: "PATCH", url: `${route}/${view.id}`, payload: { name: "已改", query: { statusId: "started" }, position: 5 } });
    expect(updated.json().view).toMatchObject({ name: "已改", query: { statusId: "started" }, position: 5 });
    expect((await app.inject({ method: "DELETE", url: `${route}/${view.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: route })).json().views).toHaveLength(0);
  });

  it("视图 query 非法键和类型返回 400", async () => {
    const { app, projectId } = await setup();
    const route = `/api/v1/projects/${projectId}/views`;
    for (const query of [{ strange: true }, { priority: "urgent" }, { includeArchived: "yes" }]) {
      const response = await app.inject({ method: "POST", url: route, payload: { name: "无效", query } });
      expect([response.statusCode, response.json().code]).toEqual([400, "VALIDATION_FAILED"]);
    }
  });

  it("搜索过滤器非法值返回 400", async () => {
    const { app, projectId } = await setup();
    expect((await search(app, projectId, "unknown=x")).statusCode).toBe(400);
    expect((await search(app, projectId, "limit=0")).statusCode).toBe(400);
  });

  it("视图与条目按项目隔离", async () => {
    const { app, projectId } = await setup();
    const second = await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "项目乙", slug: "beta" } });
    const secondId = second.json().project.id as string;
    const firstItem = await makeItem(app, projectId, "甲项目独有检索词");
    await app.inject({ method: "POST", url: `/api/v1/projects/${projectId}/views`, payload: { name: "甲项目视图" } });
    expect((await app.inject({ method: "GET", url: `/api/v1/projects/${secondId}/views` })).json().views).toHaveLength(0);
    expect((await search(app, secondId, "q=%E7%94%B2%E9%A1%B9%E7%9B%AE%E7%8B%AC%E6%9C%89")).json().items).toHaveLength(0);
    expect(firstItem.key).toBeDefined();
  });
});
