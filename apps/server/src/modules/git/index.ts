import { APP_VERSION } from "@kboard/shared";
import { GitRepo } from "../../repos/git-repo.js";
import { GitService } from "../../services/git-service.js";
import { registerGitRoutes } from "../../http/routes/git.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const gitModule: ServerModule = {
  id: "mod.git",
  name: "Git 只读提交关联",
  version: APP_VERSION,
  category: "integration",
  dependsOn: ["core.projects", "core.items"],
  mcpTools: ["kb_git"],
  register(ctx) {
    const gitService = new GitService(
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      new GitRepo(ctx.kernel.projectDb),
      ctx.kernel.workspaceRoot,
      ctx.kernel.clock,
    );
    ctx.services.provide(TOKENS.gitService, gitService);
    ctx.registerRoutes((app) => {
      registerGitRoutes(app, gitService);
    });
  },
};
