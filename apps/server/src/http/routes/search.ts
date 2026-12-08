import type { FastifyInstance } from "fastify";
import { DomainError, WorkspaceSearchQuerySchema } from "@kboard/shared";
import type { SearchService } from "../../services/search-service.js";

export function registerSearchRoutes(app: FastifyInstance, service: SearchService): void {
  app.get("/api/v1/search", async (request) => {
    const parsed = WorkspaceSearchQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "全局搜索参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "query",
      });
    }
    return service.searchActiveWorkspace(parsed.data);
  });
}
