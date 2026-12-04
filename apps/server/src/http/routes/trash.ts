import type { FastifyInstance } from "fastify";
import type { TrashService } from "../../services/trash-service.js";

export function registerTrashRoutes(app: FastifyInstance, service: TrashService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/trash", async (request) => ({
    items: service.list(request.params.pid),
  }));

  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/trash/:key/restore",
    async (request) => ({
      item: service.restore(request.params.pid, request.params.key),
    }),
  );

  app.delete<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/trash/:key",
    async (request, reply) => {
      await service.purge(request.params.pid, request.params.key);
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/trash",
    async (request) => service.empty(request.params.pid),
  );
}
