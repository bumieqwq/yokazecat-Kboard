import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

export interface ActivityRecord {
  id: string;
  projectId: string;
  itemId: string | null;
  actorType: "user" | "agent" | "system";
  actorId: string | null;
  verb: string;
  data: Record<string, unknown>;
  createdAt: string;
}
export class ActivityRepo {
  public append(
    database: Database.Database,
    input: Omit<ActivityRecord, "id">,
  ): ActivityRecord {
    const record = { ...input, id: randomUUID() };
    database
      .prepare(
        "INSERT INTO activities(id,project_id,item_id,actor_type,actor_id,verb,data,created_at) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        record.id,
        record.projectId,
        record.itemId,
        record.actorType,
        record.actorId,
        record.verb,
        JSON.stringify(record.data),
        record.createdAt,
      );
    return record;
  }
  public list(
    database: Database.Database,
    projectId: string,
    itemId: string | null,
    limit: number,
  ): ActivityRecord[] {
    const rows =
      itemId === null
        ? (database
            .prepare(
              "SELECT * FROM activities WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?",
            )
            .all(projectId, limit) as ActivityRow[])
        : (database
            .prepare(
              "SELECT * FROM activities WHERE project_id=? AND item_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?",
            )
            .all(projectId, itemId, limit) as ActivityRow[]);
    return rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      itemId: row.item_id,
      actorType: row.actor_type,
      actorId: row.actor_id,
      verb: row.verb,
      data: JSON.parse(row.data) as Record<string, unknown>,
      createdAt: row.created_at,
    }));
  }
}
interface ActivityRow {
  id: string;
  project_id: string;
  item_id: string | null;
  actor_type: "user" | "agent" | "system";
  actor_id: string | null;
  verb: string;
  data: string;
  created_at: string;
}
