import { APP_VERSION } from "@kboard/shared";
import { DocRepo } from "../../repos/doc-repo.js";
import { DocService } from "../../services/doc-service.js";
import { registerDocRoutes } from "../../http/routes/docs.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const docsModule: ServerModule = {
  id: "mod.docs",
  name: "项目文档",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  mcpTools: ["kb_doc"],
  register(ctx) {
    const repo = new DocRepo(ctx.kernel.projectDb);
    const service = new DocService(
      repo,
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );

    ctx.services.provide(TOKENS.docService, service);

    ctx.services.get(TOKENS.itemService).attachExtensions({
      relatedDocs: (projectId, itemId) => service.listForItem(projectId, itemId),
    });

    ctx.registerRoutes((app) => {
      registerDocRoutes(app, service);
    });
  },
};
