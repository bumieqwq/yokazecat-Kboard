import {
  DomainError,
  type ItemKind,
  type ItemSortField,
  type SortDirection,
  type SubtaskProgressDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";

export interface SearchFilters {
  q?: string | undefined;
  statusId?: string | undefined;
  kind?: ItemKind | undefined;
  priority?: number | undefined;
  labelId?: string | undefined;
  sprintId?: string | undefined;
  releaseId?: string | undefined;
  moduleId?: string | undefined;
  includeArchived?: boolean | undefined;
  limit?: number | undefined;
  field?: string | undefined;
  fieldValue?: string | undefined;
  sortBy?: ItemSortField | undefined;
  sortDir?: SortDirection | undefined;
}

export interface SearchItemRecord extends ItemRecord {
  parentKey: string | null;
  subtaskProgress: SubtaskProgressDto;
  customFieldValues: Record<string, string>;
}

const SORT_SQL_BY_FIELD: Readonly<Record<ItemSortField, (dir: "ASC" | "DESC") => string>> = {
  updatedAt: (dir) => `items.updated_at ${dir}`,
  createdAt: (dir) => `items.created_at ${dir}`,
  priority: (dir) =>
    dir === "ASC"
      ? "CASE WHEN items.priority=0 THEN 99 ELSE items.priority END ASC, items.updated_at DESC"
      : "CASE WHEN items.priority=0 THEN 99 ELSE items.priority END DESC, items.updated_at DESC",
  dueDate: (dir) =>
    dir === "ASC"
      ? "CASE WHEN items.due_date IS NULL THEN 1 ELSE 0 END ASC, items.due_date ASC, items.updated_at DESC"
      : "CASE WHEN items.due_date IS NULL THEN 1 ELSE 0 END ASC, items.due_date DESC, items.updated_at DESC",
  key: (dir) => `items.seq ${dir}`,
  statusId: (dir) =>
    `(SELECT position FROM statuses WHERE statuses.id=items.status_id) ${dir}, items.rank ASC`,
};

export class SearchRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public search(projectId: string, filters: SearchFilters): SearchItemRecord[] {
    return this.projects.transaction(projectId, (database) => {
      const clauses: string[] = [];
      const values: Array<string | number> = [];
      const q = filters.q?.trim();
      if (q) {
        if ([...q].length >= 3) {
          clauses.push("items.rowid IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)");
          values.push(`"${q.replaceAll('"', '""')}"`);
        } else {
          clauses.push("(items.title LIKE ? ESCAPE '\\' OR items.body LIKE ? ESCAPE '\\')");
          const escaped = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
          values.push(escaped, escaped);
        }
      }
      if (!filters.includeArchived) clauses.push("items.archived_at IS NULL");
      if (filters.statusId !== undefined) {
        clauses.push("items.status_id=?");
        values.push(filters.statusId);
      }
      if (filters.kind !== undefined) {
        clauses.push("items.kind=?");
        values.push(filters.kind);
      }
      if (filters.priority !== undefined) {
        clauses.push("items.priority=?");
        values.push(filters.priority);
      }
      if (filters.labelId !== undefined) {
        clauses.push("EXISTS (SELECT 1 FROM item_labels il WHERE il.item_id=items.id AND il.label_id=?)");
        values.push(filters.labelId);
      }
      if (filters.sprintId !== undefined) {
        clauses.push("items.sprint_id=?");
        values.push(filters.sprintId);
      }
      if (filters.releaseId !== undefined) {
        clauses.push("items.release_id=?");
        values.push(filters.releaseId);
      }
      if (filters.moduleId === "__unassigned__") {
        clauses.push("items.module_id IS NULL");
      } else if (filters.moduleId !== undefined) {
        clauses.push(
          "items.module_id IN (WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT m.id FROM modules m JOIN sub s ON m.parent_id=s.id WHERE m.archived_at IS NULL) SELECT id FROM sub)",
        );
        values.push(filters.moduleId);
      }
      if (filters.field !== undefined && filters.fieldValue !== undefined) {
        clauses.push(
          "EXISTS (SELECT 1 FROM item_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE v.item_id=items.id AND f.key=? AND v.value=?)",
        );
        values.push(filters.field, filters.fieldValue);
      }
      const limit = Math.min(200, Math.max(1, Math.trunc(filters.limit ?? 50)));
      values.push(limit);
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const dir: "ASC" | "DESC" = filters.sortDir === "asc" ? "ASC" : "DESC";
      const order = filters.sortBy
        ? `ORDER BY ${SORT_SQL_BY_FIELD[filters.sortBy](dir)}`
        : q && [...q].length >= 3
          ? "ORDER BY (SELECT rank FROM items_fts WHERE rowid=items.rowid) ASC, items.updated_at DESC"
          : "ORDER BY items.updated_at DESC";
      let rows: ItemRow[];
      try {
        rows = database
          .prepare(`SELECT items.* FROM items ${where} ${order} LIMIT ?`)
          .all(...values) as ItemRow[];
      } catch (error: unknown) {
        if (error instanceof Error && /fts5|MATCH/i.test(error.message)) {
          throw new DomainError("VALIDATION_FAILED", "搜索表达式无效", { field: "q" });
        }
        throw error;
      }
      if (!rows.length) return [];

      const fieldRows = database
        .prepare(
          `SELECT v.item_id, f.key, v.value
           FROM item_field_values v
           JOIN custom_fields f ON f.id = v.field_id
           WHERE v.value IS NOT NULL`,
        )
        .all() as Array<{ item_id: string; key: string; value: string }>;
      const fieldsByItem = new Map<string, Record<string, string>>();
      for (const row of fieldRows) {
        const map = fieldsByItem.get(row.item_id) ?? {};
        map[row.key] = row.value;
        fieldsByItem.set(row.item_id, map);
      }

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
      const subtaskByParent = new Map<string, SubtaskProgressDto>(
        subtaskRows.map((row) => [row.parentId, { total: row.total, done: row.done ?? 0 }]),
      );

      const parentKeyRows = database
        .prepare("SELECT id, key FROM items WHERE archived_at IS NULL")
        .all() as Array<{ id: string; key: string }>;
      const keyById = new Map<string, string>(parentKeyRows.map((row) => [row.id, row.key]));

      return rows.map((row) => {
        const mapped = mapItem(row);
        return {
          ...mapped,
          parentKey: mapped.parentId ? (keyById.get(mapped.parentId) ?? null) : null,
          subtaskProgress: subtaskByParent.get(row.id) ?? { total: 0, done: 0 },
          customFieldValues: fieldsByItem.get(row.id) ?? {},
        };
      });
    });
  }
}
