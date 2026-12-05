import type {
  GraphEdgeDto,
  GraphItemNodeDto,
  GraphNodeDto,
  GraphProjectNodeDto,
  GraphProjectSummaryDto,
  GraphQuery,
  GraphResponseDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type {
  GraphRepo,
  GraphRepoExplicitRelationRow,
  GraphRepoItemRow,
} from "../repos/graph-repo.js";
import type { RelationService } from "./relation-service.js";

interface CacheEntry {
  at: number;
  data: GraphResponseDto;
}

interface CollectedProjectData {
  id: string;
  name: string;
  keyPrefix: string;
  color: string;
  state: "active" | "archived";
  archived: boolean;
  gitRepoPath: string | null;
  items: GraphRepoItemRow[];
  references: Array<{ sourceKey: string; targetKey: string; archived: boolean }>;
  explicitRelations: GraphRepoExplicitRelationRow[];
  archivedItemCount: number;
  summary: GraphProjectSummaryDto;
}

const EXPLICIT_KIND_LABEL: Record<"blocks" | "relates_to" | "duplicates" | "project_depends", string> = {
  blocks: "阻塞",
  relates_to: "关联",
  duplicates: "重复",
  project_depends: "项目依赖",
};

const TTL_MS = 5_000;
const MAX_TOTAL_NODES = 2_500;

export function projectNodeId(projectId: string): string {
  return `project:${projectId}`;
}

export function itemNodeId(projectId: string, key: string): string {
  return `item:${projectId}:${key}`;
}

/** 跨项目星图聚合服务：扇出项目库、构建节点/边集合、支持归档过滤与 5 秒短期缓存。 */
export class GraphService {
  private readonly cache = new Map<string, CacheEntry>();

  public constructor(
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly repo: GraphRepo,
    private readonly clock: Clock,
    private readonly relations?: RelationService,
    bus?: EventBus,
  ) {
    bus?.subscribe(() => {
      this.cache.clear();
    });
  }

  public invalidateCache(): void {
    this.cache.clear();
  }

  public getGraph(query: GraphQuery): GraphResponseDto {
    const includeArchived = query.includeArchived === "1";
    const projectIdFilter = query.projectId ?? null;
    const cacheKey = JSON.stringify({ projectIdFilter, includeArchived });
    const nowMs = this.clock.now().getTime();

    for (const [key, entry] of this.cache) {
      if (nowMs - entry.at >= TTL_MS) this.cache.delete(key);
    }
    const cached = this.cache.get(cacheKey);
    if (query.refresh !== "1" && cached && nowMs - cached.at < TTL_MS) {
      return cached.data;
    }

    const allRegistered = this.registry.all().filter((project) => project.state !== "missing");
    const archivedProjectCount = allRegistered.filter((p) => p.state === "archived").length;

    const targetProjects = allRegistered.filter((project) => {
      if (projectIdFilter) return project.id === projectIdFilter;
      return includeArchived ? true : project.state === "active";
    });

    const warnings: GraphResponseDto["warnings"] = [];
    const collected: CollectedProjectData[] = [];

    for (const project of targetProjects) {
      try {
        const opened = this.store.openByPathSync(project.path);
        const color = opened.manifest.color || "#39C5BB";
        const keyPrefix = opened.manifest.keyPrefix || project.name.slice(0, 3).toUpperCase();
        const projectArchived = project.state === "archived";
        const snapshot = this.repo.projectSnapshot(project.id, includeArchived || projectArchived);

        let openCount = 0;
        let completedCount = 0;
        for (const item of snapshot.items) {
          if (item.archived) continue;
          if (item.statusCategory === "completed") completedCount += 1;
          else if (item.statusCategory !== "canceled") openCount += 1;
        }

        const summary: GraphProjectSummaryDto = {
          id: project.id,
          name: project.name,
          keyPrefix,
          color,
          state: projectArchived ? "archived" : "active",
          archived: projectArchived,
          itemCount: snapshot.items.length,
          openCount,
          completedCount,
          statuses: snapshot.statuses,
          sprints: snapshot.sprints,
          releases: snapshot.releases,
          labels: snapshot.labels,
        };

        collected.push({
          id: project.id,
          name: project.name,
          keyPrefix,
          color,
          state: projectArchived ? "archived" : "active",
          archived: projectArchived,
          gitRepoPath: opened.manifest.git.enabled ? normalizePath(opened.manifest.git.repoPath) : null,
          items: snapshot.items,
          references: snapshot.references,
          explicitRelations: snapshot.explicitRelations,
          archivedItemCount: snapshot.archivedItemCount,
          summary,
        });
      } catch (error: unknown) {
        warnings.push({
          projectId: project.id,
          projectName: project.name,
          reason: error instanceof Error ? error.message : "读取项目星图数据失败",
        });
      }
    }

    const projectNodes: GraphProjectNodeDto[] = collected.map((project) => ({
      id: projectNodeId(project.id),
      nodeType: "project",
      projectId: project.id,
      name: project.name,
      keyPrefix: project.keyPrefix,
      color: project.color,
      state: project.state,
      archived: project.archived,
      itemCount: project.summary.itemCount,
      openCount: project.summary.openCount,
      completedCount: project.summary.completedCount,
      archivedItemCount: project.archivedItemCount,
    }));

    const remainingQuota = Math.max(0, MAX_TOTAL_NODES - projectNodes.length);
    const allItemNodes: GraphItemNodeDto[] = [];
    const includedItemIds = new Set<string>();
    const includedKeysByProject = new Map<string, Set<string>>();
    const uniqueKeyLookup = new Map<string, { projectId: string; nodeId: string; archived: boolean } | "ambiguous">();

    let totalItemCandidates = 0;
    for (const project of collected) {
      totalItemCandidates += project.items.length;
    }

    const perProjectBudget =
      totalItemCandidates > remainingQuota && collected.length > 0
        ? Math.max(10, Math.floor(remainingQuota / collected.length))
        : Number.MAX_SAFE_INTEGER;

    let truncated = false;
    for (const project of collected) {
      const keySet = new Set<string>();
      includedKeysByProject.set(project.id, keySet);
      const limit = Math.min(project.items.length, perProjectBudget);
      if (limit < project.items.length) truncated = true;

      for (let i = 0; i < limit; i += 1) {
        const item = project.items[i];
        if (!item) continue;
        if (allItemNodes.length >= remainingQuota) {
          truncated = true;
          break;
        }
        const id = itemNodeId(project.id, item.key);
        const archived = project.archived || item.archived;
        allItemNodes.push({
          id,
          nodeType: "item",
          projectId: project.id,
          projectName: project.name,
          projectColor: project.color,
          itemId: item.id,
          key: item.key,
          title: item.title,
          kind: item.kind,
          statusId: item.statusId,
          statusName: item.statusName,
          statusCategory: item.statusCategory,
          priority: item.priority,
          sprintId: item.sprintId,
          releaseId: item.releaseId,
          labelIds: item.labelIds,
          parentKey: item.parentKey,
          dueDate: item.dueDate,
          archived,
          updatedAt: item.updatedAt,
        });
        includedItemIds.add(id);
        keySet.add(item.key);

        const existingLookup = uniqueKeyLookup.get(item.key);
        if (existingLookup === undefined) {
          uniqueKeyLookup.set(item.key, { projectId: project.id, nodeId: id, archived });
        } else if (existingLookup !== "ambiguous" && existingLookup.projectId !== project.id) {
          uniqueKeyLookup.set(item.key, "ambiguous");
        }
      }
    }

    const edges: GraphEdgeDto[] = [];
    const seenEdges = new Set<string>();
    const addEdge = (edge: GraphEdgeDto): void => {
      if (seenEdges.has(edge.id)) return;
      seenEdges.add(edge.id);
      edges.push(edge);
    };

    const crossProjectPairs = new Set<string>();

    for (const project of collected) {
      const pNodeId = projectNodeId(project.id);
      const keySet = includedKeysByProject.get(project.id) ?? new Set<string>();

      for (const item of project.items) {
        if (!keySet.has(item.key)) continue;
        const currId = itemNodeId(project.id, item.key);
        const archived = project.archived || item.archived;

        if (item.parentKey && keySet.has(item.parentKey)) {
          const parentId = itemNodeId(project.id, item.parentKey);
          addEdge({
            id: `parent:${parentId}->${currId}`,
            source: parentId,
            target: currId,
            kind: "parent_child",
            projectId: project.id,
            archived,
            label: "父子任务",
          });
        } else {
          addEdge({
            id: `belongs:${pNodeId}->${currId}`,
            source: pNodeId,
            target: currId,
            kind: "belongs_to",
            projectId: project.id,
            archived,
            label: "所属项目",
          });
        }

        // Cross-project #KEY mentions resolved when the key uniquely identifies another project's item
        for (const mentioned of item.mentionedKeys) {
          if (keySet.has(mentioned)) continue;
          const resolved = uniqueKeyLookup.get(mentioned);
          if (!resolved || resolved === "ambiguous" || resolved.projectId === project.id) continue;
          addEdge({
            id: `ref:${currId}->${resolved.nodeId}`,
            source: currId,
            target: resolved.nodeId,
            kind: "reference",
            projectId: null,
            archived: archived || resolved.archived,
            label: `跨项目引用 #${mentioned}`,
          });
          const pairKey = [project.id, resolved.projectId].sort().join("::");
          crossProjectPairs.add(pairKey);
        }
      }

      for (const ref of project.references) {
        if (!keySet.has(ref.sourceKey) || !keySet.has(ref.targetKey)) continue;
        const srcId = itemNodeId(project.id, ref.sourceKey);
        const tgtId = itemNodeId(project.id, ref.targetKey);
        if (!includedItemIds.has(srcId) || !includedItemIds.has(tgtId)) continue;
        addEdge({
          id: `ref:${srcId}->${tgtId}`,
          source: srcId,
          target: tgtId,
          kind: "reference",
          projectId: project.id,
          archived: project.archived || ref.archived,
          label: `引用 #${ref.targetKey}`,
        });
      }

      for (const rel of project.explicitRelations) {
        if (!keySet.has(rel.sourceKey) || !keySet.has(rel.targetKey)) continue;
        const srcId = itemNodeId(project.id, rel.sourceKey);
        const tgtId = itemNodeId(project.id, rel.targetKey);
        if (!includedItemIds.has(srcId) || !includedItemIds.has(tgtId)) continue;
        addEdge({
          id: `explicit:proj:${rel.id}`,
          source: srcId,
          target: tgtId,
          kind: rel.kind,
          projectId: project.id,
          archived: project.archived || rel.archived,
          label: EXPLICIT_KIND_LABEL[rel.kind],
          explicit: true,
          relationId: rel.id,
          relationScope: "project",
          ...(rel.note ? { note: rel.note } : {}),
        });
      }
    }

    // 工作区显式跨项目连线（项目间依赖/关联 与 跨项目条目阻塞/关联/重复）
    if (this.relations && !projectIdFilter) {
      const projectById = new Map(collected.map((p) => [p.id, p]));
      const itemArchivedById = new Map(allItemNodes.map((n) => [n.id, n.archived]));
      for (const link of this.relations.listWorkspaceLinks()) {
        if (link.sourceType === "project" && link.targetType === "project") {
          const srcProj = projectById.get(link.sourceProjectId);
          const tgtProj = projectById.get(link.targetProjectId);
          if (!srcProj || !tgtProj) continue;
          addEdge({
            id: `explicit:ws:${link.id}`,
            source: projectNodeId(srcProj.id),
            target: projectNodeId(tgtProj.id),
            kind: link.kind,
            projectId: null,
            archived: srcProj.archived || tgtProj.archived,
            label: link.kind === "project_depends" ? "项目依赖" : "项目关联",
            explicit: true,
            relationId: link.id,
            relationScope: "workspace",
            ...(link.note ? { note: link.note } : {}),
          });
          continue;
        }
        if (
          link.sourceType === "item" &&
          link.targetType === "item" &&
          link.sourceItemKey &&
          link.targetItemKey
        ) {
          const srcId = itemNodeId(link.sourceProjectId, link.sourceItemKey);
          const tgtId = itemNodeId(link.targetProjectId, link.targetItemKey);
          if (!includedItemIds.has(srcId) || !includedItemIds.has(tgtId)) continue;
          addEdge({
            id: `explicit:ws:${link.id}`,
            source: srcId,
            target: tgtId,
            kind: link.kind,
            projectId: null,
            archived: Boolean(itemArchivedById.get(srcId) || itemArchivedById.get(tgtId)),
            label: `跨项目${EXPLICIT_KIND_LABEL[link.kind]}`,
            explicit: true,
            relationId: link.id,
            relationScope: "workspace",
            ...(link.note ? { note: link.note } : {}),
          });
        }
      }
    }

    // Project-to-project implicit links: shared git repoPath or cross-project item references
    if (!projectIdFilter) {
      const byRepo = new Map<string, CollectedProjectData[]>();
      for (const project of collected) {
        if (!project.gitRepoPath) continue;
        const list = byRepo.get(project.gitRepoPath);
        if (list) list.push(project);
        else byRepo.set(project.gitRepoPath, [project]);
      }
      for (const group of byRepo.values()) {
        if (group.length < 2) continue;
        for (let i = 0; i < group.length; i += 1) {
          for (let j = i + 1; j < group.length; j += 1) {
            const a = group[i];
            const b = group[j];
            if (!a || !b) continue;
            const [first, second] = a.id < b.id ? [a, b] : [b, a];
            addEdge({
              id: `projrel:${first.id}<->${second.id}`,
              source: projectNodeId(first.id),
              target: projectNodeId(second.id),
              kind: "project_related",
              projectId: null,
              archived: first.archived || second.archived,
              label: "共享 Git 仓库",
            });
          }
        }
      }

      const projectById = new Map(collected.map((p) => [p.id, p]));
      for (const pair of crossProjectPairs) {
        const [aId, bId] = pair.split("::");
        if (!aId || !bId) continue;
        const a = projectById.get(aId);
        const b = projectById.get(bId);
        if (!a || !b) continue;
        addEdge({
          id: `projrel:${aId}<->${bId}`,
          source: projectNodeId(aId),
          target: projectNodeId(bId),
          kind: "project_related",
          projectId: null,
          archived: a.archived || b.archived,
          label: "存在跨项目引用",
        });
      }
    }

    const totalArchivedItems = collected.reduce((sum, p) => sum + p.archivedItemCount, 0);
    const nodes: GraphNodeDto[] = [...projectNodes, ...allItemNodes];
    const result: GraphResponseDto = {
      scope: projectIdFilter ? "project" : "workspace",
      projects: collected.map((p) => p.summary),
      nodes,
      edges,
      stats: {
        projectCount: projectNodes.length,
        itemCount: allItemNodes.length,
        edgeCount: edges.length,
        archivedProjectCount,
        archivedItemCount: totalArchivedItems,
      },
      truncated,
      warnings,
    };

    this.cache.set(cacheKey, { at: nowMs, data: result });
    return result;
  }
}

function normalizePath(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
