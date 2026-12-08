import { APP_VERSION } from "@kboard/shared";
import { ItemRepo } from "../../repos/item-repo.js";
import { ModuleRepo } from "../../repos/module-repo.js";
import { RelationRepo } from "../../repos/relation-repo.js";
import { ItemService } from "../../services/item-service.js";
import { ModuleService } from "../../services/module-service.js";
import { RelationService } from "../../services/relation-service.js";
import { registerItemRoutes } from "../../http/routes/items.js";
import { registerModuleRoutes } from "../../http/routes/modules.js";
import { registerRelationRoutes } from "../../http/routes/relations.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const itemsModule: ServerModule = {
  id: "core.items",
  name: "条目核心",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.projects"],
  mcpTools: ["kb_item", "kb_link"],
  register(ctx) {
    const itemRepo = new ItemRepo(ctx.kernel.projectDb);
    const itemService = new ItemService(
      itemRepo,
      ctx.kernel.clock,
      ctx.kernel.activityRepo,
      ctx.kernel.bus,
    );
    const relationRepo = new RelationRepo(ctx.kernel.registryDb, ctx.kernel.projectDb);
    const relationService = new RelationService(
      relationRepo,
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.activityRepo,
      ctx.kernel.bus,
      ctx.kernel.clock,
    );
    const moduleService = new ModuleService(
      new ModuleRepo(ctx.kernel.projectDb),
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.itemService, itemService);
    ctx.services.provide(TOKENS.moduleService, moduleService);
    ctx.services.provide(TOKENS.relationService, relationService);
    ctx.registerRoutes((app) => {
      registerItemRoutes(app, itemService, ctx.services.get(TOKENS.searchService));
      registerModuleRoutes(app, moduleService);
      registerRelationRoutes(app, relationService);
    });
  },
};
