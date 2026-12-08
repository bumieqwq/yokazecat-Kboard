import { computed, effectScope, ref, watch } from "vue";
import { kbApi } from "../api";
import type { GraphEdge, GraphNode, GraphProjectSummary, GraphResponse } from "../api/types";
import {
  buildVisibleGraph,
  collectSearchableNodes,
  computeDefaultExpandedProjects,
  computeHighlightState,
  createDefaultFilterState,
  isolateNodeSubgraph,
  type GraphColorBy,
  type GraphFilterState,
  type GraphHighlightMode,
  type GraphLayoutMode,
  type GraphSelection,
  type SearchableGraphNode,
} from "../views/graph/graphEngine";
import { loadGraphPrefs, saveGraphPrefs } from "../views/graph/graphStorage";
import type { GraphItemLabelMode } from "../views/graph/labelLayout";
import { graphSession } from "./graphSession";

const initialPrefs = loadGraphPrefs();

// 模块级会话单例：SPA 切页返回时完整保持星图数据、筛选、展开态、选中与子图隔离；刷新整页后重置
const loading = ref(false);
const error = ref("");
const raw = ref<GraphResponse | null>(null);
const allProjects = ref<GraphProjectSummary[]>([]);

const scopeMode = ref<"workspace" | "project">("workspace");
const selectedProjectId = ref<string | null>(null);
const filters = ref<GraphFilterState>({
  ...createDefaultFilterState(),
  includeArchived: initialPrefs.includeArchived,
  hideIsolated: initialPrefs.hideIsolated,
  showDocs: initialPrefs.showDocs,
  edgeKinds: [...initialPrefs.edgeKinds],
});
const colorBy = ref<GraphColorBy>(initialPrefs.colorBy);
const layoutMode = ref<GraphLayoutMode>(initialPrefs.layoutMode);
const highlightMode = ref<GraphHighlightMode>(initialPrefs.highlightMode);
const bloomEnabled = ref(initialPrefs.bloomEnabled);
const itemLabelMode = ref<GraphItemLabelMode>(initialPrefs.itemLabelMode);
const animateMotion = ref(initialPrefs.animateMotion);
const expandedProjectIds = ref<Set<string>>(new Set());
const selection = ref<GraphSelection>({ nodeId: null, edgeId: null });
const isolatedNodeId = ref<string | null>(null);

// 使用独立游离 effectScope(true) 持久同步偏好到 localStorage，
// 避免随 GraphView 组件卸载被销毁导致切页回来后 2D/3D 切换无法永久记录
const prefSyncScope = effectScope(true);
prefSyncScope.run(() => {
  watch(
    () => [
      graphSession.viewMode.value,
      colorBy.value,
      layoutMode.value,
      highlightMode.value,
      bloomEnabled.value,
      itemLabelMode.value,
      animateMotion.value,
      filters.value.includeArchived,
      filters.value.hideIsolated,
      filters.value.showDocs,
      filters.value.edgeKinds.join(","),
    ],
    () => {
      saveGraphPrefs({
        viewMode: graphSession.viewMode.value,
        colorBy: colorBy.value,
        layoutMode: layoutMode.value,
        highlightMode: highlightMode.value,
        bloomEnabled: bloomEnabled.value,
        itemLabelMode: itemLabelMode.value,
        animateMotion: animateMotion.value,
        includeArchived: filters.value.includeArchived,
        hideIsolated: filters.value.hideIsolated,
        showDocs: filters.value.showDocs,
        edgeKinds: [...filters.value.edgeKinds],
      });
    },
    { flush: "sync" },
  );
});

export function useGraph() {

  const activeProjectSummary = computed<GraphProjectSummary | null>(() => {
    if (!selectedProjectId.value) return null;
    const fromRaw = raw.value?.projects.find((p) => p.id === selectedProjectId.value);
    if (fromRaw) return fromRaw;
    return allProjects.value.find((p) => p.id === selectedProjectId.value) ?? null;
  });

  const baseVisibleGraph = computed(() => {
    if (!raw.value) {
      return {
        nodes: [] as GraphNode[],
        edges: [] as GraphEdge[],
        degreeById: new Map<string, number>(),
        blockedNodeIds: new Set<string>(),
      };
    }
    return buildVisibleGraph(raw.value, filters.value, expandedProjectIds.value);
  });

  const isolatedState = computed(() =>
    isolateNodeSubgraph(baseVisibleGraph.value, isolatedNodeId.value),
  );

  const visibleGraph = computed(() => isolatedState.value.result);

  const searchableNodes = computed<SearchableGraphNode[]>(() => {
    if (!raw.value) return [];
    return collectSearchableNodes(raw.value, filters.value, expandedProjectIds.value);
  });

  const isolatedNode = computed<GraphNode | null>(() => {
    if (!isolatedNodeId.value || !isolatedState.value.active) return null;
    return baseVisibleGraph.value.nodes.find((n) => n.id === isolatedNodeId.value) ?? null;
  });

  watch(
    () => [isolatedNodeId.value, baseVisibleGraph.value.nodes] as const,
    ([targetId, nodes]) => {
      if (targetId && nodes.length > 0 && !nodes.some((n) => n.id === targetId)) {
        isolatedNodeId.value = null;
      }
    },
  );

  const highlight = computed(() =>
    computeHighlightState(
      visibleGraph.value.nodes,
      visibleGraph.value.edges,
      selection.value,
      highlightMode.value,
    ),
  );

  const selectedEdge = computed<GraphEdge | null>(() => {
    if (!selection.value.edgeId) return null;
    return visibleGraph.value.edges.find((e) => e.id === selection.value.edgeId) ?? null;
  });

  async function load(
    options: { refresh?: boolean; preserveExpanded?: boolean; silent?: boolean } = {},
  ): Promise<void> {
    if (!options.silent) loading.value = true;
    error.value = "";
    try {
      const targetProjectId = scopeMode.value === "project" ? selectedProjectId.value : null;
      const result = await kbApi.graph.get({
        projectId: targetProjectId,
        includeArchived: filters.value.includeArchived,
        refresh: Boolean(options.refresh),
      });
      raw.value = result;
      graphSession.hasLoadedOnce.value = true;

      if (scopeMode.value === "workspace") {
        allProjects.value = result.projects;
      } else if (allProjects.value.length === 0) {
        const full = await kbApi.graph.get({ includeArchived: filters.value.includeArchived });
        allProjects.value = full.projects;
      }

      if (!options.preserveExpanded) {
        expandedProjectIds.value = computeDefaultExpandedProjects(result);
      } else if (result.scope === "project") {
        expandedProjectIds.value = new Set(result.projects.map((p) => p.id));
      }
    } catch (cause: unknown) {
      error.value = cause instanceof Error ? cause.message : "加载项目星图数据失败";
    } finally {
      if (!options.silent) loading.value = false;
    }
  }

  function toggleProjectExpanded(projectId: string): boolean {
    const next = new Set(expandedProjectIds.value);
    if (next.has(projectId)) {
      next.delete(projectId);
      expandedProjectIds.value = next;
      return false;
    }
    next.add(projectId);
    expandedProjectIds.value = next;
    return true;
  }

  function expandAllProjects(): void {
    if (!raw.value) return;
    expandedProjectIds.value = new Set(raw.value.projects.map((p) => p.id));
  }

  function collapseAllProjects(): void {
    expandedProjectIds.value = new Set();
    isolatedNodeId.value = null;
    clearSelection();
  }

  function selectNode(nodeId: string | null): void {
    selection.value = { nodeId, edgeId: null };
  }

  function selectEdge(edgeId: string | null): void {
    selection.value = { nodeId: null, edgeId };
  }

  function clearSelection(): void {
    selection.value = { nodeId: null, edgeId: null };
  }

  function setIsolatedNode(nodeId: string | null): void {
    isolatedNodeId.value = nodeId;
  }

  function toggleIsolateNode(nodeId: string): boolean {
    if (isolatedNodeId.value === nodeId) {
      isolatedNodeId.value = null;
      return false;
    }
    isolatedNodeId.value = nodeId;
    return true;
  }

  function resetFilters(): void {
    const keepArchived = filters.value.includeArchived;
    filters.value = { ...createDefaultFilterState(), includeArchived: keepArchived };
    isolatedNodeId.value = null;
    clearSelection();
  }

  return {
    loading,
    error,
    raw,
    allProjects,
    scopeMode,
    selectedProjectId,
    activeProjectSummary,
    filters,
    colorBy,
    layoutMode,
    highlightMode,
    bloomEnabled,
    itemLabelMode,
    animateMotion,
    expandedProjectIds,
    selection,
    isolatedNodeId,
    isolatedNode,
    baseVisibleGraph,
    visibleGraph,
    searchableNodes,
    highlight,
    selectedEdge,
    load,
    toggleProjectExpanded,
    expandAllProjects,
    collapseAllProjects,
    selectNode,
    selectEdge,
    clearSelection,
    setIsolatedNode,
    toggleIsolateNode,
    resetFilters,
  };
}
