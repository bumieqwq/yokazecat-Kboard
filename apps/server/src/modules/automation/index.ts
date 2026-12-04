import { APP_VERSION } from "@kboard/shared";
import { AutomationRepo } from "../../repos/automation-repo.js";
import { AutomationService } from "../../services/automation-service.js";
import { registerAutomationRoutes } from "../../http/routes/automation.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const automationModule: ServerModule = {
  id: "mod.automation",
  name: "规则自动化",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items", "mod.fields"],
  register(ctx) {
    const fieldRepo = ctx.services.get(TOKENS.fieldRepo);
    const automationRepo = new AutomationRepo(fieldRepo, ctx.kernel.activityRepo);
    const automationService = new AutomationService(
      ctx.kernel.projectDb,
      automationRepo,
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.automationService, automationService);

    // 反向向条目核心注入自动化规则触发器
    ctx.services.get(TOKENS.itemService).attachExtensions({ automation: automationRepo });

    ctx.registerRoutes((app) => {
      registerAutomationRoutes(app, automationService);
    });
  },
};
