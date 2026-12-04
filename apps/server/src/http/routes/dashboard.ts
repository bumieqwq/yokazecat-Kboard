import type { FastifyInstance } from "fastify";
import { DashboardTodayQuerySchema, DomainError } from "@kboard/shared";
import type { DashboardService } from "../../services/dashboard-service.js";

export function registerDashboardRoutes(app: FastifyInstance, service: DashboardService): void {
  app.get("/api/v1/dashboard/today", async (request) => {
    const parsed = DashboardTodayQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "查询参数无效", { field: "query" });
    }
    return service.today(parsed.data);
  });
}
