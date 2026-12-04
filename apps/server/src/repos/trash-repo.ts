import type Database from "better-sqlite3";
import { DomainError, type TrashedItemDto } from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import type { ProjectDbRepo } from "./project-db.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";

interface TrashedRow {
  id: string;
  key: string;
  kind: TrashedItemDto["kind"];
  title: string;
  status_id: string;
  status_name: string;
  priority: TrashedItemDto["priority"];
  archived_at: string;
  updated_at: string;
}

/** 回收站仓储：读取、还原与彻底清理已归档条目。 */
export class TrashRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string): TrashedItemDto[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(
          `SELECT i.id, i.key, i.kind, i.title, i.status_id, s.name AS status_name,
                  i.priority, i.archived_at, i.updated_at
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.archived_at IS NOT NULL
           ORDER BY i.archived_at DESC, i.seq DESC`,
        )
        .all() as TrashedRow[];

      return rows.map((row) => ({
        id: row.id,
        key: row.key,
        kind: row.kind,
        title: row.title,
        statusId: row.status_id,
        statusName: row.status_name,
        priority: row.priority,
        archivedAt: row.archived_at,
        updatedAt: row.updated_at,
      }));
    });
  }

  public restore(
    projectId: string,
    key: string,
    now: string,
    onWrite?: (database: Database.Database, record: ItemRecord) => void,
  ): ItemRecord {
    return this.projects.transaction(projectId, (database) => {
      const row = database
        .prepare("SELECT * FROM items WHERE key=? AND archived_at IS NOT NULL")
        .get(key) as ItemRow | undefined;
      if (!row) {
        throw new DomainError("ITEM_NOT_FOUND", `回收站中不存在条目：${key}`, { field: "key" });
      }
      const last = database
        .prepare(
          "SELECT rank FROM items WHERE status_id=? AND archived_at IS NULL ORDER BY rank DESC LIMIT 1",
        )
        .get(row.status_id) as { rank: string } | undefined;
      const nextRank = rankBetween(last?.rank ?? null, null);
      database
        .prepare(
          "UPDATE items SET archived_at=NULL, rank=?, version=version+1, updated_at=? WHERE id=?",
        )
        .run(nextRank, now, row.id);
      const updated = mapItem(
        database.prepare("SELECT * FROM items WHERE id=?").get(row.id) as ItemRow,
      );
      onWrite?.(database, updated);
      return updated;
    });
  }

  public purge(
    projectId: string,
    key: string,
  ): { itemId: string; attachments: Array<{ id: string; name: string }> } {
    return this.projects.transaction(projectId, (database) => {
      const row = database
        .prepare("SELECT id FROM items WHERE key=? AND archived_at IS NOT NULL")
        .get(key) as { id: string } | undefined;
      if (!row) {
        throw new DomainError("ITEM_NOT_FOUND", `回收站中不存在条目：${key}`, { field: "key" });
      }
      const attachments = database
        .prepare("SELECT id, name FROM attachments WHERE item_id=?")
        .all(row.id) as Array<{ id: string; name: string }>;
      database.prepare("DELETE FROM activities WHERE item_id=?").run(row.id);
      database.prepare("DELETE FROM items WHERE id=?").run(row.id);
      return { itemId: row.id, attachments };
    });
  }

  public empty(
    projectId: string,
  ): { deletedCount: number; attachments: Array<{ id: string; name: string }> } {
    return this.projects.transaction(projectId, (database) => {
      const archived = database
        .prepare("SELECT id FROM items WHERE archived_at IS NOT NULL")
        .all() as Array<{ id: string }>;
      if (archived.length === 0) {
        return { deletedCount: 0, attachments: [] };
      }
      const attachments = database
        .prepare(
          "SELECT a.id, a.name FROM attachments a JOIN items i ON i.id = a.item_id WHERE i.archived_at IS NOT NULL",
        )
        .all() as Array<{ id: string; name: string }>;
      database
        .prepare("DELETE FROM activities WHERE item_id IN (SELECT id FROM items WHERE archived_at IS NOT NULL)")
        .run();
      const result = database.prepare("DELETE FROM items WHERE archived_at IS NOT NULL").run();
      return { deletedCount: result.changes, attachments };
    });
  }
}
