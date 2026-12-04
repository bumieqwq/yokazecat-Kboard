import { APP_VERSION } from "@kboard/shared";
import { M5Repo } from "../../repos/m5-repo.js";
import { M5Service } from "../../services/m5-service.js";
import { registerM5Routes } from "../../http/routes/m5.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const milestonesModule: ServerModule = {
  id: "mod.milestones",
  name: "里程碑与项目度量",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items", "mod.sprints", "mod.releases"],
  mcpTools: ["kb_planning", "kb_metrics"],
  register(ctx) {
    const m5Service = new M5Service(new M5Repo(ctx.kernel.projectDb), ctx.kernel.clock);
    ctx.services.provide(TOKENS.m5Service, m5Service);
    ctx.registerRoutes((app) => {
      registerM5Routes(app, m5Service);
    });
  },
};
