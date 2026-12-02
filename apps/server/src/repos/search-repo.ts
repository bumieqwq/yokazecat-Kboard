import { DomainError, type ItemKind } from "@kboard/shared";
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
  includeArchived?: boolean | undefined;
  limit?: number | undefined;
  field?: string | undefined;
  fieldValue?: string | undefined;
}

export class SearchRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public search(projectId: string, filters: SearchFilters): ItemRecord[] {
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
      if (filters.statusId !== undefined) { clauses.push("items.status_id=?"); values.push(filters.statusId); }
      if (filters.kind !== undefined) { clauses.push("items.kind=?"); values.push(filters.kind); }
      if (filters.priority !== undefined) { clauses.push("items.priority=?"); values.push(filters.priority); }
      if (filters.labelId !== undefined) {
        clauses.push("EXISTS (SELECT 1 FROM item_labels il WHERE il.item_id=items.id AND il.label_id=?)");
        values.push(filters.labelId);
      }
      if (filters.sprintId !== undefined) { clauses.push("items.sprint_id=?"); values.push(filters.sprintId); }
      if (filters.releaseId !== undefined) { clauses.push("items.release_id=?"); values.push(filters.releaseId); }
      if (filters.field !== undefined && filters.fieldValue !== undefined) {
        clauses.push("EXISTS (SELECT 1 FROM item_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE v.item_id=items.id AND f.key=? AND v.value=?)");
        values.push(filters.field, filters.fieldValue);
      }
      const limit = Math.min(200, Math.max(1, Math.trunc(filters.limit ?? 50)));
      values.push(limit);
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const order = q && [...q].length >= 3
        ? "ORDER BY (SELECT rank FROM items_fts WHERE rowid=items.rowid) ASC, items.updated_at DESC"
        : "ORDER BY items.updated_at DESC";
      try {
        return (database.prepare(`SELECT items.* FROM items ${where} ${order} LIMIT ?`).all(...values) as ItemRow[]).map(mapItem);
      } catch (error: unknown) {
        if (error instanceof Error && /fts5|MATCH/i.test(error.message)) {
          throw new DomainError("VALIDATION_FAILED", "搜索表达式无效", { field: "q" });
        }
        throw error;
      }
    });
  }
}
