import type { FastifyInstance } from "fastify";
import { CalendarQuerySchema, DomainError } from "@kboard/shared";
import type { CalendarService } from "../../services/calendar-service.js";

export function registerCalendarRoutes(
  app: FastifyInstance,
  service: CalendarService,
): void {
  app.get("/api/v1/calendar", async (request) => {
    const parsed = CalendarQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "日历查询参数格式不正确", {
        field: "query",
      });
    }
    return service.getWorkspaceCalendar(parsed.data);
  });

  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/calendar",
    async (request) => {
      const parsed = CalendarQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "日历查询参数格式不正确", {
          field: "query",
        });
      }
      return service.getProjectCalendar(request.params.pid, parsed.data);
    },
  );
}
