import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { DomainError, type AutomationActionType, type AutomationTrigger } from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";
import type { FieldRepo } from "./field-repo.js";
import { ActivityRepo } from "./activity-repo.js";

export type RuleTrigger = AutomationTrigger;

export interface RuleAction {
  type: AutomationActionType;
  priority?: number;
  severity?: number;
  field?: string;
  value?: unknown;
  label?: string;
  body?: string;
  statusId?: string;
  templateId?: string;
  items?: string[];
}

export interface AutomationCondition {
  all: Array<{ field: string; op: string; value: unknown }>;
  withinHours?: number;
  staleDays?: number;
}

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  condition: AutomationCondition;
  actions: RuleAction[];
  position: number;
}

type RuleRow = {
  id: string;
  name: string;
  enabled: number;
  trigger: RuleTrigger;
  condition: string;
  actions: string;
  position: number;
};

export class AutomationRepo {
  public constructor(
    private readonly fields: FieldRepo,
    private readonly activities: ActivityRepo,
  ) {}

  public list(db: Database.Database): AutomationRule[] {
    return (
      db
        .prepare(
          "SELECT id,name,enabled,trigger,condition,actions,position FROM automation_rules ORDER BY position,name",
        )
        .all() as RuleRow[]
    ).map(parse);
  }

  public create(
    db: Database.Database,
    input: Omit<AutomationRule, "id">,
    now: string,
  ): AutomationRule {
    const rule = { id: randomUUID(), ...input };
    db.prepare(
      "INSERT INTO automation_rules(id,name,enabled,trigger,condition,actions,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      rule.id,
      rule.name,
      rule.enabled ? 1 : 0,
      rule.trigger,
      JSON.stringify(rule.condition),
      JSON.stringify(rule.actions),
      rule.position,
      now,
      now,
    );
    return rule;
  }

  public update(
    db: Database.Database,
    id: string,
    changes: Partial<Omit<AutomationRule, "id">>,
    now: string,
  ): AutomationRule {
    const old = this.list(db).find((r) => r.id === id);
    if (!old) throw new DomainError("RULE_NOT_FOUND", "自动化规则不存在", { field: "id" });
    const next = { ...old, ...changes };
    db.prepare(
      "UPDATE automation_rules SET name=?,enabled=?,trigger=?,condition=?,actions=?,position=?,updated_at=? WHERE id=?",
    ).run(
      next.name,
      next.enabled ? 1 : 0,
      next.trigger,
      JSON.stringify(next.condition),
      JSON.stringify(next.actions),
      next.position,
      now,
      id,
    );
    return next;
  }

  public delete(db: Database.Database, id: string): void {
    if (!db.prepare("DELETE FROM automation_rules WHERE id=?").run(id).changes) {
      throw new DomainError("RULE_NOT_FOUND", "自动化规则不存在", { field: "id" });
    }
  }

  public run(
    db: Database.Database,
    projectId: string,
    item: ItemRecord,
    trigger: RuleTrigger,
    changed: string[],
    now: string,
  ): void {
    for (const rule of this.list(db).filter((r) => r.enabled && r.trigger === trigger)) {
      if (!rule.condition.all.every((c) => matches(db, item, c, changed))) continue;
      this.executeRule(db, projectId, item, rule, now);
    }
  }

  public runScheduled(
    db: Database.Database,
    projectId: string,
    now: string,
  ): { matched: number; actionsRun: number; touchedKeys: string[] } {
    const scheduledRules = this.list(db).filter(
      (r) => r.enabled && (r.trigger === "schedule.due_soon" || r.trigger === "schedule.stale"),
    );
    if (scheduledRules.length === 0) {
      return { matched: 0, actionsRun: 0, touchedKeys: [] };
    }
    const candidates = (
      db
        .prepare(
          `SELECT i.*
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.archived_at IS NULL AND s.category NOT IN ('completed', 'canceled')
           ORDER BY i.updated_at ASC`,
        )
        .all() as ItemRow[]
    ).map(mapItem);

    const nowMs = Date.parse(now);
    const dedupSince = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const recentCheck = db.prepare(
      `SELECT 1 FROM activities
       WHERE project_id=? AND item_id=? AND verb='automation.ran' AND created_at>=?
         AND json_extract(data, '$.ruleId')=?
       LIMIT 1`,
    );

    let matched = 0;
    let actionsRun = 0;
    const touchedKeys = new Set<string>();

    for (const rule of scheduledRules) {
      for (const item of candidates) {
        if (!matchesSchedule(item, rule, nowMs)) continue;
        if (!rule.condition.all.every((c) => matches(db, item, c, []))) continue;
        if (recentCheck.get(projectId, item.id, dedupSince, rule.id)) continue;
        const ran = this.executeRule(db, projectId, item, rule, now);
        matched += 1;
        actionsRun += ran;
        touchedKeys.add(item.key);
      }
    }

    return { matched, actionsRun, touchedKeys: [...touchedKeys] };
  }

  private executeRule(
    db: Database.Database,
    projectId: string,
    item: ItemRecord,
    rule: AutomationRule,
    now: string,
  ): number {
    const summaries: string[] = [];
    for (const action of rule.actions) {
      if (action.type === "set_priority") {
        if (!Number.isInteger(action.priority) || action.priority! < 0 || action.priority! > 4) {
          throw invalidAction();
        }
        db.prepare("UPDATE items SET priority=? WHERE id=?").run(action.priority, item.id);
        item.priority = action.priority as ItemRecord["priority"];
        summaries.push(`priority=${action.priority}`);
      } else if (action.type === "set_field") {
        if (!action.field) throw invalidAction();
        this.fields.saveValues(db, item.id, { [action.field]: action.value }, now);
        summaries.push(`field:${action.field}`);
      } else if (action.type === "add_label") {
        if (!action.label?.trim()) throw invalidAction();
        let row = db
          .prepare("SELECT id FROM labels WHERE name=? COLLATE NOCASE")
          .get(action.label) as { id: string } | undefined;
        if (!row) {
          const id = randomUUID();
          db.prepare("INSERT INTO labels(id,name,color,created_at) VALUES(?,?,?,?)").run(
            id,
            action.label,
            "#808080",
            now,
          );
          row = { id };
        }
        db.prepare("INSERT OR IGNORE INTO item_labels(item_id,label_id) VALUES(?,?)").run(
          item.id,
          row.id,
        );
        summaries.push(`label:${action.label}`);
      } else if (action.type === "comment") {
        if (!action.body?.trim()) throw invalidAction();
        const id = randomUUID();
        db.prepare(
          "INSERT INTO comments(id,item_id,body,created_at,updated_at) VALUES(?,?,?,?,?)",
        ).run(id, item.id, action.body, now, now);
        summaries.push("comment");
      } else if (action.type === "set_severity") {
        if (
          item.kind !== "bug" ||
          !Number.isInteger(action.severity) ||
          action.severity! < 1 ||
          action.severity! > 4
        ) {
          throw invalidAction();
        }
        const policy = db
          .prepare("SELECT response_minutes,resolve_minutes FROM sla_policies WHERE severity=?")
          .get(action.severity) as { response_minutes: number; resolve_minutes: number } | undefined;
        const base = Date.parse(item.createdAt);
        const responseDue = policy
          ? new Date(base + policy.response_minutes * 60000).toISOString()
          : null;
        const resolveDue = policy
          ? new Date(base + policy.resolve_minutes * 60000).toISOString()
          : null;
        db.prepare(
          "UPDATE items SET severity=?,sla_response_due=?,sla_resolve_due=? WHERE id=?",
        ).run(action.severity, responseDue, resolveDue, item.id);
        item.severity = action.severity!;
        item.slaResponseDue = responseDue;
        item.slaResolveDue = resolveDue;
        summaries.push(`severity=${action.severity}`);
      } else if (action.type === "move_status") {
        if (!action.statusId?.trim()) throw invalidAction();
        const status = db
          .prepare("SELECT id, category FROM statuses WHERE id=?")
          .get(action.statusId) as { id: string; category: string } | undefined;
        if (!status) throw invalidAction();
        if (item.statusId !== status.id) {
          const last = db
            .prepare(
              "SELECT rank FROM items WHERE status_id=? AND archived_at IS NULL AND id<>? ORDER BY rank DESC LIMIT 1",
            )
            .get(status.id, item.id) as { rank: string } | undefined;
          const nextRank = rankBetween(last?.rank ?? null, null);
          const closedAt = status.category === "completed" ? (item.closedAt ?? now) : null;
          db.prepare(
            `UPDATE items SET status_id=?, rank=?, closed_at=?,
             first_response_at=CASE WHEN first_response_at IS NULL AND ?='started' THEN ? ELSE first_response_at END,
             updated_at=? WHERE id=?`,
          ).run(status.id, nextRank, closedAt, status.category, now, now, item.id);
          item.statusId = status.id;
          item.rank = nextRank;
          item.closedAt = closedAt;
        }
        summaries.push(`status=${status.id}`);
      } else if (action.type === "set_sprint_active") {
        const activeSprint = db
          .prepare("SELECT id FROM sprints WHERE status='active' ORDER BY created_at DESC LIMIT 1")
          .get() as { id: string } | undefined;
        if (activeSprint) {
          db.prepare("UPDATE items SET sprint_id=?, updated_at=? WHERE id=?").run(
            activeSprint.id,
            now,
            item.id,
          );
          item.sprintId = activeSprint.id;
          summaries.push(`sprint=${activeSprint.id}`);
        }
      } else if (action.type === "apply_template_checklist") {
        const checklistEntries = resolveChecklistEntries(db, action);
        if (checklistEntries.length > 0) {
          const existing = new Set(
            (
              db
                .prepare("SELECT content FROM checklist_items WHERE item_id=?")
                .all(item.id) as Array<{ content: string }>
            ).map((row) => row.content.trim()),
          );
          const maxPosRow = db
            .prepare("SELECT COALESCE(MAX(position), -1) AS maxPos FROM checklist_items WHERE item_id=?")
            .get(item.id) as { maxPos: number };
          let pos = maxPosRow.maxPos + 1;
          const insertStmt = db.prepare(
            "INSERT INTO checklist_items(id, item_id, content, done, position) VALUES(?,?,?,0,?)",
          );
          let added = 0;
          for (const entry of checklistEntries) {
            const clean = entry.trim();
            if (!clean || existing.has(clean)) continue;
            insertStmt.run(randomUUID(), item.id, clean, pos);
            existing.add(clean);
            pos += 1;
            added += 1;
          }
          summaries.push(`checklist:+${added}`);
        }
      }
    }
    this.activities.append(db, {
      projectId,
      itemId: item.id,
      actorType: "system",
      actorId: null,
      verb: "automation.ran",
      data: { ruleId: rule.id, rule: rule.name, actions: summaries },
      createdAt: now,
    });
    return summaries.length;
  }
}

function resolveChecklistEntries(db: Database.Database, action: RuleAction): string[] {
  if (Array.isArray(action.items) && action.items.length > 0) {
    return action.items.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
  }
  if (action.templateId) {
    const template = db
      .prepare("SELECT body FROM item_templates WHERE id=?")
      .get(action.templateId) as { body: string } | undefined;
    if (template?.body) {
      const lines = template.body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^-\s*(\[[ xX]\]\s*)?.+/.test(line))
        .map((line) => line.replace(/^-\s*(\[[ xX]\]\s*)?/, "").trim())
        .filter(Boolean);
      if (lines.length > 0) return lines;
    }
  }
  return [];
}

function matchesSchedule(item: ItemRecord, rule: AutomationRule, nowMs: number): boolean {
  if (rule.trigger === "schedule.due_soon") {
    if (!item.dueDate) return false;
    const withinHours =
      typeof rule.condition.withinHours === "number" && rule.condition.withinHours > 0
        ? rule.condition.withinHours
        : 24;
    const dueMs = Date.parse(`${item.dueDate}T23:59:59.999Z`);
    if (!Number.isFinite(dueMs)) return false;
    return dueMs <= nowMs + withinHours * 60 * 60 * 1000;
  }
  if (rule.trigger === "schedule.stale") {
    const staleDays =
      typeof rule.condition.staleDays === "number" && rule.condition.staleDays > 0
        ? rule.condition.staleDays
        : 7;
    const updatedMs = Date.parse(item.updatedAt);
    if (!Number.isFinite(updatedMs)) return false;
    return nowMs - updatedMs >= staleDays * 24 * 60 * 60 * 1000;
  }
  return false;
}

function parse(r: RuleRow): AutomationRule {
  const parsedCondition = JSON.parse(r.condition) as Partial<AutomationCondition>;
  return {
    id: r.id,
    name: r.name,
    enabled: r.enabled === 1,
    trigger: r.trigger,
    condition: {
      all: Array.isArray(parsedCondition.all) ? parsedCondition.all : [],
      ...(typeof parsedCondition.withinHours === "number"
        ? { withinHours: parsedCondition.withinHours }
        : {}),
      ...(typeof parsedCondition.staleDays === "number"
        ? { staleDays: parsedCondition.staleDays }
        : {}),
    },
    actions: JSON.parse(r.actions) as RuleAction[],
    position: r.position,
  };
}

function matches(
  db: Database.Database,
  item: ItemRecord,
  c: { field: string; op: string; value: unknown },
  changed: string[],
): boolean {
  if (c.field.startsWith("custom.")) {
    const key = c.field.slice(7);
    if (changed.length && !changed.includes(key)) return false;
    const row = db
      .prepare(
        "SELECT f.type,v.value FROM item_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE v.item_id=? AND f.key=?",
      )
      .get(item.id, key) as { type: string; value: string | null } | undefined;
    const value = row?.type === "number" && row.value !== null ? Number(row.value) : (row?.value ?? null);
    return compare(value, c.op, c.value);
  }
  const v =
    c.field === "kind"
      ? item.kind
      : c.field === "priority"
        ? item.priority
        : c.field === "severity"
          ? item.severity
          : c.field === "statusId"
            ? item.statusId
            : c.field === "estimatePts"
              ? item.estimatePts
              : null;
  return compare(v, c.op, c.value);
}

function compare(a: unknown, op: string, b: unknown): boolean {
  if (op === "eq") return a === b;
  if (op === "neq") return a !== b;
  if (op === "in") return Array.isArray(b) && b.includes(a);
  if (typeof a !== "number" || typeof b !== "number") return false;
  return op === "gt" ? a > b : op === "gte" ? a >= b : op === "lt" ? a < b : op === "lte" ? a <= b : false;
}

function invalidAction(): DomainError {
  return new DomainError("VALIDATION_FAILED", "自动化动作无效", { field: "actions" });
}
