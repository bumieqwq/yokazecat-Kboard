import { APP_VERSION } from "@kboard/shared";
import { SearchRepo } from "../../repos/search-repo.js";
import { SearchService } from "../../services/search-service.js";
import { registerSearchRoutes } from "../../http/routes/search.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const searchModule: ServerModule = {
  id: "core.search",
  name: "全文检索",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.items"],
  mcpTools: ["kb_search"],
  register(ctx) {
    const searchService = new SearchService(
      new SearchRepo(ctx.kernel.projectDb),
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
    );
    ctx.services.provide(TOKENS.searchService, searchService);
    ctx.registerRoutes((app) => {
      registerSearchRoutes(app, searchService);
    });
  },
};
