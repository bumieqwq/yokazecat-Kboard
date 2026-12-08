import { z } from "zod";

/** 应用版本，供健康检查等入口统一引用，避免多处硬编码。 */
export const APP_VERSION = "3.0.0";

/**
 * 条目类型。与数据模型 `items.kind` 的取值保持一致。
 */
export const ITEM_KINDS = [
  "bug",
  "task",
  "feature",
  "story",
  "chore",
  "spike",
  "doc",
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * 状态分类。统计只认分类，不认用户自定义的列名。
 */
export const STATUS_CATEGORIES = [
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
] as const;

export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

/**
 * 优先级：0 无、1 紧急、2 高、3 中、4 低。数值越小越急。
 */
export const PRIORITY_VALUES = [0, 1, 2, 3, 4] as const;

export type Priority = (typeof PRIORITY_VALUES)[number];

export const SPRINT_STATUSES = ["planned", "active", "completed"] as const;
export const RELEASE_STATUSES = ["planned", "released"] as const;

export const ITEM_SORT_FIELDS = [
  "updatedAt",
  "createdAt",
  "priority",
  "dueDate",
  "key",
  "statusId",
] as const;
export type ItemSortField = (typeof ITEM_SORT_FIELDS)[number];
export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export const SearchQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  statusId: z.string().min(1).optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  priority: z.coerce.number().int().min(0).max(4).optional(),
  labelId: z.string().min(1).optional(),
  sprintId: z.string().min(1).optional(),
  releaseId: z.string().min(1).optional(),
  moduleId: z.string().min(1).optional(),
  includeArchived: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).default(50),
  field: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).optional(),
  fieldValue: z.string().optional(),
  sortBy: z.enum(ITEM_SORT_FIELDS).optional(),
  sortDir: z.enum(SORT_DIRECTIONS).optional(),
}).strict();

export const ViewQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  statusId: z.string().min(1).optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  priority: z.number().int().min(0).max(4).optional(),
  labelId: z.string().min(1).optional(),
  sprintId: z.string().min(1).optional(),
  releaseId: z.string().min(1).optional(),
  moduleId: z.string().min(1).optional(),
  includeArchived: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  sortBy: z.enum(ITEM_SORT_FIELDS).optional(),
  sortDir: z.enum(SORT_DIRECTIONS).optional(),
}).strict();
export const ViewCreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  query: ViewQuerySchema.default({}),
}).strict();
export const ViewPatchSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  query: ViewQuerySchema.optional(),
  position: z.number().int().min(0).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const SprintCreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  startDate: z.string().date().nullable().optional(),
  endDate: z.string().date().nullable().optional(),
  goal: z.string().max(2000).nullable().optional(),
}).strict();

export const SprintPatchSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  status: z.enum(SPRINT_STATUSES).optional(),
  startDate: z.string().date().nullable().optional(),
  endDate: z.string().date().nullable().optional(),
  goal: z.string().max(2000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const ReleaseCreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  targetDate: z.string().date().nullable().optional(),
}).strict();

export const ReleasePatchSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  status: z.enum(RELEASE_STATUSES).optional(),
  targetDate: z.string().date().nullable().optional(),
  releasedAt: z.string().datetime().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
  0: "无",
  1: "紧急",
  2: "高",
  3: "中",
  4: "低",
};

/**
 * 稳定的领域错误码。前端、MCP 与日志都依赖它做判断，不允许改字符串。
 */
export const DOMAIN_ERROR_CODES = {
  ITEM_NOT_FOUND: "ITEM_NOT_FOUND",
  PROJECT_NOT_FOUND: "PROJECT_NOT_FOUND",
  PROJECT_SLUG_TAKEN: "PROJECT_SLUG_TAKEN",
  PROJECT_DELETE_CONFIRM_MISMATCH: "PROJECT_DELETE_CONFIRM_MISMATCH",
  ITEM_VERSION_CONFLICT: "ITEM_VERSION_CONFLICT",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  MIGRATION_SEQUENCE_GAP: "MIGRATION_SEQUENCE_GAP",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  COMMENT_NOT_FOUND: "COMMENT_NOT_FOUND",
  LABEL_NOT_FOUND: "LABEL_NOT_FOUND",
  LABEL_NAME_TAKEN: "LABEL_NAME_TAKEN",
  CHECKLIST_ITEM_NOT_FOUND: "CHECKLIST_ITEM_NOT_FOUND",
  BACKUP_NOT_FOUND: "BACKUP_NOT_FOUND",
  BACKUP_INVALID: "BACKUP_INVALID",
  BACKUP_HASH_MISMATCH: "BACKUP_HASH_MISMATCH",
  RESTORE_TOKEN_INVALID: "RESTORE_TOKEN_INVALID",
  PROJECT_BUSY: "PROJECT_BUSY",
  BACKUP_VERSION_UNSUPPORTED: "BACKUP_VERSION_UNSUPPORTED",
  VAULT_BACKUP_NOT_FOUND: "VAULT_BACKUP_NOT_FOUND",
  SLA_POLICY_INVALID: "SLA_POLICY_INVALID",
  GIT_NOT_CONFIGURED: "GIT_NOT_CONFIGURED",
  GIT_REPO_INVALID: "GIT_REPO_INVALID",
  GIT_COMMAND_FAILED: "GIT_COMMAND_FAILED",
  SPRINT_NOT_FOUND: "SPRINT_NOT_FOUND",
  RELEASE_NOT_FOUND: "RELEASE_NOT_FOUND",
  SPRINT_NAME_TAKEN: "SPRINT_NAME_TAKEN",
  RELEASE_NAME_TAKEN: "RELEASE_NAME_TAKEN",
  SPRINT_ALREADY_ACTIVE: "SPRINT_ALREADY_ACTIVE",
  SPRINT_NOT_PLANNED: "SPRINT_NOT_PLANNED",
  SPRINT_NOT_ACTIVE: "SPRINT_NOT_ACTIVE",
  RELEASE_ALREADY_RELEASED: "RELEASE_ALREADY_RELEASED",
  MILESTONE_NAME_TAKEN: "MILESTONE_NAME_TAKEN",
  MILESTONE_NOT_FOUND: "MILESTONE_NOT_FOUND",
  VIEW_NOT_FOUND: "VIEW_NOT_FOUND",
  VIEW_NAME_TAKEN: "VIEW_NAME_TAKEN",
  TOKEN_INVALID: "TOKEN_INVALID",
  TOKEN_NAME_TAKEN: "TOKEN_NAME_TAKEN",
  FORBIDDEN_SCOPE: "FORBIDDEN_SCOPE",
  FORBIDDEN_PROJECT: "FORBIDDEN_PROJECT",
  NOT_IMPLEMENTED: "NOT_IMPLEMENTED",
  FIELD_KEY_TAKEN: "FIELD_KEY_TAKEN",
  FIELD_NOT_FOUND: "FIELD_NOT_FOUND",
  FIELD_VALUE_INVALID: "FIELD_VALUE_INVALID",
  RULE_NOT_FOUND: "RULE_NOT_FOUND",
  TEMPLATE_NOT_FOUND: "TEMPLATE_NOT_FOUND",
  TEMPLATE_NAME_TAKEN: "TEMPLATE_NAME_TAKEN",
  ATTACHMENT_TOO_LARGE: "ATTACHMENT_TOO_LARGE",
  ATTACHMENT_NOT_FOUND: "ATTACHMENT_NOT_FOUND",
  MODULE_DISABLED: "MODULE_DISABLED",
  STATUS_NOT_FOUND: "STATUS_NOT_FOUND",
  STATUS_IN_USE: "STATUS_IN_USE",
  STATUS_NAME_TAKEN: "STATUS_NAME_TAKEN",
  PARENT_NOT_FOUND: "PARENT_NOT_FOUND",
  PARENT_CYCLE_DETECTED: "PARENT_CYCLE_DETECTED",
  RECURRING_RULE_NOT_FOUND: "RECURRING_RULE_NOT_FOUND",
  AGENT_CHANGE_NOT_FOUND: "AGENT_CHANGE_NOT_FOUND",
  AGENT_CHANGE_ALREADY_ROLLED_BACK: "AGENT_CHANGE_ALREADY_ROLLED_BACK",
  EXPORT_IMPORT_EMPTY: "EXPORT_IMPORT_EMPTY",
  GITHUB_NOT_CONFIGURED: "GITHUB_NOT_CONFIGURED",
  GITHUB_API_FAILED: "GITHUB_API_FAILED",
  RELATION_CYCLE: "RELATION_CYCLE",
  RELATION_EXISTS: "RELATION_EXISTS",
  RELATION_NOT_FOUND: "RELATION_NOT_FOUND",
  MODULE_NOT_FOUND: "MODULE_NOT_FOUND",
  MODULE_CYCLE_DETECTED: "MODULE_CYCLE_DETECTED",
  DOC_NOT_FOUND: "DOC_NOT_FOUND",
  DOC_VERSION_CONFLICT: "DOC_VERSION_CONFLICT",
  NOTIFICATION_NOT_FOUND: "NOTIFICATION_NOT_FOUND",
  ROADMAP_NOT_FOUND: "ROADMAP_NOT_FOUND",
  ROADMAP_NAME_TAKEN: "ROADMAP_NAME_TAKEN",
} as const;

export type DomainErrorCode =
  (typeof DOMAIN_ERROR_CODES)[keyof typeof DOMAIN_ERROR_CODES];

export interface ProjectRecord {
  id: string;
  path: string;
  name: string;
  state: "active" | "missing" | "archived";
  createdAt: string;
  lastOpenedAt: string | null;
}

export interface ProjectManifest {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  createdAt: string;
  schemaVersion: number;
  keyPrefix?: string | undefined;
  git: { enabled: boolean; repoPath: string | null };
  restoredFrom?: { projectId: string; backupName: string; at: string } | undefined;
}

export const ItemCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: z.enum(ITEM_KINDS),
    statusId: z.string().min(1).optional(),
    priority: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
      ])
      .optional(),
    body: z.string().max(100000).optional(),
    startDate: z.string().date().nullable().optional(),
    dueDate: z.string().date().nullable().optional(),
    severity: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
    estimatePts: z.number().min(0).max(1000).nullable().optional(),
    sprintId: z.string().min(1).nullable().optional(),
    releaseId: z.string().min(1).nullable().optional(),
    moduleId: z.string().min(1).nullable().optional(),
    parentKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/).nullable().optional(),
  })
  .strict()
  .refine(
    (value) => !(value.startDate && value.dueDate && value.startDate > value.dueDate),
    { message: "开始日期不能晚于截止日期", path: ["startDate"] },
  );

export const ItemPatchSchema = z
  .object({
    version: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    body: z.string().max(100000).optional(),
    priority: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
      ])
      .optional(),
    startDate: z.string().date().nullable().optional(),
    dueDate: z.string().date().nullable().optional(),
    severity: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable().optional(),
    estimatePts: z.number().min(0).max(1000).nullable().optional(),
    sprintId: z.string().min(1).nullable().optional(),
    releaseId: z.string().min(1).nullable().optional(),
    moduleId: z.string().min(1).nullable().optional(),
    parentKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/).nullable().optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .refine(
    (value) => !(value.startDate && value.dueDate && value.startDate > value.dueDate),
    { message: "开始日期不能晚于截止日期", path: ["startDate"] },
  );

export const ItemSetParentSchema = z
  .object({
    parentKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/).nullable(),
  })
  .strict();

export const ItemMoveSchema = z
  .object({
    statusId: z.string().min(1),
    beforeKey: z.string().min(1).optional(),
    afterKey: z.string().min(1).optional(),
  })
  .strict()
  .refine((value) => !(value.beforeKey && value.afterKey), {
    message: "beforeKey 与 afterKey 不能同时提供",
  });

export const ItemListQuerySchema = z
  .object({
    statusId: z.string().min(1).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    includeArchived: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    labelId: z.string().min(1).optional(),
    sprintId: z.string().min(1).optional(),
    releaseId: z.string().min(1).optional(),
    moduleId: z.string().min(1).optional(),
  })
  .strict();

export const CommentCreateSchema = z
  .object({ body: z.string().trim().min(1).max(10000) })
  .strict();
export const CommentPatchSchema = CommentCreateSchema;
export const CommentListQuerySchema = z
  .object({ includeDeleted: z.enum(["true", "false"]).optional() })
  .strict();
export const LabelCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })
  .strict();
export const LabelPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.color !== undefined);
export const LabelAttachSchema = z
  .object({ labelId: z.string().min(1), action: z.enum(["attach", "detach"]) })
  .strict();
export const ChecklistCreateSchema = z
  .object({ content: z.string().trim().min(1).max(500) })
  .strict();
export const ChecklistPatchSchema = z
  .object({
    done: z.boolean().optional(),
    content: z.string().trim().min(1).max(500).optional(),
    position: z.number().finite().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.done !== undefined ||
      value.content !== undefined ||
      value.position !== undefined,
  );
export const ActivityQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(200).default(50) })
  .strict();

export const ProjectCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    slug: z
      .string()
      .regex(/^[a-z0-9-]{1,64}$/)
      .optional(),
    icon: z.string().regex(/^[a-z0-9-]+:[a-z0-9-]+$/).default("iconoven:folder-open"),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#39C5BB"),
    keyPrefix: z
      .string()
      .regex(/^[A-Z]{1,6}$/)
      .optional(),
    templateProjectId: z.string().min(1).optional(),
    git: z
      .object({ enabled: z.boolean(), repoPath: z.string().nullable() })
      .default({ enabled: false, repoPath: null }),
  })
  .strict();

export const ProjectPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    icon: z.string().regex(/^[a-z0-9-]+:[a-z0-9-]+$/).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    keyPrefix: z
      .string()
      .regex(/^[A-Z]{1,6}$/)
      .optional(),
    git: z
      .object({ enabled: z.boolean(), repoPath: z.string().nullable() })
      .optional(),
  })
  .strict();

export const ProjectDeleteSchema = z
  .object({
    confirmName: z.string().trim().min(1).max(100),
    backupBeforeDelete: z.boolean().default(false),
    deleteVaultBackups: z.boolean().default(false),
  })
  .strict();

export type ProjectDeleteInput = z.infer<typeof ProjectDeleteSchema>;

export const WorkspaceBackupCreateSchema = z
  .object({
    includeAttachments: z.boolean().default(true),
  })
  .strict();

export const WorkspaceRestorePreviewSchema = z
  .object({
    name: z.string().min(1),
  })
  .strict();

export const WorkspaceRestoreExecuteSchema = z
  .object({
    name: z.string().min(1),
    token: z.string().min(1),
  })
  .strict();

export const VaultPreviewSchema = z
  .object({
    projectId: z.string().min(1),
    backupName: z.string().min(1),
  })
  .strict();

export const VaultRestoreSchema = z
  .object({
    projectId: z.string().min(1),
    backupName: z.string().min(1),
    token: z.string(),
    newName: z.string().optional(),
    slug: z.string().optional(),
  })
  .strict();

export const ProjectQuerySchema = z.object({
  state: z.enum(["active", "missing", "archived"]).optional(),
});

export const SlaPolicySchema = z.object({
  severity: z.number().int().min(1).max(4),
  responseMinutes: z.number().int().min(1).max(525600),
  resolveMinutes: z.number().int().min(1).max(525600),
}).strict();
export type SlaPolicy = z.infer<typeof SlaPolicySchema>;

export const InboxQuerySchema = z.object({
  state: z.enum(["open", "overdue", "all"]).default("open"),
  projectId: z.string().min(1).optional(),
  severity: z.coerce.number().int().min(1).max(4).optional(),
  limit: z.coerce.number().int().min(1).default(100),
  refresh: z.enum(["1"]).optional(),
}).strict();
export type InboxQuery = z.infer<typeof InboxQuerySchema>;

export const SlaReportQuerySchema = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  projectId: z.string().min(1).optional(),
}).strict();
export type SlaReportQuery = z.infer<typeof SlaReportQuerySchema>;
export interface GitSyncResult { scanned: number; linked: number; skipped: number; }

export interface DomainErrorOptions {
  field?: string;
  suggestion?: string;
  availableActions?: string[];
}

/**
 * 领域错误：带稳定 code，可选字段定位与建议。
 * 禁止用裸 Error 表达可被处理的业务失败。
 */
export class DomainError extends Error {
  public readonly code: DomainErrorCode;

  public readonly field: string | undefined;

  public readonly suggestion: string | undefined;

  public readonly availableActions: string[] | undefined;

  public constructor(
    code: DomainErrorCode,
    message: string,
    options: DomainErrorOptions = {},
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.field = options.field;
    this.suggestion = options.suggestion;
    this.availableActions = options.availableActions;
  }
}

/** 条目 KEY 形态：项目标识 + 序号，例如 KB-1421。 */
export const ITEM_KEY_PATTERN = /^[A-Z][A-Z0-9]*-\d+$/;

export const ItemSchema = z.object({
  id: z.string().min(1),
  key: z.string().regex(ITEM_KEY_PATTERN, "key 必须形如 KB-1421"),
  kind: z.enum(ITEM_KINDS),
  title: z.string().min(1).max(200),
  body: z.string().default(""),
  statusId: z.string().min(1),
  priority: z.number().int().min(0).max(4).default(0),
});

export const BoardColumnCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(32),
    category: z.enum(STATUS_CATEGORIES),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#39C5BB"),
    wipLimit: z.number().int().min(1).max(999).nullable().optional(),
  })
  .strict();

export const BoardColumnPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(32).optional(),
    category: z.enum(STATUS_CATEGORIES).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    wipLimit: z.number().int().min(1).max(999).nullable().optional(),
    position: z.number().finite().min(0).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const BoardColumnsReorderSchema = z
  .object({
    orderedIds: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const BULK_ACTIONS = [
  "set_priority",
  "set_severity",
  "set_field",
  "add_label",
  "move_status",
  "set_sprint",
  "set_release",
  "set_module",
  "archive",
] as const;

export type BulkActionType = (typeof BULK_ACTIONS)[number];

export const DashboardTodayQuerySchema = z.object({
  refresh: z.enum(["1"]).optional(),
  projectId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
}).strict();

export type DashboardTodayQuery = z.infer<typeof DashboardTodayQuerySchema>;

export const RECURRING_FREQUENCIES = [
  "daily",
  "weekly",
  "monthly",
  "after_complete",
] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const AUTOMATION_TRIGGERS = [
  "item.created",
  "item.status_changed",
  "item.field_changed",
  "schedule.due_soon",
  "schedule.stale",
] as const;

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const RecurringRuleCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    enabled: z.boolean().optional(),
    frequency: z.enum(RECURRING_FREQUENCIES),
    intervalValue: z.number().int().min(1).max(365).optional(),
    dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    nextRunAt: z.string().datetime().nullable().optional(),
    sourceItemKey: z.string().regex(ITEM_KEY_PATTERN).nullable().optional(),
    titleTemplate: z.string().trim().min(1).max(200),
    kind: z.enum(ITEM_KINDS).optional(),
    statusId: z.string().min(1).optional(),
    priority: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
      ])
      .optional(),
    body: z.string().max(100000).optional(),
    checklist: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  })
  .strict();

export const RecurringRulePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    frequency: z.enum(RECURRING_FREQUENCIES).optional(),
    intervalValue: z.number().int().min(1).max(365).optional(),
    dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
    dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
    nextRunAt: z.string().datetime().nullable().optional(),
    sourceItemKey: z.string().regex(ITEM_KEY_PATTERN).nullable().optional(),
    titleTemplate: z.string().trim().min(1).max(200).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    statusId: z.string().min(1).optional(),
    priority: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
      ])
      .optional(),
    body: z.string().max(100000).optional(),
    checklist: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const AgentChangeRollbackSchema = z
  .object({
    projectId: z.string().min(1),
  })
  .strict();

export const EXPORT_FORMATS = ["markdown", "csv", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const ExportQuerySchema = z
  .object({
    format: z.enum(EXPORT_FORMATS).default("markdown"),
    sprintId: z.string().min(1).optional(),
    releaseId: z.string().min(1).optional(),
    statusId: z.string().min(1).optional(),
    includeArchived: z.enum(["true", "false"]).optional(),
  })
  .strict();

export const MarkdownImportSchema = z
  .object({
    markdown: z.string().min(1).max(200000),
    defaultKind: z.enum(ITEM_KINDS).optional(),
    defaultStatusId: z.string().min(1).optional(),
    sprintId: z.string().min(1).nullable().optional(),
    releaseId: z.string().min(1).nullable().optional(),
    dryRun: z.boolean().default(true),
  })
  .strict();

export const GithubConfigPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    owner: z.string().trim().max(100).optional(),
    repo: z.string().trim().max(100).optional(),
    apiBaseUrl: z.string().trim().url().max(300).optional(),
    token: z.string().max(300).nullable().optional(),
  })
  .strict();

export const GithubSyncRequestSchema = z
  .object({
    direction: z.enum(["pull", "push", "full"]).default("full"),
  })
  .strict();

export const GRAPH_NODE_TYPES = ["project", "item", "doc"] as const;
export type GraphNodeType = (typeof GRAPH_NODE_TYPES)[number];

export const WORKSPACE_LINK_NODE_TYPES = ["project", "item"] as const;
export type WorkspaceLinkNodeType = (typeof WORKSPACE_LINK_NODE_TYPES)[number];

export const EXPLICIT_ITEM_RELATION_KINDS = [
  "blocks",
  "relates_to",
  "duplicates",
] as const;
export type ExplicitItemRelationKind = (typeof EXPLICIT_ITEM_RELATION_KINDS)[number];

export const WORKSPACE_LINK_KINDS = [
  "blocks",
  "relates_to",
  "duplicates",
  "project_depends",
] as const;
export type WorkspaceLinkKind = (typeof WORKSPACE_LINK_KINDS)[number];

export const GRAPH_EDGE_KINDS = [
  "belongs_to",
  "parent_child",
  "reference",
  "project_related",
  "blocks",
  "relates_to",
  "duplicates",
  "project_depends",
  "doc_link",
] as const;
export type GraphEdgeKind = (typeof GRAPH_EDGE_KINDS)[number];

export const CreateItemRelationSchema = z
  .object({
    targetProjectId: z.string().min(1).optional(),
    targetKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/),
    kind: z.enum(EXPLICIT_ITEM_RELATION_KINDS),
    direction: z.enum(["outgoing", "incoming"]).default("outgoing"),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export type CreateItemRelationInput = z.infer<typeof CreateItemRelationSchema>;

export const CreateWorkspaceLinkSchema = z
  .object({
    sourceType: z.enum(WORKSPACE_LINK_NODE_TYPES),
    sourceProjectId: z.string().min(1),
    sourceItemKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/).optional(),
    targetType: z.enum(WORKSPACE_LINK_NODE_TYPES),
    targetProjectId: z.string().min(1),
    targetItemKey: z.string().regex(/^[A-Z][A-Z0-9]*-\d+$/).optional(),
    kind: z.enum(WORKSPACE_LINK_KINDS),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export type CreateWorkspaceLinkInput = z.infer<typeof CreateWorkspaceLinkSchema>;

export const GraphQuerySchema = z
  .object({
    projectId: z.string().min(1).optional(),
    includeArchived: z.enum(["0", "1"]).optional(),
    refresh: z.enum(["0", "1"]).optional(),
  })
  .strict();

export type GraphQuery = z.infer<typeof GraphQuerySchema>;

export const McpAuditQuerySchema = z
  .object({
    tokenId: z.string().min(1).optional(),
    tool: z.string().min(1).optional(),
    status: z.enum(["all", "ok", "error"]).default("all"),
    projectId: z.string().min(1).optional(),
    q: z.string().trim().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export type McpAuditQuery = z.infer<typeof McpAuditQuerySchema>;

export const ModuleCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    parentId: z.string().min(1).nullable().optional(),
    description: z.string().max(1000).optional(),
  })
  .strict();

export type ModuleCreateInput = z.infer<typeof ModuleCreateSchema>;

export const ModulePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    parentId: z.string().min(1).nullable().optional(),
    description: z.string().max(1000).optional(),
    beforeId: z.string().min(1).optional(),
    afterId: z.string().min(1).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "至少提供一个要更新的字段" })
  .refine((value) => !(value.beforeId && value.afterId), {
    message: "beforeId 与 afterId 不能同时提供",
  });

export type ModulePatchInput = z.infer<typeof ModulePatchSchema>;

export const DOC_CATEGORIES = ["spec", "adr", "note", "retro"] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];

export const DocCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    category: z.enum(DOC_CATEGORIES).default("note"),
    moduleId: z.string().min(1).nullable().optional(),
    body: z.string().max(200000).default(""),
    pinned: z.boolean().default(false),
  })
  .strict();

export type DocCreateInput = z.infer<typeof DocCreateSchema>;

export const DocPatchSchema = z
  .object({
    version: z.number().int().min(1),
    title: z.string().trim().min(1).max(200).optional(),
    category: z.enum(DOC_CATEGORIES).optional(),
    moduleId: z.string().min(1).nullable().optional(),
    body: z.string().max(200000).optional(),
    pinned: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== "version"), {
    message: "至少提供一个要更新的字段",
  });

export type DocPatchInput = z.infer<typeof DocPatchSchema>;

export const DocListQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    category: z.enum(DOC_CATEGORIES).optional(),
    moduleId: z.string().min(1).optional(),
    pinned: z.enum(["true", "false"]).optional(),
    includeArchived: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict();

export type DocListQuery = z.infer<typeof DocListQuerySchema>;

export const WorkspaceSearchQuerySchema = SearchQuerySchema.extend({
  projectId: z.string().min(1).optional(),
}).strict();

export type WorkspaceSearchQuery = z.infer<typeof WorkspaceSearchQuerySchema>;

export const NOTIFICATION_CATEGORIES = [
  "due_soon",
  "overdue",
  "sla",
  "blocker",
  "agent",
  "automation",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_SEVERITIES = ["info", "warning", "error", "success"] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

export const NotificationListQuerySchema = z
  .object({
    unreadOnly: z.enum(["true", "false"]).optional(),
    category: z.enum(NOTIFICATION_CATEGORIES).optional(),
    projectId: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

export type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>;

export const NotificationReadAllSchema = z
  .object({
    category: z.enum(NOTIFICATION_CATEGORIES).optional(),
    projectId: z.string().min(1).optional(),
  })
  .strict();

export type NotificationReadAllInput = z.infer<typeof NotificationReadAllSchema>;

export const CalendarQuerySchema = z
  .object({
    from: z.string().date(),
    to: z.string().date(),
    projectId: z.string().min(1).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    priority: z.coerce.number().int().min(0).max(4).optional(),
    includeDone: z.enum(["true", "false"]).optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, {
    message: "起始日期不能晚于结束日期",
    path: ["from"],
  });

export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;

export const ROADMAP_TYPES = ["board", "timeline"] as const;
export type RoadmapType = (typeof ROADMAP_TYPES)[number];

export const ROADMAP_BOARD_GROUP_BYS = [
  "status",
  "priority",
  "sprint",
  "release",
] as const;
export type RoadmapBoardGroupBy = (typeof ROADMAP_BOARD_GROUP_BYS)[number];

export const ROADMAP_TIMELINE_ZOOMS = ["week", "month", "quarter"] as const;
export type RoadmapTimelineZoom = (typeof ROADMAP_TIMELINE_ZOOMS)[number];

export const RoadmapConfigSchema = z
  .object({
    groupBy: z.enum(ROADMAP_BOARD_GROUP_BYS).optional(),
    defaultView: z.enum(["board", "list"]).optional(),
    zoom: z.enum(ROADMAP_TIMELINE_ZOOMS).optional(),
    showMilestones: z.boolean().optional(),
    showBlockers: z.boolean().optional(),
  })
  .strict();

export type RoadmapConfig = z.infer<typeof RoadmapConfigSchema>;

export const RoadmapAutoRuleSchema = z
  .object({
    enabled: z.boolean().default(true),
    moduleId: z.string().min(1).nullable().optional(),
    includeChildModules: z.boolean().default(true),
    releaseId: z.string().min(1).nullable().optional(),
    sprintId: z.string().min(1).nullable().optional(),
    priorities: z
      .array(z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]))
      .max(5)
      .optional(),
    kinds: z.array(z.enum(ITEM_KINDS)).max(ITEM_KINDS.length).optional(),
    excludeDone: z.boolean().optional(),
  })
  .strict();

export type RoadmapAutoRule = z.infer<typeof RoadmapAutoRuleSchema>;

export const RoadmapCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    type: z.enum(ROADMAP_TYPES),
    category: z.string().trim().min(1).max(40).default("默认"),
    description: z.string().max(2000).default(""),
    config: RoadmapConfigSchema.optional(),
    autoRule: RoadmapAutoRuleSchema.nullable().optional(),
  })
  .strict();

export type RoadmapCreateInput = z.infer<typeof RoadmapCreateSchema>;

export const RoadmapPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    type: z.enum(ROADMAP_TYPES).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    description: z.string().max(2000).optional(),
    config: RoadmapConfigSchema.optional(),
    autoRule: RoadmapAutoRuleSchema.nullable().optional(),
    rank: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "至少提供一个要更新的字段",
  });

export type RoadmapPatchInput = z.infer<typeof RoadmapPatchSchema>;

export const RoadmapListQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    type: z.enum(ROADMAP_TYPES).optional(),
    category: z.string().trim().max(40).optional(),
    includeArchived: z.enum(["true", "false"]).optional(),
  })
  .strict();

export type RoadmapListQuery = z.infer<typeof RoadmapListQuerySchema>;

export const RoadmapItemsBatchSchema = z
  .object({
    keys: z.array(z.string().regex(ITEM_KEY_PATTERN)).min(1).max(200),
  })
  .strict();

export type RoadmapItemsBatchInput = z.infer<typeof RoadmapItemsBatchSchema>;

export const WorkspaceRoadmapQuerySchema = z
  .object({
    projectIds: z.string().trim().max(2000).optional(),
    priority: z.coerce.number().int().min(0).max(4).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    statusCategory: z.enum(STATUS_CATEGORIES).optional(),
    q: z.string().trim().max(200).optional(),
    onlyScheduled: z.enum(["true", "false"]).optional(),
    includeDone: z.enum(["true", "false"]).optional(),
  })
  .strict();

export type WorkspaceRoadmapQuery = z.infer<typeof WorkspaceRoadmapQuerySchema>;

export type Item = z.infer<typeof ItemSchema>;
