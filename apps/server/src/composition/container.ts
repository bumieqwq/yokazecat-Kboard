import type Database from "better-sqlite3";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { ProjectService } from "../services/project-service.js";
import type { AttachmentService } from "../services/attachment-service.js";
import type { InboxService } from "../services/inbox-service.js";
import type { ReportService } from "../services/report-service.js";
import type { SettingsService } from "../services/settings-service.js";
import type { BackupService } from "../services/backup-service.js";
import type { BackupScheduler } from "../services/backup-scheduler.js";
import type { VaultService } from "../services/vault-service.js";
import type { WorkspaceBackupService } from "../services/workspace-backup-service.js";
import type { FieldService } from "../services/field-service.js";
import type { AutomationService } from "../services/automation-service.js";
import type { SearchService } from "../services/search-service.js";
import type { ViewService } from "../services/view-service.js";
import type { SprintService } from "../services/sprint-service.js";
import type { ReleaseService } from "../services/release-service.js";
import type { M5Service } from "../services/m5-service.js";
import type { ItemService } from "../services/item-service.js";
import type { SlaService } from "../services/sla-service.js";
import type { GitService } from "../services/git-service.js";
import type { BoardService } from "../services/board-service.js";
import type { CollaborationService } from "../services/collaboration-service.js";
import type { BulkService } from "../services/bulk-service.js";
import type { TrashService } from "../services/trash-service.js";
import type { DashboardService } from "../services/dashboard-service.js";
import type { RecurringService } from "../services/recurring-service.js";
import type { DocService } from "../services/doc-service.js";
import type { NotificationService } from "../services/notification-service.js";
import type { CalendarService } from "../services/calendar-service.js";
import type { RoadmapService } from "../services/roadmap-service.js";
import type { ExportService } from "../services/export-service.js";
import type { GithubSyncService } from "../services/github-sync-service.js";
import type { TemplateService } from "../services/template-service.js";
import type { McpTokenService } from "../services/mcp-token-service.js";
import type { McpToolService } from "../mcp/service.js";
import type { AgentChangeService } from "../services/agent-change-service.js";
import {
  createCoreKernel,
  ModuleRegistry,
  TOKENS,
  type CoreKernel,
  type KernelLogger,
  type ServerModule,
} from "../kernel/index.js";
import { BUILTIN_SERVER_MODULES } from "../modules/index.js";

export type ContainerLogger = KernelLogger;

export interface ContainerOptions {
  registry: Database.Database;
  workspaceRoot: string;
  clock?: Clock;
  logger?: ContainerLogger;
  modules?: readonly ServerModule[];
  disabledModules?: readonly string[];
}

export interface ServicesContainer {
  kernel: CoreKernel;
  modules: ModuleRegistry;
  clock: Clock;
  paths: WorkspacePaths;
  bus: EventBus;
  registryRepo: RegistryRepo;
  projectDb: ProjectDbRepo;
  projectService: ProjectService;
  settingsService: SettingsService;
  searchService: SearchService;
  viewService: ViewService;
  itemService: ItemService;
  boardService: BoardService;
  collaborationService: CollaborationService;
  attachmentService: AttachmentService | undefined;
  inboxService: InboxService | undefined;
  reportService: ReportService | undefined;
  backupService: BackupService | undefined;
  backupScheduler: BackupScheduler | undefined;
  vaultService: VaultService | undefined;
  workspaceBackupService: WorkspaceBackupService | undefined;
  fieldService: FieldService | undefined;
  automationService: AutomationService | undefined;
  sprintService: SprintService | undefined;
  releaseService: ReleaseService | undefined;
  m5Service: M5Service | undefined;
  slaService: SlaService | undefined;
  gitService: GitService | undefined;
  bulkService: BulkService | undefined;
  trashService: TrashService | undefined;
  dashboardService: DashboardService | undefined;
  recurringService: RecurringService | undefined;
  docService: DocService | undefined;
  notificationService: NotificationService | undefined;
  calendarService: CalendarService | undefined;
  roadmapService: RoadmapService | undefined;
  exportService: ExportService | undefined;
  githubSyncService: GithubSyncService | undefined;
  templateService: TemplateService | undefined;
  tokenService: McpTokenService | undefined;
  mcpToolService: McpToolService | undefined;
  agentChangeService: AgentChangeService | undefined;
  dispose(): void;
}

export function createServicesContainer(options: ContainerOptions): ServicesContainer {
  const kernel = createCoreKernel({
    registry: options.registry,
    workspaceRoot: options.workspaceRoot,
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
  const modules = new ModuleRegistry(
    kernel,
    options.modules ?? BUILTIN_SERVER_MODULES,
    { ...(options.disabledModules ? { disabledModules: options.disabledModules } : {}) },
  );
  modules.registerAll();

  const { services } = modules;
  return {
    kernel,
    modules,
    clock: kernel.clock,
    paths: kernel.paths,
    bus: kernel.bus,
    registryRepo: kernel.registryRepo,
    projectDb: kernel.projectDb,
    settingsService: kernel.settingsService,
    projectService: services.get(TOKENS.projectService),
    itemService: services.get(TOKENS.itemService),
    boardService: services.get(TOKENS.boardService),
    collaborationService: services.get(TOKENS.collaborationService),
    searchService: services.get(TOKENS.searchService),
    viewService: services.get(TOKENS.viewService),
    attachmentService: services.optional(TOKENS.attachmentService),
    inboxService: services.optional(TOKENS.inboxService),
    reportService: services.optional(TOKENS.reportService),
    backupService: services.optional(TOKENS.backupService),
    backupScheduler: services.optional(TOKENS.backupScheduler),
    vaultService: services.optional(TOKENS.vaultService),
    workspaceBackupService: services.optional(TOKENS.workspaceBackupService),
    fieldService: services.optional(TOKENS.fieldService),
    automationService: services.optional(TOKENS.automationService),
    sprintService: services.optional(TOKENS.sprintService),
    releaseService: services.optional(TOKENS.releaseService),
    m5Service: services.optional(TOKENS.m5Service),
    slaService: services.optional(TOKENS.slaService),
    gitService: services.optional(TOKENS.gitService),
    bulkService: services.optional(TOKENS.bulkService),
    trashService: services.optional(TOKENS.trashService),
    dashboardService: services.optional(TOKENS.dashboardService),
    recurringService: services.optional(TOKENS.recurringService),
    docService: services.optional(TOKENS.docService),
    notificationService: services.optional(TOKENS.notificationService),
    calendarService: services.optional(TOKENS.calendarService),
    roadmapService: services.optional(TOKENS.roadmapService),
    exportService: services.optional(TOKENS.exportService),
    githubSyncService: services.optional(TOKENS.githubSyncService),
    templateService: services.optional(TOKENS.templateService),
    tokenService: services.optional(TOKENS.mcpTokenService),
    mcpToolService: services.optional(TOKENS.mcpToolService),
    agentChangeService: services.optional(TOKENS.agentChangeService),
    dispose() {
      modules.dispose();
    },
  };
}
