import type {
  CalendarMilestoneDto,
  Priority,
  RoadmapCreateInput,
  RoadmapDetailDto,
  RoadmapDto,
  RoadmapListQuery,
  RoadmapListResponseDto,
  RoadmapPatchInput,
  WorkspaceRoadmapItemDto,
  WorkspaceRoadmapProjectSummaryDto,
  WorkspaceRoadmapQuery,
  WorkspaceRoadmapResponseDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import { EventBus } from "../infra/event-bus.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { RoadmapRepo } from "../repos/roadmap-repo.js";

/** 路线图服务：编排单项目多路线图与跨项目工作区总路线图。 */
export class RoadmapService {
  public constructor(
    private readonly repo: RoadmapRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly clock: Clock,
    private readonly bus: EventBus = new EventBus(),
  ) {}

  public list(projectId: string, query: RoadmapListQuery = {}): RoadmapListResponseDto {
    return this.repo.list(projectId, query);
  }

  public get(projectId: string, roadmapId: string): RoadmapDetailDto {
    return this.repo.get(projectId, roadmapId);
  }

  public create(projectId: string, input: RoadmapCreateInput): RoadmapDto {
    const now = this.clock.now().toISOString();
    const created = this.repo.create(projectId, input, now);
    this.bus.publish({
      projectId,
      kind: "roadmap.updated",
      entityId: created.id,
      data: { action: "created", roadmapId: created.id, name: created.name },
    });
    return created;
  }

  public patch(
    projectId: string,
    roadmapId: string,
    input: RoadmapPatchInput,
  ): RoadmapDto {
    const now = this.clock.now().toISOString();
    const updated = this.repo.patch(projectId, roadmapId, input, now);
    this.bus.publish({
      projectId,
      kind: "roadmap.updated",
      entityId: updated.id,
      data: { action: "updated", roadmapId: updated.id, name: updated.name },
    });
    return updated;
  }

  public delete(projectId: string, roadmapId: string): void {
    const now = this.clock.now().toISOString();
    this.repo.delete(projectId, roadmapId, now);
    this.bus.publish({
      projectId,
      kind: "roadmap.updated",
      entityId: roadmapId,
      data: { action: "deleted", roadmapId },
    });
  }

  public addItems(
    projectId: string,
    roadmapId: string,
    keys: string[],
  ): { added: number; skipped: number } {
    const now = this.clock.now().toISOString();
    const result = this.repo.addItems(projectId, roadmapId, keys, now);
    if (result.added > 0) {
      this.bus.publish({
        projectId,
        kind: "roadmap.updated",
        entityId: roadmapId,
        data: { action: "items_added", roadmapId, count: result.added },
      });
    }
    return result;
  }

  public removeItem(projectId: string, roadmapId: string, key: string): void {
    const now = this.clock.now().toISOString();
    const removed = this.repo.removeItem(projectId, roadmapId, key, now);
    if (removed) {
      this.bus.publish({
        projectId,
        kind: "roadmap.updated",
        entityId: roadmapId,
        data: { action: "item_removed", roadmapId, key },
      });
    }
  }

  public getWorkspaceRoadmap(
    query: WorkspaceRoadmapQuery = {},
  ): WorkspaceRoadmapResponseDto {
    const activeProjects = this.registry.list("active");
    const allowedIds = query.projectIds
      ? new Set(
          query.projectIds
            .split(",")
            .map((entry) => entry.trim())
            .filter(Boolean),
        )
      : null;

    const targetProjects = allowedIds
      ? activeProjects.filter((project) => allowedIds.has(project.id))
      : activeProjects;

    const projects: WorkspaceRoadmapProjectSummaryDto[] = [];
    const items: WorkspaceRoadmapItemDto[] = [];
    const milestones: CalendarMilestoneDto[] = [];
    const warnings: Array<{ projectId: string; projectName: string; reason: string }> = [];

    const includeDone =
      query.includeDone === undefined ? true : query.includeDone === "true";

    for (const project of targetProjects) {
      try {
        let color = "#39C5BB";
        let keyPrefix = "KB";
        try {
          const opened = this.store.openByPathSync(project.path);
          color = opened.manifest.color ?? "#39C5BB";
          keyPrefix = opened.manifest.keyPrefix ?? "KB";
        } catch {
          // 回退默认
        }
        const slice = this.repo.queryWorkspaceSlice(
          { id: project.id, name: project.name, keyPrefix, color },
          {
            priority: query.priority as Priority | undefined,
            kind: query.kind,
            statusCategory: query.statusCategory,
            q: query.q,
            onlyScheduled: query.onlyScheduled === "true",
            includeDone,
          },
        );
        projects.push(slice.summary);
        items.push(...slice.items);
        milestones.push(...slice.milestones);
      } catch (error: unknown) {
        warnings.push({
          projectId: project.id,
          projectName: project.name,
          reason: error instanceof Error ? error.message : "读取项目失败",
        });
      }
    }

    milestones.sort((a, b) => a.targetDate.localeCompare(b.targetDate));

    return {
      projects,
      items,
      milestones,
      warnings,
    };
  }
}
