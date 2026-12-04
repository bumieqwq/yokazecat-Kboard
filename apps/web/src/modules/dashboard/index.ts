import type { WebModule } from "../../kernel";

export const dashboardWebModule: WebModule = {
  id: "mod.dashboard",
  name: "今日聚焦",
  routes: [
    {
      path: "/today",
      name: "dashboard-today",
      component: () => import("../../views/DashboardTodayView.vue"),
    },
  ],
  routeTitles: {
    "dashboard-today": { scope: "workspace", title: "今日聚焦" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-today",
      label: "今日聚焦",
      icon: "iconoven:focus",
      testid: "nav-dashboard",
      path: "/today",
      order: 15,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往今日聚焦工作台",
      icon: "iconoven:focus",
      path: "/today",
      order: 15,
    },
  ],
};
