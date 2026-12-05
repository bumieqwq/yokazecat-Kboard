import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import WebSocket from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { APP_VERSION } from "@kboard/shared";
import { createApp } from "../app.js";
import { createServicesContainer } from "../composition/container.js";
import { openDatabase } from "../infra/database.js";

interface Fixture { app: ReturnType<typeof createApp>; db: Database.Database; dir: string; projectId: string; origin: string }
const fixtures: Fixture[] = [];
const sockets: WebSocket[] = [];
afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.close());
  await Promise.all(fixtures.splice(0).map(async (fixture) => { await fixture.app.close(); fixture.db.close(); await rm(fixture.dir, { recursive: true, force: true }); }));
});

async function setup(disabledModules?: string[]): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), "kanban-mcp-http-"));
  const db = new Database(join(dir, "registry.db"));
  const app = createApp({
    registry: db,
    workspaceRoot: dir,
    logger: false,
    ...(disabledModules ? { disabledModules } : {}),
  });
  await app.ready();
  const project = await app.inject({ method: "POST", url: "/api/v1/projects", payload: { name: "HTTP MCP", slug: "http-mcp", keyPrefix: "HM" } });
  const projectId = project.json().project.id as string;
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const fixture = { app, db, dir, projectId, origin: `http://127.0.0.1:${port}` };
  fixtures.push(fixture);
  return fixture;
}

async function issue(f: Fixture, scope: "read" | "write" | "admin" = "write"): Promise<string> {
  const response = await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers: { origin: f.origin }, payload: { name: `token-${Math.random()}`, scope, projects: [f.projectId] } });
  expect(response.statusCode).toBe(201);
  return response.json().token as string;
}

async function initialize(f: Fixture, token: string): Promise<string> {
  const response = await f.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}`, origin: f.origin, accept: "application/json, text/event-stream", "content-type": "application/json" }, payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } } });
  expect(response.statusCode).toBe(200);
  const session = response.headers["mcp-session-id"];
  expect(session).toEqual(expect.any(String));
  return session as string;
}

async function rpc(f: Fixture, token: string, session: string, id: number, method: string, params?: object) {
  return f.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}`, origin: f.origin, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-session-id": session }, payload: { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) } });
}
interface RpcBody { result?: { serverInfo?: { version?: string }; tools?: Array<{ name: string; inputSchema?: { properties?: Record<string, unknown> } }>; content?: Array<{ text: string }>; isError?: boolean } }
function rpcBody(response: { body: string }): RpcBody {
  const data = response.body.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
  return JSON.parse(data ?? response.body) as RpcBody;
}

describe("MCP HTTP and token API", () => {
  it("creates a token once and lists metadata without secret material", async () => {
    const f = await setup();
    const created = await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers: { origin: f.origin }, payload: { name: "一次展示", scope: "read", projects: [f.projectId] } });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ token: expect.stringMatching(/^kb_/), name: "一次展示", scope: "read", projects: [f.projectId] });
    const list = await f.app.inject({ method: "GET", url: "/api/v1/mcp/tokens", headers: { origin: f.origin } });
    expect(list.json().tokens[0]).not.toHaveProperty("secretHash");
    expect(list.json().tokens[0]).not.toHaveProperty("secret_hash");
    expect(JSON.stringify(list.json())).not.toContain(created.json().token);
  });
  it("rejects invalid scope and duplicate names with stable responses", async () => {
    const f = await setup();
    const headers = { origin: f.origin };
    expect((await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers, payload: { name: "bad", scope: "root" } })).statusCode).toBe(400);
    const payload = { name: "重复名", scope: "read" };
    expect((await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers, payload })).statusCode).toBe(201);
    const duplicate = await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers, payload });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe("TOKEN_NAME_TAKEN");
  });
  it("revokes a token so MCP authentication returns 401", async () => {
    const f = await setup();
    const token = await issue(f);
    const listed = (await f.app.inject({ method: "GET", url: "/api/v1/mcp/tokens", headers: { origin: f.origin } })).json().tokens[0];
    expect((await f.app.inject({ method: "DELETE", url: `/api/v1/mcp/tokens/${listed.id}`, headers: { origin: f.origin } })).statusCode).toBe(204);
    const rejected = await f.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}` }, payload: {} });
    expect(rejected.statusCode).toBe(401);
    expect(rejected.json()).toEqual({ code: "TOKEN_INVALID" });
  });
  it("serves kb_context, APP_VERSION, attachment schema fields, and field.list", async () => {
    const f = await setup(); const token = await issue(f);
    const initResponse = await f.app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}`, origin: f.origin, accept: "application/json, text/event-stream", "content-type": "application/json" }, payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } } });
    expect(initResponse.statusCode).toBe(200);
    expect(rpcBody(initResponse).result?.serverInfo?.version).toBe(APP_VERSION);
    const session = initResponse.headers["mcp-session-id"] as string;
    const listed = await rpc(f, token, session, 2, "tools/list");
    expect(listed.statusCode).toBe(200);
    const tools = rpcBody(listed).result?.tools ?? [];
    expect(tools).toHaveLength(20);
    const attachmentTool = tools.find((tool) => tool.name === "kb_attachment");
    expect(attachmentTool?.inputSchema?.properties).toMatchObject({ mime: expect.any(Object), data: expect.any(Object), attachmentId: expect.any(Object) });
    const context = await rpc(f, token, session, 3, "tools/call", { name: "kb_context", arguments: {} });
    expect(context.statusCode).toBe(200);
    expect(rpcBody(context).result?.content?.[0]?.text).toContain("HTTP MCP");
    const fields = await rpc(f, token, session, 4, "tools/call", { name: "kb_taxonomy", arguments: { action: "field.list", projectId: f.projectId } });
    expect(fields.statusCode).toBe(200);
    expect(rpcBody(fields).result?.isError).not.toBe(true);
    const container = createServicesContainer({ registry: f.db, workspaceRoot: f.dir });
    try {
      const verified = await container.tokenService!.verify(token);
      await expect(container.mcpToolService!.call("kb_taxonomy", { action: "field.list", projectId: f.projectId }, verified)).resolves.toEqual([]);
    } finally {
      container.dispose();
    }
  });
  it("returns 401 without a bearer token", async () => {
    const f = await setup();
    const response = await f.app.inject({ method: "POST", url: "/mcp", payload: {} });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ code: "TOKEN_INVALID" });
  });
  it("rejects MCP writes through a read-only token", async () => {
    const f = await setup(); const token = await issue(f, "read"); const session = await initialize(f, token);
    const response = await rpc(f, token, session, 2, "tools/call", { name: "kb_item", arguments: { action: "create", projectId: f.projectId, title: "不应创建", kind: "task" } });
    expect(rpcBody(response).result?.isError).toBe(true);
    expect(rpcBody(response).result?.content?.[0]?.text).toContain("FORBIDDEN_SCOPE");
  });
  it("HTTP item creation broadcasts item.created and records agent activity", async () => {
    const f = await setup(); const token = await issue(f); const session = await initialize(f, token);
    const ticketResponse = await f.app.inject({ method: "POST", url: `/api/v1/projects/${f.projectId}/ws-ticket`, headers: { origin: f.origin } });
    const ws = new WebSocket(`ws://127.0.0.1:${new URL(f.origin).port}/ws?projectId=${f.projectId}`, { headers: { origin: f.origin, cookie: `kb_ws=${ticketResponse.json().ticket}` } });
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => { ws.on("message", () => resolve()); ws.on("error", reject); });
    const event = new Promise<string>((resolve, reject) => { const timer = setTimeout(() => reject(new Error("WS event timeout")), 2000); ws.on("message", (data) => { clearTimeout(timer); resolve(data.toString()); }); });
    const response = await rpc(f, token, session, 2, "tools/call", { name: "kb_item", arguments: { action: "create", projectId: f.projectId, title: "HTTP Agent 条目", kind: "task" } });
    expect(response.statusCode).toBe(200);
    expect(await event).toContain("item.created");
    const projectDb = openDatabase(join(f.dir, "projects", "http-mcp", "project.db"));
    try { expect(projectDb.prepare("SELECT actor_type,actor_id FROM activities WHERE verb='item.created'").get()).toMatchObject({ actor_type: "agent", actor_id: expect.stringMatching(/^mcp:token-/) }); }
    finally { projectDb.close(); }
  });

  it("enforces session lifecycle, cross-token isolation, DELETE teardown, and mid-session revocation", async () => {
    const f = await setup();
    const tokenA = await issue(f, "write");
    const tokenB = await issue(f, "write");

    // GET / DELETE 缺少 mcp-session-id -> 400 SESSION_REQUIRED
    const getMissing = await f.app.inject({ method: "GET", url: "/mcp", headers: { authorization: `Bearer ${tokenA}` } });
    expect(getMissing.statusCode).toBe(400);
    expect(getMissing.json()).toEqual({ code: "SESSION_REQUIRED" });

    const delMissing = await f.app.inject({ method: "DELETE", url: "/mcp", headers: { authorization: `Bearer ${tokenA}` } });
    expect(delMissing.statusCode).toBe(400);
    expect(delMissing.json()).toEqual({ code: "SESSION_REQUIRED" });

    // 未知 session -> 404 SESSION_NOT_FOUND
    const unknown = await rpc(f, tokenA, "non-existent-session", 2, "tools/list");
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ code: "SESSION_NOT_FOUND" });

    // Token B 盗用 Token A 的 session -> 404 SESSION_NOT_FOUND
    const sessionA = await initialize(f, tokenA);
    const hijacked = await rpc(f, tokenB, sessionA, 3, "tools/list");
    expect(hijacked.statusCode).toBe(404);
    expect(hijacked.json()).toEqual({ code: "SESSION_NOT_FOUND" });

    // 销毁 sessionA 后再次复用 -> 404 SESSION_NOT_FOUND
    const closed = await f.app.inject({
      method: "DELETE",
      url: "/mcp",
      headers: { authorization: `Bearer ${tokenA}`, origin: f.origin, "mcp-session-id": sessionA },
    });
    expect(closed.statusCode).toBe(200);
    const afterClose = await rpc(f, tokenA, sessionA, 4, "tools/list");
    expect(afterClose.statusCode).toBe(404);
    expect(afterClose.json()).toEqual({ code: "SESSION_NOT_FOUND" });

    // 会话中吊销令牌 -> 下一次调用立即 401 TOKEN_INVALID
    const sessionB = await initialize(f, tokenB);
    const tokens = (await f.app.inject({ method: "GET", url: "/api/v1/mcp/tokens", headers: { origin: f.origin } })).json()
      .tokens as Array<{ id: string }>;
    const tokenBId = tokens[1]!.id;
    expect((await f.app.inject({ method: "DELETE", url: `/api/v1/mcp/tokens/${tokenBId}`, headers: { origin: f.origin } })).statusCode).toBe(204);
    const afterRevoke = await rpc(f, tokenB, sessionB, 5, "tools/list");
    expect(afterRevoke.statusCode).toBe(401);
    expect(afterRevoke.json()).toEqual({ code: "TOKEN_INVALID" });
  });

  it("rejects cross-origin token/rollback calls, validates expiresAt, and updates useCount/lastUsedAt", async () => {
    const f = await setup();
    const evilOrigin = "https://evil.example.com";

    expect(
      (await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers: { origin: evilOrigin }, payload: { name: "x", scope: "read" } })).statusCode,
    ).toBe(400);
    expect(
      (await f.app.inject({ method: "POST", url: "/api/v1/mcp/tokens", headers: { origin: f.origin }, payload: { name: "bad-exp", scope: "read", expiresAt: "not-a-date" } })).statusCode,
    ).toBe(400);
    expect(
      (await f.app.inject({ method: "POST", url: "/api/v1/mcp/changes/chg-1/rollback", headers: { origin: evilOrigin }, payload: { projectId: f.projectId } })).statusCode,
    ).toBe(400);

    const token = await issue(f, "write");
    const session = await initialize(f, token);
    await rpc(f, token, session, 2, "tools/call", { name: "kb_context", arguments: {} });

    const listed = (await f.app.inject({ method: "GET", url: "/api/v1/mcp/tokens", headers: { origin: f.origin } })).json()
      .tokens as Array<{ useCount: number; lastUsedAt: string | null }>;
    expect(listed[0]?.useCount).toBeGreaterThanOrEqual(2);
    expect(listed[0]?.lastUsedAt).toBeTruthy();
  });

  it("connects via official MCP SDK StreamableHTTPClientTransport and exposes updated schema properties", async () => {
    const f = await setup();
    const token = await issue(f, "write");
    const transport = new StreamableHTTPClientTransport(new URL(`${f.origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: "sdk-http-e2e", version: "1.0.0" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(20);
      const itemTool = tools.find((t) => t.name === "kb_item");
      expect(itemTool?.inputSchema?.properties).toMatchObject({
        parentKey: expect.any(Object),
        priority: expect.any(Object),
        severity: expect.any(Object),
      });

      const created = await client.callTool({
        name: "kb_item",
        arguments: { action: "create", projectId: f.projectId, title: "SDK HTTP 条目", kind: "bug", priority: 1, severity: 2 },
      });
      expect(created.isError).not.toBe(true);
      const text = (created.content as Array<{ type: string; text?: string }>)[0]?.text ?? "{}";
      expect(JSON.parse(text)).toMatchObject({ title: "SDK HTTP 条目", priority: 1, severity: 2 });
    } finally {
      await client.close();
    }
  });

  it("hides disabled modules from HTTP tools/list and returns 404 when mod.mcp is disabled", async () => {
    const fPartial = await setup(["mod.git", "mod.sprints"]);
    const token = await issue(fPartial, "read");
    const session = await initialize(fPartial, token);
    const listed = await rpc(fPartial, token, session, 2, "tools/list");
    const names = (rpcBody(listed).result?.tools ?? []).map((t) => t.name);
    expect(names).not.toContain("kb_git");
    expect(names).not.toContain("kb_sprint");
    expect(names).toContain("kb_item");

    const fDisabled = await setup(["mod.mcp"]);
    expect((await fDisabled.app.inject({ method: "GET", url: "/api/v1/mcp/tokens" })).statusCode).toBe(404);
    expect((await fDisabled.app.inject({ method: "POST", url: "/mcp", payload: {} })).statusCode).toBe(404);
  });
});
