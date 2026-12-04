import { APP_VERSION } from "@kboard/shared";
import { ReleaseRepo } from "../../repos/release-repo.js";
import { ReleaseService } from "../../services/release-service.js";
import { registerReleaseRoutes } from "../../http/routes/releases.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const releasesModule: ServerModule = {
  id: "mod.releases",
  name: "版本发布",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items"],
  mcpTools: ["kb_release"],
  register(ctx) {
    const releaseService = new ReleaseService(
      new ReleaseRepo(ctx.kernel.projectDb),
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.releaseService, releaseService);
    ctx.registerRoutes((app) => {
      registerReleaseRoutes(app, releaseService);
    });
  },
};
