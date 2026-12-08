import type {
  AutomationTrigger,
  ExportFormat,
  ItemKind,
  ItemSortField,
  Priority,
  RecurringFrequency,
  SortDirection,
  StatusCategory,
} from "./schema.js";

/** RFC 7807 Problem Details 响应契约。 */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  field?: string;
  suggestion?: string;
}

/** 运行态模块清单项，由 GET /api/v1/modules 返回。 */
export interface ModuleManifestDto {
  id: string;
  name: string;
  version: string;
  category: "core" | "feature" | "integration";
  required: boolean;
  enabled: boolean;
  dependsOn: string[];
  mcpTools: string[];
}

export interface ProjectDto {
  id: string;
  path: string;
  name: string;
  state: "active" | "missing" | "archived";
  createdAt: string;
  lastOpenedAt: string | null;
  color?: string;
  keyPrefix?: string;
}

export interface ProjectDeleteResultDto {
  deleted: true;
  projectId: string;
  backupName: string | null;
  vaultDeleted: boolean;
}

export interface LabelDto {
  id: string;
  name: string;
  color: string;
}

export interface SubtaskProgressDto {
  total: number;
  done: number;
}

export interface ItemSummaryDto {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
}

export interface ItemReferenceEntryDto {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  sourceKind: "body" | "comment";
}

export interface ItemReferencesDto {
  outgoing: ItemReferenceEntryDto[];
  incoming: ItemReferenceEntryDto[];
}

export interface ItemDto {
  id: string;
  seq: number;
  key: string;
  kind: ItemKind;
  title: string;
  body: string;
  statusId: string;
  priority: Priority;
  startDate?: string | null | undefined;
  dueDate: string | null;
  rank: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  severity: number | null;
  slaResponseDue: string | null;
  slaResolveDue: string | null;
  firstResponseAt: string | null;
  sprintId: string | null;
  releaseId: string | null;
  moduleId?: string | null;
  estimatePts?: number | null;
  parentId?: string | null;
  parentKey?: string | null;
  subtaskProgress?: SubtaskProgressDto;
  labels?: LabelDto[];
  commentCount?: number;
  customFieldValues?: Record<string, string>;
  modifiedByAgent?: boolean;
  lastAgentActor?: string | null;
  recurringRuleId?: string | null;
  blockedByCount?: number;
}

export interface TrashedItemDto {
  id: string;
  key: string;
  kind: ItemKind;
  title: string;
  statusId: string;
  statusName: string;
  priority: Priority;
  archivedAt: string;
  updatedAt: string;
}

export interface BoardColumnDto {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wipLimit: number | null;
  isDefault: boolean;
  count: number;
  items: ItemDto[];
}

export type CustomFieldType = "text" | "number" | "select" | "date";

export interface CustomFieldDto {
  id: string;
  key: string;
  name: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
  position: number;
}

export interface ItemFieldValueDto {
  id: string;
  key: string;
  name: string;
  type: CustomFieldType;
  value: string | null;
}

export interface ItemDetailDto extends ItemDto {
  labels: LabelDto[];
  checklistProgress: { total: number; done: number };
  commentCount: number;
  sprint: { id: string; name: string } | null;
  release: { id: string; name: string } | null;
  module?: { id: string; name: string } | null;
  sla: {
    severity: number | null;
    responseDue: string | null;
    resolveDue: string | null;
    firstResponseAt: string | null;
    responseState: string | null;
    resolveState: string | null;
    state: string | null;
  };
  fields?: ItemFieldValueDto[];
  parent?: ItemSummaryDto | null;
  children?: ItemSummaryDto[];
  subtaskProgress?: SubtaskProgressDto;
  references?: ItemReferencesDto;
  githubLinks?: GithubItemLinkDto[];
  relatedDocs?: ProjectDocSummaryDto[];
}

export interface ItemTemplateDto {
  id: string;
  name: string;
  kind: ItemKind;
  titlePattern: string;
  body: string;
  fieldValues: Record<string, unknown>;
  labelNames: string[];
}

export interface CommentDto {
  id: string;
  body: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChecklistEntryDto {
  id: string;
  content: string;
  done: boolean;
  position: number;
}

export interface ActivityDto {
  id: string;
  verb: string;
  data: Record<string, unknown>;
  createdAt: string;
  actorType?: "user" | "agent" | "system";
  actorId?: string | null;
}

export interface CommitDto {
  sha: string;
  title: string;
  author: string;
  committedAt: string;
}

export interface AttachmentDto {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface SprintDto {
  id: string;
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  itemCount: number;
  itemPoints?: number;
  goal?: string | null;
}

export interface BurndownDayDto {
  date: string;
  remainingCount: number;
  remainingPoints: number;
  idealCount: number;
  idealPoints: number;
}

export interface BurndownResponseDto {
  days: BurndownDayDto[];
  totals: { count: number; points: number; missingEstimate?: number };
}

export interface ReleaseDto {
  id: string;
  name: string;
  status: string;
  targetDate: string | null;
  releasedAt: string | null;
  itemCount: number;
}

export interface MilestoneDto {
  id: string;
  name: string;
  dueDate: string | null;
  releaseId: string | null;
  status: string;
}

export interface ReleaseChangelogEntryDto {
  key: string;
  title: string;
  kind: string;
}

export interface ReleaseChangelogGroupsDto {
  added: ReleaseChangelogEntryDto[];
  fixed: ReleaseChangelogEntryDto[];
  changed: ReleaseChangelogEntryDto[];
}

export interface ProjectModuleDto {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  rank: string;
  directItemCount: number;
  totalItemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectModulesResponseDto {
  modules: ProjectModuleDto[];
  totalCount: number;
  unassignedCount: number;
}

export interface SavedViewQueryDto {
  q?: string | undefined;
  statusId?: string | undefined;
  kind?: ItemKind | undefined;
  priority?: number | undefined;
  labelId?: string | undefined;
  sprintId?: string | undefined;
  releaseId?: string | undefined;
  moduleId?: string | undefined;
  includeArchived?: boolean | undefined;
  sortBy?: ItemSortField | undefined;
  sortDir?: SortDirection | undefined;
}

export interface SavedViewDto {
  id: string;
  name: string;
  query: SavedViewQueryDto;
}

export type AutomationActionType =
  | "set_priority"
  | "set_severity"
  | "set_field"
  | "add_label"
  | "comment"
  | "move_status"
  | "set_sprint_active"
  | "apply_template_checklist";

export interface AutomationRuleDto {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger | string;
  condition: {
    all: Array<{ field: string; op: string; value: unknown }>;
    withinHours?: number;
    staleDays?: number;
  };
  actions: Array<{
    type: AutomationActionType;
    priority?: number;
    severity?: number;
    field?: string;
    value?: unknown;
    label?: string;
    body?: string;
    statusId?: string;
    templateId?: string;
    items?: string[];
  }>;
  position: number;
}

export interface BackupEntryDto {
  name: string;
  size: number;
  exportedAt: string | null;
  counts: Record<string, number> | null;
  verified: boolean;
}

export interface RestorePreviewDto {
  token: string;
  backup: Record<string, number>;
  current: Record<string, number>;
  warnings: string[];
}

export interface WorkspaceBackupSummaryDto {
  projectCount: number;
  activeProjectCount: number;
  archivedProjectCount: number;
  skippedMissingCount: number;
  totalItems: number;
  totalComments: number;
  totalLabels: number;
  totalChecklistItems: number;
  totalActivities: number;
  totalAttachments: number;
}

export interface WorkspaceBackupProjectEntryDto {
  id: string;
  name: string;
  slug: string;
  state: "active" | "archived";
  keyPrefix: string;
  schemaVersion: number;
  counts: Record<string, number>;
}

export interface WorkspaceBackupSkippedProjectDto {
  id: string;
  name: string;
  path: string;
  reason: string;
}

export interface WorkspaceBackupEntryDto {
  name: string;
  size: number;
  exportedAt: string | null;
  exportedBy: string | null;
  includeAttachments: boolean;
  summary: WorkspaceBackupSummaryDto | null;
  projects: WorkspaceBackupProjectEntryDto[];
  skippedProjects: WorkspaceBackupSkippedProjectDto[];
  verified: boolean;
}

export interface WorkspaceBackupCreateResultDto {
  name: string;
  size: number;
  exportedAt: string;
  includeAttachments: boolean;
  summary: WorkspaceBackupSummaryDto;
  projects: WorkspaceBackupProjectEntryDto[];
  skippedProjects: WorkspaceBackupSkippedProjectDto[];
}

export interface WorkspaceRestorePreviewDto {
  token: string;
  backup: WorkspaceBackupSummaryDto;
  current: WorkspaceBackupSummaryDto;
  projects: WorkspaceBackupProjectEntryDto[];
  currentProjects: Array<{ id: string; name: string; slug: string; state: "active" | "missing" | "archived" }>;
  warnings: string[];
}

export interface VaultBackupEntryDto {
  projectId: string;
  name: string;
  slug: string | null;
  projectName: string | null;
  exportedAt: string | null;
  counts: Record<string, number> | null;
  size: number;
  verified: boolean;
}

export interface VaultRestorePreviewDto {
  token: string;
  manifest: { name: string; slug: string; keyPrefix: string };
  counts: Record<string, number>;
  suggested: { name: string; slug: string };
  conflicts: string[];
}

export interface InboxBugDto {
  projectId: string;
  projectName: string;
  key: string;
  title: string;
  severity: number;
  statusId: string;
  statusName: string;
  responseState: string | null;
  resolveState: string | null;
  state: string | null;
  responseDue: string | null;
  resolveDue: string | null;
  updatedAt: string;
}

export interface InboxResponseDto {
  items: InboxBugDto[];
  warnings: Array<{ projectName: string; reason: string }>;
}

export interface SlaCountsDto {
  bugs: number;
  responseMet: number;
  responseBreached: number;
  resolveMet: number;
  resolveBreached: number;
}

export interface SlaReportDto {
  range: { from: string; to: string };
  totals: SlaCountsDto & {
    responded: number;
    resolved: number;
    avgResponseMinutes: number | null;
  };
  byProject: Array<SlaCountsDto & { projectId: string; projectName: string }>;
  bySeverity: Array<SlaCountsDto & { severity: number }>;
}

export interface VelocityRowDto {
  sprintId: string;
  committedCount: number;
  committedPoints: number;
  completedCount: number;
  completedPoints: number;
  carriedCount: number;
  missingEstimate: number;
}

export interface ThroughputRowDto {
  week: string;
  completedCount: number;
  completedPoints: number;
  missingEstimate: number;
}

export interface DistributionRowDto {
  name: string;
  count: number;
  points: number;
  missingEstimate: number;
}

export type McpTokenScope = "read" | "write" | "admin";

export interface McpTokenEntryDto {
  id: string;
  name: string;
  scope: McpTokenScope;
  projects: "*" | string[];
  createdAt: string;
  lastUsedAt: string | null;
  useCount: number;
  revokedAt: string | null;
}

export interface McpAuditEntryDto {
  id: string;
  tokenId: string | null;
  tokenName: string | null;
  tool: string;
  action: string | null;
  projectId: string | null;
  projectName: string | null;
  target: string | null;
  ok: boolean;
  errorCode: string | null;
  durationMs: number;
  params: string | null;
  createdAt: string;
}

export interface McpAuditToolStatDto {
  tool: string;
  count: number;
  errorCount: number;
  avgDurationMs: number;
}

export interface McpAuditSummaryDto {
  totalCount: number;
  successCount: number;
  errorCount: number;
  successRate: number;
  avgDurationMs: number;
  p95DurationMs: number;
  topTools: McpAuditToolStatDto[];
}

export interface McpAuditResponseDto {
  entries: McpAuditEntryDto[];
  total: number;
  summary: McpAuditSummaryDto;
}

export interface WsTicketDto {
  ticket: string;
  expiresAt: string;
}

export interface BulkPreviewResponseDto {
  planned: Array<{ key: string; before: unknown; after: unknown }>;
  failures: Array<{ key: string; code: string }>;
}

export interface DashboardItemDto {
  projectId: string;
  projectName: string;
  projectColor: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  startDate?: string | null;
  dueDate: string | null;
  updatedAt: string;
}

export interface DashboardTodayDto {
  date: string;
  summary: {
    activeProjects: number;
    overdueCount: number;
    dueTodayCount: number;
    dueWeekCount: number;
    inProgressCount: number;
    highPriorityCount: number;
  };
  groups: {
    overdue: DashboardItemDto[];
    dueToday: DashboardItemDto[];
    dueThisWeek: DashboardItemDto[];
    inProgress: DashboardItemDto[];
    highPriority: DashboardItemDto[];
  };
  projectStatuses: Record<string, Array<{ id: string; name: string; category: StatusCategory }>>;
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}

export interface RecurringRuleDto {
  id: string;
  name: string;
  enabled: boolean;
  frequency: RecurringFrequency;
  intervalValue: number;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  sourceItemId: string | null;
  sourceItemKey: string | null;
  titleTemplate: string;
  kind: ItemKind;
  statusId: string;
  priority: Priority;
  body: string;
  checklist: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AgentChangeSnapshotStateDto {
  title?: string;
  body?: string;
  statusId?: string;
  priority?: Priority;
  severity?: number | null;
  startDate?: string | null;
  dueDate?: string | null;
  sprintId?: string | null;
  releaseId?: string | null;
  moduleId?: string | null;
  parentId?: string | null;
  archivedAt?: string | null;
}

export interface AgentChangeDto {
  id: string;
  projectId: string;
  projectName: string;
  itemId: string;
  itemKey: string;
  itemTitle: string;
  actorId: string;
  verb: string;
  before: AgentChangeSnapshotStateDto | null;
  after: AgentChangeSnapshotStateDto | null;
  rolledBackAt: string | null;
  createdAt: string;
}

export interface ExportResultDto {
  format: ExportFormat;
  filename: string;
  mime: string;
  content: string;
  count: number;
}

export interface ImportPreviewItemDto {
  line: number;
  title: string;
  kind: ItemKind;
  priority: Priority;
  statusId: string;
  done: boolean;
  labels: string[];
  body: string;
}

export interface ImportPreviewDto {
  items: ImportPreviewItemDto[];
  warnings: string[];
  createdKeys?: string[];
}

export interface GithubConfigDto {
  enabled: boolean;
  owner: string;
  repo: string;
  apiBaseUrl: string;
  hasToken: boolean;
  tokenHint: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface GithubItemLinkDto {
  id: string;
  itemId: string;
  githubNumber: number;
  githubKind: "issue" | "pr";
  githubState: "open" | "closed" | "merged";
  githubUrl: string;
  githubTitle: string;
  githubUpdatedAt: string | null;
  lastSyncedAt: string;
}

export interface GithubSyncLogDto {
  id: string;
  direction: "pull" | "push" | "full";
  status: "ok" | "error";
  pulledCount: number;
  createdCount: number;
  updatedCount: number;
  pushedCount: number;
  message: string;
  createdAt: string;
}

export interface GithubSyncResultDto {
  status: "ok" | "error";
  pulledCount: number;
  createdCount: number;
  updatedCount: number;
  pushedCount: number;
  message: string;
  syncedAt: string;
}

export interface GraphProjectNodeDto {
  id: string;
  nodeType: "project";
  projectId: string;
  name: string;
  keyPrefix: string;
  color: string;
  state: "active" | "archived";
  archived: boolean;
  itemCount: number;
  openCount: number;
  completedCount: number;
  archivedItemCount: number;
}

export interface GraphItemNodeDto {
  id: string;
  nodeType: "item";
  projectId: string;
  projectName: string;
  projectColor: string;
  itemId: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  sprintId: string | null;
  releaseId: string | null;
  moduleId?: string | null;
  moduleName?: string | null;
  roadmapIds?: string[];
  linkedDocCount?: number;
  labelIds: string[];
  parentKey: string | null;
  startDate?: string | null;
  dueDate: string | null;
  archived: boolean;
  updatedAt: string;
}

export interface GraphDocNodeDto {
  id: string;
  nodeType: "doc";
  projectId: string;
  projectName: string;
  projectColor: string;
  docId: string;
  title: string;
  category: import("./schema.js").DocCategory;
  moduleId: string | null;
  moduleName: string | null;
  pinned: boolean;
  linkedItemCount: number;
  archived: boolean;
  updatedAt: string;
}

export type GraphNodeDto = GraphProjectNodeDto | GraphItemNodeDto | GraphDocNodeDto;

export interface ExplicitRelationPeerDto {
  projectId: string;
  projectName: string;
  projectColor: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  archived: boolean;
}

export interface ExplicitRelationDto {
  id: string;
  scope: "project" | "workspace";
  kind: import("./schema.js").ExplicitItemRelationKind;
  direction: "outgoing" | "incoming";
  note: string;
  createdAt: string;
  peer: ExplicitRelationPeerDto;
}

export interface WorkspaceLinkDto {
  id: string;
  sourceType: import("./schema.js").GraphNodeType;
  sourceProjectId: string;
  sourceItemKey: string | null;
  targetType: import("./schema.js").GraphNodeType;
  targetProjectId: string;
  targetItemKey: string | null;
  kind: import("./schema.js").WorkspaceLinkKind;
  note: string;
  createdAt: string;
}

export interface GraphEdgeDto {
  id: string;
  source: string;
  target: string;
  kind: import("./schema.js").GraphEdgeKind;
  projectId: string | null;
  archived: boolean;
  label: string;
  explicit?: boolean;
  relationId?: string;
  relationScope?: "project" | "workspace";
  note?: string;
}

export interface GraphProjectSummaryDto {
  id: string;
  name: string;
  keyPrefix: string;
  color: string;
  state: "active" | "archived";
  archived: boolean;
  itemCount: number;
  openCount: number;
  completedCount: number;
  statuses: Array<{ id: string; name: string; category: StatusCategory; color: string }>;
  sprints: Array<{ id: string; name: string; status: string }>;
  releases: Array<{ id: string; name: string; status: string }>;
  labels: Array<{ id: string; name: string; color: string }>;
  modules?: Array<{ id: string; name: string; parentId: string | null }>;
  roadmaps?: Array<{ id: string; name: string; type: import("./schema.js").RoadmapType }>;
  docCount?: number;
}

export interface GraphResponseDto {
  scope: "workspace" | "project";
  projects: GraphProjectSummaryDto[];
  nodes: GraphNodeDto[];
  edges: GraphEdgeDto[];
  stats: {
    projectCount: number;
    itemCount: number;
    docCount?: number;
    edgeCount: number;
    archivedProjectCount: number;
    archivedItemCount: number;
  };
  truncated: boolean;
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}

export interface DocAttachmentDto {
  id: string;
  docId: string;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface ProjectDocSummaryDto {
  id: string;
  title: string;
  category: import("./schema.js").DocCategory;
  moduleId: string | null;
  moduleName: string | null;
  pinned: boolean;
  version: number;
  excerpt: string;
  linkedItemCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface ProjectDocDetailDto extends ProjectDocSummaryDto {
  body: string;
  module: { id: string; name: string } | null;
  linkedItems: ItemReferenceEntryDto[];
  attachments: DocAttachmentDto[];
}

export interface ProjectDocsResponseDto {
  docs: ProjectDocSummaryDto[];
  total: number;
}

export interface WorkspaceSearchItemDto extends ItemDto {
  projectId: string;
  projectName: string;
  projectColor: string;
}

export interface WorkspaceSearchResponseDto {
  scope: "workspace";
  items: WorkspaceSearchItemDto[];
  searchedProjects: number;
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}

export interface NotificationDto {
  id: string;
  category: import("./schema.js").NotificationCategory;
  severity: import("./schema.js").NotificationSeverity;
  projectId: string;
  projectName: string;
  itemKey: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponseDto {
  notifications: NotificationDto[];
  unreadCount: number;
  total: number;
}

export interface NotificationScanResultDto {
  created: number;
  scannedProjects: number;
}

export interface CalendarItemDto {
  projectId: string;
  projectName: string;
  projectColor: string;
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  version: number;
  subtaskProgress?: SubtaskProgressDto;
}

export interface CalendarMilestoneDto {
  projectId: string;
  projectName: string;
  projectColor: string;
  id: string;
  name: string;
  targetDate: string;
  done: boolean;
}

export interface CalendarResponseDto {
  scope: "workspace" | "project";
  range: { from: string; to: string };
  items: CalendarItemDto[];
  milestones: CalendarMilestoneDto[];
  unscheduled: CalendarItemDto[];
  unscheduledCount: number;
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}

export interface RoadmapDto {
  id: string;
  name: string;
  type: import("./schema.js").RoadmapType;
  category: string;
  description: string;
  config: import("./schema.js").RoadmapConfig;
  autoRule: import("./schema.js").RoadmapAutoRule | null;
  autoRuleActive: boolean;
  rank: number;
  itemCount: number;
  completedCount: number;
  manualCount: number;
  autoCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface RoadmapCategoryCountDto {
  name: string;
  count: number;
}

export interface RoadmapListResponseDto {
  roadmaps: RoadmapDto[];
  categories: RoadmapCategoryCountDto[];
  total: number;
}

export interface RoadmapMemberItemDto extends ItemDto {
  inclusionSource: "manual" | "auto" | "both";
  position: number;
  statusName: string;
  statusCategory: StatusCategory;
  statusColor: string;
}

export interface RoadmapBlockerEdgeDto {
  sourceKey: string;
  targetKey: string;
  kind: "blocks" | "relates_to" | "duplicates";
}

export interface RoadmapDetailDto {
  roadmap: RoadmapDto;
  items: RoadmapMemberItemDto[];
  milestones: MilestoneDto[];
  blockers: RoadmapBlockerEdgeDto[];
  columns: BoardColumnDto[];
}

export interface WorkspaceRoadmapItemDto {
  projectId: string;
  projectName: string;
  projectKeyPrefix: string;
  projectColor: string;
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  statusColor: string;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  version: number;
  subtaskProgress?: SubtaskProgressDto;
  updatedAt: string;
}

export interface WorkspaceRoadmapProjectSummaryDto {
  id: string;
  name: string;
  keyPrefix: string;
  color: string;
  itemCount: number;
  scheduledCount: number;
  completedCount: number;
  statuses: Array<{ id: string; name: string; category: StatusCategory; color: string }>;
}

export interface WorkspaceRoadmapResponseDto {
  projects: WorkspaceRoadmapProjectSummaryDto[];
  items: WorkspaceRoadmapItemDto[];
  milestones: CalendarMilestoneDto[];
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}
