import {
  DomainError,
  type CalendarItemDto,
  type CalendarMilestoneDto,
  type CalendarQuery,
  type CalendarResponseDto,
  type Priority,
} from "@kboard/shared";
import type { CalendarRepo } from "../repos/calendar-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectStore } from "../repos/project-store.js";

/** 日历服务：提供单项目与跨项目工作区日期区间排期视图。 */
export class CalendarService {
  public constructor(
    private readonly repo: CalendarRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
  ) {}

  public getProjectCalendar(
    projectId: string,
    query: CalendarQuery,
  ): CalendarResponseDto {
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "pid" });
    }
    const meta = this.resolveProjectMeta(project.id, project.name, project.path);
    const slice = this.repo.queryProject(meta, {
      from: query.from,
      to: query.to,
      kind: query.kind,
      priority: query.priority as Priority | undefined,
      includeDone: query.includeDone === undefined ? true : query.includeDone === "true",
    });

    return {
      scope: "project",
      range: { from: query.from, to: query.to },
      items: slice.items,
      milestones: slice.milestones,
      unscheduled: slice.unscheduled,
      unscheduledCount: slice.unscheduledCount,
      warnings: [],
    };
  }

  public getWorkspaceCalendar(query: CalendarQuery): CalendarResponseDto {
    const allProjects = this.registry.list("active");
    const targets = query.projectId
      ? allProjects.filter((project) => project.id === query.projectId)
      : allProjects;

    const items: CalendarItemDto[] = [];
    const milestones: CalendarMilestoneDto[] = [];
    const unscheduled: CalendarItemDto[] = [];
    let unscheduledCount = 0;
    const warnings: Array<{ projectId: string; projectName: string; reason: string }> = [];

    const includeDone =
      query.includeDone === undefined ? true : query.includeDone === "true";

    for (const project of targets) {
      try {
        const meta = this.resolveProjectMeta(project.id, project.name, project.path);
        const slice = this.repo.queryProject(meta, {
          from: query.from,
          to: query.to,
          kind: query.kind,
          priority: query.priority as Priority | undefined,
          includeDone,
        });
        items.push(...slice.items);
        milestones.push(...slice.milestones);
        unscheduled.push(...slice.unscheduled);
        unscheduledCount += slice.unscheduledCount;
      } catch (error: unknown) {
        warnings.push({
          projectId: project.id,
          projectName: project.name,
          reason: error instanceof Error ? error.message : "读取项目失败",
        });
      }
    }

    items.sort((a, b) => {
      const aDate = a.startDate ?? a.dueDate ?? "";
      const bDate = b.startDate ?? b.dueDate ?? "";
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return a.key.localeCompare(b.key);
    });
    milestones.sort((a, b) => a.targetDate.localeCompare(b.targetDate));

    return {
      scope: "workspace",
      range: { from: query.from, to: query.to },
      items,
      milestones,
      unscheduled: unscheduled.slice(0, 80),
      unscheduledCount,
      warnings,
    };
  }

  private resolveProjectMeta(id: string, name: string, path: string) {
    let color = "#39C5BB";
    try {
      const opened = this.store.openByPathSync(path);
      color = opened.manifest.color ?? "#39C5BB";
    } catch {
      // 回退默认色
    }
    return { id, name, color };
  }
}
