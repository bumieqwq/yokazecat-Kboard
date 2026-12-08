import { createServiceToken } from "./service-registry.js";
import type { ProjectService } from "../services/project-service.js";
import type { ItemService } from "../services/item-service.js";
import type { ModuleService } from "../services/module-service.js";
import type { BoardService } from "../services/board-service.js";
import type { CollaborationService } from "../services/collaboration-service.js";
import type { SearchService } from "../services/search-service.js";
import type { ViewService } from "../services/view-service.js";
import type { SprintService } from "../services/sprint-service.js";
import type { ReleaseService } from "../services/release-service.js";
import type { M5Service } from "../services/m5-service.js";
import type { SlaService } from "../services/sla-service.js";
import type { SlaRepo } from "../repos/sla-repo.js";
import type { InboxRepo } from "../repos/inbox-repo.js";
import type { InboxService } from "../services/inbox-service.js";
import type { ReportService } from "../services/report-service.js";
import type { FieldRepo } from "../repos/field-repo.js";
import type { FieldService } from "../services/field-service.js";
import type { AutomationService } from "../services/automation-service.js";
import type { TemplateService } from "../services/template-service.js";
import type { AttachmentService } from "../services/attachment-service.js";
import type { BulkService } from "../services/bulk-service.js";
import type { TrashService } from "../services/trash-service.js";
import type { DashboardService } from "../services/dashboard-service.js";
import type { GraphService } from "../services/graph-service.js";
import type { RelationService } from "../services/relation-service.js";
import type { RecurringService } from "../services/recurring-service.js";
import type { DocService } from "../services/doc-service.js";
import type { NotificationService } from "../services/notification-service.js";
import type { CalendarService } from "../services/calendar-service.js";
import type { RoadmapService } from "../services/roadmap-service.js";
import type { ExportService } from "../services/export-service.js";
import type { GithubSyncService } from "../services/github-sync-service.js";
import type { GitService } from "../services/git-service.js";
import type { BackupService } from "../services/backup-service.js";
import type { BackupScheduler } from "../services/backup-scheduler.js";
import type { VaultService } from "../services/vault-service.js";
import type { WorkspaceBackupService } from "../services/workspace-backup-service.js";
import type { McpTokenService } from "../services/mcp-token-service.js";
import type { McpToolService } from "../mcp/service.js";
import type { AgentChangeService } from "../services/agent-change-service.js";

export const TOKENS = {
  projectService: createServiceToken<ProjectService>("core.projects.service"),
  itemService: createServiceToken<ItemService>("core.items.service"),
  moduleService: createServiceToken<ModuleService>("core.items.modules"),
  relationService: createServiceToken<RelationService>("core.items.relations"),
  boardService: createServiceToken<BoardService>("core.board.service"),
  collaborationService: createServiceToken<CollaborationService>("core.collaboration.service"),
  searchService: createServiceToken<SearchService>("core.search.service"),
  viewService: createServiceToken<ViewService>("core.views.service"),
  sprintService: createServiceToken<SprintService>("mod.sprints.service"),
  releaseService: createServiceToken<ReleaseService>("mod.releases.service"),
  m5Service: createServiceToken<M5Service>("mod.milestones.service"),
  slaRepo: createServiceToken<SlaRepo>("mod.sla.repo"),
  slaService: createServiceToken<SlaService>("mod.sla.service"),
  inboxRepo: createServiceToken<InboxRepo>("mod.inbox.repo"),
  inboxService: createServiceToken<InboxService>("mod.inbox.service"),
  reportService: createServiceToken<ReportService>("mod.reports.service"),
  fieldRepo: createServiceToken<FieldRepo>("mod.fields.repo"),
  fieldService: createServiceToken<FieldService>("mod.fields.service"),
  automationService: createServiceToken<AutomationService>("mod.automation.service"),
  templateService: createServiceToken<TemplateService>("mod.templates.service"),
  attachmentService: createServiceToken<AttachmentService>("mod.attachments.service"),
  bulkService: createServiceToken<BulkService>("mod.bulk.service"),
  trashService: createServiceToken<TrashService>("mod.trash.service"),
  dashboardService: createServiceToken<DashboardService>("mod.dashboard.service"),
  graphService: createServiceToken<GraphService>("mod.graph.service"),
  recurringService: createServiceToken<RecurringService>("mod.recurring.service"),
  docService: createServiceToken<DocService>("mod.docs.service"),
  notificationService: createServiceToken<NotificationService>("mod.notifications.service"),
  calendarService: createServiceToken<CalendarService>("mod.calendar.service"),
  roadmapService: createServiceToken<RoadmapService>("mod.roadmaps.service"),
  exportService: createServiceToken<ExportService>("mod.export.service"),
  githubSyncService: createServiceToken<GithubSyncService>("mod.github-sync.service"),
  gitService: createServiceToken<GitService>("mod.git.service"),
  backupService: createServiceToken<BackupService>("mod.backups.service"),
  backupScheduler: createServiceToken<BackupScheduler>("mod.backups.scheduler"),
  vaultService: createServiceToken<VaultService>("mod.backups.vault"),
  workspaceBackupService: createServiceToken<WorkspaceBackupService>("mod.backups.workspace"),
  mcpTokenService: createServiceToken<McpTokenService>("mod.mcp.tokens"),
  mcpToolService: createServiceToken<McpToolService>("mod.mcp.tools"),
  agentChangeService: createServiceToken<AgentChangeService>("mod.mcp.agentChanges"),
} as const;
