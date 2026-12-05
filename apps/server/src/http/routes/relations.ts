import type { FastifyInstance } from "fastify";
import { CreateItemRelationSchema, DomainError } from "@kboard/shared";
import type { RelationService } from "../../services/relation-service.js";

export function registerRelationRoutes(app: FastifyInstance, service: RelationService): void {
  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/relations",
    async (request) => {
      return service.listItemRelations(request.params.pid, request.params.key);
    },
  );

  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/relations",
    async (request, reply) => {
      const parsed = CreateItemRelationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "关系参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      const relation = service.createItemRelation(
        request.params.pid,
        request.params.key,
        parsed.data,
      );
      return reply.code(201).send({ relation });
    },
  );

  app.delete<{ Params: { pid: string; relationId: string } }>(
    "/api/v1/projects/:pid/relations/:relationId",
    async (request, reply) => {
      service.deleteProjectRelation(request.params.pid, request.params.relationId);
      return reply.code(204).send();
    },
  );
}
