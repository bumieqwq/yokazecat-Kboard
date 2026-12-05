import type { InboxQuery } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { InboxRepo, InboxRow } from "../repos/inbox-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import { projectSla } from "./sla-service.js";

export interface InboxItem {
  projectId: string;
  projectName: string;
  projectSlug: string;
  key: string;
  title: string;
  severity: number;
  statusId: string;
  statusName: string;
  responseDue: string | null;
  resolveDue: string | null;
  firstResponseAt: string | null;
  responseState: string | null;
  resolveState: string | null;
  state: string | null;
  updatedAt: string;
}

export interface InboxResult { items: InboxItem[]; warnings: Array<{ projectId: string; projectName: string; reason: string }>; }
interface CacheEntry { at: number; data: InboxResult; }
const TTL_MS = 5_000;

export class InboxService {
  private readonly cache = new Map<string, CacheEntry>();
  public constructor(
    private readonly registry: RegistryRepo,
    private readonly repo: InboxRepo,
    private readonly clock: Clock,
    bus?: EventBus,
  ) {
    bus?.subscribe((event) => {
      if (event.kind === "project.deleted" || event.kind === "workspace.restored") {
        this.cache.clear();
      }
    });
  }

  public list(query: InboxQuery): InboxResult {
    const { refresh, ...filters } = query;
    const cacheKey = JSON.stringify(filters);
    const now = this.clock.now().getTime();
    for (const [key, entry] of this.cache) {
      if (now - entry.at >= TTL_MS) this.cache.delete(key);
    }
    const cached = this.cache.get(cacheKey);
    if (refresh !== "1" && cached && now - cached.at < TTL_MS) return cached.data;

    const items: Array<{ item: InboxItem; closedAt: string | null }> = [];
    const warnings: InboxResult["warnings"] = [];
    for (const project of this.registry.list("active")) {
      if (filters.projectId && filters.projectId !== project.id) continue;
      try {
        for (const row of this.repo.listOpen(project.id, filters.state === "all")) {
          const item = mapItem(project, row, this.clock);
          if (filters.severity !== undefined && item.severity !== filters.severity) continue;
          if (filters.state === "overdue" && item.state !== "breached") continue;
          items.push({ item, closedAt: row.closedAt });
        }
      } catch (error: unknown) {
        warnings.push({ projectId: project.id, projectName: project.name, reason: error instanceof Error ? error.message : "读取项目失败" });
      }
    }
    items.sort((left, right) => {
      if ((left.closedAt === null) !== (right.closedAt === null)) return left.closedAt === null ? -1 : 1;
      return compareItems(left.item, right.item);
    });
    const result = { items: items.slice(0, Math.min(filters.limit, 500)).map(({ item }) => item), warnings };
    this.cache.set(cacheKey, { at: now, data: result });
    return result;
  }
}

function mapItem(project: { id: string; name: string; path: string }, row: InboxRow, clock: Clock): InboxItem {
  const sla = projectSla({ severity: row.severity, createdAt: row.createdAt, closedAt: row.closedAt, firstResponseAt: row.firstResponseAt, responseDue: row.responseDue, resolveDue: row.resolveDue }, clock);
  return { projectId: project.id, projectName: project.name, projectSlug: project.path.split(/[\\/]/).at(-1) ?? "", key: row.key, title: row.title, severity: row.severity, statusId: row.statusId, statusName: row.statusName, responseDue: sla.responseDue, resolveDue: sla.resolveDue, firstResponseAt: sla.firstResponseAt, responseState: sla.responseState, resolveState: sla.resolveState, state: sla.state, updatedAt: row.updatedAt };
}

function compareItems(left: InboxItem, right: InboxItem): number {
  const rank: Record<string, number> = { breached: 0, at_risk: 1, on_track: 2, met: 3 };
  const stateDifference = (rank[left.state ?? ""] ?? 4) - (rank[right.state ?? ""] ?? 4);
  if (stateDifference !== 0) return stateDifference;
  const leftDue = left.resolveDue ?? "9999";
  const rightDue = right.resolveDue ?? "9999";
  const dueDifference = leftDue.localeCompare(rightDue);
  return dueDifference !== 0 ? dueDifference : right.updatedAt.localeCompare(left.updatedAt);
}
