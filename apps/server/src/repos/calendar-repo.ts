import type {
  CalendarItemDto,
  CalendarMilestoneDto,
  ItemKind,
  Priority,
  StatusCategory,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export interface CalendarProjectFilter {
  from: string;
  to: string;
  kind?: ItemKind | undefined;
  priority?: Priority | undefined;
  includeDone?: boolean | undefined;
}

export interface CalendarProjectMeta {
  id: string;
  name: string;
  color: string;
}

interface RawCalendarItemRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  version: number;
  subtaskTotal: number;
  subtaskDone: number;
}

interface RawMilestoneRow {
  id: string;
  name: string;
  dueDate: string;
  status: string;
}

export interface CalendarProjectSlice {
  items: CalendarItemDto[];
  milestones: CalendarMilestoneDto[];
  unscheduled: CalendarItemDto[];
  unscheduledCount: number;
}

/** 日历仓储：按区间筛选单项目排期条目、里程碑与未排期条目。 */
export class CalendarRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public queryProject(
    meta: CalendarProjectMeta,
    filter: CalendarProjectFilter,
  ): CalendarProjectSlice {
    return this.projects.withConnection(meta.id, (database) => {
      const commonClauses = ["i.archived_at IS NULL"];
      const commonParams: Array<string | number> = [];

      if (filter.kind !== undefined) {
        commonClauses.push("i.kind = ?");
        commonParams.push(filter.kind);
      }
      if (filter.priority !== undefined) {
        commonClauses.push("i.priority = ?");
        commonParams.push(filter.priority);
      }
      if (filter.includeDone === false) {
        commonClauses.push("s.category NOT IN ('completed', 'canceled')");
      }

      const rangeClause = `(
        (i.start_date IS NOT NULL AND i.due_date IS NOT NULL AND i.start_date <= ? AND i.due_date >= ?)
        OR (i.start_date IS NULL AND i.due_date IS NOT NULL AND i.due_date >= ? AND i.due_date <= ?)
        OR (i.due_date IS NULL AND i.start_date IS NOT NULL AND i.start_date >= ? AND i.start_date <= ?)
      )`;

      const scheduledSql = `
        SELECT i.id, i.key, i.title, i.kind,
               i.status_id AS statusId, s.name AS statusName, s.category AS statusCategory,
               i.priority, i.start_date AS startDate, i.due_date AS dueDate, i.version,
               (SELECT COUNT(*) FROM items ch WHERE ch.parent_id = i.id AND ch.archived_at IS NULL) AS subtaskTotal,
               (SELECT COUNT(*) FROM items ch JOIN statuses cs ON cs.id = ch.status_id
                WHERE ch.parent_id = i.id AND ch.archived_at IS NULL AND cs.category = 'completed') AS subtaskDone
        FROM items i
        JOIN statuses s ON s.id = i.status_id
        WHERE ${commonClauses.join(" AND ")} AND ${rangeClause}
        ORDER BY COALESCE(i.start_date, i.due_date) ASC, i.priority ASC, i.seq ASC
      `;

      const scheduledRows = database
        .prepare(scheduledSql)
        .all(
          ...commonParams,
          filter.to,
          filter.from,
          filter.from,
          filter.to,
          filter.from,
          filter.to,
        ) as RawCalendarItemRow[];

      const unscheduledClauses = [
        ...commonClauses,
        "i.start_date IS NULL",
        "i.due_date IS NULL",
      ];
      if (filter.includeDone !== true) {
        unscheduledClauses.push("s.category NOT IN ('completed', 'canceled')");
      }

      const countRow = database
        .prepare(
          `SELECT COUNT(*) AS count
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE ${unscheduledClauses.join(" AND ")}`,
        )
        .get(...commonParams) as { count: number };

      const unscheduledRows = database
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind,
                  i.status_id AS statusId, s.name AS statusName, s.category AS statusCategory,
                  i.priority, i.start_date AS startDate, i.due_date AS dueDate, i.version,
                  (SELECT COUNT(*) FROM items ch WHERE ch.parent_id = i.id AND ch.archived_at IS NULL) AS subtaskTotal,
                  (SELECT COUNT(*) FROM items ch JOIN statuses cs ON cs.id = ch.status_id
                   WHERE ch.parent_id = i.id AND ch.archived_at IS NULL AND cs.category = 'completed') AS subtaskDone
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE ${unscheduledClauses.join(" AND ")}
           ORDER BY i.priority ASC, i.updated_at DESC
           LIMIT 50`,
        )
        .all(...commonParams) as RawCalendarItemRow[];

      const milestoneRows = database
        .prepare(
          `SELECT id, name, due_date AS dueDate, status
           FROM milestones
           WHERE due_date IS NOT NULL AND due_date >= ? AND due_date <= ?
           ORDER BY due_date ASC, position ASC`,
        )
        .all(filter.from, filter.to) as RawMilestoneRow[];

      return {
        items: scheduledRows.map((row) => mapCalendarItem(meta, row)),
        milestones: milestoneRows.map((row) => ({
          projectId: meta.id,
          projectName: meta.name,
          projectColor: meta.color,
          id: row.id,
          name: row.name,
          targetDate: row.dueDate,
          done: row.status === "reached",
        })),
        unscheduled: unscheduledRows.map((row) => mapCalendarItem(meta, row)),
        unscheduledCount: countRow.count,
      };
    });
  }
}

function mapCalendarItem(
  meta: CalendarProjectMeta,
  row: RawCalendarItemRow,
): CalendarItemDto {
  return {
    projectId: meta.id,
    projectName: meta.name,
    projectColor: meta.color,
    id: row.id,
    key: row.key,
    title: row.title,
    kind: row.kind,
    statusId: row.statusId,
    statusName: row.statusName,
    statusCategory: row.statusCategory,
    priority: row.priority,
    startDate: row.startDate,
    dueDate: row.dueDate,
    version: row.version,
    ...(row.subtaskTotal > 0
      ? { subtaskProgress: { total: row.subtaskTotal, done: row.subtaskDone } }
      : {}),
  };
}
