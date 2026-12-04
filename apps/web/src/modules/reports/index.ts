import type { WebModule } from "../../kernel";

export const milestonesWebModule: WebModule = {
  id: "mod.milestones",
  name: "项目度量报表",
  routes: [
    {
      path: "/projects/:pid/reports",
      name: "project-reports",
      component: () => import("../../views/ProjectReportsView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "project-reports": { scope: "project", title: "项目报表" },
  },
  navItems: [
    {
      group: "project",
      key: "project-reports",
      label: "项目报表",
      icon: "iconoven:chart-bar",
      testid: "nav-project-reports",
      suffix: "reports",
      order: 50,
    },
  ],
};

export const reportsWebModule: WebModule = {
  id: "mod.reports",
  name: "SLA 统计报表",
  routes: [
    {
      path: "/reports/sla",
      name: "sla-report",
      component: () => import("../../views/SlaReportView.vue"),
    },
  ],
  routeTitles: {
    "sla-report": { scope: "workspace", title: "SLA 报表" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-reports",
      label: "SLA 报表",
      icon: "iconoven:trending-up",
      testid: "nav-reports",
      path: "/reports/sla",
      order: 30,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往 SLA 报表",
      icon: "iconoven:trending-up",
      path: "/reports/sla",
      order: 30,
    },
  ],
};
