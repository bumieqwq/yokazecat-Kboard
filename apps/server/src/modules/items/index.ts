import { APP_VERSION } from "@kboard/shared";
import { ItemRepo } from "../../repos/item-repo.js";
import { ItemService } from "../../services/item-service.js";
import { registerItemRoutes } from "../../http/routes/items.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const itemsModule: ServerModule = {
  id: "core.items",
  name: "条目核心",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.projects"],
  mcpTools: ["kb_item"],
  register(ctx) {
    const itemRepo = new ItemRepo(ctx.kernel.projectDb);
    const itemService = new ItemService(
      itemRepo,
      ctx.kernel.clock,
      ctx.kernel.activityRepo,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.itemService, itemService);
    ctx.registerRoutes((app) => {
      registerItemRoutes(app, itemService, ctx.services.get(TOKENS.searchService));
    });
  },
};
