import type { WebModule } from "../../kernel";

export const sprintsWebModule: WebModule = {
  id: "mod.sprints",
  name: "迭代管理",
  routes: [
    {
      path: "/projects/:pid/sprints",
      name: "sprints",
      component: () => import("../../views/SprintsView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    sprints: { scope: "project", title: "迭代" },
  },
  navItems: [
    {
      group: "project",
      key: "project-sprints",
      label: "迭代",
      icon: "iconoven:repeat",
      testid: "nav-sprints",
      suffix: "sprints",
      order: 30,
    },
  ],
};
