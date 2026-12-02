import type { FastifyInstance } from "fastify";
import { DomainError, InboxQuerySchema } from "@kboard/shared";
import type { InboxService } from "../../services/inbox-service.js";

export function registerInboxRoutes(app: FastifyInstance, service: InboxService): void {
  app.get("/api/v1/inbox/bugs", async (request) => {
    const parsed = InboxQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new DomainError("VALIDATION_FAILED", "请求参数无效", { field: "query" });
    return service.list(parsed.data);
  });
}
