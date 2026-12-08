import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type AgentChangeDto,
  type AgentChangeSnapshotStateDto,
} from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import type { ActivityRepo } from "./activity-repo.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";
import { syncBodyReferences } from "./reference-repo.js";

interface AgentChangeRow {
  id: string;
  item_id: string;
  item_key: string;
  item_title: string | null;
  actor_id: string;
  verb: string;
  before_json: string | null;
  after_json: string | null;
  rolled_back_at: string | null;
  created_at: string;
}

export function snapshotFromRow(row: ItemRow): AgentChangeSnapshotStateDto {
  return {
    title: row.title,
    body: row.body,
    statusId: row.status_id,
    priority: row.priority,
    severity: row.severity,
    startDate: row.start_date ?? null,
    dueDate: row.due_date,
    sprintId: row.sprint_id,
    releaseId: row.release_id,
    moduleId: row.module_id ?? null,
    parentId: row.parent_id,
    archivedAt: row.archived_at,
  };
}

export function snapshotFromRecord(record: ItemRecord): AgentChangeSnapshotStateDto {
  return {
    title: record.title,
    body: record.body,
    statusId: record.statusId,
    priority: record.priority,
    severity: record.severity,
    startDate: record.startDate,
    dueDate: record.dueDate,
    sprintId: record.sprintId,
    releaseId: record.releaseId,
    moduleId: record.moduleId,
    parentId: record.parentId,
    archivedAt: record.archivedAt,
  };
}

export class AgentChangeRepo {
  public constructor(private readonly activities: ActivityRepo) {}

  public record(
    database: Database.Database,
    input: {
      itemId: string;
      itemKey: string;
      actorId: string;
      verb: string;
      before: AgentChangeSnapshotStateDto | null;
      after: AgentChangeSnapshotStateDto | null;
      createdAt: string;
    },
  ): string {
    const id = randomUUID();
    database
      .prepare(
        `INSERT INTO agent_change_snapshots(
           id, item_id, item_key, actor_id, verb, before_json, after_json, rolled_back_at, created_at
         ) VALUES(?,?,?,?,?,?,?,NULL,?)`,
      )
      .run(
        id,
        input.itemId,
        input.itemKey,
        input.actorId,
        input.verb,
        input.before ? JSON.stringify(input.before) : null,
        input.after ? JSON.stringify(input.after) : null,
        input.createdAt,
      );
    return id;
  }

  public list(
    database: Database.Database,
    projectId: string,
    projectName: string,
    limit: number,
  ): AgentChangeDto[] {
    const rows = database
      .prepare(
        `SELECT s.*, i.title AS item_title
         FROM agent_change_snapshots s
         LEFT JOIN items i ON i.id = s.item_id
         ORDER BY s.created_at DESC, s.rowid DESC
         LIMIT ?`,
      )
      .all(limit) as AgentChangeRow[];
    return rows.map((row) => mapChange(row, projectId, projectName));
  }

  public rollback(
    database: Database.Database,
    projectId: string,
    projectName: string,
    changeId: string,
    now: string,
  ): { change: AgentChangeDto; item: ItemRecord } {
    const row = database
      .prepare(
        `SELECT s.*, i.title AS item_title
         FROM agent_change_snapshots s
         LEFT JOIN items i ON i.id = s.item_id
         WHERE s.id=?`,
      )
      .get(changeId) as AgentChangeRow | undefined;
    if (!row) {
      throw new DomainError("AGENT_CHANGE_NOT_FOUND", "未找到对应的 Agent 变更记录", {
        field: "id",
      });
    }
    if (row.rolled_back_at !== null) {
      throw new DomainError(
        "AGENT_CHANGE_ALREADY_ROLLED_BACK",
        "该条 Agent 变更已经回滚，无法重复操作",
        { field: "id" },
      );
    }

    const current = database
      .prepare("SELECT * FROM items WHERE id=?")
      .get(row.item_id) as ItemRow | undefined;
    if (!current) {
      throw new DomainError("ITEM_NOT_FOUND", "目标条目已被永久删除，无法回滚", {
        field: "itemId",
      });
    }

    const before = parseSnapshot(row.before_json);
    if (row.verb === "item.created" || !before) {
      database
        .prepare("UPDATE items SET archived_at=?, version=version+1, updated_at=? WHERE id=?")
        .run(now, now, current.id);
    } else {
      const targetStatusId =
        before.statusId &&
        database.prepare("SELECT id FROM statuses WHERE id=?").get(before.statusId)
          ? before.statusId
          : current.status_id;

      let nextRank = current.rank;
      if (targetStatusId !== current.status_id || (current.archived_at !== null && before.archivedAt === null)) {
        const last = database
          .prepare(
            "SELECT rank FROM items WHERE status_id=? AND archived_at IS NULL AND id<>? ORDER BY rank DESC LIMIT 1",
          )
          .get(targetStatusId, current.id) as { rank: string } | undefined;
        nextRank = rankBetween(last?.rank ?? null, null);
      }

      const statusRow = database
        .prepare("SELECT category FROM statuses WHERE id=?")
        .get(targetStatusId) as { category: string } | undefined;
      const closedAt = statusRow?.category === "completed" ? (current.closed_at ?? now) : null;

      const nextSprintId =
        before.sprintId &&
        database.prepare("SELECT id FROM sprints WHERE id=?").get(before.sprintId)
          ? before.sprintId
          : null;
      const nextReleaseId =
        before.releaseId &&
        database.prepare("SELECT id FROM releases WHERE id=?").get(before.releaseId)
          ? before.releaseId
          : null;
      const nextModuleId =
        before.moduleId &&
        database.prepare("SELECT id FROM modules WHERE id=? AND archived_at IS NULL").get(before.moduleId)
          ? before.moduleId
          : null;
      const nextParentId =
        before.parentId &&
        before.parentId !== current.id &&
        database.prepare("SELECT id FROM items WHERE id=? AND archived_at IS NULL").get(before.parentId)
          ? before.parentId
          : null;

      const nextTitle = before.title ?? current.title;
      const nextBody = before.body ?? current.body;
      const nextPriority = before.priority ?? current.priority;
      const nextSeverity = before.severity !== undefined ? before.severity : current.severity;
      const nextStartDate = before.startDate !== undefined ? before.startDate : (current.start_date ?? null);
      const nextDueDate = before.dueDate !== undefined ? before.dueDate : current.due_date;
      const nextArchivedAt = before.archivedAt !== undefined ? before.archivedAt : null;

      database
        .prepare(
          `UPDATE items SET
             title=?, body=?, status_id=?, rank=?, priority=?, severity=?, start_date=?, due_date=?,
             sprint_id=?, release_id=?, module_id=?, parent_id=?, archived_at=?, closed_at=?,
             version=version+1, updated_at=?
           WHERE id=?`,
        )
        .run(
          nextTitle,
          nextBody,
          targetStatusId,
          nextRank,
          nextPriority,
          nextSeverity,
          nextStartDate,
          nextDueDate,
          nextSprintId,
          nextReleaseId,
          nextModuleId,
          nextParentId,
          nextArchivedAt,
          closedAt,
          now,
          current.id,
        );
      syncBodyReferences(database, current.id, nextBody, now);
    }

    database
      .prepare("UPDATE agent_change_snapshots SET rolled_back_at=? WHERE id=?")
      .run(now, changeId);

    this.activities.append(database, {
      projectId,
      itemId: current.id,
      actorType: "user",
      actorId: null,
      verb: "agent.rolled_back",
      data: { changeId, targetVerb: row.verb, actorId: row.actor_id, key: row.item_key },
      createdAt: now,
    });

    const updatedItem = mapItem(
      database.prepare("SELECT * FROM items WHERE id=?").get(current.id) as ItemRow,
    );
    const updatedChange = database
      .prepare(
        `SELECT s.*, i.title AS item_title
         FROM agent_change_snapshots s
         LEFT JOIN items i ON i.id = s.item_id
         WHERE s.id=?`,
      )
      .get(changeId) as AgentChangeRow;
    return {
      change: mapChange(updatedChange, projectId, projectName),
      item: updatedItem,
    };
  }
}

function parseSnapshot(raw: string | null): AgentChangeSnapshotStateDto | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AgentChangeSnapshotStateDto;
  } catch {
    return null;
  }
}

function mapChange(
  row: AgentChangeRow,
  projectId: string,
  projectName: string,
): AgentChangeDto {
  const after = parseSnapshot(row.after_json);
  const before = parseSnapshot(row.before_json);
  return {
    id: row.id,
    projectId,
    projectName,
    itemId: row.item_id,
    itemKey: row.item_key,
    itemTitle: row.item_title ?? after?.title ?? before?.title ?? row.item_key,
    actorId: row.actor_id,
    verb: row.verb,
    before,
    after,
    rolledBackAt: row.rolled_back_at,
    createdAt: row.created_at,
  };
}
