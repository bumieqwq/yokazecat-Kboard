import type { FastifyInstance } from "fastify";
import { DomainError, GraphQuerySchema } from "@kboard/shared";
import type { GraphService } from "../../services/graph-service.js";

export function registerGraphRoutes(app: FastifyInstance, service: GraphService): void {
  app.get("/api/v1/graph", async (request) => {
    const parsed = GraphQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "星图查询参数无效", { field: "query" });
    }
    return service.getGraph(parsed.data);
  });
}
