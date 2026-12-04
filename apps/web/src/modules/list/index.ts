import type { WebModule } from "../../kernel";

export const viewsWebModule: WebModule = {
  id: "core.views",
  name: "列表与保存视图",
  required: true,
  routes: [
    {
      path: "/projects/:pid/list",
      name: "list",
      component: () => import("../../views/ItemsListView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    list: { scope: "project", title: "列表" },
  },
  navItems: [
    {
      group: "project",
      key: "project-list",
      label: "列表",
      icon: "iconoven:list",
      testid: "nav-list",
      suffix: "list",
      order: 20,
    },
  ],
  commands: [
    {
      scope: "project",
      label: "前往项目列表",
      icon: "iconoven:list",
      suffix: "list",
      order: 20,
    },
  ],
};
