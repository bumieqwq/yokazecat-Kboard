import type {
  ActivityDto,
  AgentChangeDto,
  AttachmentDto,
  AutomationRuleDto,
  BackupEntryDto,
  BoardColumnDto,
  BulkPreviewResponseDto,
  BurndownResponseDto,
  CalendarResponseDto,
  ChecklistEntryDto,
  CommentDto,
  CommitDto,
  CustomFieldDto,
  CustomFieldType,
  DashboardTodayDto,
  DistributionRowDto,
  DocAttachmentDto,
  DocCategory,
  CreateItemRelationInput,
  CreateWorkspaceLinkInput,
  ExportFormat,
  ExportResultDto,
  ExplicitRelationDto,
  GithubConfigDto,
  GithubItemLinkDto,
  GithubSyncLogDto,
  GithubSyncResultDto,
  GraphResponseDto,
  ImportPreviewDto,
  InboxResponseDto,
  ItemDetailDto,
  ItemDto,
  ItemKind,
  ItemReferencesDto,
  ItemTemplateDto,
  LabelDto,
  McpAuditResponseDto,
  McpTokenEntryDto,
  McpTokenScope,
  MilestoneDto,
  ModuleManifestDto,
  NotificationCategory,
  NotificationDto,
  NotificationScanResultDto,
  NotificationsResponseDto,
  Priority,
  ProjectDeleteInput,
  ProjectDeleteResultDto,
  ProjectDocDetailDto,
  ProjectDocsResponseDto,
  ProjectDto,
  ProjectModuleDto,
  ProjectModulesResponseDto,
  RecurringFrequency,
  RecurringRuleDto,
  ReleaseChangelogGroupsDto,
  ReleaseDto,
  RestorePreviewDto,
  RoadmapAutoRule,
  RoadmapConfig,
  RoadmapDetailDto,
  RoadmapDto,
  RoadmapListResponseDto,
  RoadmapType,
  SavedViewDto,
  SavedViewQueryDto,
  SlaReportDto,
  SprintDto,
  StatusCategory,
  ThroughputRowDto,
  TrashedItemDto,
  VaultBackupEntryDto,
  VaultRestorePreviewDto,
  VelocityRowDto,
  WorkspaceBackupCreateResultDto,
  WorkspaceBackupEntryDto,
  WorkspaceBackupSummaryDto,
  WorkspaceLinkDto,
  WorkspaceRestorePreviewDto,
  WorkspaceRoadmapResponseDto,
  WorkspaceSearchResponseDto,
  WsTicketDto,
} from "@kboard/shared";
import type { HttpTransport } from "./http.js";

function enc(value: string): string {
  return encodeURIComponent(value);
}

function buildQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && value !== "") {
      search.set(key, value);
    } else if (typeof value === "number" || typeof value === "boolean") {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function createResources(transport: HttpTransport) {
  const projectBase = (projectId: string) => `/api/v1/projects/${enc(projectId)}`;

  return {
    modules: {
      list: () => transport.get<{ modules: ModuleManifestDto[] }>("/api/v1/modules"),
    },

    search: {
      workspace: (
        query: {
          q?: string;
          projectId?: string;
          kind?: ItemKind;
          statusId?: string;
          priority?: Priority;
          includeArchived?: boolean;
          limit?: number;
        } = {},
      ) =>
        transport.get<WorkspaceSearchResponseDto>(`/api/v1/search${buildQuery(query)}`),
    },

    notifications: {
      list: (
        query: {
          unreadOnly?: boolean;
          category?: NotificationCategory;
          projectId?: string;
          limit?: number;
        } = {},
      ) =>
        transport.get<NotificationsResponseDto>(`/api/v1/notifications${buildQuery(query)}`),
      scan: () => transport.post<NotificationScanResultDto>("/api/v1/notifications/scan", {}),
      markRead: (id: string) =>
        transport.post<{ notification: NotificationDto }>(
          `/api/v1/notifications/${enc(id)}/read`,
          {},
        ),
      markAllRead: (filter: { category?: NotificationCategory; projectId?: string } = {}) =>
        transport.post<{ updated: number }>("/api/v1/notifications/read-all", filter),
      clearRead: () =>
        transport.post<{ deleted: number }>("/api/v1/notifications/clear-read", {}),
      delete: (id: string) => transport.delete<void>(`/api/v1/notifications/${enc(id)}`),
    },

    projectModules: {
      list: (projectId: string) =>
        transport.get<ProjectModulesResponseDto>(`${projectBase(projectId)}/modules`),
      create: (
        projectId: string,
        input: { name: string; parentId?: string | null; description?: string },
      ) =>
        transport.post<{ module: ProjectModuleDto }>(`${projectBase(projectId)}/modules`, input),
      patch: (
        projectId: string,
        moduleId: string,
        input: {
          name?: string;
          parentId?: string | null;
          description?: string;
          beforeId?: string;
          afterId?: string;
        },
      ) =>
        transport.patch<{ module: ProjectModuleDto }>(
          `${projectBase(projectId)}/modules/${enc(moduleId)}`,
          input,
        ),
      delete: (projectId: string, moduleId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/modules/${enc(moduleId)}`),
    },

    projects: {
      list: () => transport.get<{ projects: ProjectDto[] }>("/api/v1/projects"),
      get: (projectId: string) => transport.get<{ project: ProjectDto }>(projectBase(projectId)),
      create: (input: {
        name: string;
        color?: string;
        keyPrefix?: string;
        slug?: string;
        templateProjectId?: string;
      }) => transport.post<{ project: ProjectDto }>("/api/v1/projects", input),
      patch: (projectId: string, input: Record<string, unknown>) =>
        transport.patch<{ project: ProjectDto }>(projectBase(projectId), input),
      archive: (projectId: string) =>
        transport.post<{ archived: boolean }>(`${projectBase(projectId)}/archive`),
      delete: (projectId: string, input: ProjectDeleteInput) =>
        transport.delete<ProjectDeleteResultDto>(projectBase(projectId), input),
    },

    board: {
      get: (projectId: string) =>
        transport.get<{ columns: BoardColumnDto[] }>(`${projectBase(projectId)}/board`),
      createColumn: (
        projectId: string,
        input: { name: string; category: StatusCategory; color: string; wipLimit?: number | null },
      ) =>
        transport.post<{ column: Omit<BoardColumnDto, "count" | "items"> }>(
          `${projectBase(projectId)}/board/columns`,
          input,
        ),
      patchColumn: (
        projectId: string,
        columnId: string,
        input: {
          name?: string;
          category?: StatusCategory;
          color?: string;
          wipLimit?: number | null;
          position?: number;
        },
      ) =>
        transport.patch<{ column: Omit<BoardColumnDto, "count" | "items"> }>(
          `${projectBase(projectId)}/board/columns/${enc(columnId)}`,
          input,
        ),
      reorderColumns: (projectId: string, orderedIds: string[]) =>
        transport.post<{ columns: Array<Omit<BoardColumnDto, "count" | "items">> }>(
          `${projectBase(projectId)}/board/columns/reorder`,
          { orderedIds },
        ),
      deleteColumn: (projectId: string, columnId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/board/columns/${enc(columnId)}`),
    },

    trash: {
      list: (projectId: string) =>
        transport.get<{ items: TrashedItemDto[] }>(`${projectBase(projectId)}/trash`),
      restore: (projectId: string, key: string) =>
        transport.post<{ item: ItemDto }>(
          `${projectBase(projectId)}/trash/${enc(key)}/restore`,
          {},
        ),
      purge: (projectId: string, key: string) =>
        transport.delete<void>(`${projectBase(projectId)}/trash/${enc(key)}`),
      empty: (projectId: string) =>
        transport.delete<{ deletedCount: number }>(`${projectBase(projectId)}/trash`),
    },

    items: {
      get: (projectId: string, key: string) =>
        transport.get<{ item: ItemDetailDto }>(`${projectBase(projectId)}/items/${enc(key)}`),
      create: (
        projectId: string,
        input: {
          title: string;
          kind: ItemKind;
          priority?: Priority;
          statusId?: string;
          body?: string;
          startDate?: string | null;
          dueDate?: string | null;
          severity?: 1 | 2 | 3 | 4;
          sprintId?: string | null;
          releaseId?: string | null;
          moduleId?: string | null;
          estimatePts?: number | null;
          parentKey?: string | null;
        },
      ) => transport.post<{ item: ItemDto }>(`${projectBase(projectId)}/items`, input),
      patch: (projectId: string, key: string, changes: Record<string, unknown>) =>
        transport.patch<{ item: ItemDetailDto }>(
          `${projectBase(projectId)}/items/${enc(key)}`,
          changes,
        ),
      setParent: (projectId: string, key: string, parentKey: string | null) =>
        transport.post<{ item: ItemDto }>(
          `${projectBase(projectId)}/items/${enc(key)}/parent`,
          { parentKey },
        ),
      references: (projectId: string, key: string) =>
        transport.get<ItemReferencesDto>(
          `${projectBase(projectId)}/items/${enc(key)}/references`,
        ),
      move: (
        projectId: string,
        key: string,
        input: { statusId: string; beforeKey?: string | undefined; afterKey?: string | undefined },
      ) => transport.post<{ item: ItemDto }>(`${projectBase(projectId)}/items/${enc(key)}/move`, input),
      archive: (projectId: string, key: string) =>
        transport.post<{ archived: boolean }>(`${projectBase(projectId)}/items/${enc(key)}/archive`, {}),
      search: (
        projectId: string,
        query: SavedViewQueryDto & { limit?: number },
      ) =>
        transport.get<{ items: ItemDto[] }>(
          `${projectBase(projectId)}/items/search${buildQuery(query)}`,
        ),
      activity: (projectId: string, key: string, limit = 50) =>
        transport.get<{ activities: ActivityDto[] }>(
          `${projectBase(projectId)}/items/${enc(key)}/activity${buildQuery({ limit })}`,
        ),
    },

    collaboration: {
      listComments: (projectId: string, key: string) =>
        transport.get<{ comments: CommentDto[] }>(
          `${projectBase(projectId)}/items/${enc(key)}/comments`,
        ),
      addComment: (projectId: string, key: string, body: string) =>
        transport.post<{ comment: CommentDto }>(
          `${projectBase(projectId)}/items/${enc(key)}/comments`,
          { body },
        ),
      listChecklist: (projectId: string, key: string) =>
        transport.get<{ checklist: ChecklistEntryDto[] }>(
          `${projectBase(projectId)}/items/${enc(key)}/checklist`,
        ),
      addChecklist: (projectId: string, key: string, content: string) =>
        transport.post<{ item: ChecklistEntryDto }>(
          `${projectBase(projectId)}/items/${enc(key)}/checklist`,
          { content },
        ),
      patchChecklist: (
        projectId: string,
        key: string,
        entryId: string,
        changes: { done?: boolean; content?: string; position?: number },
      ) =>
        transport.patch<{ item: ChecklistEntryDto }>(
          `${projectBase(projectId)}/items/${enc(key)}/checklist/${enc(entryId)}`,
          changes,
        ),
      listLabels: (projectId: string) =>
        transport.get<{ labels: LabelDto[] }>(`${projectBase(projectId)}/labels`),
      createLabel: (projectId: string, input: { name: string; color: string }) =>
        transport.post<{ label: LabelDto }>(`${projectBase(projectId)}/labels`, input),
      toggleItemLabel: (
        projectId: string,
        key: string,
        input: { labelId: string; action: "attach" | "detach" },
      ) =>
        transport.post<unknown>(`${projectBase(projectId)}/items/${enc(key)}/labels`, input),
    },

    views: {
      list: (projectId: string) =>
        transport.get<{ views: SavedViewDto[] }>(`${projectBase(projectId)}/views`),
      create: (projectId: string, input: { name: string; query: SavedViewQueryDto }) =>
        transport.post<{ view: SavedViewDto }>(`${projectBase(projectId)}/views`, input),
      delete: (projectId: string, viewId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/views/${enc(viewId)}`),
    },

    bulk: {
      preview: (
        projectId: string,
        input: { keys: string[]; action: string; payload: Record<string, unknown> },
      ) =>
        transport.post<BulkPreviewResponseDto>(`${projectBase(projectId)}/items/bulk`, {
          keys: input.keys,
          action: input.action,
          payload: input.payload,
          dry_run: true,
        }),
      execute: (
        projectId: string,
        input: { keys: string[]; action: string; payload: Record<string, unknown> },
      ) =>
        transport.post<{ changed: string[]; failures: Array<{ key: string; code: string }> }>(
          `${projectBase(projectId)}/items/bulk`,
          {
            keys: input.keys,
            action: input.action,
            payload: input.payload,
            dry_run: false,
          },
        ),
    },

    sprints: {
      list: (projectId: string) =>
        transport.get<{ sprints: SprintDto[] }>(`${projectBase(projectId)}/sprints`),
      create: (
        projectId: string,
        input: { name: string; startDate: string | null; endDate: string | null; goal: string | null },
      ) => transport.post<{ sprint: SprintDto }>(`${projectBase(projectId)}/sprints`, input),
      patch: (projectId: string, sprintId: string, input: Record<string, unknown>) =>
        transport.patch<{ sprint: SprintDto }>(
          `${projectBase(projectId)}/sprints/${enc(sprintId)}`,
          input,
        ),
      start: (projectId: string, sprintId: string) =>
        transport.post<{ sprint: SprintDto }>(
          `${projectBase(projectId)}/sprints/${enc(sprintId)}/start`,
        ),
      complete: (projectId: string, sprintId: string, carryTo: string | null) =>
        transport.post<unknown>(
          `${projectBase(projectId)}/sprints/${enc(sprintId)}/complete`,
          { carryTo },
        ),
      burndown: (projectId: string, sprintId: string) =>
        transport.get<BurndownResponseDto>(
          `${projectBase(projectId)}/sprints/${enc(sprintId)}/burndown`,
        ),
    },

    releases: {
      list: (projectId: string) =>
        transport.get<{ releases: ReleaseDto[] }>(`${projectBase(projectId)}/releases`),
      create: (projectId: string, input: { name: string; targetDate: string | null }) =>
        transport.post<{ release: ReleaseDto }>(`${projectBase(projectId)}/releases`, input),
      publish: (projectId: string, releaseId: string) =>
        transport.post<{ release: ReleaseDto }>(
          `${projectBase(projectId)}/releases/${enc(releaseId)}/release`,
        ),
      changelog: (projectId: string, releaseId: string) =>
        transport.get<{ groups: ReleaseChangelogGroupsDto }>(
          `${projectBase(projectId)}/releases/${enc(releaseId)}/changelog`,
        ),
    },

    milestones: {
      list: (projectId: string) =>
        transport.get<{ milestones: MilestoneDto[] }>(`${projectBase(projectId)}/milestones`),
      create: (projectId: string, input: { name: string; dueDate: string | null }) =>
        transport.post<{ milestone: MilestoneDto }>(`${projectBase(projectId)}/milestones`, input),
      patch: (projectId: string, milestoneId: string, input: Record<string, unknown>) =>
        transport.patch<{ milestone: MilestoneDto }>(
          `${projectBase(projectId)}/milestones/${enc(milestoneId)}`,
          input,
        ),
      delete: (projectId: string, milestoneId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/milestones/${enc(milestoneId)}`),
    },

    dashboard: {
      today: (query: { refresh?: boolean; projectId?: string | null; limit?: number } = {}) =>
        transport.get<DashboardTodayDto>(
          `/api/v1/dashboard/today${buildQuery({
            refresh: query.refresh ? "1" : undefined,
            projectId: query.projectId,
            limit: query.limit,
          })}`,
        ),
    },

    inbox: {
      listBugs: (query: {
        state?: "open" | "overdue" | "all";
        projectId?: string | null;
        severity?: string | number | null;
        limit?: number;
        refresh?: boolean;
      } = {}) =>
        transport.get<InboxResponseDto>(
          `/api/v1/inbox/bugs${buildQuery({
            state: query.state,
            projectId: query.projectId,
            severity: query.severity,
            limit: query.limit,
            refresh: query.refresh ? "1" : undefined,
          })}`,
        ),
    },

    reports: {
      sla: (query: { from: string; to: string; projectId?: string }) =>
        transport.get<SlaReportDto>(`/api/v1/reports/sla${buildQuery(query)}`),
      velocity: (projectId: string) =>
        transport.get<{ sprints: VelocityRowDto[] }>(`${projectBase(projectId)}/reports/velocity`),
      throughput: (projectId: string, query: { from: string; to: string }) =>
        transport.get<{ points: ThroughputRowDto[] }>(
          `${projectBase(projectId)}/reports/throughput${buildQuery(query)}`,
        ),
      distribution: (projectId: string) =>
        transport.get<{
          byKind: DistributionRowDto[];
          byPriority: DistributionRowDto[];
          bySeverity: DistributionRowDto[];
          byStatus?: DistributionRowDto[];
          missingEstimate: number;
        }>(`${projectBase(projectId)}/reports/distribution`),
    },

    fields: {
      list: (projectId: string) =>
        transport.get<{ fields: CustomFieldDto[] }>(`${projectBase(projectId)}/fields`),
      create: (
        projectId: string,
        input: {
          key: string;
          name: string;
          type: CustomFieldType;
          options: string[];
          required: boolean;
          position?: number;
        },
      ) => transport.post<{ field: CustomFieldDto }>(`${projectBase(projectId)}/fields`, input),
      patch: (projectId: string, fieldId: string, input: Record<string, unknown>) =>
        transport.patch<{ field: CustomFieldDto }>(
          `${projectBase(projectId)}/fields/${enc(fieldId)}`,
          input,
        ),
      delete: (projectId: string, fieldId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/fields/${enc(fieldId)}`),
    },

    automation: {
      list: (projectId: string) =>
        transport.get<{ rules: AutomationRuleDto[] }>(`${projectBase(projectId)}/automation`),
      create: (projectId: string, input: Record<string, unknown>) =>
        transport.post<{ rule: AutomationRuleDto }>(`${projectBase(projectId)}/automation`, input),
      patch: (projectId: string, ruleId: string, input: Record<string, unknown>) =>
        transport.patch<{ rule: AutomationRuleDto }>(
          `${projectBase(projectId)}/automation/${enc(ruleId)}`,
          input,
        ),
      delete: (projectId: string, ruleId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/automation/${enc(ruleId)}`),
      runScheduled: (projectId: string) =>
        transport.post<{ matched: number; actionsRun: number }>(
          `${projectBase(projectId)}/automation/run-scheduled`,
          {},
        ),
    },

    recurring: {
      list: (projectId: string) =>
        transport.get<{ rules: RecurringRuleDto[] }>(`${projectBase(projectId)}/recurring`),
      create: (
        projectId: string,
        input: {
          name: string;
          enabled?: boolean;
          frequency: RecurringFrequency;
          intervalValue?: number;
          dayOfWeek?: number | null;
          dayOfMonth?: number | null;
          nextRunAt?: string | null;
          sourceItemKey?: string | null;
          titleTemplate: string;
          kind?: ItemKind;
          statusId?: string;
          priority?: Priority;
          body?: string;
          checklist?: string[];
        },
      ) => transport.post<{ rule: RecurringRuleDto }>(`${projectBase(projectId)}/recurring`, input),
      patch: (projectId: string, ruleId: string, input: Record<string, unknown>) =>
        transport.patch<{ rule: RecurringRuleDto }>(
          `${projectBase(projectId)}/recurring/${enc(ruleId)}`,
          input,
        ),
      delete: (projectId: string, ruleId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/recurring/${enc(ruleId)}`),
      runNow: (projectId: string, ruleId: string) =>
        transport.post<{ item: ItemDto; rule: RecurringRuleDto }>(
          `${projectBase(projectId)}/recurring/${enc(ruleId)}/run`,
          {},
        ),
    },

    docs: {
      list: (
        projectId: string,
        query: {
          q?: string;
          category?: DocCategory;
          moduleId?: string;
          pinned?: boolean;
          includeArchived?: boolean;
          limit?: number;
        } = {},
      ) =>
        transport.get<ProjectDocsResponseDto>(
          `${projectBase(projectId)}/docs${buildQuery(query)}`,
        ),
      get: (projectId: string, docId: string) =>
        transport.get<{ doc: ProjectDocDetailDto }>(
          `${projectBase(projectId)}/docs/${enc(docId)}`,
        ),
      create: (
        projectId: string,
        input: {
          title: string;
          category?: DocCategory;
          moduleId?: string | null;
          body?: string;
          pinned?: boolean;
        },
      ) =>
        transport.post<{ doc: ProjectDocDetailDto }>(
          `${projectBase(projectId)}/docs`,
          input,
        ),
      patch: (
        projectId: string,
        docId: string,
        input: {
          version: number;
          title?: string;
          category?: DocCategory;
          moduleId?: string | null;
          body?: string;
          pinned?: boolean;
        },
      ) =>
        transport.patch<{ doc: ProjectDocDetailDto }>(
          `${projectBase(projectId)}/docs/${enc(docId)}`,
          input,
        ),
      archive: (projectId: string, docId: string) =>
        transport.post<{ doc: ProjectDocDetailDto }>(
          `${projectBase(projectId)}/docs/${enc(docId)}/archive`,
          {},
        ),
      restore: (projectId: string, docId: string) =>
        transport.post<{ doc: ProjectDocDetailDto }>(
          `${projectBase(projectId)}/docs/${enc(docId)}/restore`,
          {},
        ),
      delete: (projectId: string, docId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/docs/${enc(docId)}`),
      uploadAttachment: (projectId: string, docId: string, form: FormData) =>
        transport.upload<{ attachment: DocAttachmentDto }>(
          `${projectBase(projectId)}/docs/${enc(docId)}/attachments`,
          form,
        ),
      attachmentContentUrl: (projectId: string, attachmentId: string) =>
        transport.resolveUrl(
          `${projectBase(projectId)}/docs/attachments/${enc(attachmentId)}/content`,
        ),
    },

    templates: {
      list: (projectId: string) =>
        transport.get<{ templates: ItemTemplateDto[] }>(`${projectBase(projectId)}/templates`),
      create: (projectId: string, input: Record<string, unknown>) =>
        transport.post<{ template: ItemTemplateDto }>(`${projectBase(projectId)}/templates`, input),
      delete: (projectId: string, templateId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/templates/${enc(templateId)}`),
    },

    attachments: {
      list: (projectId: string, itemKey: string) =>
        transport.get<{ attachments: AttachmentDto[] }>(
          `${projectBase(projectId)}/items/${enc(itemKey)}/attachments`,
        ),
      upload: (projectId: string, itemKey: string, form: FormData) =>
        transport.upload<{ attachment: AttachmentDto }>(
          `${projectBase(projectId)}/items/${enc(itemKey)}/attachments`,
          form,
        ),
      delete: (projectId: string, attachmentId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/attachments/${enc(attachmentId)}`),
      contentUrl: (projectId: string, attachmentId: string) =>
        transport.resolveUrl(`${projectBase(projectId)}/attachments/${enc(attachmentId)}`),
    },

    git: {
      commits: (projectId: string, key: string) =>
        transport.get<{ commits: CommitDto[] }>(
          `${projectBase(projectId)}/items/${enc(key)}/commits`,
        ),
    },

    backups: {
      list: (projectId: string) =>
        transport.get<{ backups: BackupEntryDto[] }>(`${projectBase(projectId)}/backups`),
      export: (projectId: string, includeAttachments: boolean) =>
        transport.post<{ backup: BackupEntryDto }>(`${projectBase(projectId)}/backups`, {
          includeAttachments,
        }),
      downloadUrl: (projectId: string, name: string) =>
        transport.resolveUrl(`${projectBase(projectId)}/backups/${enc(name)}/download`),
      verify: (projectId: string, name: string) =>
        transport.post<unknown>(`${projectBase(projectId)}/backups/${enc(name)}/verify`),
      delete: (projectId: string, name: string) =>
        transport.delete<void>(`${projectBase(projectId)}/backups/${enc(name)}`),
      previewRestore: (projectId: string, name: string) =>
        transport.post<RestorePreviewDto>(`${projectBase(projectId)}/restore/preview`, { name }),
      restore: (
        projectId: string,
        input: { name: string; token: string },
      ) =>
        transport.post<{ restored: true; previousDirectory: string }>(
          `${projectBase(projectId)}/restore`,
          input,
        ),
    },

    workspaceBackups: {
      list: () =>
        transport.get<{ backups: WorkspaceBackupEntryDto[] }>("/api/v1/backups/workspace"),
      export: (includeAttachments = true) =>
        transport.post<WorkspaceBackupCreateResultDto>("/api/v1/backups/workspace", {
          includeAttachments,
        }),
      downloadUrl: (name: string) =>
        transport.resolveUrl(`/api/v1/backups/workspace/${enc(name)}/download`),
      verify: (name: string) =>
        transport.post<{ ok: true; summary: WorkspaceBackupSummaryDto; projectCount: number }>(
          `/api/v1/backups/workspace/${enc(name)}/verify`,
        ),
      delete: (name: string) =>
        transport.delete<void>(`/api/v1/backups/workspace/${enc(name)}`),
      previewRestore: (name: string) =>
        transport.post<WorkspaceRestorePreviewDto>("/api/v1/backups/workspace/restore/preview", {
          name,
        }),
      restore: (input: { name: string; token: string }) =>
        transport.post<{
          restored: true;
          previousDirectory: string;
          summary: WorkspaceBackupSummaryDto;
        }>("/api/v1/backups/workspace/restore", input),
    },

    vault: {
      list: (projectId?: string) =>
        transport.get<{ backups: VaultBackupEntryDto[] }>(
          `/api/v1/vault/backups${buildQuery({ projectId })}`,
        ),
      previewRestore: (input: { projectId: string; backupName: string }) =>
        transport.post<VaultRestorePreviewDto>("/api/v1/vault/restore/preview", input),
      restore: (input: {
        projectId: string;
        backupName: string;
        token: string;
        newName?: string;
        slug?: string;
      }) =>
        transport.post<{ projectId: string; slug: string; counts: Record<string, number> }>(
          "/api/v1/vault/restore",
          input,
        ),
      delete: (projectId: string, name: string) =>
        transport.delete<void>(`/api/v1/vault/backups/${enc(projectId)}/${enc(name)}`),
    },

    mcp: {
      listTokens: () => transport.get<{ tokens: McpTokenEntryDto[] }>("/api/v1/mcp/tokens"),
      createToken: (input: { name: string; scope: McpTokenScope; projects: "*" | string[] }) =>
        transport.post<{ token: string; name: string }>("/api/v1/mcp/tokens", input),
      revokeToken: (tokenId: string) => transport.delete<void>(`/api/v1/mcp/tokens/${enc(tokenId)}`),
      listChanges: (query: { projectId?: string; limit?: number } = {}) =>
        transport.get<{ changes: AgentChangeDto[] }>(`/api/v1/mcp/changes${buildQuery(query)}`),
      rollbackChange: (changeId: string, projectId: string) =>
        transport.post<{ change: AgentChangeDto; item: ItemDto }>(
          `/api/v1/mcp/changes/${enc(changeId)}/rollback`,
          { projectId },
        ),
      listAudit: (
        query: {
          tokenId?: string;
          tool?: string;
          status?: "all" | "ok" | "error";
          projectId?: string;
          q?: string;
          limit?: number;
          offset?: number;
        } = {},
      ) => transport.get<McpAuditResponseDto>(`/api/v1/mcp/audit${buildQuery(query)}`),
    },

    realtime: {
      createTicket: (projectId: string) =>
        transport.post<WsTicketDto>(`${projectBase(projectId)}/ws-ticket`),
      createWorkspaceTicket: () => transport.post<WsTicketDto>("/api/v1/ws-ticket"),
    },

    export: {
      exportProject: (
        projectId: string,
        query: {
          format: ExportFormat;
          sprintId?: string;
          releaseId?: string;
          statusId?: string;
          includeArchived?: boolean;
        },
      ) =>
        transport.get<ExportResultDto>(
          `${projectBase(projectId)}/export${buildQuery({
            format: query.format,
            sprintId: query.sprintId,
            releaseId: query.releaseId,
            statusId: query.statusId,
            includeArchived: query.includeArchived ? "true" : undefined,
          })}`,
        ),
      previewMarkdown: (
        projectId: string,
        input: {
          markdown: string;
          defaultKind?: ItemKind;
          defaultStatusId?: string;
          sprintId?: string | null;
          releaseId?: string | null;
        },
      ) =>
        transport.post<ImportPreviewDto>(`${projectBase(projectId)}/import/markdown`, {
          ...input,
          dryRun: true,
        }),
      importMarkdown: (
        projectId: string,
        input: {
          markdown: string;
          defaultKind?: ItemKind;
          defaultStatusId?: string;
          sprintId?: string | null;
          releaseId?: string | null;
        },
      ) =>
        transport.post<ImportPreviewDto>(`${projectBase(projectId)}/import/markdown`, {
          ...input,
          dryRun: false,
        }),
    },

    github: {
      getConfig: (projectId: string) =>
        transport.get<{ config: GithubConfigDto; logs: GithubSyncLogDto[] }>(
          `${projectBase(projectId)}/github/config`,
        ),
      saveConfig: (
        projectId: string,
        input: {
          enabled?: boolean;
          owner?: string;
          repo?: string;
          apiBaseUrl?: string;
          token?: string | null;
        },
      ) =>
        transport.request<{ config: GithubConfigDto }>(
          `${projectBase(projectId)}/github/config`,
          { method: "PUT", body: JSON.stringify(input) },
        ),
      sync: (projectId: string, direction: "pull" | "push" | "full" = "full") =>
        transport.post<{
          result: GithubSyncResultDto;
          config: GithubConfigDto;
          logs: GithubSyncLogDto[];
        }>(`${projectBase(projectId)}/github/sync`, { direction }),
      listLinks: (projectId: string, key?: string) =>
        transport.get<{ links: GithubItemLinkDto[] }>(
          `${projectBase(projectId)}/github/links${buildQuery({ key })}`,
        ),
    },

    relations: {
      listForItem: (projectId: string, key: string) =>
        transport.get<{ relations: ExplicitRelationDto[]; blockedByCount: number }>(
          `${projectBase(projectId)}/items/${enc(key)}/relations`,
        ),
      createForItem: (projectId: string, key: string, input: CreateItemRelationInput) =>
        transport.post<{ relation: ExplicitRelationDto }>(
          `${projectBase(projectId)}/items/${enc(key)}/relations`,
          input,
        ),
      removeProjectRelation: (projectId: string, relationId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/relations/${enc(relationId)}`),
    },

    graph: {
      get: (query?: {
        projectId?: string | null;
        includeArchived?: boolean;
        refresh?: boolean;
      }) =>
        transport.get<GraphResponseDto>(
          `/api/v1/graph${buildQuery({
            projectId: query?.projectId ?? undefined,
            includeArchived: query?.includeArchived ? "1" : undefined,
            refresh: query?.refresh ? "1" : undefined,
          })}`,
        ),
      listLinks: () => transport.get<{ links: WorkspaceLinkDto[] }>("/api/v1/graph/links"),
      createLink: (input: CreateWorkspaceLinkInput) =>
        transport.post<{ link: WorkspaceLinkDto }>("/api/v1/graph/links", input),
      removeLink: (linkId: string) =>
        transport.delete<void>(`/api/v1/graph/links/${enc(linkId)}`),
    },

    calendar: {
      workspace: (query: {
        from: string;
        to: string;
        projectId?: string;
        kind?: ItemKind;
        priority?: Priority;
        includeDone?: boolean;
      }) =>
        transport.get<CalendarResponseDto>(
          `/api/v1/calendar${buildQuery({
            from: query.from,
            to: query.to,
            projectId: query.projectId,
            kind: query.kind,
            priority: query.priority,
            includeDone: query.includeDone === undefined ? undefined : String(query.includeDone),
          })}`,
        ),
      project: (
        projectId: string,
        query: {
          from: string;
          to: string;
          kind?: ItemKind;
          priority?: Priority;
          includeDone?: boolean;
        },
      ) =>
        transport.get<CalendarResponseDto>(
          `${projectBase(projectId)}/calendar${buildQuery({
            from: query.from,
            to: query.to,
            kind: query.kind,
            priority: query.priority,
            includeDone: query.includeDone === undefined ? undefined : String(query.includeDone),
          })}`,
        ),
    },

    roadmaps: {
      list: (
        projectId: string,
        query: {
          q?: string;
          type?: RoadmapType;
          category?: string;
          includeArchived?: boolean;
        } = {},
      ) =>
        transport.get<RoadmapListResponseDto>(
          `${projectBase(projectId)}/roadmaps${buildQuery({
            q: query.q,
            type: query.type,
            category: query.category,
            includeArchived: query.includeArchived ? "true" : undefined,
          })}`,
        ),
      get: (projectId: string, roadmapId: string) =>
        transport.get<RoadmapDetailDto>(
          `${projectBase(projectId)}/roadmaps/${enc(roadmapId)}`,
        ),
      create: (
        projectId: string,
        input: {
          name: string;
          type: RoadmapType;
          category?: string;
          description?: string;
          config?: RoadmapConfig;
          autoRule?: RoadmapAutoRule | null;
        },
      ) =>
        transport.post<{ roadmap: RoadmapDto }>(
          `${projectBase(projectId)}/roadmaps`,
          input,
        ),
      patch: (
        projectId: string,
        roadmapId: string,
        input: {
          name?: string;
          type?: RoadmapType;
          category?: string;
          description?: string;
          config?: RoadmapConfig;
          autoRule?: RoadmapAutoRule | null;
          rank?: number;
        },
      ) =>
        transport.patch<{ roadmap: RoadmapDto }>(
          `${projectBase(projectId)}/roadmaps/${enc(roadmapId)}`,
          input,
        ),
      delete: (projectId: string, roadmapId: string) =>
        transport.delete<void>(`${projectBase(projectId)}/roadmaps/${enc(roadmapId)}`),
      addItems: (projectId: string, roadmapId: string, keys: string[]) =>
        transport.post<{ added: number; skipped: number }>(
          `${projectBase(projectId)}/roadmaps/${enc(roadmapId)}/items`,
          { keys },
        ),
      removeItem: (projectId: string, roadmapId: string, key: string) =>
        transport.delete<void>(
          `${projectBase(projectId)}/roadmaps/${enc(roadmapId)}/items/${enc(key)}`,
        ),
      workspace: (
        query: {
          projectIds?: string[];
          priority?: Priority;
          kind?: ItemKind;
          statusCategory?: StatusCategory;
          q?: string;
          onlyScheduled?: boolean;
          includeDone?: boolean;
        } = {},
      ) =>
        transport.get<WorkspaceRoadmapResponseDto>(
          `/api/v1/roadmaps/workspace${buildQuery({
            projectIds: query.projectIds?.length ? query.projectIds.join(",") : undefined,
            priority: query.priority,
            kind: query.kind,
            statusCategory: query.statusCategory,
            q: query.q,
            onlyScheduled: query.onlyScheduled ? "true" : undefined,
            includeDone: query.includeDone === undefined ? undefined : String(query.includeDone),
          })}`,
        ),
    },
  };
}

export type KboardResources = ReturnType<typeof createResources>;
