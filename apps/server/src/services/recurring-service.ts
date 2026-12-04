import type { RecurringRuleDto } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { ItemRecord } from "../repos/item-repo.js";
import type {
  CreateRecurringRuleInput,
  PatchRecurringRuleInput,
  RecurringRepo,
} from "../repos/recurring-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

export class RecurringService {
  public constructor(
    private readonly repo: RecurringRepo,
    private readonly registry: RegistryRepo,
    private readonly clock: Clock,
    private readonly bus: EventBus,
    private readonly logger: { error(fields: object, message: string): void } = {
      error: () => undefined,
    },
  ) {}

  public list(projectId: string): RecurringRuleDto[] {
    return this.repo.list(projectId);
  }

  public get(projectId: string, ruleId: string): RecurringRuleDto {
    return this.repo.get(projectId, ruleId);
  }

  public create(projectId: string, input: CreateRecurringRuleInput): RecurringRuleDto {
    return this.repo.create(projectId, input, this.clock.now().toISOString());
  }

  public patch(
    projectId: string,
    ruleId: string,
    input: PatchRecurringRuleInput,
  ): RecurringRuleDto {
    return this.repo.patch(projectId, ruleId, input, this.clock.now().toISOString());
  }

  public delete(projectId: string, ruleId: string): void {
    this.repo.delete(projectId, ruleId);
  }

  public runNow(
    projectId: string,
    ruleId: string,
  ): { item: ItemRecord; rule: RecurringRuleDto } {
    const result = this.repo.triggerRule(
      projectId,
      ruleId,
      this.clock.now().toISOString(),
      "manual",
    );
    if (!result) {
      throw new Error("Unexpected null result for manual recurring run");
    }
    this.publishCreated(projectId, result.item);
    return result;
  }

  public runDueForProject(projectId: string): ItemRecord[] {
    const now = this.clock.now().toISOString();
    const dueIds = this.repo.listDueRuleIds(projectId, now);
    const created: ItemRecord[] = [];
    for (const ruleId of dueIds) {
      const result = this.repo.triggerRule(projectId, ruleId, now, "scheduled");
      if (result) {
        this.publishCreated(projectId, result.item);
        created.push(result.item);
      }
    }
    return created;
  }

  public runDueAll(): number {
    const projects = this.registry.list("active");
    let count = 0;
    for (const project of projects) {
      try {
        count += this.runDueForProject(project.id).length;
      } catch (error: unknown) {
        this.logger.error(
          { projectId: project.id, err: error },
          "recurring due check failed",
        );
      }
    }
    return count;
  }

  public triggerAfterComplete(projectId: string, itemId: string): ItemRecord[] {
    const now = this.clock.now().toISOString();
    const ruleIds = this.repo.listAfterCompleteRuleIds(projectId, itemId);
    const created: ItemRecord[] = [];
    for (const ruleId of ruleIds) {
      const result = this.repo.triggerRule(projectId, ruleId, now, "after_complete");
      if (result) {
        this.publishCreated(projectId, result.item);
        created.push(result.item);
      }
    }
    return created;
  }

  private publishCreated(projectId: string, item: ItemRecord): void {
    this.bus.publish({
      projectId,
      kind: "item.created",
      entityId: item.id,
      data: { id: item.id, key: item.key, title: item.title },
    });
  }
}
