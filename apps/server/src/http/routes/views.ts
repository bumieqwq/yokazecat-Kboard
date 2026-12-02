import type { FastifyInstance } from "fastify";
import { DomainError, ViewCreateSchema, ViewPatchSchema } from "@kboard/shared";
import type { ViewService } from "../../services/view-service.js";

export function registerViewRoutes(app: FastifyInstance, service: ViewService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/views", async (request) => ({ views: service.list(request.params.pid) }));
  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/views", async (request, reply) => {
    const input = ViewCreateSchema.safeParse(request.body);
    if (!input.success) throw validationError("body");
    return reply.code(201).send({ view: service.create(request.params.pid, input.data.name, input.data.query) });
  });
  app.patch<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/views/:id", async (request) => {
    const input = ViewPatchSchema.safeParse(request.body);
    if (!input.success) throw validationError("body");
    return { view: service.patch(request.params.pid, request.params.id, input.data) };
  });
  app.delete<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/views/:id", async (request, reply) => {
    service.delete(request.params.pid, request.params.id);
    return reply.code(204).send();
  });
}

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
