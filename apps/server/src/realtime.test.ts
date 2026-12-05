import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import WebSocket from "ws";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

interface Context {
  app: FastifyInstance;
  db: Database.Database;
  dir: string;
  pid: string;
  url: string;
  origin: string;
}
interface Packet {
  type: string;
  seq?: number;
  payload?: { kind?: string; reason?: string; [key: string]: unknown };
}
const contexts: Context[] = [];
const clients: WebSocket[] = [];

afterEach(async () => {
  delete process.env.REALTIME_HEARTBEAT_MS;
  delete process.env.REALTIME_BUFFER_SIZE;
  clients.splice(0).forEach((client) => client.close());
  await Promise.all(
    contexts.splice(0).map(async (context) => {
      await context.app.close();
      context.db.close();
      await rm(context.dir, { recursive: true, force: true });
    }),
  );
});

async function setup(): Promise<Context> {
  const dir = await mkdtemp(join(tmpdir(), "kanban-ws-"));
  const db = new Database(join(dir, "registry.db"));
  const app = createApp({ registry: db, workspaceRoot: dir, logger: false });
  await app.ready();
  await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name: "实时", slug: "live" },
  });
  const pid = (
    await app.inject({ method: "GET", url: "/api/v1/projects" })
  ).json().projects[0].id as string;
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const context = {
    app,
    db,
    dir,
    pid,
    url: `ws://127.0.0.1:${port}/ws`,
    origin: `http://127.0.0.1:${port}`,
  };
  contexts.push(context);
  return context;
}

async function issue(
  context: Context,
  pid = context.pid,
  origin = context.origin,
): Promise<string> {
  const response = await context.app.inject({
    method: "POST",
    url: `/api/v1/projects/${pid}/ws-ticket`,
    headers: { origin },
  });
  return response.json().ticket as string;
}

function open(
  context: Context,
  pid = context.pid,
  ticket?: string,
  origin = context.origin,
): WebSocket {
  const client = new WebSocket(
    `${context.url}?projectId=${encodeURIComponent(pid)}`,
    { headers: { origin, ...(ticket ? { cookie: `kb_ws=${ticket}` } : {}) } },
  );
  clients.push(client);
  return client;
}

function next(client: WebSocket): Promise<Packet> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new DOMException("等待消息超时", "TimeoutError")),
      1500,
    );
    client.on("message", (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Packet);
    });
    client.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function nextMany(client: WebSocket, count: number): Promise<Packet[]> {
  return new Promise((resolve, reject) => {
    const packets: Packet[] = [];
    const timer = setTimeout(
      () => reject(new DOMException("等待消息超时", "TimeoutError")),
      1500,
    );
    client.on("message", (data) => {
      packets.push(JSON.parse(data.toString()) as Packet);
      if (packets.length === count) {
        clearTimeout(timer);
        resolve(packets);
      }
    });
    client.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function closeCode(client: WebSocket): Promise<number> {
  return new Promise((resolve) => client.on("close", (code) => resolve(code)));
}

async function connected(
  context: Context,
  pid = context.pid,
): Promise<{ client: WebSocket; welcome: Packet }> {
  const client = open(context, pid, await issue(context, pid));
  return { client, welcome: await next(client) };
}

async function createItem(context: Context): Promise<void> {
  await context.app.inject({
    method: "POST",
    url: `/api/v1/projects/${context.pid}/items`,
    payload: { title: "测试条目", kind: "task" },
  });
}

describe("WebSocket 握手票据", () => {
  it("URL 不带 ticket 时仍可通过 Cookie 握手连接", async () => {
    const c = await setup();
    const { client, welcome } = await connected(c);
    expect(new URL(client.url).searchParams.has("ticket")).toBe(false);
    expect(welcome.type).toBe("welcome");
  });

  it("签发票据时设置受限 Cookie 并保留响应票据", async () => {
    const c = await setup();
    const response = await c.app.inject({
      method: "POST",
      url: `/api/v1/projects/${c.pid}/ws-ticket`,
      headers: { origin: c.origin },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ticket: expect.any(String) });
    expect(response.headers["set-cookie"]).toContain(
      "HttpOnly; SameSite=Strict; Path=/ws; Max-Age=60",
    );
  });
});

describe("WebSocket 实时通道", () => {
  it("申请票据并连接后收到欢迎消息", async () => {
    const c = await setup();
    const { welcome } = await connected(c);
    expect(welcome.type).toBe("welcome");
    expect(welcome.payload?.projectId).toBe(c.pid);
  });

  it("创建条目后收到递增序号事件", async () => {
    const c = await setup();
    const { client } = await connected(c);
    const event = next(client);
    await createItem(c);
    expect(await event).toMatchObject({
      type: "event",
      seq: 1,
      payload: { kind: "item.created" },
    });
  });

  it("两个客户端收到相同序号", async () => {
    const c = await setup();
    const a = await connected(c);
    const b = await connected(c);
    const ae = next(a.client);
    const be = next(b.client);
    await createItem(c);
    expect((await ae).seq).toBe((await be).seq);
  });

  it("断线后按 lastSeq 收到续传内容", async () => {
    const c = await setup();
    const first = await connected(c);
    const disconnected = closeCode(first.client);
    first.client.close();
    await disconnected;
    await createItem(c);
    const resumed = await connected(c);
    const replay = nextMany(resumed.client, 2);
    resumed.client.send(
      JSON.stringify({ type: "resume", payload: { lastSeq: 0 } }),
    );
    expect(await replay).toMatchObject([
      { type: "replay" },
      { type: "event", payload: { kind: "item.created" } },
    ]);
  });

  it("缓冲设为二且落后三条时触发 resync", async () => {
    process.env.REALTIME_BUFFER_SIZE = "2";
    const c = await setup();
    await createItem(c);
    await createItem(c);
    await createItem(c);
    const { client } = await connected(c);
    const replay = next(client);
    client.send(JSON.stringify({ type: "resume", payload: { lastSeq: 0 } }));
    expect(await replay).toMatchObject({
      type: "resync",
      payload: { reason: "buffer-overflow" },
    });
    delete process.env.REALTIME_BUFFER_SIZE;
  });

  it("缺少票据时以 4001 拒绝", async () => {
    const c = await setup();
    const client = open(c);
    expect(await closeCode(client)).toBe(4001);
  });

  it("票据复用时以 4001 拒绝", async () => {
    const c = await setup();
    const token = await issue(c);
    await next(open(c, c.pid, token));
    expect(await closeCode(open(c, c.pid, token))).toBe(4001);
  });

  it("错误 Origin 时以 4003 拒绝", async () => {
    const c = await setup();
    const token = await issue(c);
    expect(await closeCode(open(c, c.pid, token, "https://evil.example"))).toBe(
      4003,
    );
  });

  it("不存在项目时以 4004 拒绝", async () => {
    const c = await setup();
    const token = await issue(c);
    c.db.prepare("UPDATE projects SET state='missing' WHERE id=?").run(c.pid);
    expect(await closeCode(open(c, c.pid, token))).toBe(4004);
  });

  it("心跳 ping 收到 pong 后连接保持", async () => {
    process.env.REALTIME_HEARTBEAT_MS = "25";
    const c = await setup();
    const { client } = await connected(c);
    expect((await next(client)).type).toBe("ping");
    const pong = next(client);
    client.send(JSON.stringify({ type: "ping", payload: { t: 8 } }));
    expect(await pong).toMatchObject({ type: "pong", payload: { t: 8 } });
    delete process.env.REALTIME_HEARTBEAT_MS;
  });

  it("不同项目之间隔离事件", async () => {
    process.env.REALTIME_HEARTBEAT_MS = "25";
    const c = await setup();
    await c.app.inject({
      method: "POST",
      url: "/api/v1/projects",
      payload: { name: "另一个", slug: "other" },
    });
    const projects = (
      await c.app.inject({ method: "GET", url: "/api/v1/projects" })
    ).json().projects as Array<{ id: string }>;
    const otherPid = projects.find((project) => project.id !== c.pid)?.id ?? "";
    const other = await connected(c, otherPid);
    await createItem(c);
    expect((await next(other.client)).type).toBe("ping");
    delete process.env.REALTIME_HEARTBEAT_MS;
  });

  it("关闭 WS 后 HTTP 写入仍成功", async () => {
    const c = await setup();
    const { client } = await connected(c);
    client.close();
    const response = await c.app.inject({
      method: "POST",
      url: `/api/v1/projects/${c.pid}/items`,
      payload: { title: "仍可写入", kind: "task" },
    });
    expect(response.statusCode).toBe(201);
  });

  it("工作区通配频道 * 可签发票据并接收跨项目实时事件", async () => {
    const c = await setup();
    const ticketRes = await c.app.inject({
      method: "POST",
      url: "/api/v1/ws-ticket",
      headers: { origin: c.origin },
    });
    expect(ticketRes.statusCode).toBe(200);
    const token = (ticketRes.json() as { ticket: string }).ticket;

    const wsClient = open(c, "*", token);
    const welcome = await next(wsClient);
    expect(welcome).toMatchObject({
      type: "welcome",
      payload: { projectId: "*", seq: 0 },
    });

    const eventPromise = next(wsClient);
    await createItem(c);
    const received = await eventPromise;
    expect(received).toMatchObject({
      type: "event",
      projectId: c.pid,
      seq: 1,
      payload: { kind: "item.created", projectId: c.pid },
    });
  });
});
