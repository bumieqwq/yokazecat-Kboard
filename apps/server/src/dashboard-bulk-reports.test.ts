import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const dirs: string[] = [];

function createFixture(disabledModules: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "kboard-v23-"));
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

function localDateOffset(days: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("状态分布、mod.dashboard 今日聚焦与批量操作增强", () => {
  it("分布报表包含按状态聚合且统计准确", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "分布测试", slug: "dist-v23", keyPrefix: "DST" },
        })
      ).json<{ project: { id: string } }>().project.id;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "条目1", kind: "task", statusId: "backlog", estimatePts: 3 },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "条目2", kind: "bug", statusId: "started", estimatePts: 5 },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "条目3", kind: "feature", statusId: "started", estimatePts: 2 },
      });

      const res = await app.inject({
        method: "GET",
        url: `/api/v1/projects/${pid}/reports/distribution`,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<{
        byStatus: Array<{ name: string; count: number; points: number }>;
      }>();
      expect(body.byStatus).toEqual([
        { name: "待排期", count: 1, points: 3, missingEstimate: 0 },
        { name: "进行中", count: 2, points: 7, missingEstimate: 0 },
      ]);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("mod.dashboard 跨十项目聚合延迟低于 500ms 且支持插件禁用隔离", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const yesterday = localDateOffset(-1);
      const today = localDateOffset(0);
      const in3Days = localDateOffset(3);

      for (let i = 1; i <= 10; i += 1) {
        const pid = (
          await app.inject({
            method: "POST",
            url: "/api/v1/projects",
            payload: { name: `项目${i}`, slug: `proj-${i}`, keyPrefix: `P${String.fromCharCode(64 + i)}` },
          })
        ).json<{ project: { id: string } }>().project.id;

        if (i === 1) {
          const item1 = (
            await app.inject({
              method: "POST",
              url: `/api/v1/projects/${pid}/items`,
              payload: { title: "超期紧急任务", kind: "bug", priority: 1, statusId: "started" },
            })
          ).json<{ item: { key: string; version: number } }>().item;
          await app.inject({
            method: "PATCH",
            url: `/api/v1/projects/${pid}/items/${item1.key}`,
            payload: { version: item1.version, dueDate: yesterday },
          });

          const item2 = (
            await app.inject({
              method: "POST",
              url: `/api/v1/projects/${pid}/items`,
              payload: { title: "今日到期任务", kind: "task", priority: 3, statusId: "unstarted" },
            })
          ).json<{ item: { key: string; version: number } }>().item;
          await app.inject({
            method: "PATCH",
            url: `/api/v1/projects/${pid}/items/${item2.key}`,
            payload: { version: item2.version, dueDate: today },
          });

          // 已完成条目不应出现在今日工作台
          const doneItem = (
            await app.inject({
              method: "POST",
              url: `/api/v1/projects/${pid}/items`,
              payload: { title: "已完成任务", kind: "task", priority: 1, statusId: "completed" },
            })
          ).json<{ item: { key: string; version: number } }>().item;
          await app.inject({
            method: "PATCH",
            url: `/api/v1/projects/${pid}/items/${doneItem.key}`,
            payload: { version: doneItem.version, dueDate: yesterday },
          });
        } else if (i === 2) {
          const item3 = (
            await app.inject({
              method: "POST",
              url: `/api/v1/projects/${pid}/items`,
              payload: { title: "本周高优功能", kind: "feature", priority: 2, statusId: "backlog" },
            })
          ).json<{ item: { key: string; version: number } }>().item;
          await app.inject({
            method: "PATCH",
            url: `/api/v1/projects/${pid}/items/${item3.key}`,
            payload: { version: item3.version, dueDate: in3Days },
          });
        }
      }

      const start = performance.now();
      const dashRes = await app.inject({ method: "GET", url: "/api/v1/dashboard/today?refresh=1" });
      const elapsed = performance.now() - start;
      console.log(`十项目今日聚焦实测 ${elapsed.toFixed(2)} ms`);
      expect(dashRes.statusCode).toBe(200);
      expect(elapsed).toBeLessThan(500);

      const dash = dashRes.json<{
        summary: {
          activeProjects: number;
          overdueCount: number;
          dueTodayCount: number;
          dueWeekCount: number;
          inProgressCount: number;
          highPriorityCount: number;
        };
        groups: {
          overdue: Array<{ title: string }>;
          dueToday: Array<{ title: string }>;
          dueThisWeek: Array<{ title: string }>;
          inProgress: Array<{ title: string }>;
          highPriority: Array<{ title: string }>;
        };
      }>();
      expect(dash.summary).toEqual({
        activeProjects: 10,
        overdueCount: 1,
        dueTodayCount: 1,
        dueWeekCount: 1,
        inProgressCount: 1,
        highPriorityCount: 2,
      });
      expect(dash.groups.overdue[0]?.title).toBe("超期紧急任务");
      expect(dash.groups.dueToday[0]?.title).toBe("今日到期任务");
      expect(dash.groups.dueThisWeek[0]?.title).toBe("本周高优功能");
    } finally {
      await app.close();
      db.close();
    }

    // 禁用 mod.dashboard 插件隔离验证
    const disabled = createFixture(["mod.dashboard"]);
    await disabled.app.ready();
    try {
      const res = await disabled.app.inject({ method: "GET", url: "/api/v1/dashboard/today" });
      expect(res.statusCode).toBe(404);
      const mods = (
        await disabled.app.inject({ method: "GET", url: "/api/v1/modules" })
      ).json<{ modules: Array<{ id: string; enabled: boolean }> }>().modules;
      expect(mods.find((m) => m.id === "mod.dashboard")?.enabled).toBe(false);
    } finally {
      await disabled.app.close();
      disabled.db.close();
    }
  });

  it("批量移动状态保持唯一有序 rank，且支持批量移迭代、移版本、归档与部分失败回报", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "批量增强", slug: "bulk-v23", keyPrefix: "BLK" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const sprintId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/sprints`,
          payload: { name: "Sprint Bulk", startDate: "2026-12-01", endDate: "2026-12-14" },
        })
      ).json<{ sprint: { id: string } }>().sprint.id;

      const releaseId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/releases`,
          payload: { name: "v2.3.0-rc", targetDate: "2026-12-20" },
        })
      ).json<{ release: { id: string } }>().release.id;

      const keys: string[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const key = (
          await app.inject({
            method: "POST",
            url: `/api/v1/projects/${pid}/items`,
            payload: { title: `批量任务${i}`, kind: "task", statusId: "backlog" },
          })
        ).json<{ item: { key: string } }>().item.key;
        keys.push(key);
      }

      // move_status dry_run（含 1 个不存在的 key 验证失败回报）
      const dryMove = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/bulk`,
        payload: {
          keys: [...keys, "BLK-999"],
          action: "move_status",
          payload: { statusId: "started" },
          dry_run: true,
        },
      });
      expect(dryMove.statusCode).toBe(200);
      expect(dryMove.json<{ planned: unknown[]; failures: Array<{ key: string; code: string }> }>()).toMatchObject({
        failures: [{ key: "BLK-999", code: "ITEM_NOT_FOUND" }],
      });
      expect(dryMove.json<{ planned: unknown[] }>().planned).toHaveLength(3);

      // move_status 执行并校验看板 rank 唯一有序
      const execMove = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/bulk`,
        payload: { keys, action: "move_status", payload: { statusId: "started" }, dry_run: false },
      });
      expect(execMove.statusCode).toBe(200);
      expect(execMove.json<{ changed: string[] }>().changed).toEqual(keys);

      const board = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/board` })
      ).json<{ columns: Array<{ id: string; items: Array<{ key: string; rank: string }> }> }>();
      const startedItems = board.columns.find((c) => c.id === "started")?.items ?? [];
      expect(startedItems).toHaveLength(3);
      expect(new Set(startedItems.map((i) => i.rank)).size).toBe(3);

      // set_sprint + set_release
      const execSprint = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/bulk`,
        payload: { keys: keys.slice(0, 2), action: "set_sprint", payload: { sprintId }, dry_run: false },
      });
      expect(execSprint.json<{ changed: string[] }>().changed).toHaveLength(2);

      const execRelease = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/bulk`,
        payload: { keys: keys.slice(0, 2), action: "set_release", payload: { releaseId }, dry_run: false },
      });
      expect(execRelease.json<{ changed: string[] }>().changed).toHaveLength(2);

      const detail0 = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${keys[0]}` })
      ).json<{ item: { sprintId: string; releaseId: string } }>().item;
      expect(detail0.sprintId).toBe(sprintId);
      expect(detail0.releaseId).toBe(releaseId);

      // archive 执行
      const execArchive = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/bulk`,
        payload: { keys: [keys[2]], action: "archive", payload: {}, dry_run: false },
      });
      expect(execArchive.json<{ changed: string[] }>().changed).toEqual([keys[2]]);

      const trash = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/trash` })
      ).json<{ items: Array<{ key: string }> }>().items;
      expect(trash.some((t) => t.key === keys[2])).toBe(true);
    } finally {
      await app.close();
      db.close();
    }
  });
});
