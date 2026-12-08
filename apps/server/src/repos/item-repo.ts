import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type GithubItemLinkDto,
  type ItemKind,
  type ItemReferencesDto,
  type ItemSummaryDto,
  type Priority,
  type StatusCategory,
  type SubtaskProgressDto,
} from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import type { ProjectDbRepo } from "./project-db.js";
import { queryItemReferences, syncBodyReferences } from "./reference-repo.js";

export interface ItemRecord {
  id: string;
  seq: number;
  key: string;
  kind: ItemKind;
  title: string;
  body: string;
  statusId: string;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  rank: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  archivedAt: string | null;
  severity: number | null;
  estimatePts: number | null;
  slaResponseDue: string | null;
  slaResolveDue: string | null;
  firstResponseAt: string | null;
  sprintId: string | null;
  releaseId: string | null;
  moduleId: string | null;
  parentId: string | null;
}

export interface ItemFilters {
  statusId?: string | undefined;
  kind?: ItemKind | undefined;
  includeArchived?: boolean | undefined;
  limit?: number | undefined;
  labelId?: string | undefined;
  sprintId?: string | undefined;
  releaseId?: string | undefined;
  moduleId?: string | undefined;
}

export interface CreateItemInput {
  title: string;
  body: string;
  kind: ItemKind;
  statusId: string;
  priority: Priority;
  startDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  severity?: number | undefined;
  slaResponseDue?: string | null | undefined;
  slaResolveDue?: string | null | undefined;
  sprintId?: string | null | undefined;
  releaseId?: string | null | undefined;
  moduleId?: string | null | undefined;
  estimatePts?: number | null | undefined;
  parentKey?: string | null | undefined;
}

export interface PatchItemInput {
  title?: string | undefined;
  body?: string | undefined;
  priority?: Priority | undefined;
  startDate?: string | null | undefined;
  dueDate?: string | null | undefined;
  severity?: number | null | undefined;
  slaResponseDue?: string | null | undefined;
  slaResolveDue?: string | null | undefined;
  sprintId?: string | null | undefined;
  releaseId?: string | null | undefined;
  moduleId?: string | null | undefined;
  estimatePts?: number | null | undefined;
  parentKey?: string | null | undefined;
}

export interface MoveItemInput {
  statusId: string;
  beforeKey?: string | undefined;
  afterKey?: string | undefined;
}

/**
 * 条目仓储。
 *
 * 所有写操作都在**单个事务**内完成 rank 计算与写入，避免并发下
 * 生成相同 rank 触发 UNIQUE(status_id, rank) 约束。
 */
export class ItemRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public create(
    projectId: string,
    input: CreateItemInput,
    now: string,
    onWrite?: (database: Database.Database, record: ItemRecord) => void,
  ): ItemRecord {
    return this.projects.transaction(projectId, (database, keyPrefix) => {
      const status = this.requireStatus(database, input.statusId);
      const seq = this.nextSequence(database);
      const last = database
        .prepare(
          "SELECT rank FROM items WHERE status_id=? AND archived_at IS NULL ORDER BY rank DESC LIMIT 1",
        )
        .get(input.statusId) as { rank: string } | undefined;
      const parentId =
        input.parentKey !== undefined
          ? this.resolveParentId(database, null, input.parentKey)
          : null;
      const record: ItemRecord = {
        id: randomUUID(),
        seq,
        key: `${keyPrefix}-${seq}`,
        kind: input.kind,
        title: input.title,
        body: input.body,
        statusId: input.statusId,
        priority: input.priority,
        startDate: input.startDate ?? null,
        dueDate: input.dueDate ?? null,
        rank: rankBetween(last?.rank ?? null, null),
        version: 1,
        createdAt: now,
        updatedAt: now,
        closedAt: status === "completed" ? now : null,
        archivedAt: null,
        severity: input.severity ?? null,
        slaResponseDue: input.slaResponseDue ?? null,
        slaResolveDue: input.slaResolveDue ?? null,
        firstResponseAt: status === "started" ? now : null,
        sprintId: input.sprintId ?? null,
        releaseId: input.releaseId ?? null,
        moduleId: input.moduleId ?? null,
        estimatePts: input.estimatePts ?? null,
        parentId,
      };
      if (record.startDate && record.dueDate && record.startDate > record.dueDate) {
        throw new DomainError("VALIDATION_FAILED", "开始日期不能晚于截止日期", {
          field: "startDate",
        });
      }
      this.requireAssociation(database, "sprints", input.sprintId);
      this.requireAssociation(database, "releases", input.releaseId);
      this.requireAssociation(database, "modules", input.moduleId);
      database
        .prepare(
          `INSERT INTO items(id,seq,key,kind,title,body,status_id,priority,start_date,due_date,rank,version,created_at,updated_at,closed_at,severity,sla_response_due,sla_resolve_due,first_response_at,sprint_id,release_id,module_id,estimate_pts,parent_id)
           VALUES(@id,@seq,@key,@kind,@title,@body,@statusId,@priority,@startDate,@dueDate,@rank,@version,@createdAt,@updatedAt,@closedAt,@severity,@slaResponseDue,@slaResolveDue,@firstResponseAt,@sprintId,@releaseId,@moduleId,@estimatePts,@parentId)`,
        )
        .run(record);
      syncBodyReferences(database, record.id, record.body, now);
      onWrite?.(database, record);
      database.prepare("UPDATE items SET sla_response_due=?,sla_resolve_due=? WHERE id=?").run(record.slaResponseDue, record.slaResolveDue, record.id);
      return record;
    });
  }

  public list(projectId: string, filters: ItemFilters = {}): ItemRecord[] {
    return this.projects.withConnection(projectId, (database) => {
      const clauses = [filters.includeArchived ? "1=1" : "archived_at IS NULL"];
      const values: Array<string | number> = [];
      if (filters.statusId !== undefined) {
        clauses.push("status_id=?");
        values.push(filters.statusId);
      }
      if (filters.kind !== undefined) {
        clauses.push("kind=?");
        values.push(filters.kind);
      }
      if (filters.labelId !== undefined) {
        clauses.push(
          "EXISTS (SELECT 1 FROM item_labels il WHERE il.item_id=items.id AND il.label_id=?)",
        );
        values.push(filters.labelId);
      }
      if (filters.sprintId !== undefined) {
        clauses.push("sprint_id=?");
        values.push(filters.sprintId);
      }
      if (filters.releaseId !== undefined) {
        clauses.push("release_id=?");
        values.push(filters.releaseId);
      }
      if (filters.moduleId === "__unassigned__") {
        clauses.push("module_id IS NULL");
      } else if (filters.moduleId !== undefined) {
        clauses.push(
          "module_id IN (WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT m.id FROM modules m JOIN sub s ON m.parent_id=s.id WHERE m.archived_at IS NULL) SELECT id FROM sub)",
        );
        values.push(filters.moduleId);
      }
      values.push(filters.limit ?? 100);
      const rows = database
        .prepare(
          `SELECT * FROM items WHERE ${clauses.join(" AND ")} ORDER BY status_id,rank LIMIT ?`,
        )
        .all(...values) as ItemRow[];
      return rows.map(mapItem);
    });
  }

  public get(
    projectId: string,
    key: string,
    includeArchived = false,
  ): ItemRecord {
    return this.projects.withConnection(projectId, (database) => {
      const row = database
        .prepare(
          `SELECT * FROM items WHERE key=?${includeArchived ? "" : " AND archived_at IS NULL"}`,
        )
        .get(key) as ItemRow | undefined;
      if (!row) {
        throw itemNotFound();
      }
      return mapItem(row);
    });
  }

  public getDetail(
    projectId: string,
    key: string,
  ): ItemRecord & {
    labels: Array<{ id: string; name: string; color: string }>;
    checklistProgress: { total: number; done: number };
    commentCount: number;
    sprint: { id: string; name: string } | null;
    release: { id: string; name: string } | null;
    module: { id: string; name: string } | null;
    parent: ItemSummaryDto | null;
    children: ItemSummaryDto[];
    subtaskProgress: SubtaskProgressDto;
    references: ItemReferencesDto;
    modifiedByAgent: boolean;
    lastAgentActor: string | null;
    recurringRuleId: string | null;
    githubLinks: GithubItemLinkDto[];
  } {
    return this.projects.withConnection(projectId, (database) => {
      const row = database
        .prepare("SELECT * FROM items WHERE key=? AND archived_at IS NULL")
        .get(key) as ItemRow | undefined;
      if (!row) throw itemNotFound();
      const labels = database
        .prepare(
          "SELECT l.id,l.name,l.color FROM labels l JOIN item_labels il ON il.label_id=l.id WHERE il.item_id=? ORDER BY l.name",
        )
        .all(row.id) as Array<{ id: string; name: string; color: string }>;
      const progress = database
        .prepare(
          "SELECT COUNT(*) AS total,COALESCE(SUM(done),0) AS done FROM checklist_items WHERE item_id=?",
        )
        .get(row.id) as { total: number; done: number };
      const comments = database
        .prepare(
          "SELECT COUNT(*) AS count FROM comments WHERE item_id=? AND deleted_at IS NULL",
        )
        .get(row.id) as { count: number };
      const sprint = row.sprint_id === null ? undefined : database
        .prepare("SELECT id,name FROM sprints WHERE id=?")
        .get(row.sprint_id) as { id: string; name: string } | undefined;
      const release = row.release_id === null ? undefined : database
        .prepare("SELECT id,name FROM releases WHERE id=?")
        .get(row.release_id) as { id: string; name: string } | undefined;
      const mod = row.module_id === null || row.module_id === undefined ? undefined : database
        .prepare("SELECT id,name FROM modules WHERE id=? AND archived_at IS NULL")
        .get(row.module_id) as { id: string; name: string } | undefined;
      const parentRow = row.parent_id === null ? undefined : (database
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind, i.status_id AS statusId, s.name AS statusName, s.category AS statusCategory, i.priority
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.id=? AND i.archived_at IS NULL`,
        )
        .get(row.parent_id) as ItemSummaryDto | undefined);
      const children = database
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind, i.status_id AS statusId, s.name AS statusName, s.category AS statusCategory, i.priority
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.parent_id=? AND i.archived_at IS NULL
           ORDER BY i.seq ASC`,
        )
        .all(row.id) as ItemSummaryDto[];
      const subtaskProgress: SubtaskProgressDto = {
        total: children.length,
        done: children.filter((child) => child.statusCategory === "completed").length,
      };
      const references = queryItemReferences(database, row.id);
      const agentRow = database
        .prepare(
          `SELECT actor_id FROM agent_change_snapshots
           WHERE item_id=? AND rolled_back_at IS NULL
           ORDER BY created_at DESC, rowid DESC LIMIT 1`,
        )
        .get(row.id) as { actor_id: string } | undefined;
      const recurringRow = database
        .prepare(
          "SELECT id FROM recurring_rules WHERE enabled=1 AND source_item_id=? ORDER BY created_at DESC LIMIT 1",
        )
        .get(row.id) as { id: string } | undefined;
      const githubLinkRows = database
        .prepare(
          `SELECT id, item_id, github_number, github_kind, github_state, github_url, github_title, github_updated_at, last_synced_at
           FROM github_item_links WHERE item_id=? ORDER BY github_number ASC`,
        )
        .all(row.id) as Array<{
        id: string;
        item_id: string;
        github_number: number;
        github_kind: "issue" | "pr";
        github_state: "open" | "closed" | "merged";
        github_url: string;
        github_title: string;
        github_updated_at: string | null;
        last_synced_at: string;
      }>;
      const githubLinks: GithubItemLinkDto[] = githubLinkRows.map((entry) => ({
        id: entry.id,
        itemId: entry.item_id,
        githubNumber: entry.github_number,
        githubKind: entry.github_kind,
        githubState: entry.github_state,
        githubUrl: entry.github_url,
        githubTitle: entry.github_title,
        githubUpdatedAt: entry.github_updated_at,
        lastSyncedAt: entry.last_synced_at,
      }));
      return {
        ...mapItem(row),
        labels,
        checklistProgress: progress,
        commentCount: comments.count,
        sprint: sprint ?? null,
        release: release ?? null,
        module: mod ?? null,
        parent: parentRow ?? null,
        children,
        subtaskProgress,
        references,
        modifiedByAgent: Boolean(agentRow),
        lastAgentActor: agentRow?.actor_id ?? null,
        recurringRuleId: recurringRow?.id ?? null,
        githubLinks,
      };
    });
  }

  public getReferences(projectId: string, key: string): ItemReferencesDto {
    return this.projects.withConnection(projectId, (database) => {
      const row = this.requireActiveItem(database, key);
      return queryItemReferences(database, row.id);
    });
  }

  public patch(
    projectId: string,
    key: string,
    version: number,
    changes: PatchItemInput,
    now: string,
    onWrite?: (
      database: Database.Database,
      record: ItemRecord,
      previous: ItemRow,
    ) => void,
  ): ItemRecord {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireActiveItem(database, key);
      this.requireAssociation(database, "sprints", changes.sprintId);
      this.requireAssociation(database, "releases", changes.releaseId);
      this.requireAssociation(database, "modules", changes.moduleId);
      if (current.version !== version) {
        throw versionConflict();
      }
      const resolvedParentId =
        changes.parentKey !== undefined
          ? this.resolveParentId(database, current.id, changes.parentKey)
          : undefined;
      const effectiveStartDate =
        changes.startDate !== undefined ? changes.startDate : (current.start_date ?? null);
      const effectiveDueDate =
        changes.dueDate !== undefined ? changes.dueDate : current.due_date;
      if (effectiveStartDate && effectiveDueDate && effectiveStartDate > effectiveDueDate) {
        throw new DomainError("VALIDATION_FAILED", "开始日期不能晚于截止日期", {
          field: "startDate",
        });
      }
      const result = database
        .prepare(
          `UPDATE items SET
             title=COALESCE(@title,title),
             body=COALESCE(@body,body),
             priority=COALESCE(@priority,priority),
             start_date=CASE WHEN @hasStartDate=1 THEN @startDate ELSE start_date END,
             due_date=CASE WHEN @hasDueDate=1 THEN @dueDate ELSE due_date END,
             severity=CASE WHEN @hasSeverity=1 THEN @severity ELSE severity END,
             sla_response_due=CASE WHEN @hasSeverity=1 THEN @slaResponseDue ELSE sla_response_due END,
             sla_resolve_due=CASE WHEN @hasSeverity=1 THEN @slaResolveDue ELSE sla_resolve_due END,
             sprint_id=CASE WHEN @hasSprint=1 THEN @sprintId ELSE sprint_id END,
             release_id=CASE WHEN @hasRelease=1 THEN @releaseId ELSE release_id END,
             module_id=CASE WHEN @hasModule=1 THEN @moduleId ELSE module_id END,
             estimate_pts=CASE WHEN @hasEstimate=1 THEN @estimatePts ELSE estimate_pts END,
             parent_id=CASE WHEN @hasParent=1 THEN @parentId ELSE parent_id END,
             version=version+1,
             updated_at=@now
           WHERE key=@key AND version=@version`,
        )
        .run({
          title: changes.title ?? null,
          body: changes.body ?? null,
          priority: changes.priority ?? null,
          hasStartDate: changes.startDate === undefined ? 0 : 1,
          startDate: changes.startDate ?? null,
          hasDueDate: changes.dueDate === undefined ? 0 : 1,
          dueDate: changes.dueDate ?? null,
          hasSeverity: changes.severity === undefined ? 0 : 1,
          severity: changes.severity ?? null,
          slaResponseDue: changes.slaResponseDue ?? null,
          slaResolveDue: changes.slaResolveDue ?? null,
          hasSprint: changes.sprintId === undefined ? 0 : 1,
          sprintId: changes.sprintId ?? null,
          hasRelease: changes.releaseId === undefined ? 0 : 1,
          releaseId: changes.releaseId ?? null,
          hasModule: changes.moduleId === undefined ? 0 : 1,
          moduleId: changes.moduleId ?? null,
          hasEstimate: changes.estimatePts === undefined ? 0 : 1,
          estimatePts: changes.estimatePts ?? null,
          hasParent: changes.parentKey === undefined ? 0 : 1,
          parentId: resolvedParentId ?? null,
          now,
          key,
          version,
        });
      if (result.changes !== 1) {
        throw versionConflict();
      }
      const record = mapItem(
        database
          .prepare("SELECT * FROM items WHERE key=?")
          .get(key) as ItemRow,
      );
      if (changes.body !== undefined) {
        syncBodyReferences(database, record.id, record.body, now);
      }
      onWrite?.(database, record, current);
      return record;
    });
  }

  public setParent(
    projectId: string,
    key: string,
    parentKey: string | null,
    now: string,
    onWrite?: (
      database: Database.Database,
      record: ItemRecord,
      previous: ItemRow,
    ) => void,
  ): ItemRecord {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireActiveItem(database, key);
      const nextParentId = this.resolveParentId(database, current.id, parentKey);
      const result = database
        .prepare(
          "UPDATE items SET parent_id=?, version=version+1, updated_at=? WHERE key=? AND version=?",
        )
        .run(nextParentId, now, key, current.version);
      if (result.changes !== 1) {
        throw versionConflict();
      }
      const record = mapItem(
        database.prepare("SELECT * FROM items WHERE key=?").get(key) as ItemRow,
      );
      onWrite?.(database, record, current);
      return record;
    });
  }

  /**
   * 移动条目：在同一事务内读取当前顺序、计算 rank、写回。
   */
  public move(
    projectId: string,
    key: string,
    input: MoveItemInput,
    now: string,
    onWrite?: (
      database: Database.Database,
      record: ItemRecord,
      previous: ItemRow,
    ) => void,
  ): ItemRecord {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireActiveItem(database, key);
      const category = this.requireStatus(database, input.statusId);

      const ordered = database
        .prepare(
          "SELECT key,rank FROM items WHERE status_id=? AND archived_at IS NULL AND key<>? ORDER BY rank",
        )
        .all(input.statusId, key) as Array<{ key: string; rank: string }>;

      const index = this.resolveInsertIndex(ordered, input);
      const rank = rankBetween(
        ordered[index - 1]?.rank ?? null,
        ordered[index]?.rank ?? null,
      );

      const closedAt =
        category === "completed" ? (current.closed_at ?? now) : null;
      const result = database
        .prepare(
          `UPDATE items SET status_id=?, rank=?, closed_at=?, first_response_at=CASE WHEN first_response_at IS NULL AND ?='started' THEN ? ELSE first_response_at END, version=version+1, updated_at=?
           WHERE key=? AND version=?`,
        )
        .run(input.statusId, rank, closedAt, category, now, now, key, current.version);
      if (result.changes !== 1) {
        throw versionConflict();
      }
      const record = mapItem(
        database
          .prepare("SELECT * FROM items WHERE key=?")
          .get(key) as ItemRow,
      );
      onWrite?.(database, record, current);
      return record;
    });
  }

  public archive(
    projectId: string,
    key: string,
    now: string,
    onWrite?: (database: Database.Database, itemId: string, previous: ItemRow) => void,
  ): void {
    this.projects.transaction(projectId, (database) => {
      const row = database
        .prepare("SELECT * FROM items WHERE key=? AND archived_at IS NULL")
        .get(key) as ItemRow | undefined;
      if (!row) throw itemNotFound();
      const result = database
        .prepare(
          "UPDATE items SET archived_at=?,updated_at=?,version=version+1 WHERE key=? AND archived_at IS NULL",
        )
        .run(now, now, key);
      if (result.changes === 0) throw itemNotFound();
      onWrite?.(database, row.id, row);
    });
  }

  private nextSequence(database: Database.Database): number {
    const row = database
      .prepare("SELECT value FROM counters WHERE name='item_seq'")
      .get() as { value: number } | undefined;
    const seq = (row?.value ?? 0) + 1;
    database
      .prepare("UPDATE counters SET value=? WHERE name='item_seq'")
      .run(seq);
    return seq;
  }

  private resolveParentId(
    database: Database.Database,
    childId: string | null,
    parentKey: string | null,
  ): string | null {
    if (parentKey === null) return null;
    const target = database
      .prepare("SELECT id, parent_id FROM items WHERE key=? AND archived_at IS NULL")
      .get(parentKey) as { id: string; parent_id: string | null } | undefined;
    if (!target) {
      throw new DomainError("PARENT_NOT_FOUND", "指定的父条目不存在或已归档", {
        field: "parentKey",
      });
    }
    if (childId !== null) {
      if (target.id === childId) {
        throw new DomainError("PARENT_CYCLE_DETECTED", "不能将条目自身设为父条目", {
          field: "parentKey",
        });
      }
      let cursor: string | null = target.parent_id;
      const visited = new Set<string>([target.id]);
      while (cursor !== null) {
        if (cursor === childId) {
          throw new DomainError(
            "PARENT_CYCLE_DETECTED",
            "不能将子孙条目设为父条目（存在循环依赖）",
            { field: "parentKey" },
          );
        }
        if (visited.has(cursor) || visited.size > 64) {
          throw new DomainError(
            "PARENT_CYCLE_DETECTED",
            "检测到异常的父子层级循环，请先解除循环引用",
            { field: "parentKey" },
          );
        }
        visited.add(cursor);
        const ancestor = database
          .prepare("SELECT parent_id FROM items WHERE id=?")
          .get(cursor) as { parent_id: string | null } | undefined;
        cursor = ancestor?.parent_id ?? null;
      }
    }
    return target.id;
  }

  private requireAssociation(
    database: Database.Database,
    table: "sprints" | "releases" | "modules",
    id: string | null | undefined,
  ): void {
    if (id === undefined || id === null) return;
    if (table === "modules") {
      if (!database.prepare("SELECT id FROM modules WHERE id=? AND archived_at IS NULL").get(id)) {
        throw new DomainError("MODULE_NOT_FOUND", "功能模块不属于此项目", { field: "moduleId" });
      }
      return;
    }
    if (!database.prepare(`SELECT id FROM ${table} WHERE id=?`).get(id)) {
      throw new DomainError("VALIDATION_FAILED", "迭代或版本不属于此项目", {
        field: table === "sprints" ? "sprintId" : "releaseId",
      });
    }
  }

  private requireStatus(
    database: Database.Database,
    statusId: string,
  ): "backlog" | "unstarted" | "started" | "completed" | "canceled" {
    const row = database
      .prepare("SELECT category FROM statuses WHERE id=?")
      .get(statusId) as { category: string } | undefined;
    if (!row) {
      throw new DomainError("VALIDATION_FAILED", "状态不存在", {
        field: "statusId",
      });
    }
    return row.category as
      "backlog" | "unstarted" | "started" | "completed" | "canceled";
  }

  private requireActiveItem(database: Database.Database, key: string): ItemRow {
    const row = database
      .prepare("SELECT * FROM items WHERE key=? AND archived_at IS NULL")
      .get(key) as ItemRow | undefined;
    if (!row) {
      throw itemNotFound();
    }
    return row;
  }

  private resolveInsertIndex(
    ordered: Array<{ key: string; rank: string }>,
    input: MoveItemInput,
  ): number {
    if (input.beforeKey !== undefined) {
      const index = ordered.findIndex((item) => item.key === input.beforeKey);
      if (index < 0) {
        throw new DomainError("VALIDATION_FAILED", "锚点条目不在此列", {
          field: "beforeKey",
        });
      }
      return index;
    }
    if (input.afterKey !== undefined) {
      const index = ordered.findIndex((item) => item.key === input.afterKey);
      if (index < 0) {
        throw new DomainError("VALIDATION_FAILED", "锚点条目不在此列", {
          field: "afterKey",
        });
      }
      return index + 1;
    }
    return ordered.length;
  }
}

export interface ItemRow {
  id: string;
  seq: number;
  key: string;
  kind: ItemKind;
  title: string;
  body: string;
  status_id: string;
  priority: Priority;
  start_date?: string | null;
  due_date: string | null;
  rank: string;
  version: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  archived_at: string | null;
  severity: number | null;
  sla_response_due: string | null;
  sla_resolve_due: string | null;
  first_response_at: string | null;
  sprint_id: string | null;
  release_id: string | null;
  module_id?: string | null;
  estimate_pts: number | null;
  parent_id: string | null;
}

export function mapItem(row: ItemRow): ItemRecord {
  return {
    id: row.id,
    seq: row.seq,
    key: row.key,
    kind: row.kind,
    title: row.title,
    body: row.body,
    statusId: row.status_id,
    priority: row.priority,
    startDate: row.start_date ?? null,
    dueDate: row.due_date,
    rank: row.rank,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    archivedAt: row.archived_at,
    severity: row.severity,
    slaResponseDue: row.sla_response_due,
    slaResolveDue: row.sla_resolve_due,
    firstResponseAt: row.first_response_at,
    sprintId: row.sprint_id,
    releaseId: row.release_id,
    moduleId: row.module_id ?? null,
    estimatePts: row.estimate_pts,
    parentId: row.parent_id ?? null,
  };
}

function itemNotFound(): DomainError {
  return new DomainError("ITEM_NOT_FOUND", "条目不存在", { field: "key" });
}

function versionConflict(): DomainError {
  return new DomainError("ITEM_VERSION_CONFLICT", "条目已被修改", {
    field: "version",
    suggestion: "重新获取后再试",
  });
}
