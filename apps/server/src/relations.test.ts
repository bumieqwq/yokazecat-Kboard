import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
});

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "kboard-v27-rel-"));
  const registry = openDatabase(join(dir, "registry.db"));
  const app = createApp({ registry, workspaceRoot: dir, logger: false });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { app };
}

describe("显式关系、防环校验、看板阻塞计数与 MCP kb_link", () => {
  it("支持同项目与跨项目显式关系 CRUD、防环拦截、看板被阻塞计数与星图聚合", async () => {
    const { app } = await setup();

    const p1 = (
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "核心服务", slug: "core-svc", color: "#39C5BB" },
      })
    ).json().project.id as string;

    const p2 = (
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "前端门户", slug: "web-portal", color: "#7C6EF6" },
      })
    ).json().project.id as string;

    const k1 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${p1}/items`,
        payload: { title: "接口鉴权底座", kind: "feature", statusId: "started" },
      })
    ).json().item.key as string;

    const k2 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${p1}/items`,
        payload: { title: "令牌刷新流程", kind: "task", statusId: "unstarted" },
      })
    ).json().item.key as string;

    const p2k1 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${p2}/items`,
        payload: { title: "登录页联调", kind: "story", statusId: "unstarted" },
      })
    ).json().item.key as string;

    // 1. 建立同项目阻塞 k1 -> k2
    const relRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p1}/items/${k1}/relations`,
      payload: { targetKey: k2, kind: "blocks", note: "需先完成鉴权" },
    });
    expect(relRes.statusCode).toBe(201);
    const relId = relRes.json().relation.id as string;

    // 反向阻塞 k2 -> k1 应被环检测拦截（409 RELATION_CYCLE）
    const cycleRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p1}/items/${k2}/relations`,
      payload: { targetKey: k1, kind: "blocks" },
    });
    expect(cycleRes.statusCode).toBe(409);
    expect(cycleRes.json().code).toBe("RELATION_CYCLE");

    // 无向关系 relates_to 反向重复应返回 409 RELATION_EXISTS
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p1}/items/${k1}/relations`,
          payload: { targetKey: k2, kind: "relates_to" },
        })
      ).statusCode,
    ).toBe(201);
    const dupRelates = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p1}/items/${k2}/relations`,
      payload: { targetKey: k1, kind: "relates_to" },
    });
    expect(dupRelates.statusCode).toBe(409);
    expect(dupRelates.json().code).toBe("RELATION_EXISTS");

    // 2. 建立跨项目阻塞 k2 -> p2k1，并验证跨项目三跳环 p2k1 -> k1 被拦截
    const crossRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p1}/items/${k2}/relations`,
      payload: { targetProjectId: p2, targetKey: p2k1, kind: "blocks" },
    });
    expect(crossRes.statusCode).toBe(201);
    const crossId = crossRes.json().relation.id as string;

    const crossCycle = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p2}/items/${p2k1}/relations`,
      payload: { targetProjectId: p1, targetKey: k1, kind: "blocks" },
    });
    expect(crossCycle.statusCode).toBe(409);
    expect(crossCycle.json().code).toBe("RELATION_CYCLE");

    // 3. 建立项目间显式依赖 p2 -> p1，验证反向依赖环检测
    const projDep = await app.inject({
      method: "POST",
      url: "/api/v1/graph/links",
      payload: {
        sourceType: "project",
        sourceProjectId: p2,
        targetType: "project",
        targetProjectId: p1,
        kind: "project_depends",
      },
    });
    expect(projDep.statusCode).toBe(201);
    const projDepId = projDep.json().link.id as string;

    const projCycle = await app.inject({
      method: "POST",
      url: "/api/v1/graph/links",
      payload: {
        sourceType: "project",
        sourceProjectId: p1,
        targetType: "project",
        targetProjectId: p2,
        kind: "project_depends",
      },
    });
    expect(projCycle.statusCode).toBe(409);
    expect(projCycle.json().code).toBe("RELATION_CYCLE");

    // 4. 看板 blockedByCount 校验（同项目 k2 与跨项目 p2k1 均被阻塞 1 次）
    const board1 = (await app.inject({ method: "GET", url: `/api/v1/projects/${p1}/board` })).json();
    const k2Card = board1.columns
      .flatMap((c: { items: Array<{ key: string; blockedByCount?: number }> }) => c.items)
      .find((it: { key: string }) => it.key === k2);
    expect(k2Card?.blockedByCount).toBe(1);

    const board2 = (await app.inject({ method: "GET", url: `/api/v1/projects/${p2}/board` })).json();
    const p2k1Card = board2.columns
      .flatMap((c: { items: Array<{ key: string; blockedByCount?: number }> }) => c.items)
      .find((it: { key: string }) => it.key === p2k1);
    expect(p2k1Card?.blockedByCount).toBe(1);

    // 完成前置任务 k1 后，k2 的 blockedByCount 应归零
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${p1}/items/${k1}/move`,
      payload: { statusId: "completed" },
    });
    const board1After = (await app.inject({ method: "GET", url: `/api/v1/projects/${p1}/board` })).json();
    const k2After = board1After.columns
      .flatMap((c: { items: Array<{ key: string; blockedByCount?: number }> }) => c.items)
      .find((it: { key: string }) => it.key === k2);
    expect(k2After?.blockedByCount).toBe(0);

    // 5. 星图 GET /api/v1/graph 应返回全部显式边
    const graphRes = (await app.inject({ method: "GET", url: "/api/v1/graph?refresh=1" })).json();
    const explicitEdges = graphRes.edges.filter((e: { explicit?: boolean }) => e.explicit === true);
    expect(explicitEdges.some((e: { relationId?: string; kind: string }) => e.relationId === relId && e.kind === "blocks")).toBe(true);
    expect(explicitEdges.some((e: { relationId?: string; kind: string }) => e.relationId === crossId && e.kind === "blocks")).toBe(true);
    expect(explicitEdges.some((e: { relationId?: string; kind: string }) => e.relationId === projDepId && e.kind === "project_depends")).toBe(true);

    // 6. 删除显式边后星图不再包含该边
    expect((await app.inject({ method: "DELETE", url: `/api/v1/projects/${p1}/relations/${relId}` })).statusCode).toBe(204);
    expect((await app.inject({ method: "DELETE", url: `/api/v1/graph/links/${projDepId}` })).statusCode).toBe(204);
    const graphAfterDel = (await app.inject({ method: "GET", url: "/api/v1/graph?refresh=1" })).json();
    expect(graphAfterDel.edges.some((e: { relationId?: string }) => e.relationId === relId)).toBe(false);
    expect(graphAfterDel.edges.some((e: { relationId?: string }) => e.relationId === projDepId)).toBe(false);
  });

  it("MCP kb_link 工具支持 list / create / delete 与权限校验", async () => {
    const { app } = await setup();

    const pid = (
      await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "MCP 关联测试", slug: "mcp-link-test" },
      })
    ).json().project.id as string;

    const k1 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "任务 A", kind: "task", statusId: "started" },
      })
    ).json().item.key as string;
    const k2 = (
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/items`,
        payload: { title: "任务 B", kind: "task", statusId: "unstarted" },
      })
    ).json().item.key as string;

    const origin = "http://127.0.0.1:3100";
    const tokenRes = await app.inject({
      method: "POST",
      url: "/api/v1/mcp/tokens",
      headers: { origin },
      payload: { name: "link-writer", scope: "write", projects: [pid] },
    });
    expect(tokenRes.statusCode).toBe(201);
    const secret = tokenRes.json().token as string;

    const initRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        origin,
        authorization: `Bearer ${secret}`,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } },
      },
    });
    expect(initRes.statusCode).toBe(200);
    const sessionId = initRes.headers["mcp-session-id"] as string;

    const parseRpc = (body: string) => {
      const data = body.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
      return JSON.parse(data ?? body) as { result: { content: Array<{ text: string }> } };
    };

    // 经 MCP HTTP 调用 kb_link create -> list -> delete
    const rpc = (id: number, name: string, args: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          origin,
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-session-id": sessionId,
        },
        payload: { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } },
      });

    const createRpc = await rpc(2, "kb_link", {
      action: "create",
      projectId: pid,
      key: k1,
      targetKey: k2,
      kind: "blocks",
    });
    expect(createRpc.statusCode).toBe(200);
    const createdText = parseRpc(createRpc.body).result.content[0]?.text ?? "{}";
    const createdId = (JSON.parse(createdText) as { relation: { id: string } }).relation.id;
    expect(createdId).toBeTruthy();

    const listRpc = await rpc(3, "kb_link", { action: "list", projectId: pid, key: k2 });
    const listData = JSON.parse(parseRpc(listRpc.body).result.content[0]?.text ?? "{}") as {
      relations: Array<{ id: string }>;
      blockedByCount: number;
    };
    expect(listData.blockedByCount).toBe(1);
    expect(listData.relations.some((r) => r.id === createdId)).toBe(true);

    const delRpc = await rpc(4, "kb_link", { action: "delete", projectId: pid, id: createdId });
    expect(delRpc.statusCode).toBe(200);
    const afterList = JSON.parse(
      parseRpc((await rpc(5, "kb_link", { action: "list", projectId: pid, key: k2 })).body).result.content[0]?.text ?? "{}",
    ) as {
      blockedByCount: number;
    };
    expect(afterList.blockedByCount).toBe(0);
  });
});
