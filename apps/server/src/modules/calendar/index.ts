import { APP_VERSION } from "@kboard/shared";
import { CalendarRepo } from "../../repos/calendar-repo.js";
import { CalendarService } from "../../services/calendar-service.js";
import { registerCalendarRoutes } from "../../http/routes/calendar.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const calendarModule: ServerModule = {
  id: "mod.calendar",
  name: "排期日历",
  version: APP_VERSION,
  category: "feature",
  dependsOn: ["core.projects", "core.items"],
  register(ctx) {
    const repo = new CalendarRepo(ctx.kernel.projectDb);
    const service = new CalendarService(
      repo,
      ctx.kernel.registryRepo,
      ctx.kernel.projectStore,
    );

    ctx.services.provide(TOKENS.calendarService, service);

    ctx.registerRoutes((app) => {
      registerCalendarRoutes(app, service);
    });
  },
};
