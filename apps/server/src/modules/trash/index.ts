import { APP_VERSION } from "@kboard/shared";
import { TrashRepo } from "../../repos/trash-repo.js";
import { TrashService } from "../../services/trash-service.js";
import { registerTrashRoutes } from "../../http/routes/trash.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const trashModule: ServerModule = {
  id: "mod.trash",
  name: "回收站",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items"],
  mcpTools: ["kb_trash"],
  register(ctx) {
    const trashService = new TrashService(
      new TrashRepo(ctx.kernel.projectDb),
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.activityRepo,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.trashService, trashService);
    ctx.registerRoutes((app) => {
      registerTrashRoutes(app, trashService);
    });
  },
};
