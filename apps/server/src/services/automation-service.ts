import { AUTOMATION_TRIGGERS, DomainError, type AutomationActionType } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import {
  AutomationRepo,
  type AutomationRule,
  type RuleAction,
  type RuleTrigger,
} from "../repos/automation-repo.js";

export type { AutomationRule, RuleAction, RuleTrigger };

const ALLOWED_ACTIONS: ReadonlySet<AutomationActionType> = new Set([
  "set_priority",
  "set_severity",
  "set_field",
  "add_label",
  "comment",
  "move_status",
  "set_sprint_active",
  "apply_template_checklist",
]);

const ALLOWED_TRIGGERS: ReadonlySet<string> = new Set(AUTOMATION_TRIGGERS);

export class AutomationService {
  public constructor(
    private readonly projects: ProjectDbRepo,
    private readonly repo: AutomationRepo,
    private readonly clock: Clock,
    private readonly bus?: EventBus,
  ) {}

  public list(pid: string): AutomationRule[] {
    return this.projects.transaction(pid, (db) => this.repo.list(db));
  }

  public create(
    pid: string,
    input: {
      name: string;
      trigger: RuleTrigger;
      condition?: AutomationRule["condition"];
      actions: RuleAction[];
      enabled?: boolean;
      position?: number;
    },
  ): AutomationRule {
    validate(input);
    return this.projects.transaction(pid, (db) =>
      this.repo.create(
        db,
        {
          name: input.name,
          trigger: input.trigger,
          condition: input.condition ?? { all: [] },
          actions: input.actions,
          enabled: input.enabled ?? true,
          position: input.position ?? 0,
        },
        this.clock.now().toISOString(),
      ),
    );
  }

  public patch(
    pid: string,
    id: string,
    changes: Partial<Omit<AutomationRule, "id">>,
  ): AutomationRule {
    if (changes.trigger && !ALLOWED_TRIGGERS.has(changes.trigger)) {
      throw invalid("trigger");
    }
    if (changes.actions) {
      if (changes.actions.length > 3) throw invalid("actions");
      for (const action of changes.actions) {
        if (!ALLOWED_ACTIONS.has(action.type)) throw invalid("actions");
      }
    }
    return this.projects.transaction(pid, (db) =>
      this.repo.update(db, id, changes, this.clock.now().toISOString()),
    );
  }

  public delete(pid: string, id: string): void {
    this.projects.transaction(pid, (db) => this.repo.delete(db, id));
  }

  public runScheduled(pid: string): { matched: number; actionsRun: number } {
    const now = this.clock.now().toISOString();
    const result = this.projects.transaction(pid, (db) =>
      this.repo.runScheduled(db, pid, now),
    );
    if (result.touchedKeys.length > 0 && this.bus) {
      this.bus.publish({
        projectId: pid,
        kind: "item.updated",
        entityId: pid,
        data: { keys: result.touchedKeys, source: "automation.scheduled" },
      });
    }
    return { matched: result.matched, actionsRun: result.actionsRun };
  }

  public runScheduledAll(
    registry: RegistryRepo,
    logger: { error(fields: object, message: string): void } = { error: () => undefined },
  ): { matched: number; actionsRun: number } {
    let matched = 0;
    let actionsRun = 0;
    for (const project of registry.list("active")) {
      try {
        const res = this.runScheduled(project.id);
        matched += res.matched;
        actionsRun += res.actionsRun;
      } catch (error: unknown) {
        logger.error(
          { projectId: project.id, err: error },
          "scheduled automation run failed",
        );
      }
    }
    return { matched, actionsRun };
  }
}

function validate(v: {
  name: string;
  trigger: RuleTrigger;
  condition?: AutomationRule["condition"];
  actions: RuleAction[];
}): void {
  if (!v.name.trim() || !ALLOWED_TRIGGERS.has(v.trigger) || v.actions.length > 3) {
    throw invalid("body");
  }
  for (const a of v.actions) {
    if (!ALLOWED_ACTIONS.has(a.type)) throw invalid("actions");
  }
  if (v.condition && !Array.isArray(v.condition.all)) throw invalid("condition");
}

function invalid(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "自动化规则无效", { field });
}
