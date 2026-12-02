import type { Clock } from "../infra/clock.js";
import type { SprintCreateInput, SprintPatchInput, SprintRepo } from "../repos/sprint-repo.js";
import type { Actor } from "../types/actor.js";

export class SprintService {
  public constructor(
    private readonly sprints: SprintRepo,
    private readonly clock: Clock,
  ) {}

  public list(projectId: string) {
    return this.sprints.list(projectId);
  }

  public create(projectId: string, input: SprintCreateInput) {
    return this.sprints.create(projectId, input, this.clock.now().toISOString());
  }

  public patch(projectId: string, id: string, input: SprintPatchInput) {
    return this.sprints.patch(projectId, id, input);
  }

  public start(projectId: string, id: string, actor: Actor = { type: "user" }) {
    return this.sprints.start(projectId, id, this.clock.now().toISOString(), actor);
  }

  public complete(projectId: string, id: string, carryTo: string | null, actor: Actor = { type: "user" }) {
    return this.sprints.complete(projectId, id, carryTo, this.clock.now().toISOString(), actor);
  }

  public burndown(projectId: string, id: string) {
    return this.sprints.burndown(projectId, id, this.clock.now());
  }
}
