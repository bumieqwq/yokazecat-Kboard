import type { WebModule } from "../../kernel";

export const graphWebModule: WebModule = {
  id: "mod.graph",
  name: "项目星图",
  routes: [
    {
      path: "/graph",
      name: "workspace-graph",
      component: () => import("../../views/GraphView.vue"),
    },
  ],
  routeTitles: {
    "workspace-graph": { scope: "workspace", title: "项目星图" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-graph",
      label: "项目星图",
      icon: "iconoven:constellation",
      testid: "nav-graph",
      path: "/graph",
      order: 18,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往项目星图",
      icon: "iconoven:constellation",
      path: "/graph",
      order: 18,
    },
  ],
};
