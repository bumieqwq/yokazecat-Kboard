import type { FastifyInstance } from "fastify";
import { DomainError, SprintCreateSchema, SprintPatchSchema } from "@kboard/shared";
import type { SprintService } from "../../services/sprint-service.js";

export function registerSprintRoutes(app: FastifyInstance, service: SprintService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/sprints", async (request) => ({
    sprints: service.list(request.params.pid),
  }));

  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/sprints", async (request, reply) => {
    const input = SprintCreateSchema.safeParse(request.body);
    if (!input.success) throw validationError("body");
    return reply.code(201).send({ sprint: service.create(request.params.pid, input.data) });
  });

  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/sprints/:id",
    async (request) => {
      const input = SprintPatchSchema.safeParse(request.body);
      if (!input.success) throw validationError("body");
      return { sprint: service.patch(request.params.pid, request.params.id, input.data) };
    },
  );

  app.post<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/sprints/:id/start", async (request) => ({
    sprint: service.start(request.params.pid, request.params.id),
  }));

  app.post<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/sprints/:id/complete", async (request) => {
    if (typeof request.body !== "object" || request.body === null || Array.isArray(request.body)) throw validationError("carryTo");
    const body = request.body as Record<string, unknown>;
    if (Object.keys(body).some((key) => key !== "carryTo") || (body.carryTo !== null && body.carryTo !== undefined && typeof body.carryTo !== "string")) throw validationError("carryTo");
    return service.complete(request.params.pid, request.params.id, typeof body.carryTo === "string" ? body.carryTo : null);
  });

  app.get<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/sprints/:id/burndown", async (request) => service.burndown(request.params.pid, request.params.id));
}

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
