import type { WebModule } from "../../kernel";

export const settingsWebModule: WebModule = {
  id: "mod.fields",
  name: "项目设置（字段/自动化/模板）",
  routes: [
    {
      path: "/projects/:pid/settings",
      name: "project-settings",
      component: () => import("../../views/ProjectSettingsView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "project-settings": { scope: "project", title: "项目设置" },
  },
  navItems: [
    {
      group: "project",
      key: "project-settings",
      label: "项目设置",
      icon: "iconoven:sliders",
      testid: "nav-project-settings",
      suffix: "settings",
      order: 60,
    },
  ],
};
