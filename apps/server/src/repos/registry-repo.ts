import type Database from "better-sqlite3";
import { DomainError, type ProjectRecord } from "@kboard/shared";

/**
 * 注册表仓储。
 *
 * 表结构由 `migrations/001_registry.sql` 通过迁移器创建（`app.ts` 启动时执行），
 * 本类**不**再执行任何 DDL，避免出现第二份 schema。
 */
export class RegistryRepo {
  public constructor(private readonly database: Database.Database) {}

  public list(state?: ProjectRecord["state"]): ProjectRecord[] {
    const rows = state
      ? this.database
          .prepare("SELECT * FROM projects WHERE state = ? ORDER BY created_at")
          .all(state)
      : this.database
          .prepare(
            "SELECT * FROM projects WHERE state != 'archived' ORDER BY created_at",
          )
          .all();
    return rows.map(toProjectRecord);
  }

  public all(): ProjectRecord[] {
    return this.database
      .prepare("SELECT * FROM projects ORDER BY created_at")
      .all()
      .map(toProjectRecord);
  }

  public get(id: string): ProjectRecord | undefined {
    const row = this.database
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(id);
    return row ? toProjectRecord(row) : undefined;
  }

  public getByPath(path: string): ProjectRecord | undefined {
    const row = this.database
      .prepare("SELECT * FROM projects WHERE path = ?")
      .get(path);
    return row ? toProjectRecord(row) : undefined;
  }

  public upsert(project: ProjectRecord): void {
    this.database
      .prepare(
        `INSERT INTO projects(id,path,name,state,created_at,last_opened_at)
         VALUES(@id,@path,@name,@state,@createdAt,@lastOpenedAt)
         ON CONFLICT(id) DO UPDATE SET
           path=excluded.path, name=excluded.name, state=excluded.state,
           created_at=excluded.created_at, last_opened_at=excluded.last_opened_at`,
      )
      .run(project);
  }

  public delete(id: string): void {
    this.database.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  public deleteProjectCascade(id: string): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          "DELETE FROM workspace_links WHERE source_project_id = ? OR target_project_id = ?",
        )
        .run(id, id);
      this.database.prepare("DELETE FROM notifications WHERE project_id = ?").run(id);
      this.database.prepare("DELETE FROM projects WHERE id = ?").run(id);
    }).immediate();
  }

  public setState(id: string, state: ProjectRecord["state"]): void {
    this.database
      .prepare("UPDATE projects SET state = ? WHERE id = ?")
      .run(state, id);
  }

  public updateName(id: string, name: string): void {
    this.database
      .prepare("UPDATE projects SET name = ? WHERE id = ?")
      .run(name, id);
  }

  public getSetting(key: string): string | undefined {
    const row = this.database
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value;
  }

  public setSetting(key: string, value: string): void {
    this.database
      .prepare(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key, value);
  }
}

function toProjectRecord(row: unknown): ProjectRecord {
  if (typeof row !== "object" || row === null) {
    throw corruptRow();
  }
  const record = row as Record<string, unknown>;
  const { id, path, name, state, created_at: createdAt } = record;
  const lastOpenedAt = record.last_opened_at;

  if (
    typeof id !== "string" ||
    typeof path !== "string" ||
    typeof name !== "string" ||
    (state !== "active" && state !== "missing" && state !== "archived") ||
    typeof createdAt !== "string" ||
    (lastOpenedAt !== null && typeof lastOpenedAt !== "string")
  ) {
    throw corruptRow();
  }

  return { id, path, name, state, createdAt, lastOpenedAt };
}

function corruptRow(): DomainError {
  return new DomainError("INTERNAL_ERROR", "注册表记录损坏", {
    field: "projects",
    suggestion: "执行 rescan 重建注册表",
  });
}
