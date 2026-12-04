import { APP_VERSION } from "@kboard/shared";
import { CommentRepo } from "../../repos/comment-repo.js";
import { LabelRepo } from "../../repos/label-repo.js";
import { ChecklistRepo } from "../../repos/checklist-repo.js";
import { CollaborationService } from "../../services/collaboration-service.js";
import { registerCollaborationRoutes } from "../../http/routes/collaboration.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const collaborationModule: ServerModule = {
  id: "core.collaboration",
  name: "评论、标签与清单",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.items"],
  mcpTools: ["kb_comment", "kb_checklist", "kb_taxonomy", "kb_activity"],
  register(ctx) {
    const collaborationService = new CollaborationService(
      ctx.kernel.projectDb,
      new CommentRepo(),
      new LabelRepo(),
      new ChecklistRepo(),
      ctx.kernel.activityRepo,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.collaborationService, collaborationService);
    ctx.registerRoutes((app) => {
      registerCollaborationRoutes(app, collaborationService);
    });
  },
};
