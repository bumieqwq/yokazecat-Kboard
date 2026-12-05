import { randomUUID } from "node:crypto";
import {
  DomainError,
  type LabelDto,
  type StatusCategory,
  type SubtaskProgressDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";

export interface BoardItemRecord extends ItemRecord {
  labels: LabelDto[];
  commentCount: number;
  customFieldValues: Record<string, string>;
  parentKey: string | null;
  subtaskProgress: SubtaskProgressDto;
  modifiedByAgent: boolean;
  lastAgentActor: string | null;
  recurringRuleId: string | null;
  blockedByCount: number;
}

export interface BoardColumnMeta {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wipLimit: number | null;
  isDefault: boolean;
}

export interface BoardColumn extends BoardColumnMeta {
  count: number;
  items: BoardItemRecord[];
}

export interface CreateColumnInput {
  name: string;
  category: StatusCategory;
  color: string;
  wipLimit?: number | null | undefined;
}

export interface PatchColumnInput {
  name?: string | undefined;
  category?: StatusCategory | undefined;
  color?: string | undefined;
  wipLimit?: number | null | undefined;
  position?: number | undefined;
}

/**
 * 看板快照与状态列仓储：
 * 单连接内完成状态、计数、条目、标签、评论数与自定义字段聚合，避免 N+1 查询。
 */
export class BoardRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public snapshot(projectId: string, limit = 30): BoardColumn[] {
    return this.projects.withConnection(projectId, (database) => {
      const statuses = database
        .prepare("SELECT * FROM statuses ORDER BY position, id")
        .all() as StatusRow[];
      const counts = database
        .prepare(
          "SELECT status_id, COUNT(*) AS count FROM items WHERE archived_at IS NULL GROUP BY status_id",
        )
        .all() as Array<{ status_id: string; count: number }>;
      const rows = database
        .prepare(
          `SELECT * FROM (
             SELECT items.*, ROW_NUMBER() OVER (PARTITION BY status_id ORDER BY rank) AS row_number
             FROM items WHERE archived_at IS NULL
           ) WHERE row_number <= ? ORDER BY status_id, rank`,
        )
        .all(limit) as Array<ItemRow & { row_number: number }>;

      const labelRows = database
        .prepare(
          `SELECT il.item_id, l.id, l.name, l.color
           FROM item_labels il
           JOIN labels l ON l.id = il.label_id
           JOIN items i ON i.id = il.item_id
           WHERE i.archived_at IS NULL
           ORDER BY l.name`,
        )
        .all() as Array<{ item_id: string; id: string; name: string; color: string }>;

      const commentRows = database
        .prepare(
          `SELECT c.item_id, COUNT(*) AS count
           FROM comments c
           JOIN items i ON i.id = c.item_id
           WHERE i.archived_at IS NULL AND c.deleted_at IS NULL
           GROUP BY c.item_id`,
        )
        .all() as Array<{ item_id: string; count: number }>;

      const fieldRows = database
        .prepare(
          `SELECT v.item_id, f.key, v.value
           FROM item_field_values v
           JOIN custom_fields f ON f.id = v.field_id
           JOIN items i ON i.id = v.item_id
           WHERE i.archived_at IS NULL AND v.value IS NOT NULL`,
        )
        .all() as Array<{ item_id: string; key: string; value: string }>;

      const subtaskRows = database
        .prepare(
          `SELECT c.parent_id AS parentId,
                  COUNT(*) AS total,
                  SUM(CASE WHEN s.category='completed' THEN 1 ELSE 0 END) AS done
           FROM items c
           JOIN statuses s ON s.id = c.status_id
           WHERE c.parent_id IS NOT NULL AND c.archived_at IS NULL
           GROUP BY c.parent_id`,
        )
        .all() as Array<{ parentId: string; total: number; done: number }>;

      const parentKeyRows = database
        .prepare("SELECT id, key FROM items WHERE archived_at IS NULL")
        .all() as Array<{ id: string; key: string }>;

      const agentRows = database
        .prepare(
          `SELECT s.item_id, s.actor_id
           FROM agent_change_snapshots s
           JOIN items i ON i.id = s.item_id
           WHERE i.archived_at IS NULL AND s.rolled_back_at IS NULL
           ORDER BY s.created_at DESC, s.rowid DESC`,
        )
        .all() as Array<{ item_id: string; actor_id: string }>;

      const recurringRows = database
        .prepare(
          "SELECT source_item_id, id FROM recurring_rules WHERE enabled=1 AND source_item_id IS NOT NULL",
        )
        .all() as Array<{ source_item_id: string; id: string }>;

      const blockerRows = database
        .prepare(
          `SELECT r.target_item_id AS itemId, COUNT(*) AS count
           FROM item_relations r
           JOIN items src ON src.id = r.source_item_id
           JOIN statuses s ON s.id = src.status_id
           WHERE r.kind = 'blocks'
             AND src.archived_at IS NULL
             AND s.category NOT IN ('completed', 'canceled')
           GROUP BY r.target_item_id`,
        )
        .all() as Array<{ itemId: string; count: number }>;

      const blockedByItem = new Map<string, number>(
        blockerRows.map((row) => [row.itemId, row.count]),
      );

      const lastAgentByItem = new Map<string, string>();
      for (const row of agentRows) {
        if (!lastAgentByItem.has(row.item_id)) {
          lastAgentByItem.set(row.item_id, row.actor_id);
        }
      }
      const recurringByItem = new Map<string, string>(
        recurringRows.map((row) => [row.source_item_id, row.id]),
      );

      const keyById = new Map<string, string>(parentKeyRows.map((row) => [row.id, row.key]));
      const subtaskByParent = new Map<string, SubtaskProgressDto>(
        subtaskRows.map((row) => [row.parentId, { total: row.total, done: row.done ?? 0 }]),
      );

      const labelsByItem = new Map<string, LabelDto[]>();
      for (const row of labelRows) {
        const list = labelsByItem.get(row.item_id) ?? [];
        list.push({ id: row.id, name: row.name, color: row.color });
        labelsByItem.set(row.item_id, list);
      }

      const commentCountByItem = new Map<string, number>(
        commentRows.map((row) => [row.item_id, row.count]),
      );

      const fieldsByItem = new Map<string, Record<string, string>>();
      for (const row of fieldRows) {
        const map = fieldsByItem.get(row.item_id) ?? {};
        map[row.key] = row.value;
        fieldsByItem.set(row.item_id, map);
      }

      const countByStatus = new Map(
        counts.map((row) => [row.status_id, row.count]),
      );
      const itemsByStatus = new Map<string, BoardItemRecord[]>();
      for (const row of rows) {
        const bucket = itemsByStatus.get(row.status_id) ?? [];
        const mapped = mapItem(row);
        bucket.push({
          ...mapped,
          labels: labelsByItem.get(row.id) ?? [],
          commentCount: commentCountByItem.get(row.id) ?? 0,
          customFieldValues: fieldsByItem.get(row.id) ?? {},
          parentKey: mapped.parentId ? (keyById.get(mapped.parentId) ?? null) : null,
          subtaskProgress: subtaskByParent.get(row.id) ?? { total: 0, done: 0 },
          modifiedByAgent: lastAgentByItem.has(row.id),
          lastAgentActor: lastAgentByItem.get(row.id) ?? null,
          recurringRuleId: recurringByItem.get(row.id) ?? null,
          blockedByCount: blockedByItem.get(row.id) ?? 0,
        });
        itemsByStatus.set(row.status_id, bucket);
      }

      return statuses.map((status) => ({
        ...mapStatus(status),
        count: countByStatus.get(status.id) ?? 0,
        items: itemsByStatus.get(status.id) ?? [],
      }));
    });
  }

  public createColumn(projectId: string, input: CreateColumnInput): BoardColumnMeta {
    return this.projects.transaction(projectId, (database) => {
      const name = input.name.trim();
      const dup = database
        .prepare("SELECT id FROM statuses WHERE lower(name)=lower(?)")
        .get(name) as { id: string } | undefined;
      if (dup) {
        throw new DomainError("STATUS_NAME_TAKEN", "状态列名称已存在", { field: "name" });
      }
      const maxRow = database
        .prepare("SELECT COALESCE(MAX(position), -1) AS maxPos FROM statuses")
        .get() as { maxPos: number };
      const id = `st_${randomUUID().slice(0, 8)}`;
      const position = maxRow.maxPos + 1;
      database
        .prepare(
          "INSERT INTO statuses(id,name,category,color,position,wip_limit,is_default) VALUES(?,?,?,?,?,?,0)",
        )
        .run(id, name, input.category, input.color, position, input.wipLimit ?? null);
      const created = database.prepare("SELECT * FROM statuses WHERE id=?").get(id) as StatusRow;
      return mapStatus(created);
    });
  }

  public patchColumn(
    projectId: string,
    columnId: string,
    input: PatchColumnInput,
  ): BoardColumnMeta {
    return this.projects.transaction(projectId, (database) => {
      const current = database
        .prepare("SELECT * FROM statuses WHERE id=?")
        .get(columnId) as StatusRow | undefined;
      if (!current) {
        throw new DomainError("STATUS_NOT_FOUND", "状态列不存在", { field: "statusId" });
      }
      const nextName = input.name !== undefined ? input.name.trim() : current.name;
      if (input.name !== undefined && nextName.toLowerCase() !== current.name.toLowerCase()) {
        const dup = database
          .prepare("SELECT id FROM statuses WHERE lower(name)=lower(?) AND id<>?")
          .get(nextName, columnId) as { id: string } | undefined;
        if (dup) {
          throw new DomainError("STATUS_NAME_TAKEN", "状态列名称已存在", { field: "name" });
        }
      }
      const nextCategory = input.category ?? current.category;
      const nextColor = input.color ?? current.color;
      const nextPosition = input.position ?? current.position;
      const nextWip = input.wipLimit === undefined ? current.wip_limit : input.wipLimit;

      database
        .prepare(
          "UPDATE statuses SET name=?, category=?, color=?, position=?, wip_limit=? WHERE id=?",
        )
        .run(nextName, nextCategory, nextColor, nextPosition, nextWip, columnId);
      const updated = database
        .prepare("SELECT * FROM statuses WHERE id=?")
        .get(columnId) as StatusRow;
      return mapStatus(updated);
    });
  }

  public reorderColumns(projectId: string, orderedIds: readonly string[]): BoardColumnMeta[] {
    return this.projects.transaction(projectId, (database) => {
      const existing = database
        .prepare("SELECT * FROM statuses ORDER BY position, id")
        .all() as StatusRow[];
      const existingIds = new Set(existing.map((row) => row.id));
      for (const id of orderedIds) {
        if (!existingIds.has(id)) {
          throw new DomainError("STATUS_NOT_FOUND", `状态列不存在：${id}`, { field: "orderedIds" });
        }
      }
      const remaining = existing
        .map((row) => row.id)
        .filter((id) => !orderedIds.includes(id));
      const finalOrder = [...orderedIds, ...remaining];
      const stmt = database.prepare("UPDATE statuses SET position=? WHERE id=?");
      finalOrder.forEach((id, index) => {
        stmt.run(index, id);
      });
      return (
        database.prepare("SELECT * FROM statuses ORDER BY position, id").all() as StatusRow[]
      ).map(mapStatus);
    });
  }

  public deleteColumn(projectId: string, columnId: string): void {
    this.projects.transaction(projectId, (database) => {
      const current = database
        .prepare("SELECT * FROM statuses WHERE id=?")
        .get(columnId) as StatusRow | undefined;
      if (!current) {
        throw new DomainError("STATUS_NOT_FOUND", "状态列不存在", { field: "statusId" });
      }
      const total = database
        .prepare("SELECT COUNT(*) AS count FROM statuses")
        .get() as { count: number };
      if (total.count <= 1) {
        throw new DomainError("STATUS_IN_USE", "项目至少需要保留一个状态列", {
          field: "statusId",
        });
      }
      const activeCount = database
        .prepare("SELECT COUNT(*) AS count FROM items WHERE status_id=? AND archived_at IS NULL")
        .get(columnId) as { count: number };
      if (activeCount.count > 0) {
        throw new DomainError(
          "STATUS_IN_USE",
          `该状态下仍有 ${activeCount.count} 个未归档条目，请先移走后再删除`,
          { field: "statusId" },
        );
      }
      const anyCount = database
        .prepare("SELECT COUNT(*) AS count FROM items WHERE status_id=?")
        .get(columnId) as { count: number };
      if (anyCount.count > 0) {
        throw new DomainError(
          "STATUS_IN_USE",
          `回收站中仍有 ${anyCount.count} 个条目属于该状态，请先清空回收站或还原并移走后再删除`,
          { field: "statusId" },
        );
      }
      database.prepare("DELETE FROM statuses WHERE id=?").run(columnId);
    });
  }
}

interface StatusRow {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wip_limit: number | null;
  is_default: number;
}

function mapStatus(row: StatusRow): BoardColumnMeta {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    color: row.color,
    position: row.position,
    wipLimit: row.wip_limit,
    isDefault: row.is_default === 1,
  };
}
