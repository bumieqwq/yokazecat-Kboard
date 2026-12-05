import { APP_VERSION } from "@kboard/shared";
import { GraphRepo } from "../../repos/graph-repo.js";
import { GraphService } from "../../services/graph-service.js";
import { registerGraphRoutes } from "../../http/routes/graph.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const graphModule: ServerModule = {
  id: "mod.graph",
  name: "项目星图",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  register(ctx) {
    const service = new GraphService(
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      new GraphRepo(ctx.kernel.projectDb),
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.graphService, service);
    ctx.registerRoutes((app) => {
      registerGraphRoutes(app, service);
    });
  },
};
