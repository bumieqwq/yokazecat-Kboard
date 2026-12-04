import { APP_VERSION } from "@kboard/shared";
import { GithubSyncRepo } from "../../repos/github-sync-repo.js";
import { GithubSyncService } from "../../services/github-sync-service.js";
import { registerGithubSyncRoutes } from "../../http/routes/github-sync.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const githubSyncModule: ServerModule = {
  id: "mod.github-sync",
  name: "GitHub 轻量同步",
  version: APP_VERSION,
  category: "integration",
  dependsOn: ["core.projects", "core.items"],
  register(ctx) {
    const repo = new GithubSyncRepo(ctx.kernel.projectDb);
    const service = new GithubSyncService(
      repo,
      ctx.kernel.projectDb,
      ctx.services.get(TOKENS.itemService),
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.githubSyncService, service);
    ctx.registerRoutes((app) => {
      registerGithubSyncRoutes(app, service);
    });
  },
};
