import type Database from "better-sqlite3";
import type { ProjectDbRepo } from "./project-db.js";

export interface InboxRow {
  key: string;
  title: string;
  severity: number;
  statusId: string;
  statusName: string;
  createdAt: string;
  closedAt: string | null;
  responseDue: string | null;
  resolveDue: string | null;
  firstResponseAt: string | null;
  updatedAt: string;
}

export interface SlaReportRow {
  severity: number;
  createdAt: string;
  closedAt: string | null;
  responseDue: string | null;
  resolveDue: string | null;
  firstResponseAt: string | null;
}

export class InboxRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public listOpen(projectId: string, includeClosed = false): InboxRow[] {
    return this.projects.transaction(projectId, (db) => db.prepare(
      `SELECT i.key, i.title, i.severity, i.status_id AS statusId,
              s.name AS statusName, i.created_at AS createdAt,
              i.closed_at AS closedAt, i.sla_response_due AS responseDue,
              i.sla_resolve_due AS resolveDue,
              i.first_response_at AS firstResponseAt, i.updated_at AS updatedAt
       FROM items i JOIN statuses s ON s.id=i.status_id
       WHERE i.kind='bug' AND i.severity IS NOT NULL
         AND (? = 1 OR i.closed_at IS NULL) AND i.archived_at IS NULL
       ORDER BY i.closed_at IS NULL DESC`
    ).all(includeClosed ? 1 : 0) as InboxRow[]);
  }

  public listReportRows(projectId: string): SlaReportRow[] {
    return this.projects.transaction(projectId, (db) => db.prepare(
      `SELECT severity, created_at AS createdAt, closed_at AS closedAt,
              sla_response_due AS responseDue, sla_resolve_due AS resolveDue,
              first_response_at AS firstResponseAt
       FROM items
       WHERE kind='bug' AND severity IS NOT NULL AND archived_at IS NULL`
    ).all() as SlaReportRow[]);
  }
}
