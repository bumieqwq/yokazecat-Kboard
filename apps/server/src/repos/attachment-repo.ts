import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { ProjectDbRepo } from "./project-db.js";

export interface AttachmentRecord {
  id: string; itemId: string; name: string; mime: string; size: number; createdAt: string;
}

export class AttachmentRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public itemId(projectId: string, key: string): string | undefined {
    const { database } = this.projects.open(projectId);
    try { return (database.prepare("SELECT id FROM items WHERE key=? AND archived_at IS NULL").get(key) as { id: string } | undefined)?.id; }
    finally { database.close(); }
  }

  public list(projectId: string, itemId: string): AttachmentRecord[] {
    const { database } = this.projects.open(projectId);
    try { return (database.prepare("SELECT id,item_id AS itemId,name,mime,size,created_at AS createdAt FROM attachments WHERE item_id=? ORDER BY created_at,id").all(itemId) as AttachmentRecord[]); }
    finally { database.close(); }
  }

  public create(projectId: string, record: AttachmentRecord): void {
    this.projects.transaction(projectId, (database) => {
      database.prepare("INSERT INTO attachments(id,item_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)").run(record.id, record.itemId, record.name, record.mime, record.size, record.createdAt);
      this.activity(database, projectId, record.itemId, "attachment.created", { id: record.id, name: record.name, size: record.size }, record.createdAt);
    });
  }

  public get(projectId: string, id: string): AttachmentRecord | undefined {
    const { database } = this.projects.open(projectId);
    try { return database.prepare("SELECT id,item_id AS itemId,name,mime,size,created_at AS createdAt FROM attachments WHERE id=?").get(id) as AttachmentRecord | undefined; }
    finally { database.close(); }
  }

  public delete(projectId: string, record: AttachmentRecord, now: string): void {
    this.projects.transaction(projectId, (database) => {
      database.prepare("DELETE FROM attachments WHERE id=? AND item_id=?").run(record.id, record.itemId);
      this.activity(database, projectId, record.itemId, "attachment.deleted", { id: record.id, name: record.name, size: record.size }, now);
    });
  }

  private activity(database: Database.Database, projectId: string, itemId: string, verb: string, data: object, now: string): void {
    database.prepare("INSERT INTO activities(id,project_id,item_id,actor_type,actor_id,verb,data,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(randomUUID(), projectId, itemId, "user", null, verb, JSON.stringify(data), now);
  }
}
