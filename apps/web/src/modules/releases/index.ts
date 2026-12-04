import type { WebModule } from "../../kernel";

export const releasesWebModule: WebModule = {
  id: "mod.releases",
  name: "版本发布",
  routes: [
    {
      path: "/projects/:pid/releases",
      name: "releases",
      component: () => import("../../views/ReleasesView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    releases: { scope: "project", title: "版本与里程碑" },
  },
  navItems: [
    {
      group: "project",
      key: "project-releases",
      label: "版本",
      icon: "iconoven:flag",
      testid: "nav-releases",
      suffix: "releases",
      order: 40,
    },
  ],
};
