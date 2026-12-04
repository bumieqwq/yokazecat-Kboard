import { APP_VERSION } from "@kboard/shared";
import { SprintRepo } from "../../repos/sprint-repo.js";
import { SprintService } from "../../services/sprint-service.js";
import { registerSprintRoutes } from "../../http/routes/sprints.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const sprintsModule: ServerModule = {
  id: "mod.sprints",
  name: "迭代管理",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items"],
  mcpTools: ["kb_sprint"],
  register(ctx) {
    const sprintService = new SprintService(new SprintRepo(ctx.kernel.projectDb), ctx.kernel.clock);
    ctx.services.provide(TOKENS.sprintService, sprintService);
    ctx.registerRoutes((app) => {
      registerSprintRoutes(app, sprintService);
    });
  },
};
