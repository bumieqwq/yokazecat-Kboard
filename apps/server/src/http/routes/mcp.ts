import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AgentChangeRollbackSchema, DomainError, McpAuditQuerySchema } from "@kboard/shared";
import type { McpAuditService } from "../../services/mcp-audit-service.js";
import type { McpTokenService, VerifiedMcpToken } from "../../services/mcp-token-service.js";
import type { AgentChangeService } from "../../services/agent-change-service.js";
import { isAllowedOrigin } from "../../infra/http-origin.js";
import type { McpToolService } from "../../mcp/service.js";
import { createMcpServer } from "../../mcp/server-factory.js";

const SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const SESSION_SWEEP_MS = 5 * 60 * 1000;

interface Session {
  transport: StreamableHTTPServerTransport;
  tokenId: string;
  lastActiveAt: number;
}

export function registerMcpRoutes(
  app: FastifyInstance,
  tools: McpToolService,
  tokens: McpTokenService,
  agentChanges?: AgentChangeService,
  auditService?: McpAuditService,
): void {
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

  if (agentChanges) {
    app.get<{ Querystring: { projectId?: string; limit?: string } }>(
      "/api/v1/mcp/changes",
      async (request) => {
        if (request.headers.origin !== undefined) {
          assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
        }
        const limitRaw = request.query.limit ? Number(request.query.limit) : undefined;
        const limit =
          limitRaw !== undefined && Number.isFinite(limitRaw) ? Math.floor(limitRaw) : undefined;
        return {
          changes: agentChanges.list({
            ...(request.query.projectId ? { projectId: request.query.projectId } : {}),
            ...(limit !== undefined ? { limit } : {}),
          }),
        };
      },
    );

    app.post<{ Params: { id: string } }>(
      "/api/v1/mcp/changes/:id/rollback",
      async (request) => {
        if (request.headers.origin !== undefined) {
          assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
        }
        const parsed = AgentChangeRollbackSchema.safeParse(request.body);
        if (!parsed.success) throw validation("projectId");
        return agentChanges.rollback(parsed.data.projectId, request.params.id);
      },
    );
  }

  if (auditService) {
    app.get("/api/v1/mcp/audit", async (request) => {
      if (request.headers.origin !== undefined) {
        assertSameOrigin(request.headers.origin, request.raw.socket.localPort);
      }
      const parsed = McpAuditQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw validation(parsed.error.issues[0]?.path.join(".") || "query");
      }
      return auditService.query(parsed.data);
    });
  }

  const activeSessions = new Map<string, Session>();
  const sweeper = setInterval(() => {
    const cutoff = Date.now() - SESSION_IDLE_TTL_MS;
    for (const [id, session] of activeSessions) {
      if (session.lastActiveAt < cutoff) {
        activeSessions.delete(id);
        void session.transport.close();
      }
    }
  }, SESSION_SWEEP_MS);
  sweeper.unref();
  app.addHook("onClose", async () => {
    clearInterval(sweeper);
    const pending = [...activeSessions.values()].map((session) => session.transport.close());
    activeSessions.clear();
    await Promise.allSettled(pending);
  });

  for (const method of ["POST", "GET", "DELETE"] as const) {
    app.route({ method, url: "/mcp", handler: async (request, reply) => {
      const token = await authenticate(request.headers.authorization, tokens, reply);
      if (!token) return;
      const sessionId = request.headers["mcp-session-id"];
      let session: Session | undefined;
      if (typeof sessionId === "string") {
        session = activeSessions.get(sessionId);
        if (!session || session.tokenId !== token.tokenId) return reply.code(404).send({ code: "SESSION_NOT_FOUND" });
        session.lastActiveAt = Date.now();
      } else if (method === "POST") {
        session = await createSession(tools, token, activeSessions);
      }
      if (!session) return reply.code(400).send({ code: "SESSION_REQUIRED" });
      await session.transport.handleRequest(request.raw, reply.raw, request.body);
      if (!sessionId && session.transport.sessionId) activeSessions.set(session.transport.sessionId, session);
      if (method === "DELETE" && typeof sessionId === "string") activeSessions.delete(sessionId);
      reply.hijack();
    } });
  }
}

async function createSession(tools: McpToolService, token: VerifiedMcpToken, active: Map<string, Session>): Promise<Session> {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID });
  const server = createMcpServer(tools, token);
  const session: Session = { transport, tokenId: token.tokenId, lastActiveAt: Date.now() };
  transport.onclose = () => { if (transport.sessionId) active.delete(transport.sessionId); };
  await server.connect(transport);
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
