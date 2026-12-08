import { APP_VERSION } from "@kboard/shared";
import { DashboardRepo } from "../../repos/dashboard-repo.js";
import { DashboardService } from "../../services/dashboard-service.js";
import { registerDashboardRoutes } from "../../http/routes/dashboard.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const dashboardModule: ServerModule = {
  id: "mod.dashboard",
  name: "今日聚焦",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  mcpTools: ["kb_dashboard"],
  register(ctx) {
    const service = new DashboardService(
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      new DashboardRepo(ctx.kernel.projectDb),
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.dashboardService, service);
    ctx.registerRoutes((app) => {
      registerDashboardRoutes(app, service);
    });
  },
};
