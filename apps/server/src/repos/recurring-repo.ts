import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type ItemKind,
  type Priority,
  type RecurringFrequency,
  type RecurringRuleDto,
} from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import type { ActivityRepo } from "./activity-repo.js";
import type { ItemRecord, ItemRow } from "./item-repo.js";
import { mapItem } from "./item-repo.js";
import type { ProjectDbRepo } from "./project-db.js";
import { syncBodyReferences } from "./reference-repo.js";

export interface CreateRecurringRuleInput {
  name: string;
  enabled?: boolean | undefined;
  frequency: RecurringFrequency;
  intervalValue?: number | undefined;
  dayOfWeek?: number | null | undefined;
  dayOfMonth?: number | null | undefined;
  nextRunAt?: string | null | undefined;
  sourceItemKey?: string | null | undefined;
  titleTemplate: string;
  kind?: ItemKind | undefined;
  statusId?: string | undefined;
  priority?: Priority | undefined;
  body?: string | undefined;
  checklist?: string[] | undefined;
}

export interface PatchRecurringRuleInput {
  name?: string | undefined;
  enabled?: boolean | undefined;
  frequency?: RecurringFrequency | undefined;
  intervalValue?: number | undefined;
  dayOfWeek?: number | null | undefined;
  dayOfMonth?: number | null | undefined;
  nextRunAt?: string | null | undefined;
  sourceItemKey?: string | null | undefined;
  titleTemplate?: string | undefined;
  kind?: ItemKind | undefined;
  statusId?: string | undefined;
  priority?: Priority | undefined;
  body?: string | undefined;
  checklist?: string[] | undefined;
}

interface RecurringRuleRow {
  id: string;
  name: string;
  enabled: number;
  frequency: RecurringFrequency;
  interval_value: number;
  day_of_week: number | null;
  day_of_month: number | null;
  next_run_at: string | null;
  last_run_at: string | null;
  source_item_id: string | null;
  source_item_key: string | null;
  title_template: string;
  kind: ItemKind;
  status_id: string;
  priority: Priority;
  body: string;
  checklist_json: string;
  created_at: string;
  updated_at: string;
}

export function computeNextRunAt(
  frequency: RecurringFrequency,
  intervalValue: number,
  dayOfWeek: number | null,
  dayOfMonth: number | null,
  fromDate: Date,
): string | null {
  if (frequency === "after_complete") return null;
  const step = Math.max(1, Math.floor(intervalValue));
  const next = new Date(fromDate.getTime());
  if (frequency === "daily") {
    next.setUTCDate(next.getUTCDate() + step);
    return next.toISOString();
  }
  if (frequency === "weekly") {
    if (dayOfWeek !== null && dayOfWeek >= 0 && dayOfWeek <= 6) {
      const currentDow = next.getUTCDay();
      let delta = (dayOfWeek - currentDow + 7) % 7;
      if (delta === 0) delta = 7 * step;
      else if (step > 1) delta += 7 * (step - 1);
      next.setUTCDate(next.getUTCDate() + delta);
    } else {
      next.setUTCDate(next.getUTCDate() + 7 * step);
    }
    return next.toISOString();
  }
  // monthly
  const targetDay = dayOfMonth !== null && dayOfMonth >= 1 && dayOfMonth <= 31
    ? dayOfMonth
    : next.getUTCDate();
  const year = next.getUTCFullYear();
  const month = next.getUTCMonth() + step;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const clampedDay = Math.min(targetDay, daysInMonth);
  const result = new Date(
    Date.UTC(
      year,
      month,
      clampedDay,
      next.getUTCHours(),
      next.getUTCMinutes(),
      next.getUTCSeconds(),
      0,
    ),
  );
  return result.toISOString();
}

export function renderTitleTemplate(template: string, nowIso: string): string {
  const date = new Date(nowIso);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const dateStr = `${yyyy}-${mm}-${dd}`;
  // ISO week
  const tmp = new Date(Date.UTC(yyyy, date.getUTCMonth(), date.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  const weekStr = `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  return template.replace(/\{\{date\}\}/g, dateStr).replace(/\{\{week\}\}/g, weekStr);
}

const SELECT_RULES_SQL = `
  SELECT r.*, i.key AS source_item_key
  FROM recurring_rules r
  LEFT JOIN items i ON i.id = r.source_item_id
`;

export class RecurringRepo {
  public constructor(
    private readonly projects: ProjectDbRepo,
    private readonly activities: ActivityRepo,
  ) {}

  public list(projectId: string): RecurringRuleDto[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(`${SELECT_RULES_SQL} ORDER BY r.created_at DESC, r.name ASC`)
        .all() as RecurringRuleRow[];
      return rows.map(mapRule);
    });
  }

  public get(projectId: string, ruleId: string): RecurringRuleDto {
    return this.projects.withConnection(projectId, (database) => {
      const row = database
        .prepare(`${SELECT_RULES_SQL} WHERE r.id=?`)
        .get(ruleId) as RecurringRuleRow | undefined;
      if (!row) throw ruleNotFound();
      return mapRule(row);
    });
  }

  public create(
    projectId: string,
    input: CreateRecurringRuleInput,
    now: string,
  ): RecurringRuleDto {
    return this.projects.transaction(projectId, (database) => {
      const statusId = input.statusId ?? "backlog";
      requireStatusExists(database, statusId);
      let sourceItemId: string | null = null;
      let checklist = input.checklist ?? [];
      if (input.sourceItemKey) {
        const source = database
          .prepare("SELECT id FROM items WHERE key=? AND archived_at IS NULL")
          .get(input.sourceItemKey) as { id: string } | undefined;
        if (!source) {
          throw new DomainError("ITEM_NOT_FOUND", "关联的来源条目不存在", {
            field: "sourceItemKey",
          });
        }
        sourceItemId = source.id;
        if (input.checklist === undefined) {
          const rows = database
            .prepare("SELECT content FROM checklist_items WHERE item_id=? ORDER BY position, id")
            .all(source.id) as Array<{ content: string }>;
          checklist = rows.map((entry) => entry.content);
        }
      }
      const intervalValue = input.intervalValue ?? 1;
      const dayOfWeek = input.dayOfWeek ?? null;
      const dayOfMonth = input.dayOfMonth ?? null;
      const nextRunAt =
        input.frequency === "after_complete"
          ? null
          : input.nextRunAt !== undefined
            ? input.nextRunAt
            : computeNextRunAt(
                input.frequency,
                intervalValue,
                dayOfWeek,
                dayOfMonth,
                new Date(now),
              );
      const id = randomUUID();
      database
        .prepare(
          `INSERT INTO recurring_rules(
             id, name, enabled, frequency, interval_value, day_of_week, day_of_month,
             next_run_at, last_run_at, source_item_id, title_template, kind, status_id,
             priority, body, checklist_json, created_at, updated_at
           ) VALUES(?,?,?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          input.name.trim(),
          input.enabled === false ? 0 : 1,
          input.frequency,
          intervalValue,
          dayOfWeek,
          dayOfMonth,
          nextRunAt,
          sourceItemId,
          input.titleTemplate.trim(),
          input.kind ?? "task",
          statusId,
          input.priority ?? 0,
          input.body ?? "",
          JSON.stringify(checklist),
          now,
          now,
        );
      const created = database
        .prepare(`${SELECT_RULES_SQL} WHERE r.id=?`)
        .get(id) as RecurringRuleRow;
      return mapRule(created);
    });
  }

  public patch(
    projectId: string,
    ruleId: string,
    input: PatchRecurringRuleInput,
    now: string,
  ): RecurringRuleDto {
    return this.projects.transaction(projectId, (database) => {
      const current = database
        .prepare(`${SELECT_RULES_SQL} WHERE r.id=?`)
        .get(ruleId) as RecurringRuleRow | undefined;
      if (!current) throw ruleNotFound();

      const nextStatusId = input.statusId ?? current.status_id;
      if (input.statusId !== undefined) {
        requireStatusExists(database, nextStatusId);
      }

      let nextSourceItemId = current.source_item_id;
      if (input.sourceItemKey !== undefined) {
        if (input.sourceItemKey === null) {
          nextSourceItemId = null;
        } else {
          const source = database
            .prepare("SELECT id FROM items WHERE key=? AND archived_at IS NULL")
            .get(input.sourceItemKey) as { id: string } | undefined;
          if (!source) {
            throw new DomainError("ITEM_NOT_FOUND", "关联的来源条目不存在", {
              field: "sourceItemKey",
            });
          }
          nextSourceItemId = source.id;
        }
      }

      const nextFrequency = input.frequency ?? current.frequency;
      const nextInterval = input.intervalValue ?? current.interval_value;
      const nextDow = input.dayOfWeek !== undefined ? input.dayOfWeek : current.day_of_week;
      const nextDom = input.dayOfMonth !== undefined ? input.dayOfMonth : current.day_of_month;
      const scheduleChanged =
        input.frequency !== undefined ||
        input.intervalValue !== undefined ||
        input.dayOfWeek !== undefined ||
        input.dayOfMonth !== undefined;

      let nextRunAt: string | null = current.next_run_at;
      if (nextFrequency === "after_complete") {
        nextRunAt = null;
      } else if (input.nextRunAt !== undefined) {
        nextRunAt = input.nextRunAt;
      } else if (scheduleChanged || nextRunAt === null) {
        nextRunAt = computeNextRunAt(
          nextFrequency,
          nextInterval,
          nextDow,
          nextDom,
          new Date(now),
        );
      }

      database
        .prepare(
          `UPDATE recurring_rules SET
             name=?, enabled=?, frequency=?, interval_value=?, day_of_week=?, day_of_month=?,
             next_run_at=?, source_item_id=?, title_template=?, kind=?, status_id=?,
             priority=?, body=?, checklist_json=?, updated_at=?
           WHERE id=?`,
        )
        .run(
          input.name !== undefined ? input.name.trim() : current.name,
          input.enabled !== undefined ? (input.enabled ? 1 : 0) : current.enabled,
          nextFrequency,
          nextInterval,
          nextDow,
          nextDom,
          nextRunAt,
          nextSourceItemId,
          input.titleTemplate !== undefined ? input.titleTemplate.trim() : current.title_template,
          input.kind ?? current.kind,
          nextStatusId,
          input.priority ?? current.priority,
          input.body ?? current.body,
          input.checklist !== undefined ? JSON.stringify(input.checklist) : current.checklist_json,
          now,
          ruleId,
        );

      const updated = database
        .prepare(`${SELECT_RULES_SQL} WHERE r.id=?`)
        .get(ruleId) as RecurringRuleRow;
      return mapRule(updated);
    });
  }

  public delete(projectId: string, ruleId: string): void {
    this.projects.transaction(projectId, (database) => {
      const result = database.prepare("DELETE FROM recurring_rules WHERE id=?").run(ruleId);
      if (result.changes === 0) throw ruleNotFound();
    });
  }

  public listDueRuleIds(projectId: string, now: string): string[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(
          `SELECT id FROM recurring_rules
           WHERE enabled=1 AND frequency<>'after_complete' AND next_run_at IS NOT NULL AND next_run_at<=?
           ORDER BY next_run_at ASC`,
        )
        .all(now) as Array<{ id: string }>;
      return rows.map((row) => row.id);
    });
  }

  public listAfterCompleteRuleIds(projectId: string, sourceItemId: string): string[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(
          `SELECT id FROM recurring_rules
           WHERE enabled=1 AND frequency='after_complete' AND source_item_id=?`,
        )
        .all(sourceItemId) as Array<{ id: string }>;
      return rows.map((row) => row.id);
    });
  }

  public triggerRule(
    projectId: string,
    ruleId: string,
    now: string,
    mode: "manual" | "scheduled" | "after_complete",
  ): { item: ItemRecord; rule: RecurringRuleDto } | null {
    return this.projects.transaction(projectId, (database, keyPrefix) => {
      const ruleRow = database
        .prepare(`${SELECT_RULES_SQL} WHERE r.id=?`)
        .get(ruleId) as RecurringRuleRow | undefined;
      if (!ruleRow) {
        if (mode === "manual") throw ruleNotFound();
        return null;
      }
      if (mode === "scheduled") {
        if (ruleRow.enabled !== 1 || !ruleRow.next_run_at || ruleRow.next_run_at > now) {
          return null;
        }
      }
      if (mode === "after_complete" && ruleRow.enabled !== 1) {
        return null;
      }

      const statusRow = database
        .prepare("SELECT id, category FROM statuses WHERE id=?")
        .get(ruleRow.status_id) as { id: string; category: string } | undefined;
      const fallbackStatus = statusRow ?? (database
        .prepare("SELECT id, category FROM statuses ORDER BY position LIMIT 1")
        .get() as { id: string; category: string });

      const seqRow = database
        .prepare("SELECT value FROM counters WHERE name='item_seq'")
        .get() as { value: number } | undefined;
      const seq = (seqRow?.value ?? 0) + 1;
      database.prepare("UPDATE counters SET value=? WHERE name='item_seq'").run(seq);

      const last = database
        .prepare(
          "SELECT rank FROM items WHERE status_id=? AND archived_at IS NULL ORDER BY rank DESC LIMIT 1",
        )
        .get(fallbackStatus.id) as { rank: string } | undefined;

      const itemId = randomUUID();
      const key = `${keyPrefix}-${seq}`;
      const title = renderTitleTemplate(ruleRow.title_template, now);
      const rank = rankBetween(last?.rank ?? null, null);
      const closedAt = fallbackStatus.category === "completed" ? now : null;
      const firstResponseAt = fallbackStatus.category === "started" ? now : null;

      database
        .prepare(
          `INSERT INTO items(
             id, seq, key, kind, title, body, status_id, priority, rank, version,
             created_at, updated_at, closed_at, first_response_at
           ) VALUES(?,?,?,?,?,?,?,?,?,1,?,?,?,?)`,
        )
        .run(
          itemId,
          seq,
          key,
          ruleRow.kind,
          title,
          ruleRow.body,
          fallbackStatus.id,
          ruleRow.priority,
          rank,
          now,
          now,
          closedAt,
          firstResponseAt,
        );

      syncBodyReferences(database, itemId, ruleRow.body, now);

      const checklist = parseChecklist(ruleRow.checklist_json);
      if (checklist.length > 0) {
        const insertCheck = database.prepare(
          "INSERT INTO checklist_items(id, item_id, content, done, position) VALUES(?,?,?,0,?)",
        );
        checklist.forEach((content, index) => {
          insertCheck.run(randomUUID(), itemId, content, index);
        });
      }

      const nextRunAt =
        ruleRow.frequency === "after_complete"
          ? null
          : computeNextRunAt(
              ruleRow.frequency,
              ruleRow.interval_value,
              ruleRow.day_of_week,
              ruleRow.day_of_month,
              new Date(now),
            );
      const nextSourceItemId =
        ruleRow.frequency === "after_complete" ? itemId : ruleRow.source_item_id;

      database
        .prepare(
          "UPDATE recurring_rules SET next_run_at=?, last_run_at=?, source_item_id=?, updated_at=? WHERE id=?",
        )
        .run(nextRunAt, now, nextSourceItemId, now, ruleId);

      this.activities.append(database, {
        projectId,
        itemId,
        actorType: "system",
        actorId: null,
        verb: "recurring.triggered",
        data: { ruleId, ruleName: ruleRow.name, key, mode },
        createdAt: now,
      });

      const createdItem = mapItem(
        database.prepare("SELECT * FROM items WHERE id=?").get(itemId) as ItemRow,
      );
      const updatedRule = mapRule(
        database.prepare(`${SELECT_RULES_SQL} WHERE r.id=?`).get(ruleId) as RecurringRuleRow,
      );
      return { item: createdItem, rule: updatedRule };
    });
  }
}

function parseChecklist(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function mapRule(row: RecurringRuleRow): RecurringRuleDto {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled === 1,
    frequency: row.frequency,
    intervalValue: row.interval_value,
    dayOfWeek: row.day_of_week,
    dayOfMonth: row.day_of_month,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    sourceItemId: row.source_item_id,
    sourceItemKey: row.source_item_key ?? null,
    titleTemplate: row.title_template,
    kind: row.kind,
    statusId: row.status_id,
    priority: row.priority,
    body: row.body,
    checklist: parseChecklist(row.checklist_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireStatusExists(database: Database.Database, statusId: string): void {
  const row = database.prepare("SELECT id FROM statuses WHERE id=?").get(statusId);
  if (!row) {
    throw new DomainError("VALIDATION_FAILED", "状态不存在", { field: "statusId" });
  }
}

function ruleNotFound(): DomainError {
  return new DomainError("RECURRING_RULE_NOT_FOUND", "周期任务规则不存在", { field: "id" });
}
