import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
export interface CommentRecord {
  id: string;
  itemId: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
export class CommentRepo {
  public list(
    db: Database.Database,
    itemId: string,
    includeDeleted: boolean,
  ): CommentRecord[] {
    const rows = db
      .prepare(
        `SELECT * FROM comments WHERE item_id=?${includeDeleted ? "" : " AND deleted_at IS NULL"} ORDER BY created_at, rowid ASC`,
      )
      .all(itemId) as CommentRow[];
    return rows.map(map);
  }
  public create(
    db: Database.Database,
    itemId: string,
    body: string,
    now: string,
  ): CommentRecord {
    const record = {
      id: randomUUID(),
      itemId,
      body,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.prepare(
      "INSERT INTO comments(id,item_id,body,created_at,updated_at) VALUES(?,?,?,?,?)",
    ).run(record.id, itemId, body, now, now);
    return record;
  }
  public patch(
    db: Database.Database,
    itemId: string,
    id: string,
    body: string,
    now: string,
  ): CommentRecord | undefined {
    const result = db
      .prepare(
        "UPDATE comments SET body=?,updated_at=? WHERE id=? AND item_id=? AND deleted_at IS NULL",
      )
      .run(body, now, id, itemId);
    return result.changes
      ? map(
          db.prepare("SELECT * FROM comments WHERE id=?").get(id) as CommentRow,
        )
      : undefined;
  }
  public softDelete(
    db: Database.Database,
    itemId: string,
    id: string,
    now: string,
  ): boolean {
    return (
      db
        .prepare(
          "UPDATE comments SET deleted_at=?,updated_at=? WHERE id=? AND item_id=? AND deleted_at IS NULL",
        )
        .run(now, now, id, itemId).changes > 0
    );
  }
}
interface CommentRow {
  id: string;
  item_id: string;
  body: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}
function map(row: CommentRow): CommentRecord {
  return {
    id: row.id,
    itemId: row.item_id,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}
