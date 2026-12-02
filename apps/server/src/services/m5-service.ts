import type { Clock } from "../infra/clock.js";
import type { M5Repo, MilestoneInput } from "../repos/m5-repo.js";
import type { Actor } from "../types/actor.js";

export class M5Service {
  public constructor(private readonly repo: M5Repo, private readonly clock: Clock) {}
  public milestones(projectId: string, releaseId?: string) { const rows = this.repo.milestones(projectId); return releaseId === undefined ? rows : rows.filter((row) => row.releaseId === releaseId); }
  public createMilestone(projectId: string, input: MilestoneInput, actor: Actor = { type: "user" }) { return this.repo.createMilestone(projectId, input, this.clock.now().toISOString(), actor); }
  public patchMilestone(projectId: string, id: string, input: MilestoneInput, actor: Actor = { type: "user" }) { return this.repo.patchMilestone(projectId, id, input, this.clock.now().toISOString(), actor); }
  public deleteMilestone(projectId: string, id: string, actor: Actor = { type: "user" }) { return this.repo.deleteMilestone(projectId, id, actor); }
  public velocity(projectId: string) { return this.repo.velocity(projectId); }
  public throughput(projectId: string, from: string, to: string) { return this.repo.throughput(projectId, from, to); }
  public distribution(projectId: string) { return this.repo.distribution(projectId); }
}
