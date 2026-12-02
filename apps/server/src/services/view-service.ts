import type { Clock } from "../infra/clock.js";
import type { ViewRepo, ViewInput } from "../repos/view-repo.js";
import type { ViewQuerySchema } from "@kboard/shared";

export class ViewService {
  public constructor(private readonly views: ViewRepo, private readonly clock: Clock) {}
  public list(projectId: string) { return this.views.list(projectId); }
  public create(projectId: string, name: string, query: ReturnType<typeof ViewQuerySchema.parse>) {
    return this.views.create(projectId, name, query, this.clock.now().toISOString());
  }
  public patch(projectId: string, id: string, input: ViewInput) {
    return this.views.patch(projectId, id, input, this.clock.now().toISOString());
  }
  public delete(projectId: string, id: string): void { this.views.delete(projectId, id); }
}
