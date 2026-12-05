import { APP_VERSION } from "@kboard/shared";
import { ProjectService } from "../../services/project-service.js";
import { registerProjectRoutes } from "../../http/routes/projects.js";
import { registerRealtimeRoutes } from "../../http/routes/realtime.js";
import { registerWebSocketServer } from "../../ws/server.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const projectsModule: ServerModule = {
  id: "core.projects",
  name: "项目与实时通道",
  version: APP_VERSION,
  category: "core",
  required: true,
  mcpTools: ["kb_context", "kb_schema", "kb_project"],
  register(ctx) {
    const projectService = new ProjectService(
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
      ctx.kernel.projectDb,
      { warn: (details, message) => ctx.kernel.logger.warn(details, message) },
      ctx.kernel.bus,
    );
    ctx.services.provide(TOKENS.projectService, projectService);
    ctx.registerRoutes((app) => {
      registerProjectRoutes(app, projectService);
      registerRealtimeRoutes(app, projectService, ctx.kernel.tickets);
      void registerWebSocketServer(
        app,
        ctx.kernel.registryRepo,
        ctx.kernel.hub,
        ctx.kernel.tickets,
      );
    });
    ctx.onStart(async () => {
      await projectService.initialize();
    });
  },
};
