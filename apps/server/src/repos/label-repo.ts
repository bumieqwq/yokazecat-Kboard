import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
export interface LabelRecord {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  usageCount?: number;
}
export class LabelRepo {
  public list(db: Database.Database): LabelRecord[] {
    return (
      db
        .prepare(
          "SELECT l.*,COUNT(il.item_id) AS usage_count FROM labels l LEFT JOIN item_labels il ON il.label_id=l.id GROUP BY l.id ORDER BY l.name",
        )
        .all() as LabelRow[]
    ).map(map);
  }
  public create(
    db: Database.Database,
    name: string,
    color: string,
    now: string,
  ): LabelRecord {
    const label = { id: randomUUID(), name, color, createdAt: now };
    db.prepare(
      "INSERT INTO labels(id,name,color,created_at) VALUES(?,?,?,?)",
    ).run(label.id, name, color, now);
    return label;
  }
  public patch(
    db: Database.Database,
    id: string,
    changes: { name?: string | undefined; color?: string | undefined },
  ): boolean {
    return (
      db
        .prepare(
          "UPDATE labels SET name=COALESCE(?,name),color=COALESCE(?,color) WHERE id=?",
        )
        .run(changes.name ?? null, changes.color ?? null, id).changes > 0
    );
  }
  public remove(db: Database.Database, id: string): boolean {
    return db.prepare("DELETE FROM labels WHERE id=?").run(id).changes > 0;
  }
  public attach(db: Database.Database, itemId: string, labelId: string): void {
    db.prepare(
      "INSERT OR IGNORE INTO item_labels(item_id,label_id) VALUES(?,?)",
    ).run(itemId, labelId);
  }
  public detach(db: Database.Database, itemId: string, labelId: string): void {
    db.prepare("DELETE FROM item_labels WHERE item_id=? AND label_id=?").run(
      itemId,
      labelId,
    );
  }
  public forItem(db: Database.Database, itemId: string): LabelRecord[] {
    return (
      db
        .prepare(
          "SELECT l.* FROM labels l JOIN item_labels il ON il.label_id=l.id WHERE il.item_id=? ORDER BY l.name",
        )
        .all(itemId) as LabelRow[]
    ).map(map);
  }
  public exists(db: Database.Database, id: string): boolean {
    return db.prepare("SELECT 1 FROM labels WHERE id=?").get(id) !== undefined;
  }
}
interface LabelRow {
  id: string;
  name: string;
  color: string;
  created_at: string;
  usage_count?: number;
}
function map(row: LabelRow): LabelRecord {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    ...(row.usage_count === undefined ? {} : { usageCount: row.usage_count }),
  };
}
