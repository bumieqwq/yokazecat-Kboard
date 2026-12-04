import { DomainError, type AgentChangeDto } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { AgentChangeRepo } from "../repos/agent-change-repo.js";
import type { ItemRecord } from "../repos/item-repo.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

export class AgentChangeService {
  public constructor(
    private readonly projects: ProjectDbRepo,
    private readonly registry: RegistryRepo,
    private readonly repo: AgentChangeRepo,
    private readonly clock: Clock,
    private readonly bus: EventBus,
    private readonly logger: { warn(fields: object, message: string): void } = {
      warn: () => undefined,
    },
  ) {}

  public list(options: { projectId?: string | undefined; limit?: number | undefined } = {}): AgentChangeDto[] {
    const limit = Math.max(1, Math.min(200, options.limit ?? 50));
    if (options.projectId) {
      const project = this.registry.get(options.projectId);
      if (!project || project.state === "missing") {
        throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
      }
      return this.projects.withConnection(project.id, (database) =>
        this.repo.list(database, project.id, project.name, limit),
      );
    }

    const activeProjects = this.registry.list("active");
    const collected: AgentChangeDto[] = [];
    for (const project of activeProjects) {
      try {
        const rows = this.projects.withConnection(project.id, (database) =>
          this.repo.list(database, project.id, project.name, limit),
        );
        collected.push(...rows);
      } catch (error: unknown) {
        this.logger.warn(
          { projectId: project.id, err: error },
          "failed to read agent changes for project",
        );
      }
    }
    collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return collected.slice(0, limit);
  }

  public rollback(
    projectId: string,
    changeId: string,
  ): { change: AgentChangeDto; item: ItemRecord } {
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
    }
    const now = this.clock.now().toISOString();
    const result = this.projects.transaction(projectId, (database) =>
      this.repo.rollback(database, projectId, project.name, changeId, now),
    );
    this.bus.publish({
      projectId,
      kind: "item.updated",
      entityId: result.item.id,
      data: {
        id: result.item.id,
        key: result.item.key,
        changed: ["rollback"],
        version: result.item.version,
      },
    });
    return result;
  }
}
