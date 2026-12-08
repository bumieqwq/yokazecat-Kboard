import { APP_VERSION } from "@kboard/shared";
import { RecurringRepo } from "../../repos/recurring-repo.js";
import { RecurringService } from "../../services/recurring-service.js";
import { RecurringScheduler } from "../../services/recurring-scheduler.js";
import { registerRecurringRoutes } from "../../http/routes/recurring.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const recurringModule: ServerModule = {
  id: "mod.recurring",
  name: "周期性任务",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  mcpTools: ["kb_recurring"],
  register(ctx) {
    const repo = new RecurringRepo(ctx.kernel.projectDb, ctx.kernel.activityRepo);
    const service = new RecurringService(
      repo,
      ctx.kernel.registryRepo,
      ctx.kernel.clock,
      ctx.kernel.bus,
      { error: (fields, message) => ctx.kernel.logger.error(fields, message) },
    );
    const scheduler = new RecurringScheduler(service);

    ctx.services.provide(TOKENS.recurringService, service);

    ctx.services.get(TOKENS.itemService).attachExtensions({
      onItemCompleted: (projectId, itemId) => {
        try {
          service.triggerAfterComplete(projectId, itemId);
        } catch (error: unknown) {
          ctx.kernel.logger.error(
            { projectId, itemId, err: error },
            "recurring after_complete trigger failed",
          );
        }
      },
    });

    ctx.registerRoutes((app) => {
      registerRecurringRoutes(app, service);
    });
    ctx.onStart(() => {
      scheduler.start();
    });
    ctx.onDispose(() => {
      scheduler.stop();
    });
  },
};
