import type {
  ModuleCreateInput,
  ModulePatchInput,
  ProjectModuleDto,
  ProjectModulesResponseDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { ModuleRepo } from "../repos/module-repo.js";

/** 项目功能模块树服务（L2）：编排多级模块目录管理与实时事件广播。 */
export class ModuleService {
  public constructor(
    private readonly repo: ModuleRepo,
    private readonly clock: Clock,
    private readonly bus: EventBus,
  ) {}

  public list(projectId: string): ProjectModulesResponseDto {
    return this.repo.list(projectId);
  }

  public create(projectId: string, input: ModuleCreateInput): ProjectModuleDto {
    const created = this.repo.create(projectId, input, this.clock.now().toISOString());
    this.bus.publish({
      projectId,
      kind: "module.updated",
      entityId: created.id,
      data: { action: "created", id: created.id, name: created.name },
    });
    return created;
  }

  public patch(projectId: string, moduleId: string, input: ModulePatchInput): ProjectModuleDto {
    const updated = this.repo.patch(projectId, moduleId, input, this.clock.now().toISOString());
    this.bus.publish({
      projectId,
      kind: "module.updated",
      entityId: updated.id,
      data: { action: "updated", id: updated.id, name: updated.name },
    });
    return updated;
  }

  public delete(projectId: string, moduleId: string): void {
    this.repo.delete(projectId, moduleId, this.clock.now().toISOString());
    this.bus.publish({
      projectId,
      kind: "module.updated",
      entityId: moduleId,
      data: { action: "deleted", id: moduleId },
    });
  }
}
