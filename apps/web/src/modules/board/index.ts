import type { WebModule } from "../../kernel";

export const boardWebModule: WebModule = {
  id: "core.board",
  name: "看板视图",
  required: true,
  routes: [
    {
      path: "/projects/:pid/board",
      name: "board",
      component: () => import("../../views/BoardView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    board: { scope: "project", title: "看板" },
  },
  navItems: [
    {
      group: "project",
      key: "project-board",
      label: "看板",
      icon: "iconoven:kanban-board",
      testid: "nav-board",
      suffix: "board",
      order: 10,
    },
  ],
  commands: [
    {
      scope: "project",
      label: "前往项目看板",
      icon: "iconoven:kanban-board",
      suffix: "board",
      order: 10,
    },
  ],
};
