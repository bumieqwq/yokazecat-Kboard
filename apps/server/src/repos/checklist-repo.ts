import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
export interface ChecklistRecord {
  id: string;
  itemId: string;
  content: string;
  done: boolean;
  position: number;
}
export class ChecklistRepo {
  public list(db: Database.Database, itemId: string): ChecklistRecord[] {
    return (
      db
        .prepare(
          "SELECT * FROM checklist_items WHERE item_id=? ORDER BY position ASC, rowid ASC",
        )
        .all(itemId) as ChecklistRow[]
    ).map(map);
  }
  public create(
    db: Database.Database,
    itemId: string,
    content: string,
  ): ChecklistRecord {
    const row = db
      .prepare(
        "SELECT MAX(position) AS position FROM checklist_items WHERE item_id=?",
      )
      .get(itemId) as { position: number | null };
    const record = {
      id: randomUUID(),
      itemId,
      content,
      done: false,
      position: (row.position ?? 0) + 1,
    };
    db.prepare(
      "INSERT INTO checklist_items(id,item_id,content,done,position) VALUES(?,?,?,0,?)",
    ).run(record.id, itemId, content, record.position);
    return record;
  }
  public get(
    db: Database.Database,
    itemId: string,
    id: string,
  ): ChecklistRecord | undefined {
    const row = db
      .prepare("SELECT * FROM checklist_items WHERE item_id=? AND id=?")
      .get(itemId, id) as ChecklistRow | undefined;
    return row ? map(row) : undefined;
  }
  public patch(
    db: Database.Database,
    itemId: string,
    id: string,
    input: {
      done?: boolean | undefined;
      content?: string | undefined;
      position?: number | undefined;
    },
  ): boolean {
    return (
      db
        .prepare(
          "UPDATE checklist_items SET done=COALESCE(?,done),content=COALESCE(?,content),position=COALESCE(?,position) WHERE id=? AND item_id=?",
        )
        .run(
          input.done === undefined ? null : Number(input.done),
          input.content ?? null,
          input.position ?? null,
          id,
          itemId,
        ).changes > 0
    );
  }
  public remove(db: Database.Database, itemId: string, id: string): boolean {
    return (
      db
        .prepare("DELETE FROM checklist_items WHERE id=? AND item_id=?")
        .run(id, itemId).changes > 0
    );
  }
}
interface ChecklistRow {
  id: string;
  item_id: string;
  content: string;
  done: number;
  position: number;
}
function map(row: ChecklistRow): ChecklistRecord {
  return {
    id: row.id,
    itemId: row.item_id,
    content: row.content,
    done: row.done === 1,
    position: row.position,
  };
}
