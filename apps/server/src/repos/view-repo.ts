import { randomUUID } from "node:crypto";
import { DomainError, ViewQuerySchema } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export interface SavedView {
  id: string;
  name: string;
  query: ReturnType<typeof ViewQuerySchema.parse>;
  position: number;
  createdAt: string;
  updatedAt: string;
}
export interface ViewInput { name?: string | undefined; query?: ReturnType<typeof ViewQuerySchema.parse> | undefined; position?: number | undefined; }
interface ViewRow { id: string; name: string; query: string; position: number; created_at: string; updated_at: string; }

export class ViewRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string): SavedView[] {
    return this.projects.transaction(projectId, (database) =>
      (database.prepare("SELECT * FROM saved_views ORDER BY position,created_at,id").all() as ViewRow[]).map(mapView),
    );
  }

  public create(projectId: string, name: string, query: ReturnType<typeof ViewQuerySchema.parse>, now: string): SavedView {
    return this.projects.transaction(projectId, (database) => {
      this.assertName(database, name);
      const id = randomUUID();
      const position = (database.prepare("SELECT COALESCE(MAX(position),-1)+1 AS position FROM saved_views").get() as { position: number }).position;
      database.prepare("INSERT INTO saved_views(id,name,query,position,created_at,updated_at) VALUES(?,?,?,?,?,?)")
        .run(id, name, JSON.stringify(query), position, now, now);
      return this.get(database, id);
    });
  }

  public patch(projectId: string, id: string, input: ViewInput, now: string): SavedView {
    return this.projects.transaction(projectId, (database) => {
      this.get(database, id);
      if (input.name !== undefined) this.assertName(database, input.name, id);
      database.prepare(`UPDATE saved_views SET name=COALESCE(@name,name), query=COALESCE(@query,query),
        position=COALESCE(@position,position), updated_at=@now WHERE id=@id`).run({
        name: input.name ?? null,
        query: input.query === undefined ? null : JSON.stringify(input.query),
        position: input.position ?? null,
        now,
        id,
      });
      return this.get(database, id);
    });
  }

  public delete(projectId: string, id: string): void {
    this.projects.transaction(projectId, (database) => {
      this.get(database, id);
      database.prepare("DELETE FROM saved_views WHERE id=?").run(id);
    });
  }

  private assertName(database: import("better-sqlite3").Database, name: string, exceptId?: string): void {
    if (database.prepare("SELECT id FROM saved_views WHERE name=? AND (? IS NULL OR id<>?)").get(name, exceptId ?? null, exceptId ?? null)) {
      throw new DomainError("VIEW_NAME_TAKEN", "视图名称已存在", { field: "name" });
    }
  }

  private get(database: import("better-sqlite3").Database, id: string): SavedView {
    const row = database.prepare("SELECT * FROM saved_views WHERE id=?").get(id) as ViewRow | undefined;
    if (!row) throw new DomainError("VIEW_NOT_FOUND", "视图不存在", { field: "id" });
    return mapView(row);
  }
}

function mapView(row: ViewRow): SavedView {
  let query: unknown;
  try { query = JSON.parse(row.query); } catch { query = {}; }
  const parsed = ViewQuerySchema.safeParse(query);
  return { id: row.id, name: row.name, query: parsed.success ? parsed.data : {}, position: row.position, createdAt: row.created_at, updatedAt: row.updated_at };
}
