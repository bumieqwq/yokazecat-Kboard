import type { WebModule } from "../../kernel";

export const roadmapsWebModule: WebModule = {
  id: "mod.roadmaps",
  name: "多路线图",
  routes: [
    {
      path: "/roadmaps",
      name: "workspace-roadmaps",
      component: () => import("../../views/WorkspaceRoadmapView.vue"),
    },
    {
      path: "/projects/:pid/roadmaps",
      name: "project-roadmaps",
      component: () => import("../../views/RoadmapsListView.vue"),
      props: true,
    },
    {
      path: "/projects/:pid/roadmaps/:rid",
      name: "project-roadmap-detail",
      component: () => import("../../views/RoadmapDetailView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "workspace-roadmaps": { scope: "workspace", title: "总路线图" },
    "project-roadmaps": { scope: "project", title: "路线图" },
    "project-roadmap-detail": { scope: "project", title: "路线图详情" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-roadmaps",
      label: "总路线图",
      icon: "iconoven:roadmap",
      testid: "nav-workspace-roadmaps",
      path: "/roadmaps",
      order: 22,
    },
    {
      group: "project",
      key: "project-roadmaps",
      label: "路线图",
      icon: "iconoven:roadmap",
      testid: "nav-project-roadmaps",
      suffix: "roadmaps",
      order: 10,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往跨项目总路线图",
      icon: "iconoven:roadmap",
      path: "/roadmaps",
      order: 22,
    },
    {
      scope: "project",
      label: "前往项目路线图管理",
      icon: "iconoven:roadmap",
      suffix: "roadmaps",
      order: 10,
    },
  ],
};
