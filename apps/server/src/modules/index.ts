import type { ServerModule } from "../kernel/index.js";
import { projectsModule } from "./projects/index.js";
import { itemsModule } from "./items/index.js";
import { boardModule } from "./board/index.js";
import { collaborationModule } from "./collaboration/index.js";
import { searchModule } from "./search/index.js";
import { viewsModule } from "./views/index.js";
import { sprintsModule } from "./sprints/index.js";
import { releasesModule } from "./releases/index.js";
import { milestonesModule } from "./milestones/index.js";
import { slaModule } from "./sla/index.js";
import { inboxModule } from "./inbox/index.js";
import { reportsModule } from "./reports/index.js";
import { fieldsModule } from "./fields/index.js";
import { automationModule } from "./automation/index.js";
import { templatesModule } from "./templates/index.js";
import { attachmentsModule } from "./attachments/index.js";
import { bulkModule } from "./bulk/index.js";
import { trashModule } from "./trash/index.js";
import { dashboardModule } from "./dashboard/index.js";
import { graphModule } from "./graph/index.js";
import { recurringModule } from "./recurring/index.js";
import { docsModule } from "./docs/index.js";
import { notificationsModule } from "./notifications/index.js";
import { calendarModule } from "./calendar/index.js";
import { roadmapsModule } from "./roadmaps/index.js";
import { exportModule } from "./export/index.js";
import { githubSyncModule } from "./github-sync/index.js";
import { gitModule } from "./git/index.js";
import { backupsModule } from "./backups/index.js";
import { mcpModule } from "./mcp/index.js";

/**
 * 所有内置服务端插件模块清单。
 * 注意：mcpModule 置于末尾以便在拓扑展开时读取所有已启用的可选模块服务。
 */
export const BUILTIN_SERVER_MODULES: readonly ServerModule[] = [
  projectsModule,
  itemsModule,
  boardModule,
  collaborationModule,
  searchModule,
  viewsModule,
  sprintsModule,
  releasesModule,
  milestonesModule,
  slaModule,
  inboxModule,
  reportsModule,
  fieldsModule,
  automationModule,
  templatesModule,
  attachmentsModule,
  bulkModule,
  trashModule,
  dashboardModule,
  graphModule,
  recurringModule,
  docsModule,
  notificationsModule,
  calendarModule,
  roadmapsModule,
  exportModule,
  githubSyncModule,
  gitModule,
  backupsModule,
  mcpModule,
];
