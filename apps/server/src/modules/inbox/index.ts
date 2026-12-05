import { APP_VERSION } from "@kboard/shared";
import { InboxRepo } from "../../repos/inbox-repo.js";
import { InboxService } from "../../services/inbox-service.js";
import { registerInboxRoutes } from "../../http/routes/inbox.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const inboxModule: ServerModule = {
  id: "mod.inbox",
  name: "跨项目缺陷收件箱",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "mod.sla"],
  register(ctx) {
    const inboxRepo = new InboxRepo(ctx.kernel.projectDb);
    const inboxService = new InboxService(
      ctx.kernel.registryRepo,
      inboxRepo,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.inboxRepo, inboxRepo);
    ctx.services.provide(TOKENS.inboxService, inboxService);
    ctx.registerRoutes((app) => {
      registerInboxRoutes(app, inboxService);
    });
  },
};
