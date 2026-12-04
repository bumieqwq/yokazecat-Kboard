import type { WebModule } from "../../kernel";

export const trashWebModule: WebModule = {
  id: "mod.trash",
  name: "回收站",
  routes: [
    {
      path: "/projects/:pid/trash",
      name: "project-trash",
      component: () => import("../../views/TrashView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "project-trash": { scope: "project", title: "回收站" },
  },
  navItems: [
    {
      group: "project",
      key: "project-trash",
      label: "回收站",
      icon: "iconoven:trash",
      testid: "nav-trash",
      suffix: "trash",
      order: 65,
    },
  ],
  commands: [
    {
      scope: "project",
      label: "前往项目回收站",
      icon: "iconoven:trash",
      suffix: "trash",
      order: 30,
    },
  ],
};
