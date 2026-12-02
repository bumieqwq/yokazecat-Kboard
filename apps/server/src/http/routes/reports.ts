import type { FastifyInstance } from "fastify";
import { DomainError, SlaReportQuerySchema } from "@kboard/shared";
import type { ReportService } from "../../services/report-service.js";

export function registerReportRoutes(app: FastifyInstance, service: ReportService): void {
  app.get("/api/v1/reports/sla", async (request) => {
    const parsed = SlaReportQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new DomainError("VALIDATION_FAILED", "请求参数无效", { field: "query" });
    return service.sla(parsed.data);
  });
}
