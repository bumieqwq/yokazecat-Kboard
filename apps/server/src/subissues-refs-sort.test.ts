import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";
import { createServicesContainer } from "./composition/container.js";

const dirs: string[] = [];

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), "kboard-v22-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "registry.db"));
  const app = createApp({ registry: db, workspaceRoot: dir, logger: false });
  return { dir, db, app };
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("服务端排序、父子任务与 MCP set_parent、双向引用", () => {
  it("支持父子层级创建、进度聚合、看板卡片进度、防自引用与多层环依赖检测", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "父子任务验收", slug: "subissues-test", keyPrefix: "SUB" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const parentKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "支付模块重构", kind: "feature", statusId: "started" },
        })
      ).json<{ item: { key: string } }>().item.key;

      const child1Key = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "设计回调验签", kind: "task", statusId: "completed", parentKey },
        })
      ).json<{ item: { key: string } }>().item.key;

      const child2Key = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "编写退款单测", kind: "task", statusId: "backlog" },
        })
      ).json<{ item: { key: string } }>().item.key;

      // 通过专用端点挂载 child2 到 parent
      const attach = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${child2Key}/parent`,
        payload: { parentKey },
      });
      expect(attach.statusCode).toBe(200);

      // 校验详情中的 children / subtaskProgress / parent
      const parentDetail = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${parentKey}` })
      ).json<{
        item: {
          subtaskProgress: { total: number; done: number };
          children: Array<{ key: string }>;
        };
      }>().item;
      expect(parentDetail.subtaskProgress).toEqual({ total: 2, done: 1 });
      expect(parentDetail.children.map((c) => c.key)).toEqual([child1Key, child2Key]);

      const childDetail = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${child1Key}` })
      ).json<{ item: { parent: { key: string } | null } }>().item;
      expect(childDetail.parent?.key).toBe(parentKey);

      // 看板快照携带子任务进度
      const board = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/board` })
      ).json<{
        columns: Array<{
          items: Array<{ key: string; subtaskProgress: { total: number; done: number } }>;
        }>;
      }>();
      const parentCard = board.columns.flatMap((c) => c.items).find((i) => i.key === parentKey);
      expect(parentCard?.subtaskProgress).toEqual({ total: 2, done: 1 });

      // 自引用被拒
      const selfRef = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${parentKey}/parent`,
        payload: { parentKey },
      });
      expect(selfRef.statusCode).toBe(409);
      expect(selfRef.json<{ code: string }>().code).toBe("PARENT_CYCLE_DETECTED");

      // 3 层环检测：grandchild -> child2 -> parent，禁止 parent -> grandchild
      const grandKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "边界用例", kind: "task", parentKey: child2Key },
        })
      ).json<{ item: { key: string } }>().item.key;
      const cycleRef = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${parentKey}/parent`,
        payload: { parentKey: grandKey },
      });
      expect(cycleRef.statusCode).toBe(409);
      expect(cycleRef.json<{ code: string }>().code).toBe("PARENT_CYCLE_DETECTED");

      // 不存在的父条目返回 404 PARENT_NOT_FOUND
      const missingParent = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${child2Key}/parent`,
        payload: { parentKey: "SUB-999" },
      });
      expect(missingParent.statusCode).toBe(404);
      expect(missingParent.json<{ code: string }>().code).toBe("PARENT_NOT_FOUND");

      // 解除父子关系
      const detach = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items/${child2Key}/parent`,
        payload: { parentKey: null },
      });
      expect(detach.statusCode).toBe(200);
      const afterDetach = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${parentKey}` })
      ).json<{ item: { subtaskProgress: { total: number; done: number } } }>().item;
      expect(afterDetach.subtaskProgress).toEqual({ total: 1, done: 1 });
    } finally {
      await app.close();
      db.close();
    }
  });

  it("支持正文与评论自动提取 #KEY 双向引用并在编辑/删除评论时实时同步", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "引用测试", slug: "refs-test", keyPrefix: "REF" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const k1 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "基础认证服务", kind: "feature" },
        })
      ).json<{ item: { key: string } }>().item.key;

      const k2 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: {
            title: "前端登录页",
            kind: "task",
            body: `依赖 #${k1} 提供的令牌接口，主题色 #39C5BB 不应误识别。`,
          },
        })
      ).json<{ item: { key: string } }>().item.key;

      const k1Refs = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${k1}/references` })
      ).json<{ incoming: Array<{ key: string; sourceKind: string }>; outgoing: unknown[] }>();
      expect(k1Refs.incoming).toHaveLength(1);
      expect(k1Refs.incoming[0]?.key).toBe(k2);
      expect(k1Refs.incoming[0]?.sourceKind).toBe("body");

      // k3 在评论中引用 k1
      const k3 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "审计日志", kind: "task" },
        })
      ).json<{ item: { key: string } }>().item.key;
      const commentId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items/${k3}/comments`,
          payload: { body: `需要同步排查 #${k1}` },
        })
      ).json<{ comment: { id: string } }>().comment.id;

      const k1WithComment = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${k1}/references` })
      ).json<{ incoming: Array<{ key: string; sourceKind: string }> }>();
      expect(k1WithComment.incoming.map((r) => r.key)).toEqual([k2, k3]);

      // 删除评论后，k3 的引用自动清除
      await app.inject({
        method: "DELETE",
        url: `/api/v1/projects/${pid}/items/${k3}/comments/${commentId}`,
      });
      const k1AfterDel = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${k1}/references` })
      ).json<{ incoming: Array<{ key: string }> }>();
      expect(k1AfterDel.incoming.map((r) => r.key)).toEqual([k2]);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("支持列表服务端排序与自定义字段聚合，并支持 MCP kb_item.set_parent 权限与调用", async () => {
    const { dir, db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "表格排序与MCP", slug: "sort-mcp-test", keyPrefix: "TBL" },
        })
      ).json<{ project: { id: string } }>().project.id;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/fields`,
        payload: { key: "owner", name: "负责人", type: "text", options: [], required: false },
      });

      const i1 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "低优任务", kind: "task", priority: 4 },
        })
      ).json<{ item: { key: string; version: number } }>().item;
      await app.inject({
        method: "PATCH",
        url: `/api/v1/projects/${pid}/items/${i1.key}`,
        payload: { version: i1.version, dueDate: "2026-12-20", fields: { owner: "张三" } },
      });

      const i2 = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: { title: "紧急任务", kind: "bug", priority: 1 },
        })
      ).json<{ item: { key: string; version: number } }>().item;
      await app.inject({
        method: "PATCH",
        url: `/api/v1/projects/${pid}/items/${i2.key}`,
        payload: { version: i2.version, dueDate: "2026-12-08", fields: { owner: "李四" } },
      });

      const byPriorityAsc = (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${pid}/items/search?sortBy=priority&sortDir=asc`,
        })
      ).json<{ items: Array<{ key: string; customFieldValues: Record<string, string> }> }>().items;
      expect(byPriorityAsc.map((x) => x.key)).toEqual([i2.key, i1.key]);
      expect(byPriorityAsc[0]?.customFieldValues.owner).toBe("李四");

      const byDueDesc = (
        await app.inject({
          method: "GET",
          url: `/api/v1/projects/${pid}/items/search?sortBy=dueDate&sortDir=desc`,
        })
      ).json<{ items: Array<{ key: string }> }>().items;
      expect(byDueDesc.map((x) => x.key)).toEqual([i1.key, i2.key]);

      // MCP write/read token 校验 kb_item.set_parent
      const container = createServicesContainer({ registry: db, workspaceRoot: dir });
      const readVerified = { tokenId: "t-read", name: "v22-read", scope: "read" as const, projects: "*" as const };
      const writeVerified = { tokenId: "t-write", name: "v22-write", scope: "write" as const, projects: "*" as const };
      try {
        await expect(
          container.mcpToolService!.call(
            "kb_item",
            { action: "set_parent", projectId: pid, key: i2.key, parentKey: i1.key },
            readVerified,
          ),
        ).rejects.toMatchObject({ code: "FORBIDDEN_SCOPE" });

        await container.mcpToolService!.call(
          "kb_item",
          { action: "set_parent", projectId: pid, key: i2.key, parentKey: i1.key },
          writeVerified,
        );
      } finally {
        container.dispose();
      }
      const checkParent = (
        await app.inject({ method: "GET", url: `/api/v1/projects/${pid}/items/${i2.key}` })
      ).json<{ item: { parent: { key: string } | null } }>().item;
      expect(checkParent.parent?.key).toBe(i1.key);
    } finally {
      await app.close();
      db.close();
    }
  });
});
