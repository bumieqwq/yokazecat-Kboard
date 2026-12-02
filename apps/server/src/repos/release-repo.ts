import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { DomainError, type RELEASE_STATUSES } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import type { Actor } from "../types/actor.js";

export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

export interface ReleaseRecord {
  id: string;
  name: string;
  status: ReleaseStatus;
  targetDate: string | null;
  releasedAt: string | null;
  createdAt: string | null;
  itemCount: number;
}

export interface ReleaseCreateInput {
  name: string;
  targetDate?: string | null | undefined;
}

export interface ReleasePatchInput {
  name?: string | undefined;
  status?: ReleaseStatus | undefined;
  targetDate?: string | null | undefined;
  releasedAt?: string | null | undefined;
}

interface ReleaseRow {
  id: string;
  name: string;
  status: ReleaseStatus;
  target_date: string | null;
  released_at: string | null;
  created_at: string | null;
  item_count: number;
}

export class ReleaseRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string): ReleaseRecord[] {
    return this.projects.transaction(projectId, (database) =>
      (database.prepare(
        `SELECT r.*, COUNT(i.id) AS item_count FROM releases r
         LEFT JOIN items i ON i.release_id=r.id AND i.archived_at IS NULL
         GROUP BY r.id ORDER BY r.created_at, r.name`,
      ).all() as ReleaseRow[]).map(mapRelease),
    );
  }

  public create(projectId: string, input: ReleaseCreateInput, now: string): ReleaseRecord {
    return this.projects.transaction(projectId, (database) => {
      this.assertNameAvailable(database, input.name);
      const id = randomUUID();
      database.prepare(
        "INSERT INTO releases(id,name,status,target_date,released_at,created_at) VALUES(?,?,'planned',?,NULL,?)",
      ).run(id, input.name, input.targetDate ?? null, now);
      return this.getInDatabase(database, id);
    });
  }

  public patch(projectId: string, id: string, input: ReleasePatchInput): ReleaseRecord {
    return this.projects.transaction(projectId, (database) => {
      this.requireRelease(database, id);
      if (input.name !== undefined) this.assertNameAvailable(database, input.name, id);
      database.prepare(
        `UPDATE releases SET
         name=COALESCE(@name,name), status=COALESCE(@status,status),
         target_date=CASE WHEN @hasTarget=1 THEN @targetDate ELSE target_date END,
         released_at=CASE WHEN @hasReleased=1 THEN @releasedAt ELSE released_at END WHERE id=@id`,
      ).run({
        name: input.name ?? null,
        status: input.status ?? null,
        hasTarget: input.targetDate === undefined ? 0 : 1,
        targetDate: input.targetDate ?? null,
        hasReleased: input.releasedAt === undefined ? 0 : 1,
        releasedAt: input.releasedAt ?? null,
        id,
      });
      return this.getInDatabase(database, id);
    });
  }

  public release(projectId: string, id: string, now: string, _actor: Actor = { type: "user" }): ReleaseRecord {
    return this.projects.transaction(projectId, (database) => {
      const row = database.prepare("SELECT status FROM releases WHERE id=?").get(id) as { status: string } | undefined;
      if (!row) throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "id" });
      if (row.status === "released") throw new DomainError("RELEASE_ALREADY_RELEASED", "版本已经发布", { field: "status" });
      if (row.status !== "planned") throw new DomainError("VALIDATION_FAILED", "仅计划中的版本可以发布", { field: "status" });
      database.prepare("UPDATE releases SET status='released',released_at=? WHERE id=?").run(now, id);
      return this.getInDatabase(database, id);
    });
  }

  public changelog(projectId: string, id: string) {
    return this.projects.transaction(projectId, (database) => {
      const release = database.prepare("SELECT id,name,released_at FROM releases WHERE id=?").get(id) as { id: string; name: string; released_at: string | null } | undefined;
      if (!release) throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "id" });
      const rows = database.prepare("SELECT key,title,kind,closed_at FROM items WHERE release_id=? AND closed_at IS NOT NULL AND archived_at IS NULL ORDER BY closed_at,key").all(id) as Array<{ key: string; title: string; kind: string; closed_at: string }>;
      const groups = { added: [] as Array<{ key: string; title: string; kind: string; closedAt: string }>, fixed: [] as Array<{ key: string; title: string; kind: string; closedAt: string }>, changed: [] as Array<{ key: string; title: string; kind: string; closedAt: string }> };
      for (const row of rows) {
        const item = { key: row.key, title: row.title, kind: row.kind, closedAt: row.closed_at };
        if (row.kind === "feature" || row.kind === "story") groups.added.push(item);
        else if (row.kind === "bug") groups.fixed.push(item);
        else groups.changed.push(item);
      }
      return { release: { id: release.id, name: release.name, releasedAt: release.released_at }, groups };
    });
  }

  private assertNameAvailable(database: Database.Database, name: string, exceptId?: string): void {
    const row = database.prepare(
      "SELECT id FROM releases WHERE name=? AND (? IS NULL OR id<>?)",
    ).get(name, exceptId ?? null, exceptId ?? null);
    if (row) throw new DomainError("RELEASE_NAME_TAKEN", "版本名称已存在", { field: "name" });
  }

  private requireRelease(database: Database.Database, id: string): void {
    if (!database.prepare("SELECT id FROM releases WHERE id=?").get(id)) {
      throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "id" });
    }
  }

  private getInDatabase(database: Database.Database, id: string): ReleaseRecord {
    const row = database.prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM items i WHERE i.release_id=r.id AND i.archived_at IS NULL) AS item_count
       FROM releases r WHERE r.id=?`,
    ).get(id) as ReleaseRow | undefined;
    if (!row) throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "id" });
    return mapRelease(row);
  }
}

function mapRelease(row: ReleaseRow): ReleaseRecord {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    targetDate: row.target_date,
    releasedAt: row.released_at,
    createdAt: row.created_at,
    itemCount: row.item_count,
  };
}
