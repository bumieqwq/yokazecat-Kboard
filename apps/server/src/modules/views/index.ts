import { APP_VERSION } from "@kboard/shared";
import { ViewRepo } from "../../repos/view-repo.js";
import { ViewService } from "../../services/view-service.js";
import { registerViewRoutes } from "../../http/routes/views.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const viewsModule: ServerModule = {
  id: "core.views",
  name: "列表与保存视图",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.search"],
  mcpTools: ["kb_view"],
  register(ctx) {
    const viewService = new ViewService(new ViewRepo(ctx.kernel.projectDb), ctx.kernel.clock);
    ctx.services.provide(TOKENS.viewService, viewService);
    ctx.registerRoutes((app) => {
      registerViewRoutes(app, viewService);
    });
  },
};
