import type { WebModule } from "../../kernel";

export const docsWebModule: WebModule = {
  id: "mod.docs",
  name: "项目文档",
  routes: [
    {
      path: "/projects/:pid/docs",
      name: "docs",
      component: () => import("../../views/DocsView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    docs: { scope: "project", title: "文档" },
  },
  navItems: [
    {
      group: "project",
      key: "project-docs",
      label: "文档",
      icon: "iconoven:file",
      testid: "nav-docs",
      suffix: "docs",
      order: 25,
    },
  ],
};
