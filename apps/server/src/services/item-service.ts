import type { ItemKind, Priority, ProjectDocSummaryDto } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import { ActivityRepo } from "../repos/activity-repo.js";
import { EventBus } from "../infra/event-bus.js";
import type {
  ItemFilters,
  ItemRecord,
  ItemRepo,
  MoveItemInput,
  PatchItemInput,
} from "../repos/item-repo.js";
import type { SlaRepo } from "../repos/sla-repo.js";
import { calculateDueDates, projectSla } from "./sla-service.js";
import { activityActor, type Actor } from "../types/actor.js";
import {
  AgentChangeRepo,
  snapshotFromRecord,
  snapshotFromRow,
} from "../repos/agent-change-repo.js";
import type { FieldRepo } from "../repos/field-repo.js";
import type { AutomationRepo } from "../repos/automation-repo.js";

export interface CreateItemCommand {
  title: string;
  kind: ItemKind;
  statusId?: string | undefined;
  priority?: Priority | undefined;
  body?: string | undefined;
  startDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  severity?: number | undefined;
  sprintId?: string | null | undefined;
  releaseId?: string | null | undefined;
  moduleId?: string | null | undefined;
  estimatePts?: number | null | undefined;
  parentKey?: string | null | undefined;
}

/**
 * 条目服务：只做编排与时间注入。
 * 状态存在性、排序位置、版本锁等与库强相关的规则在仓储的事务内完成。
 */
export class ItemService {
  private readonly agentChanges: AgentChangeRepo;
  private onItemCompleted?: (projectId: string, itemId: string) => void;
  private listRelatedDocs?: (projectId: string, itemId: string) => ProjectDocSummaryDto[];

  public constructor(
    private readonly items: ItemRepo,
    private readonly clock: Clock,
    private readonly activities: ActivityRepo,
    private readonly bus: EventBus = new EventBus(),
    private sla?: SlaRepo,
    private fields?: FieldRepo,
    private automation?: AutomationRepo,
  ) {
    this.agentChanges = new AgentChangeRepo(activities);
  }

  /** 供可插拔业务模块（SLA / 自定义字段 / 自动化 / 周期任务 / 项目文档）在启用时反向挂载扩展能力。 */
  public attachExtensions(extensions: {
    sla?: SlaRepo;
    fields?: FieldRepo;
    automation?: AutomationRepo;
    onItemCompleted?: (projectId: string, itemId: string) => void;
    relatedDocs?: (projectId: string, itemId: string) => ProjectDocSummaryDto[];
  }): void {
    if (extensions.sla) this.sla = extensions.sla;
    if (extensions.fields) this.fields = extensions.fields;
    if (extensions.automation) this.automation = extensions.automation;
    if (extensions.onItemCompleted) this.onItemCompleted = extensions.onItemCompleted;
    if (extensions.relatedDocs) this.listRelatedDocs = extensions.relatedDocs;
  }

  public list(projectId: string, filters: ItemFilters = {}): ItemRecord[] {
    return this.items.list(projectId, filters);
  }

  public get(projectId: string, key: string): ItemRecord {
    return this.items.get(projectId, key);
  }

  public getDetail(projectId: string, key: string) {
    const item = this.items.getDetail(projectId, key);
    const sla = projectSla(
      {
        severity: item.kind === "bug" ? item.severity : null,
        createdAt: item.createdAt,
        closedAt: item.closedAt,
        firstResponseAt: item.firstResponseAt,
        responseDue: item.slaResponseDue,
        resolveDue: item.slaResolveDue,
      },
      this.clock,
    );
    const relatedDocs = this.listRelatedDocs ? this.listRelatedDocs(projectId, item.id) : [];
    return {
      ...item,
      fields: this.fields?.itemFields(projectId, item.id) ?? [],
      sla,
      relatedDocs,
    };
  }

  public create(projectId: string, input: CreateItemCommand, actor: Actor = { type: "user" }): ItemRecord {
    const severity = input.kind === "bug" ? input.severity ?? null : null;
    const record = this.items.create(
      projectId,
      {
        title: input.title.trim(),
        kind: input.kind,
        statusId: input.statusId ?? "backlog",
        priority: input.priority ?? 0,
        body: input.body ?? "",
        startDate: input.startDate ?? null,
        dueDate: input.dueDate ?? null,
        severity: severity ?? undefined,
        sprintId: input.sprintId,
        releaseId: input.releaseId,
        moduleId: input.moduleId,
        estimatePts: input.estimatePts,
        parentKey: input.parentKey,
      },
      this.clock.now().toISOString(),
      (database, record) => {
        if (severity !== null && this.sla) {
          const policy = this.sla.policies(database).find((entry) => entry.severity === severity);
          if (policy) {
            const due = calculateDueDates(record.createdAt, policy);
            record.slaResponseDue = due.responseDue;
            record.slaResolveDue = due.resolveDue;
          }
        }
        this.activities.append(database, {
          projectId,
          itemId: record.id,
          ...activityActor(actor),
          verb: "item.created",
          data: { key: record.key },
          createdAt: record.createdAt,
        });
        if (actor.type === "agent") {
          this.agentChanges.record(database, {
            itemId: record.id,
            itemKey: record.key,
            actorId: actor.id ?? "agent",
            verb: "item.created",
            before: null,
            after: snapshotFromRecord(record),
            createdAt: record.createdAt,
          });
        }
        this.automation?.run(database,projectId,record,"item.created",[],record.createdAt);
      },
    );
    this.bus.publish({
      projectId,
      kind: "item.created",
      entityId: record.id,
      data: {
        id: record.id,
        key: record.key,
        title: record.title,
        actorType: actor.type,
        actorId: actor.id ?? null,
      },
    });
    return record;
  }

  public patch(
    projectId: string,
    key: string,
    input: PatchItemInput & { version: number; fields?: Record<string, unknown> | undefined },
    actor: Actor = { type: "user" },
  ): ItemRecord {
    const { version, fields, ...changes } = input;
    const existing =
      changes.severity !== undefined ? this.items.get(projectId, key) : undefined;
    const normalized =
      existing && existing.kind !== "bug" && changes.severity !== undefined
        ? { ...changes, severity: null, slaResponseDue: null, slaResolveDue: null }
        : changes;
    const record = this.items.patch(
      projectId,
      key,
      version,
      {
        ...normalized,
        ...(normalized.severity !== undefined
          ? this.computeDue(projectId, key, normalized.severity)
          : {}),
      },
      this.clock.now().toISOString(),
      (database, record, previous) => {
        const changedFields = fields && this.fields ? this.fields.saveValues(database,record.id,fields,record.updatedAt) : [];
        this.activities.append(database, {
          projectId,
          itemId: record.id,
          ...activityActor(actor),
          verb: "item.updated",
          data: changes,
          createdAt: record.updatedAt,
        });
        if (actor.type === "agent") {
          this.agentChanges.record(database, {
            itemId: record.id,
            itemKey: record.key,
            actorId: actor.id ?? "agent",
            verb: "item.updated",
            before: snapshotFromRow(previous),
            after: snapshotFromRecord(record),
            createdAt: record.updatedAt,
          });
        }
        if(changedFields.length) this.automation?.run(database,projectId,record,"item.field_changed",changedFields,record.updatedAt);
      },
    );
    this.bus.publish({
      projectId,
      kind: "item.updated",
      entityId: record.id,
      data: {
        id: record.id,
        key: record.key,
        title: record.title,
        changed: Object.keys(changes),
        version: record.version,
        actorType: actor.type,
        actorId: actor.id ?? null,
      },
    });
    return record;
  }

  private computeDue(
    projectId: string,
    key: string,
    severity: number | null,
  ): { slaResponseDue: string | null; slaResolveDue: string | null } {
    if (severity === null || !this.sla) return { slaResponseDue: null, slaResolveDue: null };
    const item = this.items.get(projectId, key);
    if (item.kind !== "bug") return { slaResponseDue: null, slaResolveDue: null };
    const policy = this.sla.listPolicies(projectId).find((entry) => entry.severity === severity);
    if (!policy) return { slaResponseDue: null, slaResolveDue: null };
    const due = calculateDueDates(item.createdAt, policy);
    return { slaResponseDue: due.responseDue, slaResolveDue: due.resolveDue };
  }

  public move(
    projectId: string,
    key: string,
    input: MoveItemInput,
    actor: Actor = { type: "user" },
  ): ItemRecord {
    let transitionedToCompleted = false;
    const record = this.items.move(
      projectId,
      key,
      input,
      this.clock.now().toISOString(),
      (database, record, previous) => {
        this.activities.append(database, {
          projectId,
          itemId: record.id,
          ...activityActor(actor),
          verb: "item.moved",
          data: { from: previous.status_id, to: record.statusId },
          createdAt: record.updatedAt,
        });
        if (actor.type === "agent") {
          this.agentChanges.record(database, {
            itemId: record.id,
            itemKey: record.key,
            actorId: actor.id ?? "agent",
            verb: "item.moved",
            before: snapshotFromRow(previous),
            after: snapshotFromRecord(record),
            createdAt: record.updatedAt,
          });
        }
        if (previous.status_id !== record.statusId) {
          const prevCat = (
            database.prepare("SELECT category FROM statuses WHERE id=?").get(previous.status_id) as
              | { category: string }
              | undefined
          )?.category;
          const nextCat = (
            database.prepare("SELECT category FROM statuses WHERE id=?").get(record.statusId) as
              | { category: string }
              | undefined
          )?.category;
          if (prevCat !== "completed" && nextCat === "completed") {
            transitionedToCompleted = true;
          }
          this.automation?.run(
            database,
            projectId,
            record,
            "item.status_changed",
            [],
            record.updatedAt,
          );
        }
      },
    );
    this.bus.publish({
      projectId,
      kind: "item.moved",
      entityId: record.id,
      data: {
        id: record.id,
        key: record.key,
        title: record.title,
        statusId: record.statusId,
        version: record.version,
        completed: transitionedToCompleted,
        actorType: actor.type,
        actorId: actor.id ?? null,
      },
    });
    if (transitionedToCompleted) {
      this.onItemCompleted?.(projectId, record.id);
    }
    return record;
  }

  public getReferences(projectId: string, key: string) {
    return this.items.getReferences(projectId, key);
  }

  public setParent(
    projectId: string,
    key: string,
    parentKey: string | null,
    actor: Actor = { type: "user" },
  ): ItemRecord {
    const record = this.items.setParent(
      projectId,
      key,
      parentKey,
      this.clock.now().toISOString(),
      (database, record, previous) => {
        this.activities.append(database, {
          projectId,
          itemId: record.id,
          ...activityActor(actor),
          verb: "item.parent_changed",
          data: { fromParentId: previous.parent_id, toParentId: record.parentId, parentKey },
          createdAt: record.updatedAt,
        });
        if (actor.type === "agent") {
          this.agentChanges.record(database, {
            itemId: record.id,
            itemKey: record.key,
            actorId: actor.id ?? "agent",
            verb: "item.parent_changed",
            before: snapshotFromRow(previous),
            after: snapshotFromRecord(record),
            createdAt: record.updatedAt,
          });
        }
      },
    );
    this.bus.publish({
      projectId,
      kind: "item.updated",
      entityId: record.id,
      data: {
        id: record.id,
        key: record.key,
        changed: ["parentId"],
        version: record.version,
      },
    });
    return record;
  }

  public archive(projectId: string, key: string, actor: Actor = { type: "user" }): void {
    let archivedId = key;
    const now = this.clock.now().toISOString();
    this.items.archive(
      projectId,
      key,
      now,
      (database, itemId, previous) => {
        archivedId = itemId;
        this.activities.append(database, {
          projectId,
          itemId,
          ...activityActor(actor),
          verb: "item.archived",
          data: { key },
          createdAt: now,
        });
        if (actor.type === "agent") {
          const before = snapshotFromRow(previous);
          this.agentChanges.record(database, {
            itemId,
            itemKey: previous.key,
            actorId: actor.id ?? "agent",
            verb: "item.archived",
            before,
            after: { ...before, archivedAt: now },
            createdAt: now,
          });
        }
      },
    );
    this.bus.publish({
      projectId,
      kind: "item.archived",
      entityId: archivedId,
      data: { key },
    });
  }
}
