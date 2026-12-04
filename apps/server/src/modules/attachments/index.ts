import { APP_VERSION } from "@kboard/shared";
import { AttachmentRepo } from "../../repos/attachment-repo.js";
import { AttachmentService } from "../../services/attachment-service.js";
import { registerAttachmentRoutes } from "../../http/routes/attachments.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const attachmentsModule: ServerModule = {
  id: "mod.attachments",
  name: "附件管理",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.items"],
  mcpTools: ["kb_attachment"],
  register(ctx) {
    const attachmentService = new AttachmentService(
      new AttachmentRepo(ctx.kernel.projectDb),
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.attachmentService, attachmentService);
    ctx.registerRoutes((app) => {
      registerAttachmentRoutes(app, attachmentService);
    });
  },
};
