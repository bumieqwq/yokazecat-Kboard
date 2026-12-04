import { APP_VERSION } from "@kboard/shared";
import { BulkService } from "../../services/bulk-service.js";
import { registerBulkRoutes } from "../../http/routes/bulk.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const bulkModule: ServerModule = {
  id: "mod.bulk",
  name: "受控批量操作",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items", "core.collaboration"],
  mcpTools: ["kb_bulk"],
  register(ctx) {
    const bulkService = new BulkService(
      ctx.services.get(TOKENS.itemService),
      ctx.services.get(TOKENS.collaborationService),
    );
    ctx.services.provide(TOKENS.bulkService, bulkService);
    ctx.registerRoutes((app) => {
      registerBulkRoutes(app, bulkService);
    });
  },
};
