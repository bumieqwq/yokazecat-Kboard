import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { CURRENT_SCHEMA_VERSION } from "./repos/project-db.js";
import { openDatabase } from "./infra/database.js";
import { rankBetween } from "./infra/rank.js";

const directories: string[] = [];
const applications: FastifyInstance[] = [];
const registries: Database.Database[] = [];

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((database) => database.close());
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-m2a-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  applications.push(app);
  await app.ready();
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name: "测试项目", slug: "test", keyPrefix: "KB" },
  });
  const projectId = response.json().project.id as string;
  return { app, directory, projectId };
}

async function createItem(
  app: FastifyInstance,
  projectId: string,
  payload: object = { title: "条目", kind: "task" },
) {
  return app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/items`,
    payload,
  });
}

function boardUrl(projectId: string): string {
  return `/api/v1/projects/${projectId}/board`;
}

describe("条目与看板 API", () => {
  it("创建首条时在项目库分配 seq、KEY 和初始版本", async () => {
    const { app, projectId, directory } = await setup();
    const response = await createItem(app, projectId, {
      title: "首条",
      kind: "task",
    });
    const item = response.json().item;
    expect([item.seq, item.key, item.version]).toEqual([1, "KB-1", 1]);
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    expect(db.prepare("SELECT count(*) AS count FROM items").get()).toEqual({
      count: 1,
    });
    db.close();
  });

  it("连续创建时 KEY 连续且计数器持久化", async () => {
    const { app, projectId, directory } = await setup();
    const keys: string[] = [];
    for (let index = 0; index < 3; index += 1)
      keys.push((await createItem(app, projectId)).json().item.key as string);
    expect(keys).toEqual(["KB-1", "KB-2", "KB-3"]);
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    expect(
      db.prepare("SELECT value FROM counters WHERE name='item_seq'").get(),
    ).toEqual({ value: 3 });
    db.close();
  });

  it("创建项目时可通过 keyPrefix 指定 KEY 前缀", async () => {
    const { app } = await setup();
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "付款", slug: "pay", keyPrefix: "PAY" },
    });
    const projectId = created.json().project.id as string;
    expect((await createItem(app, projectId)).json().item.key).toBe("PAY-1");
  });

  it("锚点不在目标列时返回 400", async () => {
    const { app, projectId } = await setup();
    const key = (await createItem(app, projectId)).json().item.key as string;
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${key}/move`,
      payload: { statusId: "backlog", beforeKey: "KB-999" },
    });
    expect([response.statusCode, response.json().code]).toEqual([
      400,
      "VALIDATION_FAILED",
    ]);
  });

  it("自定义 KEY 前缀写入项目清单并用于分配", async () => {
    const { app, directory, projectId } = await setup();
    const manifestFile = join(directory, "projects", "test", "project.json");
    const manifest = JSON.parse(await readFile(manifestFile, "utf8")) as Record<
      string,
      unknown
    >;
    await writeFile(
      manifestFile,
      JSON.stringify({ ...manifest, keyPrefix: "PAY" }),
    );
    expect((await createItem(app, projectId)).json().item.key).toBe("PAY-1");
  });

  it("未知状态返回 400 且项目库没有新增条目", async () => {
    const { app, projectId, directory } = await setup();
    const response = await createItem(app, projectId, {
      title: "无效状态",
      kind: "task",
      statusId: "missing",
    });
    expect([response.statusCode, response.json().code]).toEqual([
      400,
      "VALIDATION_FAILED",
    ]);
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    expect(db.prepare("SELECT count(*) AS count FROM items").get()).toEqual({
      count: 0,
    });
    db.close();
  });

  it.each([
    { title: "非法类型", kind: "epic" },
    { title: "   ", kind: "task" },
  ])("非法条目输入不落库：$title", async (payload) => {
    const { app, projectId, directory } = await setup();
    const response = await createItem(app, projectId, payload);
    expect(response.statusCode).toBe(400);
    const db = openDatabase(join(directory, "projects", "test", "project.db"));
    expect(db.prepare("SELECT count(*) AS count FROM items").get()).toEqual({
      count: 0,
    });
    db.close();
  });

  it("列表按状态过滤并只返回匹配列", async () => {
    const { app, projectId } = await setup();
    await createItem(app, projectId, { title: "待排期", kind: "task" });
    await createItem(app, projectId, {
      title: "进行中",
      kind: "bug",
      statusId: "started",
    });
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/items?statusId=started`,
    });
    expect(
      response.json().items.map((item: { title: string }) => item.title),
    ).toEqual(["进行中"]);
  });

  it("看板有四列、真实计数且列内按 rank 排序", async () => {
    const { app, projectId } = await setup();
    await createItem(app, projectId, { title: "第一", kind: "task" });
    await createItem(app, projectId, { title: "第二", kind: "task" });
    await createItem(app, projectId, {
      title: "第三",
      kind: "task",
      statusId: "started",
    });
    const columns = (
      await app.inject({ method: "GET", url: boardUrl(projectId) })
    ).json().columns;
    expect(
      columns.map((column: { id: string; count: number }) => [
        column.id,
        column.count,
      ]),
    ).toEqual([
      ["backlog", 2],
      ["unstarted", 0],
      ["started", 1],
      ["completed", 0],
    ]);
    expect(
      columns[0].items.map((item: { title: string }) => item.title),
    ).toEqual(["第一", "第二"]);
  });

  it("看板每列最多返回前三十条但计数包含全部条目", async () => {
    const { app, projectId } = await setup();
    for (let index = 0; index < 31; index += 1)
      await createItem(app, projectId, { title: `条目${index}`, kind: "task" });
    const backlog = (
      await app.inject({ method: "GET", url: boardUrl(projectId) })
    ).json().columns[0];
    expect([
      backlog.count,
      backlog.items.length,
      backlog.items[0].title,
      backlog.items[29].title,
    ]).toEqual([31, 30, "条目0", "条目29"]);
  });

  it("跨列移动更新状态、版本和完成时间，离开完成列后清空时间", async () => {
    const { app, projectId } = await setup();
    const key = (await createItem(app, projectId)).json().item.key as string;
    const moved = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${key}/move`,
      payload: { statusId: "completed" },
    });
    expect(moved.json().item).toMatchObject({
      statusId: "completed",
      version: 2,
    });
    expect(typeof moved.json().item.closedAt).toBe("string");
    const reopened = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${key}/move`,
      payload: { statusId: "started" },
    });
    expect(reopened.json().item).toMatchObject({
      statusId: "started",
      version: 3,
      closedAt: null,
    });
  });

  it("列内插入到锚点之前并保持前后顺序", async () => {
    const { app, projectId } = await setup();
    const first = (
      await createItem(app, projectId, { title: "前项", kind: "task" })
    ).json().item.key as string;
    const anchor = (
      await createItem(app, projectId, { title: "锚点", kind: "task" })
    ).json().item.key as string;
    const inserted = (
      await createItem(app, projectId, {
        title: "插入项",
        kind: "task",
        statusId: "started",
      })
    ).json().item.key as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${inserted}/move`,
      payload: { statusId: "backlog", beforeKey: anchor },
    });
    const items = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${projectId}/items?statusId=backlog`,
      })
    ).json().items;
    expect(items.map((item: { key: string }) => item.key)).toEqual([
      first,
      inserted,
      anchor,
    ]);
  });

  it("连续二十次插入后 rank 仍严格有序且无重复", async () => {
    const { app, projectId } = await setup();
    const left = (
      await createItem(app, projectId, { title: "左界", kind: "task" })
    ).json().item.key as string;
    const right = (
      await createItem(app, projectId, { title: "右界", kind: "task" })
    ).json().item.key as string;
    const keys: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      const key = (
        await createItem(app, projectId, {
          title: `插入${index}`,
          kind: "task",
          statusId: "started",
        })
      ).json().item.key as string;
      keys.push(key);
      const anchor = index === 0 ? right : keys[index - 1];
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${projectId}/items/${key}/move`,
        payload: { statusId: "backlog", beforeKey: anchor },
      });
    }
    const items = (
      await app.inject({
        method: "GET",
        url: `/api/v1/projects/${projectId}/items?statusId=backlog`,
      })
    ).json().items;
    const orderedKeys = items.map((item: { key: string }) => item.key);
    expect(orderedKeys[0]).toBe(left);
    expect(orderedKeys.at(-1)).toBe(right);
    expect(new Set(items.map((item: { rank: string }) => item.rank)).size).toBe(
      22,
    );
    expect(items.map((item: { rank: string }) => item.rank)).toEqual(
      [...items.map((item: { rank: string }) => item.rank)].sort(),
    );
  });

  it("rank 纯函数可在两点之间连续生成二十个不同索引", () => {
    const ranks: string[] = [];
    for (let index = 0; index < 20; index += 1)
      ranks.push(rankBetween(ranks.at(-1) ?? "A", "B"));
    expect(ranks.every((rank) => rank > "A" && rank < "B")).toBe(true);
    expect(new Set(ranks).size).toBe(20);
  });

  it("旧版本 PATCH 返回 409 且数据不变", async () => {
    const { app, projectId } = await setup();
    const key = (await createItem(app, projectId)).json().item.key as string;
    await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/items/${key}`,
      payload: { version: 1, title: "更新" },
    });
    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/items/${key}`,
      payload: { version: 1, title: "过期更新" },
    });
    expect([response.statusCode, response.json().code]).toEqual([
      409,
      "ITEM_VERSION_CONFLICT",
    ]);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${projectId}/items/${key}`,
        })
      ).json().item.title,
    ).toBe("更新");
  });

  it("成功 PATCH 逐次增加版本并支持 If-Match", async () => {
    const { app, projectId } = await setup();
    const key = (await createItem(app, projectId)).json().item.key as string;
    const first = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/items/${key}`,
      payload: { version: 1, body: "正文" },
    });
    const second = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/items/${key}`,
      headers: { "if-match": '"2"' },
      payload: { title: "新标题" },
    });
    expect([
      first.json().item.version,
      second.json().item.version,
      second.json().item.body,
    ]).toEqual([2, 3, "正文"]);
  });

  it("归档默认隐藏但可通过 includeArchived 查询", async () => {
    const { app, projectId } = await setup();
    const key = (await createItem(app, projectId)).json().item.key as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/${key}/archive`,
    });
    const normal = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/items`,
    });
    const archived = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/items?includeArchived=true`,
    });
    const board = await app.inject({ method: "GET", url: boardUrl(projectId) });
    expect(normal.json().items).toHaveLength(0);
    expect(
      archived.json().items.map((item: { key: string }) => item.key),
    ).toEqual([key]);
    expect(board.json().columns[0].count).toBe(0);
  });

  it("不同项目的条目和计数相互隔离", async () => {
    const { app, projectId, directory } = await setup();
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "第二项目", slug: "second" },
    });
    const secondId = (
      await app.inject({ method: "GET", url: "/api/v1/projects" })
    )
      .json()
      .projects.find((project: { path: string }) =>
        project.path.endsWith("second"),
      ).id as string;
    await createItem(app, projectId);
    const response = await createItem(app, secondId);
    expect(response.json().item.key).toBe("KB-1");
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${secondId}/items`,
        })
      ).json().items,
    ).toHaveLength(1);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${projectId}/items`,
        })
      ).json().items,
    ).toHaveLength(1);
    expect(join(directory, "projects", "test", "project.db")).not.toBe(
      join(directory, "projects", "second", "project.db"),
    );
  });

  it("打开旧版 v1 项目库时懒迁移到最新版本并保留原始 meta", async () => {
    const { app, projectId, directory } = await setup();
    const filename = join(directory, "projects", "test", "project.db");
    const db = openDatabase(filename);
    db.exec(
      "DROP TABLE IF EXISTS item_references; DROP TABLE items; DROP TABLE statuses; DROP TABLE counters; DROP TABLE sprints; DROP TABLE releases; UPDATE meta SET value='1' WHERE key='schema_version'; PRAGMA user_version=1;",
    );
    db.close();
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().manifest.id).toBe(projectId);
    const migrated = openDatabase(filename);
    expect(Number(migrated.pragma("user_version", { simple: true }))).toBe(CURRENT_SCHEMA_VERSION);
    expect(
      migrated.prepare("SELECT value FROM meta WHERE key='project_id'").get(),
    ).toEqual({ value: projectId });
    expect(
      migrated
        .prepare("SELECT value FROM meta WHERE key='schema_version'")
        .get(),
    ).toEqual({ value: String(CURRENT_SCHEMA_VERSION) });
    expect(
      migrated.prepare("SELECT count(*) AS count FROM statuses").get(),
    ).toEqual({ count: 4 });
    migrated.close();
  });

  it("打开 v3 项目库时只在访问时懒迁移到最新版本", async () => {
    const { app, projectId, directory } = await setup();
    const filename = join(directory, "projects", "test", "project.db");
    const database = openDatabase(filename);
    database.exec(
      await readFile(new URL("./repos/migrations/003_project.sql", import.meta.url), "utf8"),
    );
    database.pragma("user_version = 3");
    database.close();
    const migrated = openDatabase(filename);
    expect(Number(migrated.pragma("user_version", { simple: true }))).toBe(3);
    migrated.close();
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}`,
    });
    expect(response.statusCode).toBe(200);
    const result = openDatabase(filename);
    expect(Number(result.pragma("user_version", { simple: true }))).toBe(CURRENT_SCHEMA_VERSION);
    expect(
      result.prepare("SELECT count(*) AS count FROM sla_policies").get(),
    ).toEqual({ count: 4 });
    expect(
      result.prepare("SELECT count(*) AS count FROM git_sync_state").get(),
    ).toEqual({ count: 0 });
    result.close();
  });
});
