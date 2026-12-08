<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { GraphEdge, GraphEdgeKind, GraphNode } from "../api/types";
import EmptyState from "../components/EmptyState.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import KbIcon from "../components/KbIcon.vue";
import { clearSpatialSnapshot, graphSession } from "../composables/graphSession";
import { useGraph } from "../composables/useGraph";
import { useGraphRealtime } from "../composables/useGraphRealtime";
import { useTheme } from "../composables/useTheme";
import { downloadBlob } from "../utils/fileDownload";
import { ALL_EDGE_KINDS, buildModuleColorLegend } from "./graph/graphEngine";
import GraphCanvas2D from "./graph/components/GraphCanvas2D.vue";
import GraphCanvas3D from "./graph/components/GraphCanvas3D.vue";
import GraphContextMenu, { type GraphContextAction } from "./graph/components/GraphContextMenu.vue";
import GraphDataTable from "./graph/components/GraphDataTable.vue";
import GraphEdgePanel from "./graph/components/GraphEdgePanel.vue";
import GraphFilterDrawer from "./graph/components/GraphFilterDrawer.vue";
import GraphProjectDrawer from "./graph/components/GraphProjectDrawer.vue";
import GraphSidePanel from "./graph/components/GraphSidePanel.vue";
import GraphToolbar from "./graph/components/GraphToolbar.vue";
import GraphTooltipCard, { type GraphHoverState } from "./graph/components/GraphTooltipCard.vue";
import type { GraphDragBannerState } from "./graph/sceneHelpers";
import "./graph/graph-layout.css";

interface GraphCanvasHandle {
  focusNode: (nodeId: string, overrideRightInset?: number) => void;
  focusEdge: (edgeId: string, overrideRightInset?: number) => void;
  resetCamera: () => void;
  fitToView: (overrideRightInset?: number) => void;
  zoomBy: (factor: number) => void;
  togglePinNode: (nodeId: string) => boolean;
  unpinAllNodes: () => number;
  isNodePinned: (nodeId: string) => boolean;
  exportPng: () => Promise<Blob | null>;
}

const route = useRoute();
const router = useRouter();
const message = useMessage();
const theme = useTheme();
const graph = useGraph();
const realtime = useGraphRealtime(() =>
  graph.load({ refresh: true, preserveExpanded: true, silent: true }),
);

const stageRef = ref<HTMLDivElement | null>(null);
const stageWidth = ref(960);
const stageHeight = ref(640);
const hoverState = ref<GraphHoverState | null>(null);
const dragBanner = ref<GraphDragBannerState | null>(null);
const pinnedCount = ref(0);
let stageResizeObserver: ResizeObserver | null = null;

const canvas3dRef = ref<GraphCanvasHandle | null>(null);
const canvas2dRef = ref<GraphCanvasHandle | null>(null);
const viewMode = graphSession.viewMode;
const webglFallbackNotice = ref("");
const exportingPng = ref(false);
const deletingEdge = ref(false);
const activePanel = graphSession.activePanel;
const activeProjectNode = graphSession.activeProjectNode;
const drawerProjectId = graphSession.drawerProjectId;
const drawerItem = graphSession.drawerItem;
const contextMenu = ref<{ show: boolean; x: number; y: number; node: GraphNode | null }>({
  show: false,
  x: 0,
  y: 0,
  node: null,
});

const activeCanvas = computed<GraphCanvasHandle | null>(() =>
  viewMode.value === "3d" ? canvas3dRef.value : viewMode.value === "2d" ? canvas2dRef.value : null,
);

const sidePanelOpen = computed(() => activePanel.value !== null);
const sidePanelWidth = computed(() => (activePanel.value === "item" ? 440 : 340));
const canvasRightInset = computed(() => (sidePanelOpen.value ? sidePanelWidth.value : 0));
const sidePanelTitle = computed(() => {
  switch (activePanel.value) {
    case "filter":
      return "星图筛选与显示";
    case "project":
      return activeProjectNode.value?.name ?? "项目概览";
    case "item":
      return drawerItem.value ? `条目详情 · ${drawerItem.value.key}` : "条目详情";
    case "edge":
      return "关系连线详情";
    default:
      return "";
  }
});

const workspaceStyle = computed(() => ({
  "--kb-graph-panel-offset": sidePanelOpen.value ? `${sidePanelWidth.value}px` : "0px",
}));

const activeFilterCount = computed(() => {
  const f = graph.filters.value;
  let count = 0;
  if (f.kinds.length > 0) count += 1;
  if (f.statusCategories.length > 0) count += 1;
  if (f.priorities.length > 0) count += 1;
  if (f.sprintId) count += 1;
  if (f.releaseId) count += 1;
  if (f.labelId) count += 1;
  if (f.moduleId) count += 1;
  if (f.roadmapId) count += 1;
  if (f.showDocs) count += 1;
  if (f.hideIsolated) count += 1;
  if (f.onlyBlockedChain) count += 1;
  if (f.edgeKinds.length < ALL_EDGE_KINDS.length) count += 1;
  return count;
});

interface GraphLegendEntry {
  key: string;
  label: string;
  color: string;
  kinds: readonly GraphEdgeKind[];
}

const GRAPH_LEGEND_ENTRIES: readonly GraphLegendEntry[] = [
  { key: "blocks", label: "阻塞", color: "#fb7185", kinds: ["blocks"] },
  { key: "relates_to", label: "显式关联", color: "#38bdf8", kinds: ["relates_to"] },
  { key: "parent_child", label: "父子", color: "#39c5bb", kinds: ["parent_child"] },
  { key: "reference", label: "#KEY 引用", color: "#f5b841", kinds: ["reference"] },
  { key: "doc_link", label: "文档关联", color: "#c084fc", kinds: ["doc_link"] },
  { key: "project_links", label: "项目依赖/联系", color: "#a78bfa", kinds: ["project_depends", "project_related"] },
  { key: "duplicates", label: "重复", color: "#f472b6", kinds: ["duplicates"] },
  { key: "belongs_to", label: "隶属", color: "#94a3b8", kinds: ["belongs_to"] },
];

const activeEdgeKindSet = computed(() => new Set<GraphEdgeKind>(graph.filters.value.edgeKinds));
const moduleColorLegend = computed(() =>
  graph.colorBy.value === "module"
    ? buildModuleColorLegend(
        graph.allProjects.value,
        graph.visibleGraph.value.nodes,
        theme.isDark.value,
      )
    : [],
);

function isLegendEntryActive(entry: GraphLegendEntry): boolean {
  return entry.kinds.some((k) => activeEdgeKindSet.value.has(k));
}

function toggleLegendEntry(entry: GraphLegendEntry): void {
  const next = new Set<GraphEdgeKind>(graph.filters.value.edgeKinds);
  const currentlyActive = isLegendEntryActive(entry);
  for (const kind of entry.kinds) {
    if (currentlyActive) next.delete(kind);
    else next.add(kind);
  }
  graph.filters.value = { ...graph.filters.value, edgeKinds: Array.from(next) };
}

function handleUnpinAll(): void {
  const released = activeCanvas.value?.unpinAllNodes() ?? 0;
  pinnedCount.value = 0;
  if (released > 0) {
    message.info(`已解除 ${released} 个节点的坐标固定`);
  }
}

const nodeById = computed(() => new Map(graph.visibleGraph.value.nodes.map((n) => [n.id, n])));
const searchableById = computed(
  () => new Map(graph.searchableNodes.value.map((entry) => [entry.node.id, entry])),
);

const activePanelNodeId = computed<string | null>(() => {
  if (activePanel.value === "project" && activeProjectNode.value) {
    return activeProjectNode.value.id;
  }
  if (activePanel.value === "item" && drawerProjectId.value && drawerItem.value) {
    return `item:${drawerProjectId.value}:${drawerItem.value.key}`;
  }
  return null;
});

const isActivePanelIsolated = computed(() =>
  Boolean(activePanelNodeId.value && graph.isolatedNodeId.value === activePanelNodeId.value),
);

const isolatedNodeLabel = computed(() => {
  const node = graph.isolatedNode.value;
  if (!node) return "";
  if (node.nodeType === "project") return node.name;
  if (node.nodeType === "doc") return node.title;
  return node.key;
});

const activeProjectExplicitLinks = computed(() => {
  const proj = activeProjectNode.value;
  if (!proj || !graph.raw.value) return [];
  return graph.raw.value.edges.filter(
    (edge) =>
      edge.explicit &&
      edge.relationScope === "workspace" &&
      (edge.source === proj.id || edge.target === proj.id) &&
      edge.source.startsWith("project:") &&
      edge.target.startsWith("project:"),
  );
});

async function handleDeleteEdge(edge: GraphEdge): Promise<void> {
  if (!edge.explicit || !edge.relationId || deletingEdge.value) return;
  deletingEdge.value = true;
  try {
    if (edge.relationScope === "workspace") {
      await kbApi.graph.removeLink(edge.relationId);
    } else if (edge.projectId) {
      await kbApi.relations.removeProjectRelation(edge.projectId, edge.relationId);
    }
    message.success("已删除显式连线");
    graph.clearSelection();
    closeSidePanel();
    await graph.load({ refresh: true, preserveExpanded: true, silent: true });
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除连线失败");
  } finally {
    deletingEdge.value = false;
  }
}

async function handleCreateProjectLink(payload: {
  targetProjectId: string;
  kind: "project_depends" | "relates_to";
}): Promise<void> {
  const proj = activeProjectNode.value;
  if (!proj) return;
  try {
    await kbApi.graph.createLink({
      sourceType: "project",
      sourceProjectId: proj.projectId,
      targetType: "project",
      targetProjectId: payload.targetProjectId,
      kind: payload.kind,
    });
    message.success(payload.kind === "project_depends" ? "已添加项目依赖连线" : "已添加项目关联连线");
    await graph.load({ refresh: true, preserveExpanded: true, silent: true });
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建项目连线失败");
  }
}

async function handleDeleteProjectLink(edge: GraphEdge): Promise<void> {
  if (!edge.relationId) return;
  try {
    await kbApi.graph.removeLink(edge.relationId);
    message.success("已移除项目连线");
    await graph.load({ refresh: true, preserveExpanded: true, silent: true });
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "移除项目连线失败");
  }
}

function closeSidePanel(): void {
  activePanel.value = null;
}

function toggleFilterPanel(): void {
  contextMenu.value.show = false;
  activePanel.value = activePanel.value === "filter" ? null : "filter";
}

function handleToggleIsolate(nodeId: string): void {
  const entered = graph.toggleIsolateNode(nodeId);
  if (entered) {
    graph.selectNode(nodeId);
  }
  clearSpatialSnapshot("all", false);
  activeCanvas.value?.fitToView(canvasRightInset.value);
}

function handleExitIsolate(): void {
  graph.setIsolatedNode(null);
  clearSpatialSnapshot("all", false);
  activeCanvas.value?.fitToView(canvasRightInset.value);
}

async function handleExportPng(): Promise<void> {
  if (!activeCanvas.value || exportingPng.value) return;
  exportingPng.value = true;
  try {
    const blob = await activeCanvas.value.exportPng();
    if (!blob) {
      message.warning("当前星图画布尚未就绪，暂无法导出");
      return;
    }
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
      "-",
      String(now.getHours()).padStart(2, "0"),
      String(now.getMinutes()).padStart(2, "0"),
      String(now.getSeconds()).padStart(2, "0"),
    ].join("");
    const filename = `kboard-starmap-${viewMode.value}-${stamp}.png`;
    downloadBlob(blob, filename);
    message.success(`已导出星图：${filename}`);
  } finally {
    exportingPng.value = false;
  }
}

function syncRouteQuery(): void {
  const nextQuery =
    graph.scopeMode.value === "project" && graph.selectedProjectId.value
      ? { project: graph.selectedProjectId.value }
      : {};
  const currentProject = typeof route.query.project === "string" ? route.query.project : undefined;
  if (currentProject !== nextQuery.project) {
    void router.replace({ path: "/graph", query: nextQuery });
  }
}

async function handleScopeModeChange(next: "workspace" | "project"): Promise<void> {
  graph.scopeMode.value = next;
  if (next === "workspace") {
    graph.filters.value = { ...graph.filters.value, sprintId: null, releaseId: null, labelId: null };
  } else if (!graph.selectedProjectId.value && graph.allProjects.value[0]) {
    graph.selectedProjectId.value = graph.allProjects.value[0].id;
  }
  graph.setIsolatedNode(null);
  graph.clearSelection();
  clearSpatialSnapshot("all", false);
  if (activePanel.value !== "filter") closeSidePanel();
  syncRouteQuery();
  await graph.load({ preserveExpanded: false });
  activeCanvas.value?.fitToView();
}

async function handleProjectChange(projectId: string | null): Promise<void> {
  graph.selectedProjectId.value = projectId;
  graph.filters.value = { ...graph.filters.value, sprintId: null, releaseId: null, labelId: null };
  graph.setIsolatedNode(null);
  graph.clearSelection();
  clearSpatialSnapshot("all", false);
  if (activePanel.value !== "filter") closeSidePanel();
  syncRouteQuery();
  if (graph.scopeMode.value === "project" && projectId) {
    await graph.load({ preserveExpanded: false });
    activeCanvas.value?.fitToView();
  }
}

function handleIncludeArchivedChange(value: boolean): void {
  graph.filters.value = { ...graph.filters.value, includeArchived: value };
}

async function openItemDetail(projectId: string, key: string): Promise<void> {
  const result = await kbApi.items.get(projectId, key);
  drawerProjectId.value = projectId;
  drawerItem.value = result.item;
  activePanel.value = "item";
}

function handleNodeClick(node: GraphNode): void {
  contextMenu.value.show = false;
  hoverState.value = null;
  graph.selectNode(node.id);
  if (node.nodeType === "project") {
    if (graph.scopeMode.value === "workspace" && !graph.expandedProjectIds.value.has(node.projectId)) {
      graph.toggleProjectExpanded(node.projectId);
    }
    activeProjectNode.value = node;
    activePanel.value = "project";
    activeCanvas.value?.focusNode(node.id, 340);
    return;
  }
  if (node.nodeType === "doc") {
    activeCanvas.value?.focusNode(node.id, 0);
    message.info(`文档「${node.title}」：右键可直达项目文档页`);
    return;
  }
  activeCanvas.value?.focusNode(node.id, 440);
  void openItemDetail(node.projectId, node.key);
}

function handleItemNavigate(projectId: string, key: string): void {
  const nodeId = `item:${projectId}:${key}`;
  graph.selectNode(nodeId);
  activeCanvas.value?.focusNode(nodeId, 440);
  void openItemDetail(projectId, key);
}

function handleEdgeClick(edge: GraphEdge): void {
  contextMenu.value.show = false;
  hoverState.value = null;
  graph.selectEdge(edge.id);
  activePanel.value = "edge";
  activeCanvas.value?.focusEdge(edge.id, 340);
}

function handleBackgroundClick(): void {
  contextMenu.value.show = false;
  hoverState.value = null;
  graph.clearSelection();
  closeSidePanel();
}

function handleNodeContextMenu(payload: { node: GraphNode; x: number; y: number }): void {
  hoverState.value = null;
  contextMenu.value = { show: true, x: payload.x, y: payload.y, node: payload.node };
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    message.success(`已复制 ${label}：${text}`);
  } catch {
    message.info(`${label}：${text}`);
  }
}

function handleContextAction(action: GraphContextAction, node: GraphNode): void {
  switch (action) {
    case "focus":
      activeCanvas.value?.focusNode(node.id);
      return;
    case "highlight":
      graph.selectNode(node.id);
      activeCanvas.value?.focusNode(node.id);
      return;
    case "toggle-isolate":
      handleToggleIsolate(node.id);
      return;
    case "detail":
      if (node.nodeType === "item") void openItemDetail(node.projectId, node.key);
      return;
    case "manage-relations":
      if (node.nodeType === "project") {
        activeProjectNode.value = node;
        activePanel.value = "project";
      } else if (node.nodeType === "item") {
        void openItemDetail(node.projectId, node.key);
      }
      return;
    case "toggle-expand":
      if (node.nodeType === "project") graph.toggleProjectExpanded(node.projectId);
      return;
    case "enter-project":
      if (node.nodeType === "project") handleEnterSingleProject(node.projectId);
      return;
    case "toggle-pin": {
      const pinned = activeCanvas.value?.togglePinNode(node.id) ?? false;
      message.info(pinned ? "已固定节点坐标" : "已解除节点坐标固定");
      return;
    }
    case "copy-key":
      if (node.nodeType === "project") {
        void copyText(node.keyPrefix, "项目前缀");
      } else if (node.nodeType === "item") {
        void copyText(node.key, "条目 Key");
      } else {
        void copyText(node.title, "文档标题");
      }
      return;
    case "open-board":
      if (node.nodeType === "project") {
        void router.push(`/projects/${node.projectId}/roadmaps`);
      } else if (node.nodeType === "doc") {
        void router.push(`/projects/${node.projectId}/docs`);
      } else {
        void router.push({ path: `/projects/${node.projectId}/list`, query: { item: node.key } });
      }
      return;
  }
}

async function handleFocusNode(nodeId: string): Promise<void> {
  const visibleTarget = nodeById.value.get(nodeId);
  if (visibleTarget) {
    handleNodeClick(visibleTarget);
    return;
  }

  // 若目标位于已收起的项目内，自动展开该项目后再聚焦并打开详情
  const searchEntry = searchableById.value.get(nodeId);
  if (searchEntry) {
    const target = searchEntry.node;
    if (
      target.nodeType === "item" &&
      graph.scopeMode.value === "workspace" &&
      !graph.expandedProjectIds.value.has(target.projectId)
    ) {
      graph.toggleProjectExpanded(target.projectId);
      await nextTick();
      graph.selectNode(target.id);
      void openItemDetail(target.projectId, target.key);
      window.setTimeout(() => {
        activeCanvas.value?.focusNode(target.id, 440);
      }, 260);
      return;
    }
    handleNodeClick(target);
    return;
  }

  graph.selectNode(nodeId);
  activeCanvas.value?.focusNode(nodeId, canvasRightInset.value);
}

function handleEnterSingleProject(projectId: string): void {
  closeSidePanel();
  graph.selectedProjectId.value = projectId;
  void handleScopeModeChange("project");
}

function handleWebglError(): void {
  webglFallbackNotice.value = "当前浏览器不支持 WebGL 3D 渲染，已自动切换为 2D 平面星图。";
  viewMode.value = "2d";
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function hasOpenFloatingOverlay(): boolean {
  if (typeof document === "undefined") return false;
  const selectors = ".n-base-select-menu, .n-dropdown-menu, .n-modal-mask";
  const nodes = document.querySelectorAll(selectors);
  for (const el of nodes) {
    if (el instanceof HTMLElement && el.offsetParent !== null) return true;
  }
  return false;
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (event.defaultPrevented) return;
    if (contextMenu.value.show) {
      contextMenu.value.show = false;
      return;
    }
    if (hasOpenFloatingOverlay()) return;
    closeSidePanel();
    graph.clearSelection();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;
  if (event.key === "2") {
    viewMode.value = "2d";
  } else if (event.key === "3") {
    viewMode.value = "3d";
  } else if (event.key === "f" || event.key === "F") {
    event.preventDefault();
    activeCanvas.value?.fitToView(canvasRightInset.value);
  } else if (event.code === "KeyL" || event.key === "l" || event.key === "L") {
    event.preventDefault();
    if (event.shiftKey) {
      const next = graph.itemLabelMode.value === "full" ? "off" : "full";
      graph.itemLabelMode.value = next;
      message.info(
        next === "full"
          ? "已开启常驻任务 Key+文字标签（快捷键 Shift+L）"
          : "已关闭常驻任务标签（快捷键 Shift+L）",
      );
    } else {
      const next = graph.itemLabelMode.value === "key" ? "off" : "key";
      graph.itemLabelMode.value = next;
      message.info(
        next === "key"
          ? "已开启常驻任务 Key 标签（快捷键 L）"
          : "已关闭常驻任务标签（快捷键 L）",
      );
    }
  }
}

watch(
  () => graph.filters.value.includeArchived,
  (val, prev) => {
    if (val !== prev) void graph.load({ refresh: true, preserveExpanded: true });
  },
);

watch(viewMode, () => {
  hoverState.value = null;
  dragBanner.value = null;
  pinnedCount.value = 0;
});

watch(stageRef, (el) => {
  stageResizeObserver?.disconnect();
  stageResizeObserver = null;
  if (!el) return;
  stageWidth.value = el.clientWidth || 960;
  stageHeight.value = el.clientHeight || 640;
  stageResizeObserver = new ResizeObserver(() => {
    stageWidth.value = el.clientWidth || 960;
    stageHeight.value = el.clientHeight || 640;
  });
  stageResizeObserver.observe(el);
});

onMounted(() => {
  const qp = typeof route.query.project === "string" ? route.query.project : "";
  window.addEventListener("keydown", handleKeydown);
  if (qp && (graph.scopeMode.value !== "project" || graph.selectedProjectId.value !== qp)) {
    graph.scopeMode.value = "project";
    graph.selectedProjectId.value = qp;
    graph.setIsolatedNode(null);
    clearSpatialSnapshot("all", false);
    void graph.load({ preserveExpanded: false });
    return;
  }
  if (graphSession.hasLoadedOnce.value && graph.raw.value) {
    // SPA 切页返回：保持会话内存中的视角、筛选、侧栏与空间快照，仅后台静默同步最新数据
    syncRouteQuery();
    void graph.load({ refresh: true, preserveExpanded: true, silent: true });
    return;
  }
  void graph.load();
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeydown);
  stageResizeObserver?.disconnect();
  stageResizeObserver = null;
});
</script>

<template>
  <div class="kb-graph-page" data-testid="graph-page">
    <GraphToolbar
      :scope-mode="graph.scopeMode.value"
      :selected-project-id="graph.selectedProjectId.value"
      :projects="graph.allProjects.value"
      :searchable-nodes="graph.searchableNodes.value"
      :color-by="graph.colorBy.value"
      :layout-mode="graph.layoutMode.value"
      :view-mode="viewMode"
      :include-archived="graph.filters.value.includeArchived"
      :active-filter-count="activeFilterCount"
      :loading="graph.loading.value"
      :exporting="exportingPng"
      @update:scope-mode="handleScopeModeChange"
      @update:selected-project-id="handleProjectChange"
      @update:color-by="(v) => (graph.colorBy.value = v)"
      @update:layout-mode="(v) => (graph.layoutMode.value = v)"
      @update:view-mode="(v) => (viewMode = v)"
      @update:include-archived="handleIncludeArchivedChange"
      @focus-node="handleFocusNode"
      @expand-all="graph.expandAllProjects()"
      @collapse-all="graph.collapseAllProjects()"
      @reset-camera="activeCanvas?.resetCamera()"
      @export-png="handleExportPng"
      @refresh="graph.load({ refresh: true, preserveExpanded: true })"
      @open-filters="toggleFilterPanel"
    />

    <n-alert
      v-if="webglFallbackNotice"
      class="kb-graph-alert"
      type="warning"
      closable
      @close="webglFallbackNotice = ''"
    >
      {{ webglFallbackNotice }}
    </n-alert>

    <n-alert v-if="graph.raw.value?.truncated" class="kb-graph-alert" type="info" closable>
      节点总数超过单屏上限，已优先保留近期活跃条目；可切换「单项目视角」或使用筛选缩小范围。
    </n-alert>

    <n-alert v-if="graph.error.value" class="kb-graph-alert" type="error" title="加载项目星图失败">
      {{ graph.error.value }}
      <n-button size="tiny" style="margin-left: 8px" @click="graph.load({ refresh: true })">重试</n-button>
    </n-alert>

    <n-skeleton v-else-if="graph.loading.value && !graph.raw.value" :height="480" :sharp="false" style="margin: 12px" />

    <div v-else-if="graph.raw.value && graph.raw.value.nodes.length === 0" class="kb-graph-empty">
      <EmptyState
        icon="iconoven:constellation"
        title="工作区暂无可展示的项目星点"
        description="先在项目主页创建项目并添加任务，即可在星图中查看项目分支与引用链路。"
        action-label="前往项目主页"
        @action="router.push('/')"
      />
    </div>

    <div v-else class="kb-graph-workspace" :style="workspaceStyle">
      <div v-if="graph.visibleGraph.value.nodes.length === 0" class="kb-graph-empty">
        <EmptyState
          icon="iconoven:search"
          title="没有符合条件的星图节点"
          description="当前筛选条件过滤了全部节点，可清除筛选后重新查看。"
          action-label="重置筛选"
          @action="graph.resetFilters()"
        />
      </div>

      <div
        v-else-if="viewMode === '3d' || viewMode === '2d'"
        ref="stageRef"
        :class="['kb-graph-stage', { 'kb-graph-stage-dark': theme.isDark.value }]"
      >
        <div class="kb-graph-overlay-stats">
          <n-tag size="small" :bordered="false" data-testid="graph-stats-tag">
            节点 {{ graph.visibleGraph.value.nodes.length }} · 连线 {{ graph.visibleGraph.value.edges.length }}
          </n-tag>
          <n-tag
            size="small"
            :bordered="false"
            :type="realtime.connected.value ? 'success' : 'default'"
            data-testid="graph-realtime-tag"
          >
            {{ realtime.justSynced.value ? "刚已同步" : realtime.connected.value ? "实时同步" : "重连中" }}
          </n-tag>
          <n-tag
            v-if="graph.visibleGraph.value.blockedNodeIds.size > 0"
            size="small"
            type="error"
            :bordered="false"
            data-testid="graph-blocked-count-tag"
          >
            受阻 {{ graph.visibleGraph.value.blockedNodeIds.size }}
          </n-tag>
          <n-tag
            v-if="graph.isolatedNode.value"
            size="small"
            type="warning"
            closable
            data-testid="graph-isolate-tag"
            @close="handleExitIsolate"
          >
            子图隔离：{{ isolatedNodeLabel }}
          </n-tag>
          <n-tag
            v-if="dragBanner"
            size="small"
            :type="dragBanner.mode === 'single' ? 'warning' : 'success'"
            :bordered="false"
            data-testid="graph-drag-mode-tag"
          >
            {{
              dragBanner.mode === "single"
                ? `单拖项目球（Shift）：${dragBanner.projectName}（分支已锚定）`
                : `整团拖拽：${dragBanner.projectName}（随行 ${dragBanner.branchCount} 分支 · 按 Shift 单拖）`
            }}
          </n-tag>
          <n-tag
            v-if="pinnedCount > 0"
            size="small"
            type="default"
            closable
            data-testid="graph-pinned-tag"
            @close="handleUnpinAll"
          >
            已固定 {{ pinnedCount }} 点
          </n-tag>
          <n-tag v-if="graph.highlight.value.active" size="small" type="info" closable @close="graph.clearSelection()">
            已高亮 {{ graph.highlight.value.nodeIds.size }} 点 / {{ graph.highlight.value.edgeIds.size }} 线
          </n-tag>
        </div>

        <GraphCanvas3D
          v-if="viewMode === '3d'"
          ref="canvas3dRef"
          :nodes="graph.visibleGraph.value.nodes"
          :edges="graph.visibleGraph.value.edges"
          :degree-by-id="graph.visibleGraph.value.degreeById"
          :blocked-node-ids="graph.visibleGraph.value.blockedNodeIds"
          :highlight="graph.highlight.value"
          :selected-node-id="graph.selection.value.nodeId"
          :expanded-project-ids="graph.expandedProjectIds.value"
          :color-by="graph.colorBy.value"
          :layout-mode="graph.layoutMode.value"
          :is-dark="theme.isDark.value"
          :bloom-enabled="graph.bloomEnabled.value"
          :item-label-mode="graph.itemLabelMode.value"
          :animate-motion="graph.animateMotion.value"
          :right-inset="canvasRightInset"
          :hover-suppressed="contextMenu.show"
          @node-click="handleNodeClick"
          @node-context-menu="handleNodeContextMenu"
          @edge-click="handleEdgeClick"
          @background-click="handleBackgroundClick"
          @hover-change="(v) => (hoverState = v)"
          @pinned-count-change="(c) => (pinnedCount = c)"
          @drag-state-change="(d) => (dragBanner = d)"
          @webgl-error="handleWebglError"
        />

        <GraphCanvas2D
          v-else
          ref="canvas2dRef"
          :nodes="graph.visibleGraph.value.nodes"
          :edges="graph.visibleGraph.value.edges"
          :degree-by-id="graph.visibleGraph.value.degreeById"
          :blocked-node-ids="graph.visibleGraph.value.blockedNodeIds"
          :highlight="graph.highlight.value"
          :selected-node-id="graph.selection.value.nodeId"
          :expanded-project-ids="graph.expandedProjectIds.value"
          :color-by="graph.colorBy.value"
          :layout-mode="graph.layoutMode.value"
          :is-dark="theme.isDark.value"
          :item-label-mode="graph.itemLabelMode.value"
          :animate-motion="graph.animateMotion.value"
          :right-inset="canvasRightInset"
          :hover-suppressed="contextMenu.show"
          @node-click="handleNodeClick"
          @node-context-menu="handleNodeContextMenu"
          @edge-click="handleEdgeClick"
          @background-click="handleBackgroundClick"
          @hover-change="(v) => (hoverState = v)"
          @pinned-count-change="(c) => (pinnedCount = c)"
          @drag-state-change="(d) => (dragBanner = d)"
        />

        <GraphTooltipCard
          :hover="hoverState"
          :suppressed="contextMenu.show"
          :stage-width="stageWidth"
          :stage-height="stageHeight"
          :right-inset="canvasRightInset"
          :is-dark="theme.isDark.value"
          :color-by="graph.colorBy.value"
          :blocked-node-ids="graph.visibleGraph.value.blockedNodeIds"
          :node-by-id="nodeById"
        />

        <div class="kb-graph-zoom-controls" data-testid="graph-zoom-controls">
          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                size="tiny"
                quaternary
                aria-label="放大星图"
                data-testid="graph-zoom-in"
                @click="activeCanvas?.zoomBy(1.28)"
              >
                <template #icon>
                  <n-icon :size="16"><KbIcon name="iconoven:plus" /></n-icon>
                </template>
              </n-button>
            </template>
            放大视图
          </n-tooltip>
          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                size="tiny"
                quaternary
                aria-label="缩小星图"
                data-testid="graph-zoom-out"
                @click="activeCanvas?.zoomBy(0.78)"
              >
                <template #icon>
                  <n-icon :size="16"><KbIcon name="iconoven:minus" /></n-icon>
                </template>
              </n-button>
            </template>
            缩小视图
          </n-tooltip>
          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                size="tiny"
                quaternary
                aria-label="适配全部星图"
                data-testid="graph-fit-btn"
                @click="activeCanvas?.fitToView(canvasRightInset)"
              >
                适配
              </n-button>
            </template>
            适配全部节点（快捷键 F）
          </n-tooltip>
          <n-tooltip trigger="hover" placement="top-start">
            <template #trigger>
              <n-button
                size="tiny"
                quaternary
                aria-label="查看星图快捷键"
                data-testid="graph-shortcuts-hint"
              >
                快捷键
              </n-button>
            </template>
            <div class="kb-graph-shortcuts-list">
              <div><code>2</code> / <code>3</code> 切换 2D / 3D 星图</div>
              <div><code>F</code> 适配左侧可视区域全部节点</div>
              <div><code>L</code> 切换常驻任务 Key 标签</div>
              <div><code>Shift + L</code> 切换常驻任务 Key + 文字标签</div>
              <div><code>Shift + 拖拽</code> 单拖项目球（不带动分支）</div>
              <div><code>Esc</code> 收起右侧详情并取消选中</div>
            </div>
          </n-tooltip>
        </div>

        <div
          v-if="moduleColorLegend.length > 0"
          class="kb-graph-module-legend"
          data-testid="graph-module-legend"
        >
          <span class="kb-graph-module-legend-label">模块着色：</span>
          <span
            v-for="mod in moduleColorLegend"
            :key="mod.id ?? '__none__'"
            class="kb-graph-module-legend-chip"
          >
            <span class="kb-graph-module-legend-dot" :style="{ background: mod.color }" />
            <span>{{ mod.name }} ({{ mod.count }})</span>
          </span>
        </div>

        <div class="kb-graph-legend" data-testid="graph-legend">
          <n-tooltip v-for="entry in GRAPH_LEGEND_ENTRIES" :key="entry.key" trigger="hover">
            <template #trigger>
              <button
                type="button"
                :class="['kb-graph-legend-btn', { 'kb-graph-legend-btn-off': !isLegendEntryActive(entry) }]"
                :aria-pressed="isLegendEntryActive(entry)"
                :data-testid="`graph-legend-${entry.key}`"
                @click="toggleLegendEntry(entry)"
              >
                <span class="kb-graph-legend-line" :style="{ background: entry.color }" />
                <span>{{ entry.label }}</span>
              </button>
            </template>
            {{ isLegendEntryActive(entry) ? `点击隐藏「${entry.label}」连线` : `点击显示「${entry.label}」连线` }}
          </n-tooltip>
        </div>
      </div>

      <GraphDataTable
        v-else
        :nodes="graph.visibleGraph.value.nodes"
        :edges="graph.visibleGraph.value.edges"
        :degree-by-id="graph.visibleGraph.value.degreeById"
        :blocked-node-ids="graph.visibleGraph.value.blockedNodeIds"
        @select-node="handleNodeClick"
        @delete-edge="handleDeleteEdge"
      />

      <GraphSidePanel
        :show="sidePanelOpen"
        :title="sidePanelTitle"
        :width="sidePanelWidth"
        @close="closeSidePanel"
      >
        <template v-if="activePanelNodeId" #header-extra>
          <n-button
            size="tiny"
            :type="isActivePanelIsolated ? 'warning' : 'default'"
            secondary
            data-testid="graph-isolate-btn"
            @click="handleToggleIsolate(activePanelNodeId)"
          >
            {{ isActivePanelIsolated ? "退出隔离" : "仅看子图" }}
          </n-button>
        </template>

        <GraphFilterDrawer
          v-if="activePanel === 'filter'"
          :filters="graph.filters.value"
          :highlight-mode="graph.highlightMode.value"
          :bloom-enabled="graph.bloomEnabled.value"
          :item-label-mode="graph.itemLabelMode.value"
          :animate-motion="graph.animateMotion.value"
          :is-dark="theme.isDark.value"
          :scope-mode="graph.scopeMode.value"
          :active-project="graph.activeProjectSummary.value"
          @update:filters="(v) => (graph.filters.value = v)"
          @update:highlight-mode="(v) => (graph.highlightMode.value = v)"
          @update:bloom-enabled="(v) => (graph.bloomEnabled.value = v)"
          @update:item-label-mode="(v) => (graph.itemLabelMode.value = v)"
          @update:animate-motion="(v) => (graph.animateMotion.value = v)"
        />

        <GraphProjectDrawer
          v-else-if="activePanel === 'project' && activeProjectNode"
          :project="activeProjectNode"
          :expanded="graph.expandedProjectIds.value.has(activeProjectNode.projectId)"
          :isolated="graph.isolatedNodeId.value === activeProjectNode.id"
          :scope-mode="graph.scopeMode.value"
          :all-projects="graph.allProjects.value"
          :project-links="activeProjectExplicitLinks"
          @toggle-expand="(pid) => graph.toggleProjectExpanded(pid)"
          @toggle-isolate="handleToggleIsolate"
          @enter-single-project="handleEnterSingleProject"
          @open-route="({ projectId, suffix }) => router.push(`/projects/${projectId}/${suffix}`)"
          @create-project-link="handleCreateProjectLink"
          @delete-project-link="handleDeleteProjectLink"
        />

        <ItemDrawer
          v-else-if="activePanel === 'item' && drawerProjectId && drawerItem"
          :key="drawerProjectId"
          :show="true"
          :embedded="true"
          :project-id="drawerProjectId"
          :item="drawerItem"
          @update:show="(v) => { if (!v) closeSidePanel(); }"
          @changed="graph.load({ refresh: true, preserveExpanded: true, silent: true })"
          @navigate="(key) => handleItemNavigate(drawerProjectId, key)"
          @navigate-cross-project="(pid, key) => handleItemNavigate(pid, key)"
        />

        <GraphEdgePanel
          v-else-if="activePanel === 'edge' && graph.selectedEdge.value"
          :edge="graph.selectedEdge.value"
          :source-node="nodeById.get(graph.selectedEdge.value.source) ?? null"
          :target-node="nodeById.get(graph.selectedEdge.value.target) ?? null"
          :deleting="deletingEdge"
          @select-node="handleNodeClick"
          @delete-edge="handleDeleteEdge"
        />

        <template v-if="activePanel === 'filter'" #footer>
          <n-space justify="space-between" style="width: 100%">
            <n-button size="small" @click="graph.resetFilters()">重置筛选</n-button>
            <n-button size="small" type="primary" @click="closeSidePanel">收起</n-button>
          </n-space>
        </template>
      </GraphSidePanel>
    </div>

    <GraphContextMenu
      v-model:show="contextMenu.show"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :node="contextMenu.node"
      :scope-mode="graph.scopeMode.value"
      :expanded="
        contextMenu.node?.nodeType === 'project'
          ? graph.expandedProjectIds.value.has(contextMenu.node.projectId)
          : false
      "
      :pinned="contextMenu.node ? (activeCanvas?.isNodePinned(contextMenu.node.id) ?? false) : false"
      :isolated="Boolean(contextMenu.node && graph.isolatedNodeId.value === contextMenu.node.id)"
      @action="handleContextAction"
    />
  </div>
</template>
