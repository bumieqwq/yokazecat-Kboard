import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { DomainError, ITEM_KINDS, z } from "@kboard/shared";
import type { McpTokenService, VerifiedMcpToken } from "../../services/mcp-token-service.js";
import { isAllowedOrigin } from "../../infra/http-origin.js";
import { MCP_TOOLS, type McpToolName } from "../../mcp/tools.js";
import { McpToolService, type McpInput } from "../../mcp/service.js";

interface Session { transport: StreamableHTTPServerTransport; tokenId: string }

export function registerMcpRoutes(app: FastifyInstance, tools: McpToolService, tokens: McpTokenService): void {
  app.post<{ Body: { name?: unknown; scope?: unknown; projects?: unknown; expiresAt?: unknown } }>("/api/v1/mcp/tokens", async (request, reply) => {
    assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
    const body = request.body;
    if (!body || typeof body.name !== "string" || !body.name.trim()) throw validation("name");
    if (body.scope !== "read" && body.scope !== "write" && body.scope !== "admin") throw validation("scope");
    if (body.projects !== undefined && body.projects !== "*" && (!Array.isArray(body.projects) || body.projects.some((entry) => typeof entry !== "string"))) throw validation("projects");
    if (body.expiresAt !== undefined && (typeof body.expiresAt !== "string" || !Number.isFinite(Date.parse(body.expiresAt)))) throw validation("expiresAt");
    const created = await tokens.create({ name: body.name.trim(), scope: body.scope, ...(body.projects !== undefined ? { projects: body.projects as "*" | string[] } : {}), ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt as string } : {}) });
    const metadata = tokens.getMetadata(created.tokenId);
    if (!metadata) throw new DomainError("INTERNAL_ERROR", "令牌创建后无法读取");
    return reply.code(201).send({ token: created.token, tokenId: created.tokenId, ...metadata });
  });
  app.get("/api/v1/mcp/tokens", async (request) => {
    // Same-origin GET fetches omit Origin in browsers. This endpoint only reads
    // metadata, so validate an Origin when supplied and keep it usable in the UI.
    if (request.headers.origin !== undefined)
      assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
    return { tokens: tokens.list() };
  });
  app.delete<{ Params: { id: string } }>("/api/v1/mcp/tokens/:id", async (request, reply) => {
    assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
    tokens.revoke(request.params.id);
    return reply.code(204).send();
  });

  const activeSessions = new Map<string, Session>();
  for (const method of ["POST", "GET", "DELETE"] as const) {
    app.route({ method, url: "/mcp", handler: async (request, reply) => {
      const token = await authenticate(request.headers.authorization, tokens, reply);
      if (!token) return;
      const sessionId = request.headers["mcp-session-id"];
      let session: Session | undefined;
      if (typeof sessionId === "string") {
        session = activeSessions.get(sessionId);
        if (!session || session.tokenId !== token.tokenId) return reply.code(404).send({ code: "SESSION_NOT_FOUND" });
      } else if (method === "POST") {
        session = createSession(tools, token, activeSessions);
      }
      if (!session) return reply.code(400).send({ code: "SESSION_REQUIRED" });
      await session.transport.handleRequest(request.raw, reply.raw, request.body);
      if (!sessionId && session.transport.sessionId) activeSessions.set(session.transport.sessionId, session);
      if (method === "DELETE" && typeof sessionId === "string") activeSessions.delete(sessionId);
      reply.hijack();
    } });
  }
}

function createSession(tools: McpToolService, token: VerifiedMcpToken, active: Map<string, Session>): Session {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID });
  const server = new McpServer({ name: "kboard", version: "0.1.0" });
  const schema = z.object({
    action: z.string().optional(), projectId: z.string().optional(), id: z.string().optional(), key: z.string().optional(), name: z.string().optional(), slug: z.string().optional(), icon: z.string().optional(), color: z.string().optional(), title: z.string().optional(), content: z.string().optional(), kind: z.enum(ITEM_KINDS).optional(), statusId: z.string().optional(), version: z.number().optional(), body: z.string().optional(), query: z.string().optional(), filters: z.record(z.string(), z.unknown()).optional(), dueDate: z.string().nullable().optional(), startDate: z.string().nullable().optional(), endDate: z.string().nullable().optional(), targetDate: z.string().nullable().optional(), goal: z.string().nullable().optional(), status: z.string().optional(), done: z.boolean().optional(), labelIds: z.array(z.string()).optional(), sprintId: z.string().nullable().optional(), releaseId: z.string().nullable().optional(), dry_run: z.boolean().optional(), keys: z.array(z.string()).optional(), changes: z.record(z.string(), z.unknown()).optional(),
  }).passthrough();
  for (const [name, description] of MCP_TOOLS) {
    server.registerTool(name, { description, inputSchema: schema, annotations: { destructiveHint: name === "kb_bulk" || name === "kb_item" || name === "kb_backup" } }, async (input) => {
      try { return { content: [{ type: "text", text: JSON.stringify(await tools.call(name as McpToolName, input as McpInput, token)) }] }; }
      catch (error: unknown) {
        const code = error instanceof DomainError ? error.code : "INTERNAL_ERROR";
        return { content: [{ type: "text", text: JSON.stringify({ code, field: error instanceof DomainError ? error.field : undefined, message: error instanceof Error ? error.message : "工具调用失败", ...(code === "NOT_IMPLEMENTED" ? { availableActions: error instanceof DomainError ? error.availableActions : [] } : {}), suggestion: error instanceof DomainError ? error.suggestion : undefined }) }], isError: true };
      }
    });
  }
  const session = { transport, tokenId: token.tokenId };
  transport.onclose = () => { if (transport.sessionId) active.delete(transport.sessionId); };
  void server.connect(transport);
  return session;
}

async function authenticate(authorization: string | undefined, tokens: McpTokenService, reply: import("fastify").FastifyReply): Promise<VerifiedMcpToken | undefined> {
  const match = /^Bearer\s+(.+)$/i.exec(authorization ?? "");
  if (!match) { reply.code(401).send({ code: "TOKEN_INVALID" }); return undefined; }
  try { return await tokens.verify(match[1]!); }
  catch { reply.code(401).send({ code: "TOKEN_INVALID" }); return undefined; }
}

function assertSameOrigin(origin: string | undefined, port: number | undefined): void {
  if (!isAllowedOrigin(origin, port)) throw new DomainError("VALIDATION_FAILED", "Origin 不允许", { field: "origin" });
}
function validation(field: string): DomainError { return new DomainError("VALIDATION_FAILED", "请求参数无效", { field }); }
