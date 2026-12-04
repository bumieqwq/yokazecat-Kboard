import { APP_VERSION } from "@kboard/shared";
import { TemplateRepo } from "../../repos/template-repo.js";
import { TemplateService } from "../../services/template-service.js";
import { registerTemplateRoutes } from "../../http/routes/templates.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const templatesModule: ServerModule = {
  id: "mod.templates",
  name: "条目模板",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items", "core.collaboration"],
  register(ctx) {
    const templateService = new TemplateService(
      new TemplateRepo(ctx.kernel.projectDb),
      ctx.services.get(TOKENS.itemService),
      ctx.services.get(TOKENS.collaborationService),
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.templateService, templateService);
    ctx.registerRoutes((app) => {
      registerTemplateRoutes(app, templateService);
    });
  },
};
