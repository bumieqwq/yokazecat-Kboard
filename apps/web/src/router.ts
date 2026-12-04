import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  { path: "/", name: "projects", component: () => import("./views/ProjectListView.vue") },
  { path: "/inbox", name: "inbox", component: () => import("./views/InboxView.vue") },
  { path: "/reports/sla", name: "sla-report", component: () => import("./views/SlaReportView.vue") },
  { path: "/settings/mcp", name: "mcp-settings", component: () => import("./views/McpTokensView.vue") },
  { path: "/projects/:pid/sprints", name: "sprints", component: () => import("./views/SprintsView.vue"), props: true },
  { path: "/projects/:pid/releases", name: "releases", component: () => import("./views/ReleasesView.vue"), props: true },
  { path: "/projects/:pid/reports", name: "project-reports", component: () => import("./views/ProjectReportsView.vue"), props: true },
  { path: "/projects/:pid/settings", name: "project-settings", component: () => import("./views/ProjectSettingsView.vue"), props: true },
  { path: "/projects/:pid/backups", name: "project-backups", component: () => import("./views/ProjectBackupsView.vue"), props: true },
  { path: "/projects/:pid/board", name: "board", component: () => import("./views/BoardView.vue"), props: true },
  { path: "/projects/:pid/list", name: "list", component: () => import("./views/ItemsListView.vue"), props: true },
  { path: "/:pathMatch(.*)*", name: "not-found", component: () => import("./views/NotFoundView.vue") },
];
