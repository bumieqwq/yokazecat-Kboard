import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { M5Service } from "../../services/m5-service.js";

export function registerM5Routes(app: FastifyInstance, service: M5Service): void {
  app.get<{ Params: { pid: string }; Querystring: { releaseId?: string } }>("/api/v1/projects/:pid/milestones", async (request) => ({ milestones: service.milestones(request.params.pid, request.query.releaseId) }));
  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/milestones", async (request, reply) => {
    const body = parseMilestone(request.body, false);
    return reply.code(201).send({ milestone: service.createMilestone(request.params.pid, body) });
  });
  app.patch<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/milestones/:id", async (request) => ({ milestone: service.patchMilestone(request.params.pid, request.params.id, parseMilestone(request.body, true)) }));
  app.delete<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/milestones/:id", async (request, reply) => { service.deleteMilestone(request.params.pid, request.params.id); return reply.code(204).send(); });
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/reports/velocity", async (request) => service.velocity(request.params.pid));
  app.get<{ Params: { pid: string }; Querystring: { from?: string; to?: string } }>("/api/v1/projects/:pid/reports/throughput", async (request) => {
    if (!request.query.from || !request.query.to || !/^\d{4}-\d{2}-\d{2}$/.test(request.query.from) || !/^\d{4}-\d{2}-\d{2}$/.test(request.query.to)) throw new DomainError("VALIDATION_FAILED", "需要有效的 from 和 to 日期", { field: "query" });
    return service.throughput(request.params.pid, request.query.from, request.query.to);
  });
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/reports/distribution", async (request) => service.distribution(request.params.pid));
}

function parseMilestone(value: unknown, partial: boolean) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid();
  const body = value as Record<string, unknown>;
  const allowed = new Set(["name", "dueDate", "releaseId", "status", "position"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw invalid();
  if ((!partial || body.name !== undefined) && (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.length > 100)) throw invalid();
  if (body.dueDate !== undefined && body.dueDate !== null && (typeof body.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate))) throw invalid();
  if (body.releaseId !== undefined && body.releaseId !== null && typeof body.releaseId !== "string") throw invalid();
  if (body.status !== undefined && body.status !== "planned" && body.status !== "reached") throw invalid();
  if (body.position !== undefined && (typeof body.position !== "number" || !Number.isInteger(body.position))) throw invalid();
  return { ...(body.name === undefined ? {} : { name: body.name as string }), ...(body.dueDate === undefined ? {} : { dueDate: body.dueDate as string | null }), ...(body.releaseId === undefined ? {} : { releaseId: body.releaseId as string | null }), ...(body.status === undefined ? {} : { status: body.status as "planned" | "reached" }), ...(body.position === undefined ? {} : { position: body.position as number }) };
}

function invalid() { return new DomainError("VALIDATION_FAILED", "请求参数无效", { field: "body" }); }
