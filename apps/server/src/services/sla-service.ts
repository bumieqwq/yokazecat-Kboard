import type { SlaPolicy } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { SlaRepo } from "../repos/sla-repo.js";

export class SlaService {
  public constructor(
    private readonly repo: SlaRepo,
    private readonly clock: Clock,
  ) {}

  public listPolicies(projectId: string): SlaPolicy[] {
    return this.repo.listPolicies(projectId);
  }

  public updatePolicy(projectId: string, policy: SlaPolicy): SlaPolicy {
    this.repo.updatePolicy(projectId, policy);
    return policy;
  }

  public overdue(projectId: string): Array<{ key: string; responseDue: string | null; resolveDue: string | null }> {
    return this.repo.overdue(projectId, this.clock.now().toISOString());
  }
}

export interface SlaPolicyValue { severity: number; responseMinutes: number; resolveMinutes: number; }
export interface SlaFields { severity: number | null; createdAt: string; closedAt: string | null; firstResponseAt: string | null; responseDue: string | null; resolveDue: string | null; }
export interface SlaProjection { severity: number | null; responseDue: string | null; resolveDue: string | null; firstResponseAt: string | null; responseState: "breached" | "at_risk" | "on_track" | "met" | null; resolveState: "breached" | "at_risk" | "on_track" | "met" | null; state: "breached" | "at_risk" | "on_track" | "met" | null; }

const MINUTE_MS = 60_000;
const RISK_FRACTION = 0.25;

export function calculateDueDates(createdAt: string, policy: SlaPolicyValue): { responseDue: string; resolveDue: string } {
  const start = Date.parse(createdAt);
  return { responseDue: new Date(start + policy.responseMinutes * MINUTE_MS).toISOString(), resolveDue: new Date(start + policy.resolveMinutes * MINUTE_MS).toISOString() };
}

export function projectSla(fields: SlaFields, clock: Clock): SlaProjection {
  if (fields.severity === null || fields.responseDue === null || fields.resolveDue === null) return { severity: null, responseDue: null, resolveDue: null, firstResponseAt: null, responseState: null, resolveState: null, state: null };
  const now = clock.now().getTime();
  const responseState = stateFor(fields.createdAt, fields.responseDue, fields.firstResponseAt, now);
  const resolveState = stateFor(fields.createdAt, fields.resolveDue, fields.closedAt, now);
  const order = ["met", "on_track", "at_risk", "breached"] as const;
  const state = order[Math.max(order.indexOf(responseState), order.indexOf(resolveState))] ?? "on_track";
  return { severity: fields.severity, responseDue: fields.responseDue, resolveDue: fields.resolveDue, firstResponseAt: fields.firstResponseAt, responseState, resolveState, state };
}

function stateFor(createdAt: string, dueAt: string, completedAt: string | null, now: number): "breached" | "at_risk" | "on_track" | "met" {
  const due = Date.parse(dueAt);
  if (completedAt !== null) return Date.parse(completedAt) < due ? "met" : "breached";
  if (now > due) return "breached";
  const remaining = due - now;
  const duration = due - Date.parse(createdAt);
  return remaining > 0 && remaining <= duration * RISK_FRACTION ? "at_risk" : "on_track";
}
