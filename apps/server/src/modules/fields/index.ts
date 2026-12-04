import { APP_VERSION } from "@kboard/shared";
import { FieldRepo } from "../../repos/field-repo.js";
import { FieldService } from "../../services/field-service.js";
import { registerFieldRoutes } from "../../http/routes/fields.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const fieldsModule: ServerModule = {
  id: "mod.fields",
  name: "自定义字段",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items"],
  register(ctx) {
    const fieldRepo = new FieldRepo(ctx.kernel.projectDb);
    const fieldService = new FieldService(fieldRepo, ctx.kernel.clock);
    ctx.services.provide(TOKENS.fieldRepo, fieldRepo);
    ctx.services.provide(TOKENS.fieldService, fieldService);

    // 反向向条目核心注入自定义字段读写扩展
    ctx.services.get(TOKENS.itemService).attachExtensions({ fields: fieldRepo });

    ctx.registerRoutes((app) => {
      registerFieldRoutes(app, fieldService);
    });
  },
};
