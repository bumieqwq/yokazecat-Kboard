import { APP_VERSION } from "@kboard/shared";
import { BoardRepo } from "../../repos/board-repo.js";
import { BoardService } from "../../services/board-service.js";
import { registerBoardRoutes } from "../../http/routes/board.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const boardModule: ServerModule = {
  id: "core.board",
  name: "看板视图",
  version: APP_VERSION,
  category: "core",
  required: true,
  dependsOn: ["core.items"],
  register(ctx) {
    const boardService = new BoardService(
      new BoardRepo(ctx.kernel.projectDb),
      ctx.kernel.bus,
      ctx.services.optional(TOKENS.relationService),
    );
    ctx.services.provide(TOKENS.boardService, boardService);
    ctx.registerRoutes((app) => {
      registerBoardRoutes(app, boardService);
    });
  },
};
