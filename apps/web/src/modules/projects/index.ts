import type { WebModule } from "../../kernel";

export const projectsWebModule: WebModule = {
  id: "core.projects",
  name: "项目管理",
  required: true,
  routes: [
    {
      path: "/",
      name: "projects",
      component: () => import("../../views/ProjectListView.vue"),
    },
  ],
  routeTitles: {
    projects: { scope: "workspace", title: "项目列表" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-home",
      label: "主页",
      icon: "iconoven:home",
      testid: "nav-home",
      path: "/",
      order: 10,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往项目主页",
      icon: "iconoven:home",
      path: "/",
      order: 10,
    },
  ],
};
