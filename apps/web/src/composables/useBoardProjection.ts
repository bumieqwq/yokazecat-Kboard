import type { BoardColumn, CustomField, Item, ItemKind, Label, Priority, ProjectModule } from "../api/types";
import { collectSubtreeIds } from "../utils/moduleTree";

export type BoardGroupBy = "status" | "priority" | "sprint" | `field:${string}`;
export type BoardSwimlaneBy = "none" | "priority" | "kind" | "label" | "release";
export type BoardSortBy = "manual" | "priority" | "dueDate" | "updatedAt";

export interface BoardFilters {
  q: string;
  kind: ItemKind | null;
  priority: Priority | null;
  labelId: string | null;
  sprintId: string | null;
  releaseId: string | null;
  moduleId?: string | null;
  overdueOnly: boolean;
}

export interface NamedOption {
  id: string;
  name: string;
}

export interface BoardProjectionMeta {
  sprints: NamedOption[];
  releases: NamedOption[];
  labels: Label[];
  selectFields: CustomField[];
  modules?: readonly ProjectModule[];
  nowMs?: number;
}

export interface BoardSwimlane {
  id: string;
  label: string;
  count: number;
  columns: BoardColumn[];
}

const PRIORITY_COLUMNS: Array<{ id: string; value: Priority; name: string; color: string }> = [
  { id: "priority:1", value: 1, name: "紧急", color: "#E5484D" },
  { id: "priority:2", value: 2, name: "高", color: "#E5A23B" },
  { id: "priority:3", value: 3, name: "中", color: "#3B82F6" },
  { id: "priority:4", value: 4, name: "低", color: "#43A779" },
  { id: "priority:0", value: 0, name: "无优先级", color: "#8A8F98" },
];

const KIND_LABELS: Record<ItemKind, string> = {
  bug: "缺陷",
  task: "任务",
  feature: "功能",
  story: "用户故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};

export function createDefaultBoardFilters(): BoardFilters {
  return {
    q: "",
    kind: null,
    priority: null,
    labelId: null,
    sprintId: null,
    releaseId: null,
    moduleId: null,
    overdueOnly: false,
  };
}

export function hasActiveBoardFilters(filters: BoardFilters): boolean {
  return Boolean(
    filters.q.trim() ||
      filters.kind !== null ||
      filters.priority !== null ||
      filters.labelId !== null ||
      filters.sprintId !== null ||
      filters.releaseId !== null ||
      (filters.moduleId !== undefined && filters.moduleId !== null) ||
      filters.overdueOnly,
  );
}

export function isItemOverdue(item: Item, nowMs = Date.now()): boolean {
  if (item.closedAt) return false;
  if (item.dueDate) {
    const dueEnd = Date.parse(`${item.dueDate.slice(0, 10)}T23:59:59`);
    if (Number.isFinite(dueEnd) && nowMs > dueEnd) return true;
  }
  const slaDue = item.slaResolveDue ?? item.slaResponseDue;
  if (slaDue) {
    const slaMs = Date.parse(slaDue);
    if (Number.isFinite(slaMs) && nowMs > slaMs) return true;
  }
  return false;
}

export function filterBoardItems(
  items: readonly Item[],
  filters: BoardFilters,
  nowMs = Date.now(),
  modules?: readonly ProjectModule[],
): Item[] {
  const q = filters.q.trim().toLowerCase();
  const allowedModuleIds =
    filters.moduleId && filters.moduleId !== "__unassigned__"
      ? modules && modules.length > 0
        ? collectSubtreeIds(modules, filters.moduleId)
        : new Set<string>([filters.moduleId])
      : null;
  return items.filter((item) => {
    if (q) {
      const hitKey = item.key.toLowerCase().includes(q);
      const hitTitle = item.title.toLowerCase().includes(q);
      const hitBody = (item.body ?? "").toLowerCase().includes(q);
      if (!hitKey && !hitTitle && !hitBody) return false;
    }
    if (filters.kind !== null && item.kind !== filters.kind) return false;
    if (filters.priority !== null && item.priority !== filters.priority) return false;
    if (filters.sprintId !== null && item.sprintId !== filters.sprintId) return false;
    if (filters.releaseId !== null && item.releaseId !== filters.releaseId) return false;
    if (filters.moduleId === "__unassigned__") {
      if (item.moduleId) return false;
    } else if (allowedModuleIds) {
      if (!item.moduleId || !allowedModuleIds.has(item.moduleId)) return false;
    }
    if (filters.labelId !== null && !(item.labels ?? []).some((l) => l.id === filters.labelId)) {
      return false;
    }
    if (filters.overdueOnly && !isItemOverdue(item, nowMs)) return false;
    return true;
  });
}

export function sortBoardItems(items: readonly Item[], sortBy: BoardSortBy): Item[] {
  if (sortBy === "manual") return [...items];
  const copy = [...items];
  if (sortBy === "priority") {
    const weight = (p: Priority) => (p === 0 ? 99 : p);
    copy.sort((a, b) => weight(a.priority) - weight(b.priority) || a.rank.localeCompare(b.rank));
  } else if (sortBy === "dueDate") {
    copy.sort((a, b) => {
      if (!a.dueDate && !b.dueDate) return a.rank.localeCompare(b.rank);
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  } else if (sortBy === "updatedAt") {
    copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return copy;
}

export function buildProjectedColumns(
  statusColumns: readonly BoardColumn[],
  groupBy: BoardGroupBy,
  filters: BoardFilters,
  sortBy: BoardSortBy,
  meta: BoardProjectionMeta,
): BoardColumn[] {
  const nowMs = meta.nowMs ?? Date.now();
  const filteredByStatus = statusColumns.map((col) => {
    const items = sortBoardItems(filterBoardItems(col.items, filters, nowMs, meta.modules), sortBy);
    return { ...col, items, count: items.length };
  });

  if (groupBy === "status") {
    return filteredByStatus;
  }

  const allItems = sortBoardItems(
    filterBoardItems(
      statusColumns.flatMap((col) => col.items),
      filters,
      nowMs,
      meta.modules,
    ),
    sortBy,
  );

  if (groupBy === "priority") {
    return PRIORITY_COLUMNS.map((entry, idx) => {
      const items = allItems.filter((item) => item.priority === entry.value);
      return {
        id: entry.id,
        name: entry.name,
        category: "started",
        color: entry.color,
        position: idx,
        wipLimit: null,
        isDefault: false,
        count: items.length,
        items,
      };
    });
  }

  if (groupBy === "sprint") {
    const buckets: BoardColumn[] = [
      {
        id: "sprint:none",
        name: "未分配迭代",
        category: "backlog",
        color: "#8A8F98",
        position: 0,
        wipLimit: null,
        isDefault: false,
        count: 0,
        items: [],
      },
      ...meta.sprints.map((sprint, idx) => ({
        id: `sprint:${sprint.id}`,
        name: sprint.name,
        category: "started" as const,
        color: "#39C5BB",
        position: idx + 1,
        wipLimit: null,
        isDefault: false,
        count: 0,
        items: [] as Item[],
      })),
    ];
    const map = new Map(buckets.map((col) => [col.id, col]));
    for (const item of allItems) {
      const key = item.sprintId && map.has(`sprint:${item.sprintId}`) ? `sprint:${item.sprintId}` : "sprint:none";
      const target = map.get(key);
      if (target) {
        target.items.push(item);
        target.count += 1;
      }
    }
    return buckets;
  }

  if (groupBy.startsWith("field:")) {
    const fieldKey = groupBy.slice(6);
    const field = meta.selectFields.find((f) => f.key === fieldKey);
    const options = field?.options ?? [];
    const buckets: BoardColumn[] = [
      {
        id: `field:${fieldKey}:__none__`,
        name: "未设置",
        category: "backlog",
        color: "#8A8F98",
        position: 0,
        wipLimit: null,
        isDefault: false,
        count: 0,
        items: [],
      },
      ...options.map((opt, idx) => ({
        id: `field:${fieldKey}:${opt}`,
        name: opt,
        category: "started" as const,
        color: "#39C5BB",
        position: idx + 1,
        wipLimit: null,
        isDefault: false,
        count: 0,
        items: [] as Item[],
      })),
    ];
    const map = new Map(buckets.map((col) => [col.id, col]));
    for (const item of allItems) {
      const raw = item.customFieldValues?.[fieldKey];
      const bucketKey = raw && map.has(`field:${fieldKey}:${raw}`) ? `field:${fieldKey}:${raw}` : `field:${fieldKey}:__none__`;
      const target = map.get(bucketKey);
      if (target) {
        target.items.push(item);
        target.count += 1;
      }
    }
    return buckets;
  }

  return filteredByStatus;
}

export function buildSwimlanes(
  columns: readonly BoardColumn[],
  swimlaneBy: BoardSwimlaneBy,
  meta: BoardProjectionMeta,
): BoardSwimlane[] {
  if (swimlaneBy === "none") return [];

  const allItems = columns.flatMap((col) => col.items);
  const laneDefs: Array<{ id: string; label: string; match: (item: Item) => boolean }> = [];

  if (swimlaneBy === "priority") {
    for (const p of PRIORITY_COLUMNS) {
      laneDefs.push({ id: p.id, label: `优先级 · ${p.name}`, match: (item) => item.priority === p.value });
    }
  } else if (swimlaneBy === "kind") {
    for (const [kind, label] of Object.entries(KIND_LABELS) as Array<[ItemKind, string]>) {
      laneDefs.push({ id: `kind:${kind}`, label: `类型 · ${label}`, match: (item) => item.kind === kind });
    }
  } else if (swimlaneBy === "label") {
    for (const label of meta.labels) {
      laneDefs.push({
        id: `label:${label.id}`,
        label: `标签 · ${label.name}`,
        match: (item) => (item.labels ?? []).some((l) => l.id === label.id),
      });
    }
    laneDefs.push({
      id: "label:__none__",
      label: "无标签",
      match: (item) => (item.labels ?? []).length === 0,
    });
  } else if (swimlaneBy === "release") {
    for (const release of meta.releases) {
      laneDefs.push({
        id: `release:${release.id}`,
        label: `版本 · ${release.name}`,
        match: (item) => item.releaseId === release.id,
      });
    }
    laneDefs.push({
      id: "release:__none__",
      label: "未分配版本",
      match: (item) => !item.releaseId,
    });
  }

  return laneDefs
    .map((lane) => {
      const laneColumns = columns.map((col) => {
        const matched = col.items.filter(lane.match);
        return { ...col, items: matched, count: matched.length };
      });
      const count = laneColumns.reduce((sum, col) => sum + col.count, 0);
      return { id: lane.id, label: lane.label, count, columns: laneColumns };
    })
    .filter((lane) => lane.count > 0 || allItems.length === 0);
}
