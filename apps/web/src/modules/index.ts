import { WebModuleRegistry, type WebModule } from "../kernel";
import { projectsWebModule } from "./projects";
import { boardWebModule } from "./board";
import { viewsWebModule } from "./list";
import { sprintsWebModule } from "./sprints";
import { releasesWebModule } from "./releases";
import { milestonesWebModule, reportsWebModule } from "./reports";
import { inboxWebModule } from "./inbox";
import { dashboardWebModule } from "./dashboard";
import { graphWebModule } from "./graph";
import { settingsWebModule } from "./settings";
import { trashWebModule } from "./trash";
import { backupsWebModule } from "./backups";
import { mcpWebModule } from "./mcp";
import {
  attachmentsWebModule,
  exportWebModule,
  gitWebModule,
  githubSyncWebModule,
  recurringWebModule,
  slaWebModule,
} from "./extensions";

export const BUILTIN_WEB_MODULES: readonly WebModule[] = [
  projectsWebModule,
  boardWebModule,
  viewsWebModule,
  sprintsWebModule,
  releasesWebModule,
  milestonesWebModule,
  reportsWebModule,
  inboxWebModule,
  dashboardWebModule,
  graphWebModule,
  settingsWebModule,
  trashWebModule,
  backupsWebModule,
  mcpWebModule,
  attachmentsWebModule,
  gitWebModule,
  slaWebModule,
  recurringWebModule,
  exportWebModule,
  githubSyncWebModule,
];

export const webModules = new WebModuleRegistry(BUILTIN_WEB_MODULES);
