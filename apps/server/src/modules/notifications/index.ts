import { APP_VERSION } from "@kboard/shared";
import { NotificationRepo } from "../../repos/notification-repo.js";
import { NotificationService } from "../../services/notification-service.js";
import { NotificationScheduler } from "../../services/notification-scheduler.js";
import { registerNotificationRoutes } from "../../http/routes/notifications.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const notificationsModule: ServerModule = {
  id: "mod.notifications",
  name: "通知中心",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  register(ctx) {
    const repo = new NotificationRepo(ctx.kernel.registryDb, ctx.kernel.projectDb);
    const service = new NotificationService(
      repo,
      ctx.kernel.registryRepo,
      ctx.kernel.clock,
      ctx.kernel.bus,
      { warn: (fields, message) => ctx.kernel.logger.warn(fields, message) },
    );
    const scheduler = new NotificationScheduler(service);

    service.startListening();
    ctx.services.provide(TOKENS.notificationService, service);

    ctx.registerRoutes((app) => {
      registerNotificationRoutes(app, service);
    });
    ctx.onStart(() => {
      scheduler.start();
    });
    ctx.onDispose(() => {
      scheduler.stop();
      service.stopListening();
    });
  },
};
