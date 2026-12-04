import { APP_VERSION } from "@kboard/shared";
import { SlaRepo } from "../../repos/sla-repo.js";
import { SlaService } from "../../services/sla-service.js";
import { registerSlaRoutes } from "../../http/routes/sla.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const slaModule: ServerModule = {
  id: "mod.sla",
  name: "缺陷 SLA",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items", "core.collaboration"],
  register(ctx) {
    const slaRepo = new SlaRepo(ctx.kernel.projectDb);
    const slaService = new SlaService(slaRepo, ctx.kernel.clock);
    ctx.services.provide(TOKENS.slaRepo, slaRepo);
    ctx.services.provide(TOKENS.slaService, slaService);

    // 反向向核心模块注入 SLA 扩展能力
    ctx.services.get(TOKENS.itemService).attachExtensions({ sla: slaRepo });
    ctx.services.get(TOKENS.collaborationService).attachSla(slaRepo);

    ctx.registerRoutes((app) => {
      registerSlaRoutes(app, slaService);
    });
  },
};
