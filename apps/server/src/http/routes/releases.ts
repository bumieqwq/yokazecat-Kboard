import type { FastifyInstance } from "fastify";
import { DomainError, ReleaseCreateSchema, ReleasePatchSchema } from "@kboard/shared";
import type { ReleaseService } from "../../services/release-service.js";

export function registerReleaseRoutes(app: FastifyInstance, service: ReleaseService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/releases", async (request) => ({
    releases: service.list(request.params.pid),
  }));

  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/releases", async (request, reply) => {
    const input = ReleaseCreateSchema.safeParse(request.body);
    if (!input.success) throw validationError("body");
    return reply.code(201).send({ release: service.create(request.params.pid, input.data) });
  });

  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/releases/:id",
    async (request) => {
      const input = ReleasePatchSchema.safeParse(request.body);
      if (!input.success) throw validationError("body");
      return { release: service.patch(request.params.pid, request.params.id, input.data) };
    },
  );

  app.post<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/releases/:id/release", async (request) => ({ release: service.release(request.params.pid, request.params.id) }));
  app.get<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/releases/:id/changelog", async (request) => service.changelog(request.params.pid, request.params.id));
}

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
