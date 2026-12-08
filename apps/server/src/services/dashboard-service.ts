import type {
  DashboardItemDto,
  DashboardTodayDto,
  DashboardTodayQuery,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { DashboardRepo } from "../repos/dashboard-repo.js";

interface CacheEntry {
  at: number;
  data: DashboardTodayDto;
}

const TTL_MS = 5_000;

/** 跨项目今日聚焦聚合服务：扇出所有活跃项目并在 5 秒内做内存缓存。 */
export class DashboardService {
  private readonly cache = new Map<string, CacheEntry>();

  public constructor(
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly repo: DashboardRepo,
    private readonly clock: Clock,
    bus?: EventBus,
  ) {
    bus?.subscribe((event) => {
      if (event.kind === "project.deleted" || event.kind === "workspace.restored") {
        this.cache.clear();
      }
    });
  }

  public today(
    query: DashboardTodayQuery,
    allowedProjectIds: readonly string[] | "*" = "*",
  ): DashboardTodayDto {
    const { refresh, ...filters } = query;
    const scopeKey = allowedProjectIds === "*" ? "*" : [...allowedProjectIds].sort().join(",");
    const cacheKey = JSON.stringify({ ...filters, scopeKey });
    const nowDate = this.clock.now();
    const nowMs = nowDate.getTime();
    for (const [key, entry] of this.cache) {
      if (nowMs - entry.at >= TTL_MS) this.cache.delete(key);
    }
    const cached = this.cache.get(cacheKey);
    if (refresh !== "1" && cached && nowMs - cached.at < TTL_MS) {
      return cached.data;
    }

    const todayStr = formatLocalDate(nowDate);
    const weekEndDate = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 6);
    const weekEndStr = formatLocalDate(weekEndDate);

    const overdue: DashboardItemDto[] = [];
    const dueToday: DashboardItemDto[] = [];
    const dueThisWeek: DashboardItemDto[] = [];
    const inProgress: DashboardItemDto[] = [];
    const highPriority: DashboardItemDto[] = [];
    const projectStatuses: DashboardTodayDto["projectStatuses"] = {};
    const warnings: DashboardTodayDto["warnings"] = [];

    const allowedSet = allowedProjectIds === "*" ? null : new Set(allowedProjectIds);
    const activeProjects = this.registry
      .list("active")
      .filter(
        (project) =>
          (!filters.projectId || project.id === filters.projectId) &&
          (!allowedSet || allowedSet.has(project.id)),
      );

    for (const project of activeProjects) {
      try {
        const opened = this.store.openByPathSync(project.path);
        const color = opened.manifest.color ?? "#39C5BB";
        const snapshot = this.repo.projectOpenItems(project.id);
        projectStatuses[project.id] = snapshot.statuses;

        for (const row of snapshot.items) {
          const item: DashboardItemDto = {
            projectId: project.id,
            projectName: project.name,
            projectColor: color,
            key: row.key,
            title: row.title,
            kind: row.kind,
            statusId: row.statusId,
            statusName: row.statusName,
            statusCategory: row.statusCategory,
            priority: row.priority,
            dueDate: row.dueDate,
            updatedAt: row.updatedAt,
          };
          if (item.dueDate !== null) {
            if (item.dueDate < todayStr) overdue.push(item);
            else if (item.dueDate === todayStr) dueToday.push(item);
            else if (item.dueDate <= weekEndStr) dueThisWeek.push(item);
          }
          if (item.statusCategory === "started") {
            inProgress.push(item);
          }
          if (item.priority === 1 || item.priority === 2) {
            highPriority.push(item);
          }
        }
      } catch (error: unknown) {
        warnings.push({
          projectId: project.id,
          projectName: project.name,
          reason: error instanceof Error ? error.message : "读取项目失败",
        });
      }
    }

    overdue.sort(compareByDueAndPriority);
    dueToday.sort(compareByPriorityAndUpdated);
    dueThisWeek.sort(compareByDueAndPriority);
    inProgress.sort(compareByPriorityAndUpdated);
    highPriority.sort(compareByPriorityAndDue);

    const cap = Math.min(200, Math.max(1, filters.limit));
    const result: DashboardTodayDto = {
      date: todayStr,
      summary: {
        activeProjects: activeProjects.length,
        overdueCount: overdue.length,
        dueTodayCount: dueToday.length,
        dueWeekCount: dueThisWeek.length,
        inProgressCount: inProgress.length,
        highPriorityCount: highPriority.length,
      },
      groups: {
        overdue: overdue.slice(0, cap),
        dueToday: dueToday.slice(0, cap),
        dueThisWeek: dueThisWeek.slice(0, cap),
        inProgress: inProgress.slice(0, cap),
        highPriority: highPriority.slice(0, cap),
      },
      projectStatuses,
      warnings,
    };
    this.cache.set(cacheKey, { at: nowMs, data: result });
    return result;
  }
}

function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function priorityRank(priority: number): number {
  return priority === 0 ? 99 : priority;
}

function compareByDueAndPriority(a: DashboardItemDto, b: DashboardItemDto): number {
  const dueDiff = (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  if (dueDiff !== 0) return dueDiff;
  return compareByPriorityAndUpdated(a, b);
}

function compareByPriorityAndDue(a: DashboardItemDto, b: DashboardItemDto): number {
  const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
  if (pDiff !== 0) return pDiff;
  const dueDiff = (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  return dueDiff !== 0 ? dueDiff : b.updatedAt.localeCompare(a.updatedAt);
}

function compareByPriorityAndUpdated(a: DashboardItemDto, b: DashboardItemDto): number {
  const pDiff = priorityRank(a.priority) - priorityRank(b.priority);
  return pDiff !== 0 ? pDiff : b.updatedAt.localeCompare(a.updatedAt);
}
