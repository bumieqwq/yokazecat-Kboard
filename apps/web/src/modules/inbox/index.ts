import type { WebModule } from "../../kernel";

export const inboxWebModule: WebModule = {
  id: "mod.inbox",
  name: "缺陷收件箱",
  routes: [
    {
      path: "/inbox",
      name: "inbox",
      component: () => import("../../views/InboxView.vue"),
    },
  ],
  routeTitles: {
    inbox: { scope: "workspace", title: "缺陷收件箱" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-inbox",
      label: "收件箱",
      icon: "iconoven:inbox",
      testid: "nav-inbox",
      path: "/inbox",
      order: 20,
      badge: "inbox",
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往缺陷收件箱",
      icon: "iconoven:inbox",
      path: "/inbox",
      order: 20,
    },
  ],
};
