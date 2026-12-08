import type { WebModule } from "../../kernel";

export const calendarWebModule: WebModule = {
  id: "mod.calendar",
  name: "排期日历",
  routes: [
    {
      path: "/calendar",
      name: "workspace-calendar",
      component: () => import("../../views/CalendarView.vue"),
    },
    {
      path: "/projects/:pid/calendar",
      name: "project-calendar",
      component: () => import("../../views/CalendarView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "workspace-calendar": { scope: "workspace", title: "排期日历" },
    "project-calendar": { scope: "project", title: "日历" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-calendar",
      label: "日历",
      icon: "iconoven:calendar",
      testid: "nav-workspace-calendar",
      path: "/calendar",
      order: 20,
    },
    {
      group: "project",
      key: "project-calendar",
      label: "日历",
      icon: "iconoven:calendar",
      testid: "nav-project-calendar",
      suffix: "calendar",
      order: 28,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往工作区排期日历",
      icon: "iconoven:calendar",
      path: "/calendar",
      order: 20,
    },
    {
      scope: "project",
      label: "前往项目排期日历",
      icon: "iconoven:calendar",
      suffix: "calendar",
      order: 28,
    },
  ],
};
