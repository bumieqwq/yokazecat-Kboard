import type { FastifyInstance } from "fastify";
import {
  DomainError,
  NotificationListQuerySchema,
  NotificationReadAllSchema,
} from "@kboard/shared";
import type { NotificationService } from "../../services/notification-service.js";

export function registerNotificationRoutes(
  app: FastifyInstance,
  service: NotificationService,
): void {
  app.get("/api/v1/notifications", async (request) => {
    const parsed = NotificationListQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "通知查询参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "query",
      });
    }
    return service.list(parsed.data);
  });

  app.post("/api/v1/notifications/scan", async () => service.scanDueAndSla());

  app.post("/api/v1/notifications/read-all", async (request) => {
    const parsed = NotificationReadAllSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "批量已读参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "body",
      });
    }
    return service.markAllRead(parsed.data);
  });

  app.post("/api/v1/notifications/clear-read", async () => service.clearRead());

  app.post<{ Params: { id: string } }>(
    "/api/v1/notifications/:id/read",
    async (request) => ({ notification: service.markRead(request.params.id) }),
  );

  app.delete<{ Params: { id: string } }>(
    "/api/v1/notifications/:id",
    async (request, reply) => {
      service.remove(request.params.id);
      return reply.code(204).send();
    },
  );
}
