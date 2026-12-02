import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { openDatabase } from "./infra/database.js";
import type { FastifyInstance } from "fastify";

const directories: string[] = [];
const apps: FastifyInstance[] = [];
const registries: Database.Database[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  registries.splice(0).forEach((db) => db.close());
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "kanban-m2b1-"));
  directories.push(directory);
  const registry = new Database(join(directory, "registry.db"));
  registries.push(registry);
  const app = createApp({ registry, workspaceRoot: directory, logger: false });
  apps.push(app);
  await app.ready();
  const projectId = (
    await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "测试项目", slug: "test" },
    })
  ).json().project.id as string;
  const created = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/items`,
    payload: { title: "条目", kind: "task" },
  });
  const key = created.json().item.key as string;
  const db = openDatabase(join(directory, "projects", "test", "project.db"));
  return { app, db, directory, projectId, key };
}
const path = (pid: string, key: string) =>
  `/api/v1/projects/${pid}/items/${key}`;
const label = (pid: string) => `/api/v1/projects/${pid}/labels`;

describe("协作 API", () => {
  it("评论创建真实落库并增加详情计数", async () => {
    const c = await setup();
    const r = await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/comments`,
      payload: { body: "评论" },
    });
    expect(r.statusCode).toBe(201);
    expect(c.db.prepare("SELECT body FROM comments").get()).toEqual({
      body: "评论",
    });
    expect(
      (
        await c.app.inject({ method: "GET", url: path(c.projectId, c.key) })
      ).json().item.commentCount,
    ).toBe(1);
    c.db.close();
  });
  it("评论列表按创建时间正序", async () => {
    const c = await setup();
    for (const body of ["先", "后"])
      await c.app.inject({
        method: "POST",
        url: `${path(c.projectId, c.key)}/comments`,
        payload: { body },
      });
    expect(
      (
        await c.app.inject({
          method: "GET",
          url: `${path(c.projectId, c.key)}/comments`,
        })
      )
        .json()
        .comments.map((x: { body: string }) => x.body),
    ).toEqual(["先", "后"]);
    c.db.close();
  });
  it("评论编辑更新正文和时间", async () => {
    const c = await setup();
    const made = (
      await c.app.inject({
        method: "POST",
        url: `${path(c.projectId, c.key)}/comments`,
        payload: { body: "旧" },
      })
    ).json().comment;
    const updated = (
      await c.app.inject({
        method: "PATCH",
        url: `${path(c.projectId, c.key)}/comments/${made.id}`,
        payload: { body: "新" },
      })
    ).json().comment;
    expect(updated).toMatchObject({ body: "新" });
    expect(updated.updatedAt).toBeTruthy();
    c.db.close();
  });
  it("评论软删除保留行且默认隐藏", async () => {
    const c = await setup();
    const made = (
      await c.app.inject({
        method: "POST",
        url: `${path(c.projectId, c.key)}/comments`,
        payload: { body: "保留" },
      })
    ).json().comment;
    await c.app.inject({
      method: "DELETE",
      url: `${path(c.projectId, c.key)}/comments/${made.id}`,
    });
    expect(
      (
        await c.app.inject({
          method: "GET",
          url: `${path(c.projectId, c.key)}/comments`,
        })
      ).json().comments,
    ).toHaveLength(0);
    expect(
      (
        await c.app.inject({
          method: "GET",
          url: `${path(c.projectId, c.key)}/comments?includeDeleted=true`,
        })
      ).json().comments,
    ).toHaveLength(1);
    expect(
      c.db.prepare("SELECT deleted_at FROM comments").get(),
    ).not.toBeNull();
    c.db.close();
  });
  it("其他条目不能读取评论", async () => {
    const c = await setup();
    const made = (
      await c.app.inject({
        method: "POST",
        url: `${path(c.projectId, c.key)}/comments`,
        payload: { body: "私有" },
      })
    ).json().comment;
    const other = (
      await c.app.inject({
        method: "POST",
        url: `/api/v1/projects/${c.projectId}/items`,
        payload: { title: "另一个", kind: "task" },
      })
    ).json().item.key;
    const r = await c.app.inject({
      method: "PATCH",
      url: `${path(c.projectId, other)}/comments/${made.id}`,
      payload: { body: "越权" },
    });
    expect(r.statusCode).toBe(404);
    c.db.close();
  });
  it("同名标签返回 409", async () => {
    const c = await setup();
    const payload = { name: "紧急", color: "#ff0000" };
    await c.app.inject({ method: "POST", url: label(c.projectId), payload });
    const r = await c.app.inject({
      method: "POST",
      url: label(c.projectId),
      payload,
    });
    expect([r.statusCode, r.json().code]).toEqual([409, "LABEL_NAME_TAKEN"]);
    c.db.close();
  });
  it("重复挂接幂等且只存一行", async () => {
    const c = await setup();
    const id = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "紧急", color: "#ff0000" },
      })
    ).json().label.id;
    const payload = { labelId: id, action: "attach" };
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload,
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload,
    });
    expect(c.db.prepare("SELECT count(*) AS n FROM item_labels").get()).toEqual(
      { n: 1 },
    );
    c.db.close();
  });
  it("摘除标签删除关联行", async () => {
    const c = await setup();
    const id = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "紧急", color: "#ff0000" },
      })
    ).json().label.id;
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: id, action: "attach" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: id, action: "detach" },
    });
    expect(c.db.prepare("SELECT count(*) AS n FROM item_labels").get()).toEqual(
      { n: 0 },
    );
    c.db.close();
  });
  it("条目列表按标签过滤", async () => {
    const c = await setup();
    const id = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "紧急", color: "#ff0000" },
      })
    ).json().label.id;
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: id, action: "attach" },
    });
    const r = await c.app.inject({
      method: "GET",
      url: `/api/v1/projects/${c.projectId}/items?labelId=${id}`,
    });
    expect(r.json().items.map((x: { key: string }) => x.key)).toEqual([c.key]);
    c.db.close();
  });
  it("删除标签级联清除关联但保留条目", async () => {
    const c = await setup();
    const id = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "紧急", color: "#ff0000" },
      })
    ).json().label.id;
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: id, action: "attach" },
    });
    await c.app.inject({
      method: "DELETE",
      url: `${label(c.projectId)}/${id}`,
    });
    expect(c.db.prepare("SELECT count(*) AS n FROM item_labels").get()).toEqual(
      { n: 0 },
    );
    expect(c.db.prepare("SELECT count(*) AS n FROM items").get()).toEqual({
      n: 1,
    });
    c.db.close();
  });
  it("清单新增位置递增", async () => {
    const c = await setup();
    const url = `${path(c.projectId, c.key)}/checklist`;
    await c.app.inject({ method: "POST", url, payload: { content: "一" } });
    await c.app.inject({ method: "POST", url, payload: { content: "二" } });
    expect(
      (await c.app.inject({ method: "GET", url }))
        .json()
        .checklist.map((x: { position: number }) => x.position),
    ).toEqual([1, 2]);
    c.db.close();
  });
  it("清单勾选写入 done", async () => {
    const c = await setup();
    const url = `${path(c.projectId, c.key)}/checklist`;
    const id = (
      await c.app.inject({ method: "POST", url, payload: { content: "完成" } })
    ).json().item.id;
    await c.app.inject({
      method: "PATCH",
      url: `${url}/${id}`,
      payload: { done: true },
    });
    expect(c.db.prepare("SELECT done FROM checklist_items").get()).toEqual({
      done: 1,
    });
    c.db.close();
  });
  it("清单删除移除行", async () => {
    const c = await setup();
    const url = `${path(c.projectId, c.key)}/checklist`;
    const id = (
      await c.app.inject({ method: "POST", url, payload: { content: "删" } })
    ).json().item.id;
    await c.app.inject({ method: "DELETE", url: `${url}/${id}` });
    expect(
      c.db.prepare("SELECT count(*) AS n FROM checklist_items").get(),
    ).toEqual({ n: 0 });
    c.db.close();
  });
  it("条目创建和移动活动包含关键变化", async () => {
    const c = await setup();
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/move`,
      payload: { statusId: "started" },
    });
    const rows = c.db
      .prepare(
        "SELECT verb,data FROM activities WHERE item_id=(SELECT id FROM items WHERE key=?) ORDER BY created_at",
      )
      .all(c.key) as Array<{ verb: string; data: string }>;
    expect(rows.map((x) => x.verb)).toContain("item.created");
    expect(rows.map((x) => x.verb)).toContain("item.moved");
    expect(
      JSON.parse(rows.find((x) => x.verb === "item.moved")?.data ?? "{}"),
    ).toMatchObject({ from: "backlog", to: "started" });
    c.db.close();
  });
  it("写入失败时活动不落库", async () => {
    const c = await setup();
    const before = c.db.prepare("SELECT count(*) AS n FROM activities").get();
    const r = await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/move`,
      payload: { statusId: "unknown" },
    });
    expect(r.statusCode).toBe(400);
    expect(c.db.prepare("SELECT count(*) AS n FROM activities").get()).toEqual(
      before,
    );
    c.db.close();
  });
  it("项目活动查询相互隔离", async () => {
    const c = await setup();
    const second = (
      await c.app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "第二", slug: "second" },
      })
    ).json().project.id as string;
    const r = await c.app.inject({
      method: "GET",
      url: `/api/v1/projects/${second}/activity`,
    });
    expect(r.json().activities).toHaveLength(0);
    expect(
      (
        await c.app.inject({
          method: "GET",
          url: `/api/v1/projects/${c.projectId}/activity`,
        })
      ).json().activities.length,
    ).toBeGreaterThan(0);
    c.db.close();
  });
  it("条目详情聚合标签清单和评论数", async () => {
    const c = await setup();
    const id = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "标签", color: "#00ff00" },
      })
    ).json().label.id;
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: id, action: "attach" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/checklist`,
      payload: { content: "任务" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/comments`,
      payload: { body: "评论" },
    });
    const item = (
      await c.app.inject({ method: "GET", url: path(c.projectId, c.key) })
    ).json().item;
    expect(item).toMatchObject({
      commentCount: 1,
      checklistProgress: { total: 1, done: 0 },
      labels: [{ id }],
    });
    c.db.close();
  });
  it("手工链路创建协作数据后可查四类活动", async () => {
    const c = await setup();
    const lid = (
      await c.app.inject({
        method: "POST",
        url: label(c.projectId),
        payload: { name: "验收", color: "#123456" },
      })
    ).json().label.id;
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/comments`,
      payload: { body: "验收评论" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/labels`,
      payload: { labelId: lid, action: "attach" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/checklist`,
      payload: { content: "验收清单" },
    });
    await c.app.inject({
      method: "POST",
      url: `${path(c.projectId, c.key)}/move`,
      payload: { statusId: "started" },
    });
    const verbs = new Set(
      (
        await c.app.inject({
          method: "GET",
          url: `${path(c.projectId, c.key)}/activity`,
        })
      )
        .json()
        .activities.map((x: { verb: string }) => x.verb),
    );
    expect(
      [
        "item.created",
        "comment.created",
        "label.attached",
        "checklist.added",
        "item.moved",
      ].every((verb) => verbs.has(verb)),
    ).toBe(true);
    c.db.close();
  });

  it("同毫秒活动按后插入顺序靠前", async () => {
    const c = await setup();
    const itemId = (
      c.db.prepare("SELECT id FROM items WHERE key=?").get(c.key) as { id: string }
    ).id;
    const createdAt = "2000-01-01T00:00:00.000Z";
    const insertActivity = c.db.prepare(
      "INSERT INTO activities(id,project_id,item_id,actor_type,actor_id,verb,data,created_at) VALUES(?,?,?,'user',NULL,?,'{}',?)",
    );
    insertActivity.run("activity-first", c.projectId, itemId, "test.first", createdAt);
    insertActivity.run("activity-second", c.projectId, itemId, "test.second", createdAt);

    const response = await c.app.inject({
      method: "GET",
      url: `${path(c.projectId, c.key)}/activity`,
    });
    const activityIds = response.json().activities.map((x: { id: string }) => x.id) as string[];
    expect(activityIds).toContain("activity-second");
    expect(activityIds).toContain("activity-first");
    expect(activityIds.indexOf("activity-second")).toBeLessThan(
      activityIds.indexOf("activity-first"),
    );
    c.db.close();
  });
  it("更新不存在的清单项返回明确的 404 错误码", async () => {
    const c = await setup();
    const response = await c.app.inject({
      method: "PATCH",
      url: `${path(c.projectId, c.key)}/checklist/missing-checklist-item`,
      payload: { done: true },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().code).toBe("CHECKLIST_ITEM_NOT_FOUND");
    c.db.close();
  });

});
