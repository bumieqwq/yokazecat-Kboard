import type { FastifyInstance } from "fastify";
import { CreateWorkspaceLinkSchema, DomainError, GraphQuerySchema } from "@kboard/shared";
import type { GraphService } from "../../services/graph-service.js";
import type { RelationService } from "../../services/relation-service.js";

export function registerGraphRoutes(
  app: FastifyInstance,
  service: GraphService,
  relations?: RelationService,
): void {
  app.get("/api/v1/graph", async (request) => {
    const parsed = GraphQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "星图查询参数无效", { field: "query" });
    }
    return service.getGraph(parsed.data);
  });

  if (!relations) return;

  app.get("/api/v1/graph/links", async () => {
    return { links: relations.listWorkspaceLinks() };
  });

  app.post("/api/v1/graph/links", async (request, reply) => {
    const parsed = CreateWorkspaceLinkSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "跨项目关系参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "body",
      });
    }
    const link = relations.createWorkspaceLink(parsed.data);
    service.invalidateCache();
    return reply.code(201).send({ link });
  });

  app.delete<{ Params: { linkId: string } }>("/api/v1/graph/links/:linkId", async (request, reply) => {
    relations.deleteWorkspaceLink(request.params.linkId);
    service.invalidateCache();
    return reply.code(204).send();
  });
}
