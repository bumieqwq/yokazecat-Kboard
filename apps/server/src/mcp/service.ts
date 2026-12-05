import {
  CreateItemRelationSchema,
  CreateWorkspaceLinkSchema,
  DomainError,
  ITEM_KINDS,
  PRIORITY_VALUES,
  SearchQuerySchema,
  ViewQuerySchema,
  type Priority,
} from "@kboard/shared";
import type { McpAuditRepo } from "../repos/mcp-audit-repo.js";
import type { McpTokenService, VerifiedMcpToken } from "../services/mcp-token-service.js";
import type { ItemService } from "../services/item-service.js";
import type { ProjectService } from "../services/project-service.js";
import type { CollaborationService } from "../services/collaboration-service.js";
import type { SearchService } from "../services/search-service.js";
import type { SprintService } from "../services/sprint-service.js";
import type { ReleaseService } from "../services/release-service.js";
import type { M5Service } from "../services/m5-service.js";
import type { ViewService } from "../services/view-service.js";
import type { ReportService } from "../services/report-service.js";
import type { Actor } from "../types/actor.js";
import type { FieldService } from "../services/field-service.js";
import type { RelationService } from "../services/relation-service.js";
import { MCP_AVAILABLE_ACTIONS, MCP_TOOLS, type McpToolName } from "./tools.js";

export interface McpServices {
  projects: ProjectService; items: ItemService; collaboration: CollaborationService; search: SearchService;
  sprints?: SprintService | undefined; releases?: ReleaseService | undefined; m5?: M5Service | undefined; views: ViewService;
  fields?: FieldService | undefined;
  relations?: RelationService | undefined;
  backups?: {
    list(projectId: string): Promise<unknown>;
    export(projectId: string): Promise<unknown>;
    verify(projectId: string, name: string): Promise<unknown>;
    preview(projectId: string, name: string): Promise<unknown>;
    restore(projectId: string, name: string, token: string): Promise<unknown>;
    workspaceList?(): Promise<unknown>;
    workspaceExport?(includeAttachments?: boolean): Promise<unknown>;
    workspaceVerify?(name: string): Promise<unknown>;
    workspaceDelete?(name: string): Promise<void>;
  } | undefined;
  reports?: Pick<ReportService, "sla"> | undefined;
  attachments?: { list(projectId: string, itemKey: string): unknown; upload(projectId: string, itemKey: string, input: { name: string; mime: string; data: Buffer }): Promise<unknown>; delete(projectId: string, attachmentId: string): Promise<{ name: string; size: number }> } | undefined;
  git?: { sync(projectId: string): Promise<unknown>; commits(projectId: string, key: string): unknown; status(projectId: string): Promise<unknown> } | undefined;
}
export interface McpInput { action?: string; projectId?: string; id?: string; attachmentId?: string; key?: string; parentKey?: string | null; name?: string; mime?: string; data?: string; slug?: string; icon?: string; color?: string; title?: string; kind?: string; statusId?: string; version?: number; body?: string; content?: string; query?: string; filters?: Record<string, unknown>; priority?: number; severity?: number | null; estimatePts?: number | null; labelIds?: string[]; labelId?: string; sprintId?: string | null; releaseId?: string | null; startDate?: string | null; endDate?: string | null; targetDate?: string | null; goal?: string | null; dueDate?: string | null; from?: string; to?: string; type?: string; options?: string[]; required?: boolean; position?: number; status?: string; done?: boolean; dry_run?: boolean; keys?: string[]; changes?: Record<string, unknown>; confirmName?: string; backupBeforeDelete?: boolean; deleteVaultBackups?: boolean; includeAttachments?: boolean; [key: string]: unknown }
export class McpToolService {
  public constructor(
    private readonly services: McpServices,
    private readonly tokens: McpTokenService,
    private readonly audit: McpAuditRepo,
    private readonly warn: (message: string) => void = () => undefined,
    private readonly isToolEnabled: (tool: McpToolName) => boolean = () => true,
  ) {}
  public listTools(): Array<{ name: McpToolName; description: string }> {
    return MCP_TOOLS
      .filter(([name]) => this.isToolEnabled(name))
      .map(([name, description]) => ({ name, description }));
  }
  public async call(tool: McpToolName, input: McpInput, token: VerifiedMcpToken | null): Promise<unknown> {
    const started = Date.now(); const action = input.action ?? null; const projectId = input.projectId ?? null;
    let ok = false; let errorCode: string | null = null; let target: string | null = input.key ?? input.id ?? null;
    let attachmentAudit: { name: string | null; size: number | null } | null = null;
    try {
      if (!this.isToolEnabled(tool)) {
        throw new DomainError("MODULE_DISABLED", `工具 ${tool} 所属功能模块未启用`, { field: "tool" });
      }
      if (!token && isWrite(tool, action)) throw new DomainError("FORBIDDEN_SCOPE", "未配置令牌时仅允许只读操作", { field: "scope" });
      if (token && isWrite(tool, action) && token.scope === "read") throw new DomainError("FORBIDDEN_SCOPE", "只读令牌不能执行写操作", { field: "scope" });
      if (projectId && token && token.projects !== "*" && !token.projects.includes(projectId)) throw new DomainError("FORBIDDEN_PROJECT", "令牌无权访问此项目", { field: "projectId" });
      if (tool === "kb_project" && action === "create" && token?.projects !== "*") throw new DomainError("FORBIDDEN_PROJECT", "创建项目要求 workspace 范围令牌", { field: "projectId" });
      if (tool === "kb_context") {
        const projects = input.projectId
          ? [(await this.services.projects.get(input.projectId)).project]
          : this.services.projects.list().filter((project) => token?.projects === "*" || !token || token.projects.includes(project.id));
        ok = true; return { projects: projects.map((project) => ({ project, statuses: ["backlog", "unstarted", "started", "completed", "canceled"], currentIteration: this.services.sprints?.list(project.id).find((sprint) => sprint.status === "active") ?? null })) };
      }
      if (tool === "kb_schema") { ok = true; return { fields: ["title", "body", "kind", "statusId", "priority", "severity", "sprintId", "releaseId"], enums: { kind: ITEM_KINDS, priority: PRIORITY_VALUES, severity: [1, 2, 3, 4] } }; }
      if (tool === "kb_project") {
        if (action === "list") { ok = true; return this.services.projects.list().filter((project) => token?.projects === "*" || !token || token.projects.includes(project.id)); }
        if (action === "get") { const result = await this.services.projects.get(required(input.projectId, "projectId")); ok = true; return result; }
        if (action === "create") { const result = await this.services.projects.create({ name: required(input.name, "name"), slug: required(input.slug, "slug"), icon: input.icon ?? "iconoven:folder-open", color: input.color ?? "#39C5BB", git: { enabled: false, repoPath: null } }); ok = true; target = result.project.id; return result; }
        if (action === "update") { const result = await this.services.projects.patch(required(input.projectId, "projectId"), { ...(input.name ? { name: input.name } : {}), ...(input.icon ? { icon: input.icon } : {}), ...(input.color ? { color: input.color } : {}) }); ok = true; return result; }
        if (action === "archive") { await this.services.projects.archive(required(input.projectId, "projectId")); ok = true; return { archived: true }; }
        if (action === "delete") {
          if (token?.scope !== "admin") throw new DomainError("FORBIDDEN_SCOPE", "删除项目要求 admin 令牌", { field: "scope" });
          if (token.projects !== "*") throw new DomainError("FORBIDDEN_PROJECT", "删除项目要求 workspace 范围令牌", { field: "projectId" });
          const pid = required(input.projectId, "projectId");
          const confirmName = required(typeof input.confirmName === "string" ? input.confirmName : undefined, "confirmName");
          const result = await this.services.projects.delete(pid, {
            confirmName,
            backupBeforeDelete: input.backupBeforeDelete === true,
            deleteVaultBackups: input.deleteVaultBackups === true,
          });
          target = pid;
          ok = true;
          return result;
        }
        if (action === "rescan") { if (token?.scope !== "admin") throw new DomainError("FORBIDDEN_SCOPE", "项目重扫要求 admin 令牌", { field: "scope" }); const result = await this.services.projects.rescan(); ok = true; return result; }
      }
      if (tool === "kb_item") {
        const pid = required(projectId, "projectId"); const actor = token ? { type: "agent" as const, id: token.name, tokenId: token.tokenId } : { type: "user" as const };
        if (action === "get") { ok = true; return this.services.items.getDetail(pid, required(input.key, "key")); }
        if (action === "create") {
          const itemKind =
            input.kind && (ITEM_KINDS as readonly string[]).includes(input.kind)
              ? (input.kind as (typeof ITEM_KINDS)[number])
              : input.kind
                ? (() => { throw new DomainError("VALIDATION_FAILED", `无效的条目类型：${input.kind}`, { field: "kind" }); })()
                : "task";
          const priority = optionalPriority(input.priority);
          const severity = optionalSeverity(input.severity);
          const result = this.services.items.create(
            pid,
            {
              title: required(input.title, "title"),
              kind: itemKind,
              statusId: input.statusId,
              ...(input.body !== undefined ? { body: input.body } : {}),
              ...(priority !== undefined ? { priority } : {}),
              ...(severity !== undefined && severity !== null ? { severity } : {}),
              ...(input.sprintId !== undefined ? { sprintId: input.sprintId } : {}),
              ...(input.releaseId !== undefined ? { releaseId: input.releaseId } : {}),
              ...(input.estimatePts !== undefined ? { estimatePts: input.estimatePts } : {}),
              ...(input.parentKey !== undefined ? { parentKey: input.parentKey } : {}),
            },
            actor,
          );
          target = result.key; ok = true; return { ...result, hints: ["kb_item get"] };
        }
        if (action === "update") {
          const priority = optionalPriority(input.priority);
          const severity = optionalSeverity(input.severity);
          const result = this.services.items.patch(
            pid,
            required(input.key, "key"),
            {
              version: requiredNumber(input.version, "version"),
              ...(input.title !== undefined ? { title: input.title } : {}),
              ...(input.body !== undefined ? { body: input.body } : {}),
              ...(priority !== undefined ? { priority } : {}),
              ...(severity !== undefined ? { severity } : {}),
              ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
              ...(input.estimatePts !== undefined ? { estimatePts: input.estimatePts } : {}),
              ...(input.sprintId !== undefined ? { sprintId: input.sprintId } : {}),
              ...(input.releaseId !== undefined ? { releaseId: input.releaseId } : {}),
            },
            actor,
          );
          ok = true;
          return result;
        }
        if (action === "move") { const result = this.services.items.move(pid, required(input.key, "key"), { statusId: required(input.statusId, "statusId") }, actor); ok = true; return result; }
        if (action === "archive") { this.services.items.archive(pid, required(input.key, "key"), actor); ok = true; return { archived: true }; }
        if (action === "list") { ok = true; return this.services.items.list(pid); }
        if (action === "set_sprint" || action === "set_release") {
          const key = required(input.key, "key"); const current = this.services.items.get(pid, key);
          const result = this.services.items.patch(pid, key, { version: current.version, ...(action === "set_sprint" ? { sprintId: input.sprintId ?? null } : { releaseId: input.releaseId ?? null }) }, actor);
          ok = true; return result;
        }
        if (action === "set_parent") {
          const key = required(input.key, "key");
          const parentKey = input.parentKey === undefined ? null : input.parentKey;
          const result = this.services.items.setParent(pid, key, parentKey, actor);
          ok = true;
          return result;
        }
        if (action === "set_labels") {
          const key = required(input.key, "key"); const labels = this.services.collaboration.listLabels(pid); const desired = input.labelIds ?? [];
          const current = this.services.items.getDetail(pid, key).labels.map((label) => label.id);
          if (desired.some((labelId) => !labels.some((label) => label.id === labelId))) throw new DomainError("LABEL_NOT_FOUND", "请求包含不存在的标签", { field: "labelIds" });
          for (const label of labels) {
            const actor = token ? { type: "agent" as const, id: token.name, tokenId: token.tokenId } : { type: "user" as const };
            if (desired.includes(label.id) && !current.includes(label.id)) this.services.collaboration.attachLabel(pid, key, label.id, "attach", actor);
            if (!desired.includes(label.id) && current.includes(label.id)) this.services.collaboration.attachLabel(pid, key, label.id, "detach", actor);
          }
          ok = true; return { key, labels: labels.filter((label) => desired.includes(label.id)) };
        }
      }
      if (tool === "kb_search" && action === "search") {
        const pid = required(projectId, "projectId");
        const rawQuery: Record<string, unknown> = {
          ...(input.filters ?? {}),
          ...(input.query !== undefined ? { q: input.query } : {}),
        };
        if (rawQuery.includeArchived === true) rawQuery.includeArchived = "true";
        if (rawQuery.includeArchived === false) rawQuery.includeArchived = "false";
        const parsed = SearchQuerySchema.safeParse(rawQuery);
        if (!parsed.success) {
          throw new DomainError("VALIDATION_FAILED", "搜索过滤参数无效", {
            field: parsed.error.issues[0]?.path.join(".") || "filters",
          });
        }
        ok = true;
        return this.services.search.search(pid, parsed.data);
      }
      if (tool === "kb_comment") {
        const pid = required(projectId, "projectId"); const key = required(input.key, "key"); const actor = token ? { type: "agent" as const, id: token.name, tokenId: token.tokenId } : { type: "user" as const };
        if (action === "list") { ok = true; return this.services.collaboration.commentsFor(pid, key); }
        if (action === "create") { const result = this.services.collaboration.createComment(pid, key, required(input.body, "body"), actor); ok = true; return result; }
        if (action === "update") { const result = this.services.collaboration.patchComment(pid, key, required(input.id, "id"), required(input.body, "body"), actor); ok = true; return result; }
        if (action === "delete") { this.services.collaboration.deleteComment(pid, key, required(input.id, "id"), actor); ok = true; return { deleted: true }; }
      }
      if (tool === "kb_checklist") {
        const pid = required(projectId, "projectId"); const key = required(input.key, "key"); const actor = token ? { type: "agent" as const, id: token.name, tokenId: token.tokenId } : { type: "user" as const };
        if (action === "list") { ok = true; return this.services.collaboration.checklistFor(pid, key); }
        if (action === "add") { const result = this.services.collaboration.addChecklist(pid, key, required(input.content ?? input.title, "content"), actor); ok = true; return result; }
        if (action === "toggle") { const result = this.services.collaboration.patchChecklist(pid, key, required(input.id, "id"), { done: input.done ?? true }, actor); ok = true; return result; }
        if (action === "remove") { this.services.collaboration.removeChecklist(pid, key, required(input.id, "id"), actor); ok = true; return { removed: true }; }
      }
      if (tool === "kb_sprint") {
        if (!this.services.sprints) throw new DomainError("MODULE_DISABLED", "迭代模块未启用", { field: "tool" });
        const pid = required(projectId, "projectId");
        const actor: Actor = token ? { type: "agent", id: token.name, tokenId: token.tokenId } : { type: "user" };
        if (action === "list") { ok = true; return this.services.sprints.list(pid); }
        if (action === "get") { ok = true; return this.services.sprints.list(pid).find((sprint) => sprint.id === required(input.id, "id")); }
        if (action === "create") { const result = this.services.sprints.create(pid, { name: required(input.name, "name"), startDate: input.startDate, endDate: input.endDate, goal: input.goal }); ok = true; return result; }
        if (action === "start") { ok = true; return this.services.sprints.start(pid, required(input.id, "id"), actor); }
        if (action === "complete") { ok = true; return this.services.sprints.complete(pid, required(input.id, "id"), null, actor); }
        if (action === "burndown") { ok = true; return this.services.sprints.burndown(pid, required(input.id, "id")); }
      }
      if (tool === "kb_release") {
        if (!this.services.releases) throw new DomainError("MODULE_DISABLED", "版本模块未启用", { field: "tool" });
        const pid = required(projectId, "projectId");
        const actor: Actor = token ? { type: "agent", id: token.name, tokenId: token.tokenId } : { type: "user" };
        if (action === "list") { ok = true; return this.services.releases.list(pid); }
        if (action === "get") { ok = true; return this.services.releases.list(pid).find((release) => release.id === required(input.id, "id")); }
        if (action === "create") { const result = this.services.releases.create(pid, { name: required(input.name, "name"), targetDate: input.targetDate }); ok = true; return result; }
        if (action === "update") { ok = true; return this.services.releases.patch(pid, required(input.id, "id"), { ...(input.name ? { name: input.name } : {}), ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}), ...(input.status ? { status: input.status as "planned" | "released" } : {}) }); }
        if (action === "release") { ok = true; return this.services.releases.release(pid, required(input.id, "id"), actor); }
        if (action === "changelog") { ok = true; return this.services.releases.changelog(pid, required(input.id, "id")); }
      }
      if (tool === "kb_planning") {
        if (!this.services.m5) throw new DomainError("MODULE_DISABLED", "里程碑模块未启用", { field: "tool" });
        const pid = required(projectId, "projectId");
        const actor: Actor = token ? { type: "agent", id: token.name, tokenId: token.tokenId } : { type: "user" };
        if (action === "milestone.list") { ok = true; return this.services.m5.milestones(pid); }
        if (action === "milestone.create") { ok = true; return this.services.m5.createMilestone(pid, { name: required(input.name, "name"), ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}), ...(input.releaseId !== undefined ? { releaseId: input.releaseId } : {}) }, actor); }
        if (action === "milestone.update") { ok = true; return this.services.m5.patchMilestone(pid, required(input.id, "id"), { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}), ...(input.releaseId !== undefined ? { releaseId: input.releaseId } : {}), ...(input.status !== undefined ? { status: input.status as "planned" | "reached" } : {}) }, actor); }
        if (action === "milestone.delete") { this.services.m5.deleteMilestone(pid, required(input.id, "id"), actor); ok = true; return { deleted: true }; }
      }
      if (tool === "kb_taxonomy") {
        const pid = required(projectId, "projectId");
        if (action === "field.list" && this.services.fields) { ok = true; return this.services.fields.list(pid); }
        if (action === "field.create" && this.services.fields) { ok = true; return this.services.fields.create(pid,{key:required(input.key,"key"),name:required(input.name,"name"),type:required(input.type as string|undefined,"type") as "text"|"number"|"select"|"date",...(Array.isArray(input.options)?{options:input.options.filter((v):v is string=>typeof v==="string")}:{ } ),...(typeof input.required==="boolean"?{required:input.required}:{}),...(typeof input.position==="number"?{position:input.position}:{})}); }
        if (action === "field.update" && this.services.fields) { ok = true; return this.services.fields.patch(pid,required(input.id,"id"),{...(typeof input.name==="string"?{name:input.name}:{}),...(typeof input.type==="string"?{type:input.type as "text"|"number"|"select"|"date"}:{}),...(Array.isArray(input.options)?{options:input.options.filter((v):v is string=>typeof v==="string")}:{ }),...(typeof input.required==="boolean"?{required:input.required}:{}),...(typeof input.position==="number"?{position:input.position}:{})}); }
        if (action === "field.delete" && this.services.fields) { this.services.fields.delete(pid,required(input.id,"id")); ok=true; return {deleted:true}; }
        if (action === "label.list") { ok = true; return this.services.collaboration.listLabels(pid); }
        if (action === "label.create") { ok = true; return this.services.collaboration.createLabel(pid, required(input.name, "name"), input.color ?? "#808080"); }
        if (action === "label.update") { ok = true; return this.services.collaboration.patchLabel(pid, required(input.id, "id"), { name: input.name, color: input.color }); }
        if (action === "label.delete") { this.services.collaboration.deleteLabel(pid, required(input.id, "id")); ok = true; return { deleted: true }; }
      }
      if (tool === "kb_view") {
        const pid = required(projectId, "projectId");
        if (action === "list") { ok = true; return this.services.views.list(pid); }
        if (action === "create") { ok = true; return this.services.views.create(pid, required(input.name, "name"), ViewQuerySchema.parse(input.filters ?? {})); }
        if (action === "update") { ok = true; return this.services.views.patch(pid, required(input.id, "id"), { ...(input.name ? { name: input.name } : {}), ...(input.filters ? { query: ViewQuerySchema.parse(input.filters) } : {}) }); }
        if (action === "delete") { this.services.views.delete(pid, required(input.id, "id")); ok = true; return { deleted: true }; }
      }
      if (tool === "kb_activity" && action === "list") { ok = true; return this.services.collaboration.projectActivity(required(projectId, "projectId"), 100); }
      if (tool === "kb_link" && this.services.relations) {
        const actor = token ? { type: "agent" as const, id: token.name, tokenId: token.tokenId } : { type: "user" as const };
        if (action === "list") {
          if (projectId && input.key) {
            ok = true;
            return this.services.relations.listItemRelations(projectId, input.key);
          }
          const links = this.services.relations.listWorkspaceLinks().filter((link) => {
            if (!token || token.projects === "*") return true;
            return token.projects.includes(link.sourceProjectId) && token.projects.includes(link.targetProjectId);
          });
          ok = true;
          return { links };
        }
        if (action === "create") {
          const targetPid = typeof input.targetProjectId === "string" ? input.targetProjectId : projectId;
          if (targetPid && token && token.projects !== "*" && !token.projects.includes(targetPid)) {
            throw new DomainError("FORBIDDEN_PROJECT", "令牌无权访问目标项目", { field: "targetProjectId" });
          }
          if (input.key && typeof input.targetKey === "string") {
            const pid = required(projectId, "projectId");
            const parsed = CreateItemRelationSchema.safeParse({
              ...(typeof input.targetProjectId === "string" ? { targetProjectId: input.targetProjectId } : {}),
              targetKey: input.targetKey,
              kind: input.kind,
              ...(input.direction === "incoming" || input.direction === "outgoing" ? { direction: input.direction } : {}),
              ...(typeof input.note === "string" ? { note: input.note } : {}),
            });
            if (!parsed.success) {
              throw new DomainError("VALIDATION_FAILED", "关系参数无效", {
                field: parsed.error.issues[0]?.path.join(".") || "kind",
              });
            }
            const relation = this.services.relations.createItemRelation(pid, input.key, parsed.data, actor);
            target = relation.id;
            ok = true;
            return { relation };
          }
          const sourcePid = required(
            typeof input.sourceProjectId === "string" ? input.sourceProjectId : projectId,
            "sourceProjectId",
          );
          const wsTargetPid = required(
            typeof input.targetProjectId === "string" ? input.targetProjectId : undefined,
            "targetProjectId",
          );
          if (token && token.projects !== "*" && !token.projects.includes(sourcePid)) {
            throw new DomainError("FORBIDDEN_PROJECT", "令牌无权访问源项目", { field: "sourceProjectId" });
          }
          if (token && token.projects !== "*" && !token.projects.includes(wsTargetPid)) {
            throw new DomainError("FORBIDDEN_PROJECT", "令牌无权访问目标项目", { field: "targetProjectId" });
          }
          const parsedWs = CreateWorkspaceLinkSchema.safeParse({
            sourceType: input.sourceType ?? "project",
            sourceProjectId: sourcePid,
            ...(typeof input.sourceItemKey === "string" ? { sourceItemKey: input.sourceItemKey } : {}),
            targetType: input.targetType ?? "project",
            targetProjectId: wsTargetPid,
            ...(typeof input.targetItemKey === "string" ? { targetItemKey: input.targetItemKey } : {}),
            kind: input.kind,
            ...(typeof input.note === "string" ? { note: input.note } : {}),
          });
          if (!parsedWs.success) {
            throw new DomainError("VALIDATION_FAILED", "跨项目关系参数无效", {
              field: parsedWs.error.issues[0]?.path.join(".") || "kind",
            });
          }
          const link = this.services.relations.createWorkspaceLink(parsedWs.data, actor);
          target = link.id;
          ok = true;
          return { link };
        }
        if (action === "delete") {
          const id = required(input.id, "id");
          const scope = input.scope === "workspace" || !projectId ? "workspace" : "project";
          if (scope === "workspace") {
            if (token && token.projects !== "*") {
              const existing = this.services.relations.listWorkspaceLinks().find((link) => link.id === id);
              if (
                existing &&
                (!token.projects.includes(existing.sourceProjectId) ||
                  !token.projects.includes(existing.targetProjectId))
              ) {
                throw new DomainError("FORBIDDEN_PROJECT", "令牌无权删除涉及未授权项目的跨项目关系", {
                  field: "id",
                });
              }
            }
            this.services.relations.deleteWorkspaceLink(id);
          } else {
            this.services.relations.deleteProjectRelation(required(projectId, "projectId"), id, actor);
          }
          target = id;
          ok = true;
          return { deleted: true };
        }
      }
      if (tool === "kb_attachment" && this.services.attachments) {
        const pid = required(projectId, "projectId");
        if (action === "list") { ok = true; return this.services.attachments.list(pid, required(input.key, "key")); }
        if (action === "upload") {
          const encoded = required(typeof input.data === "string" ? input.data : undefined, "data");
          if (encoded.length > Math.ceil(10 * 1024 * 1024 / 3) * 4) throw new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", { field: "data" });
          if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new DomainError("VALIDATION_FAILED", "附件参数无效", { field: "data" });
          const data = Buffer.from(encoded, "base64");
          if (data.toString("base64") !== encoded) throw new DomainError("VALIDATION_FAILED", "附件参数无效", { field: "data" });
          if (data.length > 10 * 1024 * 1024) throw new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", { field: "data" });
          const name = required(input.name, "name");
          target = name;
          attachmentAudit = { name, size: data.length };
          const uploaded = await this.services.attachments.upload(pid, required(input.key, "key"), { name, mime: required(input.mime, "mime"), data });
          ok = true;
          return uploaded;
        }
        if (action === "delete") { const deleted = await this.services.attachments.delete(pid, required(input.attachmentId ?? input.id, "attachmentId")); target = deleted.name; attachmentAudit = deleted; ok = true; return { deleted: true }; }
      }
      if (tool === "kb_backup" && this.services.backups) {
        if (action?.startsWith("workspace.")) {
          if (token && token.projects !== "*") {
            throw new DomainError("FORBIDDEN_PROJECT", "工作区全量备份要求 workspace 范围令牌", { field: "projectId" });
          }
          if (action === "workspace.list" && this.services.backups.workspaceList) {
            const result = await this.services.backups.workspaceList();
            ok = true;
            return result;
          }
          if (action === "workspace.export" && this.services.backups.workspaceExport) {
            const includeAttachments = input.includeAttachments !== false;
            const result = await this.services.backups.workspaceExport(includeAttachments);
            ok = true;
            return result;
          }
          if (action === "workspace.verify" && this.services.backups.workspaceVerify) {
            const name = required(typeof input.backupName === "string" ? input.backupName : input.name, "name");
            const result = await this.services.backups.workspaceVerify(name);
            target = name;
            ok = true;
            return result;
          }
          if (action === "workspace.delete" && this.services.backups.workspaceDelete) {
            if (token?.scope !== "admin") throw new DomainError("FORBIDDEN_SCOPE", "删除工作区全量备份要求 admin 令牌", { field: "scope" });
            const name = required(typeof input.backupName === "string" ? input.backupName : input.name, "name");
            await this.services.backups.workspaceDelete(name);
            target = name;
            ok = true;
            return { deleted: true, name };
          }
        }
        const pid = required(projectId, "projectId");
        if (action === "list") { const result = await this.services.backups.list(pid); ok = true; return result; }
        if (action === "export") { const result = await this.services.backups.export(pid); ok = true; return result; }
        if (action === "verify") { const result = await this.services.backups.verify(pid, required(input.name, "name")); ok = true; return result; }
        if (action === "restore") {
          if (token?.scope !== "admin") throw new DomainError("FORBIDDEN_SCOPE", "恢复备份要求 admin 令牌", { field: "scope" });
          const backupName = typeof input.backupName === "string" ? input.backupName : input.name;
          const name = required(backupName, "backupName");
          const preview = await this.services.backups.preview(pid, name) as { token: string; backup: Record<string, number> };
          if (input.dry_run !== false) {
            ok = true;
            return { dry_run: true, projectId: pid, backupName: name, counts: preview.backup };
          }
          await this.services.backups.restore(pid, name, preview.token);
          const project = await this.services.projects.get(pid);
          ok = true;
          return { dry_run: false, projectId: pid, slug: project.manifest.slug, counts: preview.backup };
        }
      }
      if (tool === "kb_git" && this.services.git) {
        const pid = required(projectId, "projectId");
        if (action === "sync") { const result = await this.services.git.sync(pid); ok = true; return result; }
        if (action === "commits") { ok = true; return this.services.git.commits(pid, required(input.key, "key")); }
        if (action === "status") { const result = await this.services.git.status(pid); ok = true; return result; }
      }
      if (tool === "kb_metrics") {
        const pid = required(projectId, "projectId");
        if (action === "velocity" && this.services.m5) { ok = true; return this.services.m5.velocity(pid); }
        if (action === "distribution" && this.services.m5) { ok = true; return this.services.m5.distribution(pid); }
        if (action === "throughput" && this.services.m5) { ok = true; return this.services.m5.throughput(pid, required(input.startDate ?? undefined, "startDate"), required(input.endDate ?? undefined, "endDate")); }
        if (action === "burndown" && this.services.sprints) { ok = true; return this.services.sprints.burndown(pid, required(input.id, "id")); }
        if (action === "sla" && this.services.reports) { ok = true; return this.services.reports.sla({ projectId: pid, ...(typeof input.from === "string" ? { from: input.from } : {}), ...(typeof input.to === "string" ? { to: input.to } : {}) }); }
      }
      if (tool === "kb_bulk" && action === "bulk_update") {
        const pid = required(projectId, "projectId"); const keys = input.keys ?? []; const changes = input.changes ?? {};
        const current = keys.map((key) => this.services.items.get(pid, key));
        if (input.dry_run !== false) { ok = true; return { dry_run: true, planned: current.map((item) => ({ key: item.key, fields: Object.keys(changes) })) }; }
        const updated = current.map((item) => this.services.items.patch(pid, item.key, { ...changes, version: item.version }, token ? { type: "agent", id: token.name, tokenId: token.tokenId } : { type: "user" }));
        ok = true; return { dry_run: false, updated };
      }
      const availableActions = [...MCP_AVAILABLE_ACTIONS[tool]];
      throw new DomainError("NOT_IMPLEMENTED", "该能力尚未实现", { availableActions, suggestion: availableActions.length ? `可用动作：${availableActions.join(", ")}` : "请稍后再试" });
    } catch (error: unknown) { ok = false; errorCode = error instanceof DomainError ? error.code : "INTERNAL_ERROR"; throw error; }
    finally {
      const safeParams = tool === "kb_attachment" && (action === "upload" || action === "delete")
        ? { action, ...(attachmentAudit ?? { name: input.name ?? null, size: null }) }
          : redactAuditValue(input);
      try { this.audit.append({ tokenId: token?.tokenId ?? null, tool, action, projectId, target: redactAuditString(target), ok, errorCode, durationMs: Date.now() - started, params: JSON.stringify(safeParams) ?? "{}", createdAt: new Date().toISOString() }); }
      catch { this.warn("MCP audit write failed"); }
    }
  }
}
function required(value: string | null | undefined, field: string): string { if (!value) throw new DomainError("VALIDATION_FAILED", `${field} 必填`, { field }); return value; }
function requiredNumber(value: number | undefined, field: string): number { if (value === undefined) throw new DomainError("VALIDATION_FAILED", `${field} 必填`, { field }); return value; }
function optionalPriority(value: number | undefined): Priority | undefined {
  if (value === undefined) return undefined;
  if (!(PRIORITY_VALUES as readonly number[]).includes(value)) {
    throw new DomainError("VALIDATION_FAILED", "优先级必须为 0-4 的整数", { field: "priority" });
  }
  return value as Priority;
}
function optionalSeverity(value: number | null | undefined): number | null | undefined {
  if (value === undefined || value === null) return value;
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw new DomainError("VALIDATION_FAILED", "严重度必须为 1-4 的整数", { field: "severity" });
  }
  return value;
}
function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (typeof value === "string") return redactAuditString(value);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/body|token|path|secret|authorization|changes|filters|data/i.test(key)).map(([key, nested]) => [key, redactAuditValue(nested)]));
}
function redactAuditString(value: string | null): string | null { return value?.replace(/kb_[a-f0-9]{12}_[a-f0-9]{32}/gi, "[redacted]") ?? null; }
function isWrite(tool: McpToolName, action: string | null): boolean { return ["create", "update", "move", "archive", "delete", "upload", "export", "restore", "sync", "start", "complete", "release", "add", "toggle", "remove", "rescan", "set_labels", "set_sprint", "set_release", "set_parent", "bulk_update", "milestone.create", "milestone.update", "milestone.delete", "label.create", "label.update", "label.delete", "field.create", "field.update", "field.delete", "workspace.export", "workspace.delete"].includes(action ?? "") || tool === "kb_bulk"; }
