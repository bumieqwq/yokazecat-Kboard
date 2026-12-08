import { APP_VERSION } from "@kboard/shared";
import { RoadmapRepo } from "../../repos/roadmap-repo.js";
import { RoadmapService } from "../../services/roadmap-service.js";
import { registerRoadmapRoutes } from "../../http/routes/roadmaps.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const roadmapsModule: ServerModule = {
  id: "mod.roadmaps",
  name: "多路线图",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  mcpTools: ["kb_roadmap"],
  register(ctx) {
    const repo = new RoadmapRepo(ctx.kernel.projectDb);
    const service = new RoadmapService(
      repo,
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );

    ctx.services.provide(TOKENS.roadmapService, service);

    ctx.registerRoutes((app) => {
      registerRoadmapRoutes(app, service);
    });
  },
};
