import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const dirs: string[] = [];

function createFixture(disabledModules: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "kboard-v21-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "registry.db"));
  const app = createApp({ registry: db, workspaceRoot: dir, logger: false, disabledModules });
  return { dir, db, app };
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("board columns, snapshot enrichment, and mod.trash", () => {
  it("supports status column CRUD, reordering, WIP limits, and rejects deleting in-use columns", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const projRes = await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "列管理测试", slug: "col-mgmt", keyPrefix: "COL" },
      });
      const pid = projRes.json<{ project: { id: string } }>().project.id;

      // 新增自定义状态列
      const created = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/board/columns`,
        payload: { name: "待验收", category: "started", color: "#39C5BB", wipLimit: 3 },
      });
      expect(created.statusCode).toBe(201);
      const colId = created.json<{ column: { id: string; wipLimit: number | null } }>().column.id;
      expect(created.json<{ column: { wipLimit: number | null } }>().column.wipLimit).toBe(3);

      // 重名被拒
      const dup = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/board/columns`,
        payload: { name: "待验收", category: "started", color: "#39C5BB" },
      });
      expect(dup.statusCode).toBe(409);
      expect(dup.json<{ code: string }>().code).toBe("STATUS_NAME_TAKEN");

      // 修改列名与 WIP
      const patched = await app.inject({
        method: "PATCH",
        url: `/api/v1/projects/${pid}/board/columns/${colId}`,
        payload: { name: "测试验收", wipLimit: 5 },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json<{ column: { name: string; wipLimit: number } }>().column).toMatchObject({
        name: "测试验收",
        wipLimit: 5,
      });

      // 重排序列
      const reorder = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/board/columns/reorder`,
        payload: { orderedIds: [colId, "backlog", "unstarted", "started", "completed"] },
      });
      expect(reorder.statusCode).toBe(200);
      expect(reorder.json<{ columns: Array<{ id: string }> }>().columns[0]?.id).toBe(colId);

      // 放一个条目进该列 → 删除应被 STATUS_IN_USE 拦截
      const itemRes = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "阻塞删列的任务", kind: "task", statusId: colId },
      });
      const key = itemRes.json<{ item: { key: string } }>().item.key;

      const blockedDel = await app.inject({
        method: "DELETE",
        url: `/api/v1/projects/${pid}/board/columns/${colId}`,
      });
      expect(blockedDel.statusCode).toBe(409);
      expect(blockedDel.json<{ code: string }>().code).toBe("STATUS_IN_USE");

      // 移走条目后可成功删除该列
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${key}/move`,
        payload: { statusId: "started" },
      });
      const okDel = await app.inject({
        method: "DELETE",
        url: `/api/v1/projects/${pid}/board/columns/${colId}`,
      });
      expect(okDel.statusCode).toBe(204);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("enriches board snapshot with labels, commentCount, and customFieldValues", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "聚合测试", slug: "enrich", keyPrefix: "ENR" },
        })
      ).json<{ project: { id: string } }>().project.id;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/fields`,
        payload: { key: "team", name: "团队", type: "select", options: ["前端", "后端"], required: false },
      });
      const labelId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/labels`,
          payload: { name: "关键路径", color: "#39C5BB" },
        })
      ).json<{ label: { id: string } }>().label.id;
      const item = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "带标签与字段", kind: "feature", statusId: "started" },
        })
      ).json<{ item: { key: string; version: number } }>().item;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${item.key}/labels`,
        payload: { labelId, action: "attach" },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${item.key}/comments`,
        payload: { body: "第一条评论" },
      });
      await app.inject({
        method: "PATCH",
        url: `/api/v1/projects/${pid}/items/${item.key}`,
        payload: { version: item.version, fields: { team: "前端" } },
      });

      const board = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/board` })
      ).json<{
        columns: Array<{
          id: string;
          items: Array<{
            key: string;
            labels: Array<{ name: string }>;
            commentCount: number;
            customFieldValues: Record<string, string>;
          }>;
        }>;
      }>();

      const started = board.columns.find((c) => c.id === "started");
      const found = started?.items.find((i) => i.key === item.key);
      expect(found?.labels.map((l) => l.name)).toEqual(["关键路径"]);
      expect(found?.commentCount).toBe(1);
      expect(found?.customFieldValues.team).toBe("前端");
    } finally {
      await app.close();
      db.close();
    }
  });

  it("supports trash list, restore with safe rank, single purge, empty, and plugin disable isolation", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "回收站测试", slug: "trash-test", keyPrefix: "TRS" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const k1 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "待还原任务", kind: "task", statusId: "backlog" },
        })
      ).json<{ item: { key: string } }>().item.key;
      const k2 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "待清理任务", kind: "bug", statusId: "backlog" },
        })
      ).json<{ item: { key: string } }>().item.key;

      await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/items/${k1}/archive`, payload: {} });
      await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/items/${k2}/archive`, payload: {} });

      const trashRes = await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/trash` });
      expect(trashRes.statusCode).toBe(200);
      expect(trashRes.json<{ items: Array<{ key: string }> }>().items.map((i) => i.key)).toEqual(
        expect.arrayContaining([k1, k2]),
      );

      // 还原 k1 回到看板
      const restoreRes = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/trash/${k1}/restore`,
        payload: {},
      });
      expect(restoreRes.statusCode).toBe(200);

      const board = (await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/board` })).json<{
        columns: Array<{ id: string; items: Array<{ key: string }> }>;
      }>();
      expect(board.columns.find((c) => c.id === "backlog")?.items.some((i) => i.key === k1)).toBe(true);

      // 彻底删除 k2
      const purgeRes = await app.inject({ method: "DELETE", url: `/api/v1/projects/${pid}/trash/${k2}` });
      expect(purgeRes.statusCode).toBe(204);

      const afterTrash = (await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/trash` })).json<{
        items: unknown[];
      }>();
      expect(afterTrash.items).toHaveLength(0);

      // 归档 k1 并一键清空回收站
      await app.inject({ method: "POST", url: `/api/v1/projects/${pid}/items/${k1}/archive`, payload: {} });
      const emptyRes = await app.inject({ method: "DELETE", url: `/api/v1/projects/${pid}/trash` });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json<{ deletedCount: number }>().deletedCount).toBe(1);
    } finally {
      await app.close();
      db.close();
    }

    // 验证禁用 mod.trash 插件隔离
    const disabled = createFixture(["mod.trash"]);
    await disabled.app.ready();
    try {
      const mods = (await disabled.app.inject({ method: "GET", url: "/api/v1/modules" })).json<{
        modules: Array<{ id: string; enabled: boolean }>;
      }>();
      expect(mods.modules.find((m) => m.id === "mod.trash")?.enabled).toBe(false);
      const res = await disabled.app.inject({ method: "GET", url: "/api/v1/projects/any/trash" });
      expect(res.statusCode).toBe(404);
    } finally {
      await disabled.app.close();
      disabled.db.close();
    }
  });
});
