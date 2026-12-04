import { APP_VERSION } from "@kboard/shared";
import { ReportService } from "../../services/report-service.js";
import { registerReportRoutes } from "../../http/routes/reports.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const reportsModule: ServerModule = {
  id: "mod.reports",
  name: "SLA 统计报表",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "mod.inbox"],
  register(ctx) {
    const reportService = new ReportService(
      ctx.kernel.registryRepo,
      ctx.services.get(TOKENS.inboxRepo),
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.reportService, reportService);
    ctx.registerRoutes((app) => {
      registerReportRoutes(app, reportService);
    });
  },
};
