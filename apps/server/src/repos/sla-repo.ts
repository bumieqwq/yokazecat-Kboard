import type Database from "better-sqlite3";
import type { SlaPolicy } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export class SlaRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}
  public listPolicies(projectId: string): SlaPolicy[] {
    return this.projects.transaction(projectId, (db) => this.readPolicies(db));
  }
  public updatePolicy(projectId: string, policy: SlaPolicy): void {
    this.projects.transaction(projectId, (db) => {
      db.prepare("UPDATE sla_policies SET response_minutes=?,resolve_minutes=? WHERE severity=?").run(policy.responseMinutes, policy.resolveMinutes, policy.severity);
    });
  }
  public policies(db: Database.Database): SlaPolicy[] { return this.readPolicies(db); }
  public markFirstResponse(db: Database.Database, itemId: string, now: string): void {
    db.prepare("UPDATE items SET first_response_at=COALESCE(first_response_at, ?) WHERE id=? AND kind='bug' AND severity IS NOT NULL").run(now, itemId);
  }
  public overdue(projectId: string, now: string): Array<{ key: string; responseDue: string | null; resolveDue: string | null }> {
    return this.projects.transaction(projectId, (db) => db.prepare("SELECT key,sla_response_due AS responseDue,sla_resolve_due AS resolveDue FROM items WHERE kind='bug' AND severity IS NOT NULL AND closed_at IS NULL AND archived_at IS NULL AND ((first_response_at IS NULL AND sla_response_due < ?) OR sla_resolve_due < ?) ORDER BY CASE WHEN first_response_at IS NULL AND sla_response_due < ? THEN sla_response_due ELSE sla_resolve_due END").all(now, now, now) as Array<{ key: string; responseDue: string | null; resolveDue: string | null }>);
  }
  private readPolicies(db: Database.Database): SlaPolicy[] {
    return (db.prepare("SELECT severity,response_minutes AS responseMinutes,resolve_minutes AS resolveMinutes FROM sla_policies ORDER BY severity").all() as SlaPolicy[]);
  }
}
