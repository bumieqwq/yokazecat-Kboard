import type { Clock } from "../infra/clock.js";
import type { ReleaseCreateInput, ReleasePatchInput, ReleaseRepo } from "../repos/release-repo.js";
import type { Actor } from "../types/actor.js";

export class ReleaseService {
  public constructor(
    private readonly releases: ReleaseRepo,
    private readonly clock: Clock,
  ) {}

  public list(projectId: string) {
    return this.releases.list(projectId);
  }

  public create(projectId: string, input: ReleaseCreateInput) {
    return this.releases.create(projectId, input, this.clock.now().toISOString());
  }

  public patch(projectId: string, id: string, input: ReleasePatchInput) {
    return this.releases.patch(projectId, id, input);
  }

  public release(projectId: string, id: string, actor: Actor = { type: "user" }) {
    return this.releases.release(projectId, id, this.clock.now().toISOString(), actor);
  }

  public changelog(projectId: string, id: string) {
    return this.releases.changelog(projectId, id);
  }
}
