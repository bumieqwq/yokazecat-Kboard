import { randomUUID } from "node:crypto";
import { DomainError } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import type { Actor } from "../types/actor.js";

export interface MilestoneInput { name?: string; dueDate?: string | null; releaseId?: string | null; status?: "planned" | "reached"; position?: number }
interface MilestoneRow { id: string; name: string; due_date: string | null; release_id: string | null; status: "planned" | "reached"; position: number; created_at: string; updated_at: string }

export class M5Repo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public milestones(projectId: string) {
    return this.projects.transaction(projectId, (db) => (db.prepare("SELECT * FROM milestones ORDER BY due_date IS NULL,due_date,position,name").all() as MilestoneRow[]).map(mapMilestone));
  }

  public createMilestone(projectId: string, input: MilestoneInput, now: string, _actor: Actor = { type: "user" }) {
    return this.projects.transaction(projectId, (db) => {
      this.assertMilestoneName(db, input.name ?? "");
      if (input.releaseId && !db.prepare("SELECT id FROM releases WHERE id=?").get(input.releaseId)) throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "releaseId" });
      const id = randomUUID();
      db.prepare("INSERT INTO milestones(id,name,due_date,release_id,status,position,created_at,updated_at) VALUES(?,?,?,?, 'planned', (SELECT COALESCE(MAX(position),-1)+1 FROM milestones),?,?)").run(id, input.name, input.dueDate ?? null, input.releaseId ?? null, now, now);
      return this.getMilestone(db, id);
    });
  }

  public patchMilestone(projectId: string, id: string, input: MilestoneInput, now: string, _actor: Actor = { type: "user" }) {
    return this.projects.transaction(projectId, (db) => {
      this.getMilestone(db, id);
      if (input.name !== undefined) this.assertMilestoneName(db, input.name, id);
      if (input.releaseId && !db.prepare("SELECT id FROM releases WHERE id=?").get(input.releaseId)) throw new DomainError("RELEASE_NOT_FOUND", "版本不存在", { field: "releaseId" });
      db.prepare("UPDATE milestones SET name=COALESCE(?,name),due_date=CASE WHEN ? THEN ? ELSE due_date END,release_id=CASE WHEN ? THEN ? ELSE release_id END,status=COALESCE(?,status),position=COALESCE(?,position),updated_at=? WHERE id=?")
        .run(input.name ?? null, input.dueDate !== undefined ? 1 : 0, input.dueDate ?? null, input.releaseId !== undefined ? 1 : 0, input.releaseId ?? null, input.status ?? null, input.position ?? null, now, id);
      return this.getMilestone(db, id);
    });
  }

  public deleteMilestone(projectId: string, id: string, _actor: Actor = { type: "user" }) {
    return this.projects.transaction(projectId, (db) => {
      this.getMilestone(db, id);
      db.prepare("DELETE FROM milestones WHERE id=?").run(id);
    });
  }

  public velocity(projectId: string) {
    return this.projects.transaction(projectId, (db) => {
      const sprints = db.prepare("SELECT id,start_date,end_date FROM sprints WHERE status='completed' ORDER BY end_date,id").all() as Array<{ id: string; start_date: string | null; end_date: string | null }>;
      return { sprints: sprints.map((sprint) => {
        const endBoundary = sprint.end_date === null ? null : `${sprint.end_date}T23:59:59.999`;
        const committed = db.prepare("SELECT kind,estimate_pts FROM items WHERE archived_at IS NULL AND ((sprint_id=? AND (? IS NULL OR created_at<=?)) OR id IN (SELECT item_id FROM activities WHERE verb='item.updated' AND json_extract(data,'$.previousSprintId')=?))").all(sprint.id, endBoundary, endBoundary, sprint.id) as Array<{ kind: string; estimate_pts: number | null }>;
        const completed = db.prepare("SELECT kind,estimate_pts FROM items WHERE sprint_id=? AND archived_at IS NULL AND closed_at IS NOT NULL AND (? IS NULL OR closed_at>=?) AND (? IS NULL OR closed_at<?)").all(sprint.id, sprint.start_date, sprint.start_date, sprint.end_date, `${sprint.end_date}T23:59:59.999`) as Array<{ kind: string; estimate_pts: number | null }>;
        const carried = db.prepare("SELECT COUNT(*) AS count FROM activities WHERE verb='item.updated' AND json_extract(data,'$.previousSprintId')=?").get(sprint.id) as { count: number };
        return { sprintId: sprint.id, committedCount: committed.length, committedPoints: sumPoints(committed), completedCount: completed.length, completedPoints: sumPoints(completed), carriedCount: carried.count, missingEstimate: committed.filter((item) => item.estimate_pts === null).length };
      }) };
    });
  }

  public throughput(projectId: string, from: string, to: string) {
    return this.projects.transaction(projectId, (db) => {
      const rows = db.prepare("SELECT closed_at,estimate_pts FROM items WHERE archived_at IS NULL AND closed_at IS NOT NULL AND closed_at>=? AND closed_at<=?").all(`${from}T00:00:00`, `${to}T23:59:59.999`) as Array<{ closed_at: string; estimate_pts: number | null }>;
      const buckets = new Map<string, typeof rows>();
      for (const row of rows) { const key = localMonday(row.closed_at); const bucket = buckets.get(key) ?? []; bucket.push(row); buckets.set(key, bucket); }
      return { from, to, granularity: "week", points: [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([week, items]) => ({ week, completedCount: items.length, completedPoints: sumPoints(items), missingEstimate: items.filter((item) => item.estimate_pts === null).length })) };
    });
  }

  public distribution(projectId: string) {
    return this.projects.transaction(projectId, (db) => {
      const rows = db
        .prepare(
          `SELECT i.kind, i.priority, i.severity, i.estimate_pts, i.status_id, s.name AS status_name, s.position AS status_pos
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.archived_at IS NULL`,
        )
        .all() as Array<{
          kind: string;
          priority: number;
          severity: number | null;
          estimate_pts: number | null;
          status_id: string;
          status_name: string;
          status_pos: number;
        }>;
      const aggregate = (key: (row: typeof rows[number]) => string) => {
        const map = new Map<string, { name: string; count: number; points: number; missingEstimate: number }>();
        for (const row of rows) {
          const name = key(row);
          const entry = map.get(name) ?? { name, count: 0, points: 0, missingEstimate: 0 };
          entry.count += 1;
          entry.points += row.estimate_pts ?? 0;
          if (row.estimate_pts === null) entry.missingEstimate += 1;
          map.set(name, entry);
        }
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
      };
      const statusMap = new Map<string, { name: string; pos: number; count: number; points: number; missingEstimate: number }>();
      for (const row of rows) {
        const entry = statusMap.get(row.status_id) ?? {
          name: row.status_name,
          pos: row.status_pos,
          count: 0,
          points: 0,
          missingEstimate: 0,
        };
        entry.count += 1;
        entry.points += row.estimate_pts ?? 0;
        if (row.estimate_pts === null) entry.missingEstimate += 1;
        statusMap.set(row.status_id, entry);
      }
      const byStatus = [...statusMap.values()]
        .sort((a, b) => a.pos - b.pos)
        .map(({ name, count, points, missingEstimate }) => ({ name, count, points, missingEstimate }));
      return {
        byKind: aggregate((row) => row.kind),
        byPriority: aggregate((row) => String(row.priority)),
        bySeverity: aggregate((row) => (row.severity === null ? "none" : String(row.severity))),
        byStatus,
        missingEstimate: rows.filter((row) => row.estimate_pts === null).length,
      };
    });
  }

  private assertMilestoneName(db: import("better-sqlite3").Database, name: string, except?: string) {
    if (db.prepare("SELECT id FROM milestones WHERE name=? AND (? IS NULL OR id<>?)").get(name, except ?? null, except ?? null)) throw new DomainError("MILESTONE_NAME_TAKEN", "里程碑名称已存在", { field: "name" });
  }

  private getMilestone(db: import("better-sqlite3").Database, id: string) {
    const row = db.prepare("SELECT * FROM milestones WHERE id=?").get(id) as MilestoneRow | undefined;
    if (!row) throw new DomainError("MILESTONE_NOT_FOUND", "里程碑不存在", { field: "id" });
    return mapMilestone(row);
  }
}

function mapMilestone(row: MilestoneRow) { return { id: row.id, name: row.name, dueDate: row.due_date, releaseId: row.release_id, status: row.status, position: row.position, createdAt: row.created_at, updatedAt: row.updated_at }; }
function sumPoints(rows: Array<{ estimate_pts: number | null }>) { return rows.reduce((sum, row) => sum + (row.estimate_pts ?? 0), 0); }
function localMonday(value: string) { const date = new Date(value); date.setHours(0, 0, 0, 0); const day = (date.getDay() + 6) % 7; date.setDate(date.getDate() - day); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
