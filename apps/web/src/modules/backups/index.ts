import type { WebModule } from "../../kernel";

export const backupsWebModule: WebModule = {
  id: "mod.backups",
  name: "备份与恢复",
  routes: [
    {
      path: "/backups",
      name: "workspace-backups",
      component: () => import("../../views/WorkspaceBackupsView.vue"),
    },
    {
      path: "/projects/:pid/backups",
      name: "project-backups",
      component: () => import("../../views/ProjectBackupsView.vue"),
      props: true,
    },
  ],
  routeTitles: {
    "workspace-backups": { scope: "workspace", title: "全量备份" },
    "project-backups": { scope: "project", title: "备份与恢复" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-backups",
      label: "全量备份",
      icon: "iconoven:database-backup",
      testid: "nav-workspace-backups",
      path: "/backups",
      order: 35,
    },
    {
      group: "project",
      key: "project-backups",
      label: "备份",
      icon: "iconoven:database-backup",
      testid: "project-backups-link",
      suffix: "backups",
      order: 70,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往工作区全量备份",
      icon: "iconoven:database-backup",
      path: "/backups",
      order: 35,
    },
  ],
};
