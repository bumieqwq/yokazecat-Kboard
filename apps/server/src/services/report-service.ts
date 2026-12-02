import type { SlaReportQuery } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { InboxRepo, SlaReportRow } from "../repos/inbox-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

export class ReportService {
  public constructor(private readonly registry: RegistryRepo, private readonly repo: InboxRepo, private readonly clock: Clock) {}

  public sla(query: SlaReportQuery) {
    const today = localDate(this.clock.now());
    const to = query.to ?? today;
    const defaultFrom = new Date(this.clock.now());
    defaultFrom.setDate(defaultFrom.getDate() - 29);
    const from = query.from ?? localDate(defaultFrom);
    const fromTime = new Date(`${from}T00:00:00`).getTime();
    const toTime = new Date(`${to}T23:59:59.999`).getTime();
    const projects = this.registry.list("active").filter((project) => !query.projectId || project.id === query.projectId);
    const byProject = [] as Array<{ projectId: string; projectName: string; bugs: number; responseMet: number; responseBreached: number; resolveMet: number; resolveBreached: number }>;
    const bySeverity = new Map<number, { severity: number; bugs: number; responseMet: number; responseBreached: number; resolveMet: number; resolveBreached: number }>();
    let bugs = 0; let responded = 0; let resolved = 0; let responseMet = 0; let responseBreached = 0; let resolveMet = 0; let resolveBreached = 0;
    let responseMinutes = 0; let resolveMinutes = 0;
    for (const project of projects) {
      try {
        const rows = this.repo.listReportRows(project.id).filter((row) => {
          const createdAt = Date.parse(row.createdAt);
          return createdAt >= fromTime && createdAt <= toTime;
        });
        const counts = { projectId: project.id, projectName: project.name, bugs: rows.length, responseMet: 0, responseBreached: 0, resolveMet: 0, resolveBreached: 0 };
        for (const row of rows) {
          bugs += 1;
          const severity = bySeverity.get(row.severity) ?? { severity: row.severity, bugs: 0, responseMet: 0, responseBreached: 0, resolveMet: 0, resolveBreached: 0 };
          severity.bugs += 1;
          const responseMetSample = row.firstResponseAt !== null && row.responseDue !== null && row.firstResponseAt <= row.responseDue;
          const responseBreachedSample = row.responseDue !== null && ((row.firstResponseAt === null && this.clock.now().toISOString() > row.responseDue) || (row.firstResponseAt !== null && row.firstResponseAt > row.responseDue));
          const resolveMetSample = row.closedAt !== null && row.resolveDue !== null && row.closedAt <= row.resolveDue;
          const resolveBreachedSample = row.resolveDue !== null && ((row.closedAt === null && this.clock.now().toISOString() > row.resolveDue) || (row.closedAt !== null && row.closedAt > row.resolveDue));
          if (row.firstResponseAt !== null) { responded += 1; responseMinutes += elapsedMinutes(row.createdAt, row.firstResponseAt); }
          if (row.closedAt !== null) { resolved += 1; resolveMinutes += elapsedMinutes(row.createdAt, row.closedAt); }
          if (responseMetSample) { responseMet += 1; counts.responseMet += 1; severity.responseMet += 1; }
          if (responseBreachedSample) { responseBreached += 1; counts.responseBreached += 1; severity.responseBreached += 1; }
          if (resolveMetSample) { resolveMet += 1; counts.resolveMet += 1; severity.resolveMet += 1; }
          if (resolveBreachedSample) { resolveBreached += 1; counts.resolveBreached += 1; severity.resolveBreached += 1; }
          bySeverity.set(row.severity, severity);
        }
        byProject.push(counts);
      } catch {
        // Reports omit projects unavailable during restore; inbox carries user-facing warnings.
      }
    }
    return { range: { from, to }, totals: { bugs, responded, resolved, responseMet, responseBreached, resolveMet, resolveBreached, avgResponseMinutes: responded === 0 ? null : responseMinutes / responded, avgResolveMinutes: resolved === 0 ? null : resolveMinutes / resolved }, byProject, bySeverity: [...bySeverity.values()].sort((a, b) => a.severity - b.severity) };
  }
}

function elapsedMinutes(start: string, end: string): number { return (Date.parse(end) - Date.parse(start)) / 60_000; }

function localDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
