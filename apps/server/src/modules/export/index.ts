import { APP_VERSION } from "@kboard/shared";
import { ExportService } from "../../services/export-service.js";
import { registerExportRoutes } from "../../http/routes/export.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const exportModule: ServerModule = {
  id: "mod.export",
  name: "数据导入与导出",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items", "core.collaboration"],
  register(ctx) {
    const service = new ExportService(
      ctx.kernel.projectDb,
      ctx.kernel.registryRepo,
      ctx.services.get(TOKENS.itemService),
      ctx.services.get(TOKENS.collaborationService),
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.exportService, service);
    ctx.registerRoutes((app) => {
      registerExportRoutes(app, service);
    });
  },
};
