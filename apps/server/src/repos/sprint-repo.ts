import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { DomainError, type SPRINT_STATUSES } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { activityActor, type Actor } from "../types/actor.js";

export type SprintStatus = (typeof SPRINT_STATUSES)[number];

export interface SprintRecord {
  id: string;
  name: string;
  status: SprintStatus;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
  itemCount: number;
  itemPoints: number;
  goal: string | null;
}

export interface SprintCreateInput {
  name: string;
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  goal?: string | null | undefined;
}

export interface SprintPatchInput {
  name?: string | undefined;
  status?: SprintStatus | undefined;
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  goal?: string | null | undefined;
}

interface SprintRow {
  id: string;
  name: string;
  status: SprintStatus;
  start_date: string | null;
  end_date: string | null;
  created_at: string | null;
  item_count: number;
  item_points: number;
  goal: string | null;
}

export class SprintRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string): SprintRecord[] {
    return this.projects.transaction(projectId, (database) =>
      (database.prepare(
        `SELECT s.*, COUNT(i.id) AS item_count, COALESCE(SUM(i.estimate_pts),0) AS item_points FROM sprints s
         LEFT JOIN items i ON i.sprint_id=s.id AND i.archived_at IS NULL
         GROUP BY s.id ORDER BY s.created_at, s.name`,
      ).all() as SprintRow[]).map(mapSprint),
    );
  }

  public create(projectId: string, input: SprintCreateInput, now: string): SprintRecord {
    return this.projects.transaction(projectId, (database) => {
      this.assertNameAvailable(database, input.name);
      const id = randomUUID();
      database.prepare(
        "INSERT INTO sprints(id,name,status,start_date,end_date,goal,created_at) VALUES(?,?,'planned',?,?,?,?)",
      ).run(id, input.name, input.startDate ?? null, input.endDate ?? null, input.goal ?? null, now);
      return this.getInDatabase(database, id);
    });
  }

  public patch(projectId: string, id: string, input: SprintPatchInput): SprintRecord {
    return this.projects.transaction(projectId, (database) => {
      this.requireSprint(database, id);
      if (input.name !== undefined) this.assertNameAvailable(database, input.name, id);
      database.prepare(
        `UPDATE sprints SET
         name=COALESCE(@name,name), status=COALESCE(@status,status), goal=CASE WHEN @hasGoal=1 THEN @goal ELSE goal END,
         start_date=CASE WHEN @hasStart=1 THEN @startDate ELSE start_date END,
         end_date=CASE WHEN @hasEnd=1 THEN @endDate ELSE end_date END WHERE id=@id`,
      ).run({
        name: input.name ?? null,
        status: input.status ?? null,
        hasGoal: input.goal === undefined ? 0 : 1,
        goal: input.goal ?? null,
        hasStart: input.startDate === undefined ? 0 : 1,
        startDate: input.startDate ?? null,
        hasEnd: input.endDate === undefined ? 0 : 1,
        endDate: input.endDate ?? null,
        id,
      });
      return this.getInDatabase(database, id);
    });
  }

  public start(projectId: string, id: string, now: string, _actor: Actor = { type: "user" }): SprintRecord {
    return this.projects.transaction(projectId, (database) => {
      const sprint = database.prepare("SELECT status,start_date FROM sprints WHERE id=?").get(id) as { status: string; start_date: string | null } | undefined;
      if (!sprint) throw new DomainError("SPRINT_NOT_FOUND", "迭代不存在", { field: "id" });
      if (sprint.status !== "planned") throw new DomainError("SPRINT_NOT_PLANNED", "仅计划中的迭代可以开始", { field: "status" });
      const active = database.prepare("SELECT id FROM sprints WHERE status='active' AND id<>? LIMIT 1").get(id);
      if (active) throw new DomainError("SPRINT_ALREADY_ACTIVE", "项目已有进行中的迭代", { field: "status" });
      database.prepare("UPDATE sprints SET status='active',start_date=COALESCE(start_date,?) WHERE id=?").run(now, id);
      return this.getInDatabase(database, id);
    });
  }

  public complete(projectId: string, id: string, carryTo: string | null, now: string, actor: Actor = { type: "user" }): { completed: SprintRecord; carried: number; closed: number } {
    return this.projects.transaction(projectId, (database) => {
      const sprint = database.prepare("SELECT status FROM sprints WHERE id=?").get(id) as { status: string } | undefined;
      if (!sprint) throw new DomainError("SPRINT_NOT_FOUND", "迭代不存在", { field: "id" });
      if (sprint.status !== "active") throw new DomainError("SPRINT_NOT_ACTIVE", "仅进行中的迭代可以完成", { field: "status" });
      if (carryTo !== null && !database.prepare("SELECT id FROM sprints WHERE id=?").get(carryTo)) throw new DomainError("SPRINT_NOT_FOUND", "目标迭代不存在", { field: "carryTo" });
      const items = database.prepare("SELECT id,sprint_id,closed_at FROM items WHERE sprint_id=? AND archived_at IS NULL").all(id) as Array<{ id: string; sprint_id: string; closed_at: string | null }>;
      let carried = 0;
      for (const item of items.filter((entry) => entry.closed_at === null)) {
        database.prepare("UPDATE items SET sprint_id=?,updated_at=?,version=version+1 WHERE id=?").run(carryTo, now, item.id);
        const activity = activityActor(actor);
        database.prepare("INSERT INTO activities(id,project_id,item_id,actor_type,actor_id,verb,data,created_at) VALUES(?,?,?,?,?,'item.updated',?,?)")
          .run(randomUUID(), projectId, item.id, activity.actorType, activity.actorId, JSON.stringify({ sprintId: carryTo, previousSprintId: item.sprint_id }), now);
        carried += 1;
      }
      const closed = items.filter((entry) => entry.closed_at !== null).length;
      database.prepare("UPDATE sprints SET status='completed' WHERE id=?").run(id);
      return { completed: this.getInDatabase(database, id), carried, closed };
    });
  }

  public burndown(projectId: string, id: string, now: Date) {
    return this.projects.transaction(projectId, (database) => {
      const sprint = database.prepare("SELECT id,name,status,start_date,end_date FROM sprints WHERE id=?").get(id) as { id: string; name: string; status: SprintStatus; start_date: string | null; end_date: string | null } | undefined;
      if (!sprint) throw new DomainError("SPRINT_NOT_FOUND", "迭代不存在", { field: "id" });
      if (!sprint.start_date || !sprint.end_date) throw new DomainError("VALIDATION_FAILED", "燃尽图要求迭代设置开始和结束日期", { field: "date" });
      const start = new Date(`${sprint.start_date.slice(0, 10)}T00:00:00`);
      const end = new Date(`${sprint.end_date.slice(0, 10)}T00:00:00`);
      const rows = database.prepare("SELECT created_at,closed_at,estimate_pts FROM items WHERE sprint_id=? AND archived_at IS NULL").all(id) as Array<{ created_at: string; closed_at: string | null; estimate_pts: number | null }>;
      const startParts = sprint.start_date.slice(0, 10).split("-").map(Number);
      const endParts = sprint.end_date.slice(0, 10).split("-").map(Number);
      const totalDays = Math.floor((Date.UTC(endParts[0]!, endParts[1]! - 1, endParts[2]!) - Date.UTC(startParts[0]!, startParts[1]! - 1, startParts[2]!)) / 86_400_000) + 1;
      if (totalDays < 1 || totalDays > 3660) throw new DomainError("VALIDATION_FAILED", "迭代日期范围无效", { field: "date" });
      const endBoundary = new Date(end); endBoundary.setHours(23, 59, 59, 999);
      const windowRows = rows.filter((row) => Date.parse(row.created_at) <= endBoundary.getTime());
      const totals = { count: windowRows.length, points: windowRows.reduce((sum, row) => sum + (row.estimate_pts ?? 0), 0), missingEstimate: windowRows.filter((row) => row.estimate_pts === null).length };
      const days = Array.from({ length: totalDays }, (_, index) => {
        const date = new Date(start); date.setDate(start.getDate() + index);
        const dayEnd = new Date(date); dayEnd.setHours(23, 59, 59, 999);
        const members = rows.filter((row) => Date.parse(row.created_at) <= dayEnd.getTime());
        const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const remaining = members.filter((row) => row.closed_at === null || localDate(row.closed_at) >= dateKey);
        const ratio = totalDays <= 1 ? 0 : (totalDays - 1 - index) / (totalDays - 1);
        return { date: dateKey, remainingCount: remaining.length, remainingPoints: remaining.reduce((sum, row) => sum + (row.estimate_pts ?? 0), 0), scopeCount: rows.filter((row) => localDate(row.created_at) === dateKey).length, idealCount: totals.count * ratio, idealPoints: totals.points * ratio };
      });
      void now;
      return { sprint: { id: sprint.id, name: sprint.name, startDate: sprint.start_date, endDate: sprint.end_date, status: sprint.status }, days, totals };
    });
  }

  private assertNameAvailable(database: Database.Database, name: string, exceptId?: string): void {
    const row = database.prepare(
      "SELECT id FROM sprints WHERE name=? AND (? IS NULL OR id<>?)",
    ).get(name, exceptId ?? null, exceptId ?? null);
    if (row) throw new DomainError("SPRINT_NAME_TAKEN", "迭代名称已存在", { field: "name" });
  }

  private requireSprint(database: Database.Database, id: string): void {
    if (!database.prepare("SELECT id FROM sprints WHERE id=?").get(id)) {
      throw new DomainError("SPRINT_NOT_FOUND", "迭代不存在", { field: "id" });
    }
  }

  private getInDatabase(database: Database.Database, id: string): SprintRecord {
    const row = database.prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM items i WHERE i.sprint_id=s.id AND i.archived_at IS NULL) AS item_count,
       (SELECT COALESCE(SUM(i.estimate_pts),0) FROM items i WHERE i.sprint_id=s.id AND i.archived_at IS NULL) AS item_points
       FROM sprints s WHERE s.id=?`,
    ).get(id) as SprintRow | undefined;
    if (!row) throw new DomainError("SPRINT_NOT_FOUND", "迭代不存在", { field: "id" });
    return mapSprint(row);
  }
}

function mapSprint(row: SprintRow): SprintRecord {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    startDate: row.start_date,
    endDate: row.end_date,
    createdAt: row.created_at,
    itemCount: row.item_count,
    itemPoints: row.item_points,
    goal: row.goal,
  };
}

function localDate(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
