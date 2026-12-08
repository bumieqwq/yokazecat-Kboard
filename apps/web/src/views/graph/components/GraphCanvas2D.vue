<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import ForceGraph, { type LinkObject, type NodeObject } from "force-graph";
import type { GraphEdge, GraphNode } from "../../../api/types";
import {
  clearSpatialSnapshot,
  graphSession,
  type CachedPos2D,
} from "../../../composables/graphSession";
import {
  drawActiveLink2D,
  drawHologramNode2D,
  drawRadioPulseParticle2D,
  drawResolvedLabelsCanvas,
  nodeOuterRadius2D,
  nodeRadius2D,
  type LinkCurve2DGeometry,
} from "../canvas2dHelpers";
import {
  resolveEdgeColor,
  type GraphColorBy,
  type GraphLayoutMode,
  type HighlightState,
} from "../graphEngine";
import {
  createLabelCandidate,
  solveLabelLayout,
  type GraphItemLabelMode,
  type LabelCandidate,
  type MeasureTextFn,
} from "../labelLayout";
import {
  applyClusterFollowDelta,
  captureTempChildAnchors,
  createCentripetalForce,
  prefersReducedMotion,
  releaseTempChildAnchors,
  resolveEdgeCurvature,
  type GraphDragBannerState,
} from "../sceneHelpers";
import type { GraphHoverState } from "./GraphTooltipCard.vue";

interface Graph2DNode extends NodeObject {
  id: string;
  data: GraphNode;
}

interface Graph2DLink extends LinkObject<Graph2DNode> {
  id: string;
  data: GraphEdge;
  __controlPoints?: number[] | null;
}

function extractLinkGeometry(link: Graph2DLink): LinkCurve2DGeometry | null {
  if (typeof link.source !== "object" || link.source === null) return null;
  if (typeof link.target !== "object" || link.target === null) return null;
  const { x: sx, y: sy } = link.source;
  const { x: tx, y: ty } = link.target;
  if (typeof sx !== "number" || typeof sy !== "number" || typeof tx !== "number" || typeof ty !== "number") {
    return null;
  }
  return { sx, sy, tx, ty, controlPoints: link.__controlPoints ?? null };
}

const props = defineProps<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  degreeById: ReadonlyMap<string, number>;
  blockedNodeIds: ReadonlySet<string>;
  highlight: HighlightState;
  selectedNodeId: string | null;
  expandedProjectIds: ReadonlySet<string>;
  colorBy: GraphColorBy;
  layoutMode: GraphLayoutMode;
  isDark: boolean;
  itemLabelMode: GraphItemLabelMode;
  animateMotion: boolean;
  rightInset: number;
  hoverSuppressed: boolean;
}>();

const emit = defineEmits<{
  (event: "nodeClick", node: GraphNode): void;
  (event: "nodeContextMenu", payload: { node: GraphNode; x: number; y: number }): void;
  (event: "edgeClick", edge: GraphEdge): void;
  (event: "backgroundClick"): void;
  (event: "hoverChange", payload: GraphHoverState | null): void;
  (event: "pinnedCountChange", count: number): void;
  (event: "dragStateChange", payload: GraphDragBannerState | null): void;
}>();

const hostRef = ref<HTMLDivElement | null>(null);
const reducedMotion = prefersReducedMotion();

let graph: ForceGraph<Graph2DNode, Graph2DLink> | null = null;
let resizeObserver: ResizeObserver | null = null;
let currentNodes: Graph2DNode[] = [];
let currentLinks: Graph2DLink[] = [];
let lastTopologyKey = "";
let simulationFrozen = false;
let isDraggingNode = false;
let shiftKeyHeld = false;
let draggingProjectNode: Graph2DNode | null = null;
let hoveredNode: Graph2DNode | null = null;
let hoveredLink: Graph2DLink | null = null;
let lastReportedPinnedCount = -1;
let pointerX = 0;
let pointerY = 0;
const posCache = graphSession.posCache2D;
const tempAnchoredNodes = new Map<string, Graph2DNode>();

function isSimNodePinned(node: Graph2DNode): boolean {
  if (tempAnchoredNodes.has(node.id)) return false;
  return typeof node.fx === "number" && typeof node.fy === "number";
}

function countProjectBranches(projectId: string): number {
  let count = 0;
  for (const node of currentNodes) {
    if (node.data.nodeType === "item" && node.data.projectId === projectId) count += 1;
  }
  return count;
}

function syncProjectDragMode(): void {
  const proj = draggingProjectNode;
  if (!proj || proj.data.nodeType !== "project") return;
  const branchCount = countProjectBranches(proj.data.projectId);
  if (shiftKeyHeld) {
    captureTempChildAnchors(currentNodes, proj.data.projectId, false, tempAnchoredNodes);
    emit("dragStateChange", {
      mode: "single",
      projectName: proj.data.name,
      branchCount,
    });
  } else {
    releaseTempChildAnchors(tempAnchoredNodes, false);
    emit("dragStateChange", {
      mode: "cluster",
      projectName: proj.data.name,
      branchCount,
    });
  }
}

function emitPinnedCount(): void {
  let count = 0;
  for (const node of currentNodes) {
    if (isSimNodePinned(node)) count += 1;
  }
  if (count !== lastReportedPinnedCount) {
    lastReportedPinnedCount = count;
    emit("pinnedCountChange", count);
  }
}

function emitCurrentHover(): void {
  if (props.hoverSuppressed || isDraggingNode) {
    emit("hoverChange", null);
    return;
  }
  if (hoveredNode) {
    emit("hoverChange", {
      kind: "node",
      x: pointerX,
      y: pointerY,
      node: hoveredNode.data,
      pinned: isSimNodePinned(hoveredNode),
    });
    return;
  }
  if (hoveredLink) {
    emit("hoverChange", { kind: "edge", x: pointerX, y: pointerY, edge: hoveredLink.data });
    return;
  }
  emit("hoverChange", null);
}

function forceRedraw2D(): void {
  if (!graph) return;
  graph.backgroundColor(props.isDark ? "#060A14" : "#F4F7FB");
}

function applyStyles(): void {
  if (!graph) return;
  graph
    .backgroundColor(props.isDark ? "#060A14" : "#F4F7FB")
    .linkCurvature((link) => resolveEdgeCurvature(link.data))
    .linkWidth((link) => (hoveredLink?.id === link.id ? 1.5 : 0.75))
    .linkHoverPrecision(4)
    .linkCanvasObjectMode((link) =>
      props.highlight.active && props.highlight.edgeIds.has(link.id) ? "replace" : undefined,
    )
    .linkCanvasObject((link, ctx, globalScale) => {
      const geom = extractLinkGeometry(link);
      if (!geom) return;
      const color = resolveEdgeColor(link.data, props.isDark, true, false);
      drawActiveLink2D(ctx, geom, color, props.isDark, globalScale);
    })
    .linkColor((link) => {
      const isHighlighted =
        hoveredLink?.id === link.id || (props.highlight.active && props.highlight.edgeIds.has(link.id));
      const isDimmed = props.highlight.active && !isHighlighted;
      return resolveEdgeColor(link.data, props.isDark, isHighlighted, isDimmed);
    })
    .linkDirectionalArrowLength((link) => {
      if (link.data.kind === "blocks" || link.data.kind === "project_depends") return 2.4;
      if (link.data.kind === "parent_child" || link.data.kind === "reference") return 2.0;
      return 0;
    })
    .linkDirectionalArrowRelPos(1)
    .linkDirectionalParticles((link) => {
      if (reducedMotion) return 0;
      return props.highlight.active && props.highlight.edgeIds.has(link.id) ? 2 : 0;
    })
    .linkDirectionalParticleSpeed(0.0028)
    .linkDirectionalParticleCanvasObject((x, y, link, ctx, globalScale) => {
      const geom = extractLinkGeometry(link);
      if (!geom) return;
      const color = resolveEdgeColor(link.data, props.isDark, true, false);
      drawRadioPulseParticle2D(
        ctx,
        x,
        y,
        geom,
        color,
        props.isDark,
        globalScale,
        props.animateMotion && !reducedMotion,
      );
    });
}

function renderScreenLabels2D(ctx: CanvasRenderingContext2D, globalScale: number): void {
  const el = hostRef.value;
  if (!el || !graph) return;
  const width = el.clientWidth;
  const height = el.clientHeight;
  if (width <= 0 || height <= 0) return;

  const hoveredId = !props.hoverSuppressed && hoveredNode ? hoveredNode.id : null;
  const focusedId = props.selectedNodeId;
  const highlightedCount = props.highlight.active ? props.highlight.nodeIds.size : 0;
  const candidates: LabelCandidate[] = [];

  for (const node of currentNodes) {
    if (typeof node.x !== "number" || typeof node.y !== "number") continue;
    const isHovered = hoveredId === node.id;
    const isFocused = focusedId === node.id;
    const isHighlighted = props.highlight.active && props.highlight.nodeIds.has(node.id);
    const isDimmed = props.highlight.active && !isHighlighted;
    const isBlocked = props.blockedNodeIds.has(node.id);
    const isCollapsedProject =
      node.data.nodeType === "project" && !props.expandedProjectIds.has(node.data.projectId);

    const screenPos = graph.graph2ScreenCoords(node.x, node.y);
    const degree = props.degreeById.get(node.id) ?? 0;
    const screenOuterR = Math.max(
      5,
      Math.min(54, nodeOuterRadius2D(node.data, degree, isBlocked) * globalScale),
    );

    const candidate = createLabelCandidate({
      node: node.data,
      anchorX: screenPos.x,
      anchorY: screenPos.y,
      nodeScreenRadius: screenOuterR,
      colorBy: props.colorBy,
      isDark: props.isDark,
      isHovered,
      isFocused,
      isHighlighted,
      isDimmed,
      isBlocked,
      isPinned: isSimNodePinned(node),
      isCollapsedProject,
      itemLabelMode: props.itemLabelMode,
      highlightedCount,
    });
    if (candidate) candidates.push(candidate);
  }

  if (candidates.length === 0) return;

  ctx.save();
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const measureText: MeasureTextFn = (text, isMono, fontSize) => {
    ctx.font = isMono
      ? `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
      : `500 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    return ctx.measureText(text).width;
  };

  const placed = solveLabelLayout(
    candidates,
    {
      width,
      height,
      rightInset: props.rightInset,
      topInset: 46,
      bottomInset: 50,
    },
    measureText,
  );
  drawResolvedLabelsCanvas(ctx, placed, props.isDark);
  ctx.restore();
}

function snapshotPositions(): void {
  for (const prev of currentNodes) {
    if (typeof prev.x === "number" && typeof prev.y === "number") {
      const entry: CachedPos2D = { x: prev.x, y: prev.y };
      if (typeof prev.fx === "number") entry.fx = prev.fx;
      if (typeof prev.fy === "number") entry.fy = prev.fy;
      posCache.set(prev.id, entry);
    }
  }
}

function snapshotCamera(): void {
  if (!graph) return;
  const center = graph.centerAt();
  const zoom = graph.zoom();
  if (
    typeof center?.x === "number" &&
    typeof center?.y === "number" &&
    Number.isFinite(center.x) &&
    Number.isFinite(center.y) &&
    Number.isFinite(zoom) &&
    zoom > 0
  ) {
    graphSession.camera2D.value = { x: center.x, y: center.y, zoom };
  }
}

function buildTopologyKey(): string {
  const nKey = props.nodes.map((n) => n.id).join("|");
  const eKey = props.edges.map((e) => `${e.id}:${e.source}>${e.target}`).join("|");
  return `${nKey}#${eKey}`;
}

function unlockSimulation(): void {
  if (!graph || !simulationFrozen) return;
  simulationFrozen = false;
  graph.cooldownTicks(Infinity);
}

function syncGraphData(fitAfter = false, forceReplace = false, freezeLayout = false): void {
  if (!graph) return;
  snapshotPositions();

  const topologyKey = buildTopologyKey();
  if (!forceReplace && lastTopologyKey !== "" && topologyKey === lastTopologyKey) {
    const nodeById = new Map(props.nodes.map((n) => [n.id, n]));
    for (const node of currentNodes) {
      const updated = nodeById.get(node.id);
      if (updated) node.data = updated;
    }
    const edgeById = new Map(props.edges.map((e) => [e.id, e]));
    for (const link of currentLinks) {
      const updated = edgeById.get(link.id);
      if (updated) link.data = updated;
    }
    applyStyles();
    return;
  }

  lastTopologyKey = topologyKey;

  let hasUncachedNode = false;
  const nextNodes: Graph2DNode[] = props.nodes.map((node) => {
    const cached = posCache.get(node.id);
    if (cached) return { id: node.id, data: node, ...cached };
    hasUncachedNode = true;
    if (node.nodeType === "item") {
      const anchor = posCache.get(`project:${node.projectId}`);
      if (anchor) {
        return {
          id: node.id,
          data: node,
          x: anchor.x + (Math.random() - 0.5) * 32,
          y: anchor.y + (Math.random() - 0.5) * 32,
        };
      }
    }
    return { id: node.id, data: node };
  });

  const nextLinks: Graph2DLink[] = props.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    data: edge,
  }));

  if (freezeLayout && !hasUncachedNode) {
    simulationFrozen = true;
    graph.cooldownTicks(0);
  } else {
    unlockSimulation();
  }

  currentNodes = nextNodes;
  currentLinks = nextLinks;
  graph.graphData({ nodes: nextNodes, links: nextLinks });
  applyStyles();
  emitPinnedCount();
  if (fitAfter) {
    window.setTimeout(() => fitToView(), 260);
  }
}

function focusNode(nodeId: string, overrideRightInset?: number): void {
  if (!graph) return;
  const target = currentNodes.find((n) => n.id === nodeId);
  if (!target || typeof target.x !== "number" || typeof target.y !== "number") return;
  const targetZoom = target.data.nodeType === "project" ? 2.4 : 3.0;
  const effectiveInset = overrideRightInset ?? props.rightInset;
  const offsetWorldX = effectiveInset > 0 ? effectiveInset / (2 * targetZoom) : 0;
  graph.centerAt(target.x + offsetWorldX, target.y, reducedMotion ? 0 : 450);
  graph.zoom(targetZoom, reducedMotion ? 0 : 450);
}

function focusEdge(edgeId: string, overrideRightInset?: number): void {
  if (!graph) return;
  const link = currentLinks.find((l) => l.id === edgeId);
  if (!link) return;
  const geom = extractLinkGeometry(link);
  if (!geom) return;
  const mx = (geom.sx + geom.tx) / 2;
  const my = (geom.sy + geom.ty) / 2;
  const span = Math.hypot(geom.tx - geom.sx, geom.ty - geom.sy);
  const targetZoom = Math.max(1.3, Math.min(3.0, 220 / Math.max(55, span)));
  const effectiveInset = overrideRightInset ?? props.rightInset;
  const offsetWorldX = effectiveInset > 0 ? effectiveInset / (2 * targetZoom) : 0;
  graph.centerAt(mx + offsetWorldX, my, reducedMotion ? 0 : 450);
  graph.zoom(targetZoom, reducedMotion ? 0 : 450);
}

function unpinAllNodes(): number {
  let released = 0;
  for (const node of currentNodes) {
    if (isSimNodePinned(node)) released += 1;
    delete node.fx;
    delete node.fy;
    const cached = posCache.get(node.id);
    if (cached) {
      delete cached.fx;
      delete cached.fy;
    }
  }
  if (released > 0 && graph) {
    unlockSimulation();
    graph.d3ReheatSimulation();
    forceRedraw2D();
  }
  emitPinnedCount();
  return released;
}

function resetCamera(): void {
  if (!graph) return;
  for (const node of currentNodes) {
    delete node.fx;
    delete node.fy;
  }
  clearSpatialSnapshot("2d", true);
  unlockSimulation();
  graph.d3ReheatSimulation();
  emitPinnedCount();
  fitToView();
}

function fitToView(overrideRightInset?: number): void {
  if (!graph) return;
  const effectiveInset = overrideRightInset ?? props.rightInset;
  window.setTimeout(() => {
    if (!graph) return;
    if (effectiveInset <= 0) {
      graph.zoomToFit(reducedMotion ? 0 : 450, 60);
      return;
    }
    const el = hostRef.value;
    const bbox = graph.getGraphBbox();
    if (!el || !bbox) {
      graph.zoomToFit(reducedMotion ? 0 : 450, 80);
      return;
    }
    const visibleW = Math.max(220, el.clientWidth - effectiveInset - 110);
    const visibleH = Math.max(180, el.clientHeight - 120);
    const spanX = Math.max(40, bbox.x[1] - bbox.x[0]);
    const spanY = Math.max(40, bbox.y[1] - bbox.y[0]);
    const nextZoom = Math.max(0.28, Math.min(4.2, Math.min(visibleW / spanX, visibleH / spanY)));
    const cx = (bbox.x[0] + bbox.x[1]) / 2;
    const cy = (bbox.y[0] + bbox.y[1]) / 2;
    const offsetWorldX = effectiveInset / (2 * nextZoom);
    graph.centerAt(cx + offsetWorldX, cy, reducedMotion ? 0 : 450);
    graph.zoom(nextZoom, reducedMotion ? 0 : 450);
  }, 180);
}

function zoomBy(factor: number): void {
  if (!graph) return;
  const current = graph.zoom();
  const next = Math.max(0.25, Math.min(12, current * factor));
  graph.zoom(next, reducedMotion ? 0 : 200);
}

async function exportPng(): Promise<Blob | null> {
  const el = hostRef.value;
  if (!el) return null;
  const src = el.querySelector("canvas");
  if (!(src instanceof HTMLCanvasElement) || src.width === 0 || src.height === 0) return null;
  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = props.isDark ? "#060A14" : "#F4F7FB";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  return new Promise<Blob | null>((resolve) => {
    out.toBlob((blob) => resolve(blob), "image/png");
  });
}

function isNodePinned(nodeId: string): boolean {
  const target = currentNodes.find((n) => n.id === nodeId);
  return Boolean(target && typeof target.fx === "number" && typeof target.fy === "number");
}

function togglePinNode(nodeId: string): boolean {
  const target = currentNodes.find((n) => n.id === nodeId);
  if (!target) return false;
  if (isSimNodePinned(target)) {
    delete target.fx;
    delete target.fy;
    const cached = posCache.get(target.id);
    if (cached) {
      delete cached.fx;
      delete cached.fy;
    }
    unlockSimulation();
    graph?.d3ReheatSimulation();
    forceRedraw2D();
    emitPinnedCount();
    return false;
  }
  if (typeof target.x === "number" && typeof target.y === "number") {
    target.fx = target.x;
    target.fy = target.y;
    forceRedraw2D();
    emitPinnedCount();
    return true;
  }
  return false;
}

function handlePointerDownCapture(event: PointerEvent): void {
  shiftKeyHeld = event.shiftKey;
}

function handlePointerMove(event: PointerEvent): void {
  if (shiftKeyHeld !== event.shiftKey) {
    shiftKeyHeld = event.shiftKey;
    if (draggingProjectNode) syncProjectDragMode();
  }
  const el = hostRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  pointerX = event.clientX - rect.left;
  pointerY = event.clientY - rect.top;
  if (hoveredNode || hoveredLink) {
    emitCurrentHover();
  }
}

function handlePointerLeave(): void {
  if (hoveredNode || hoveredLink) {
    hoveredNode = null;
    hoveredLink = null;
    emit("hoverChange", null);
    forceRedraw2D();
  }
}

function handleShiftKey(event: KeyboardEvent): void {
  if (shiftKeyHeld !== event.shiftKey) {
    shiftKeyHeld = event.shiftKey;
    if (draggingProjectNode) syncProjectDragMode();
  }
}

function handleWindowBlur(): void {
  if (shiftKeyHeld) {
    shiftKeyHeld = false;
    if (draggingProjectNode) syncProjectDragMode();
  }
}

defineExpose({
  focusNode,
  focusEdge,
  resetCamera,
  fitToView,
  zoomBy,
  togglePinNode,
  unpinAllNodes,
  isNodePinned,
  exportPng,
});

onMounted(() => {
  const el = hostRef.value;
  if (!el) return;

  window.addEventListener("keydown", handleShiftKey);
  window.addEventListener("keyup", handleShiftKey);
  window.addEventListener("blur", handleWindowBlur);

  const instance = new ForceGraph<Graph2DNode, Graph2DLink>(el);
  graph = instance
    .width(el.clientWidth || 800)
    .height(el.clientHeight || 560)
    .nodeLabel(() => "")
    .linkLabel(() => "")
    .showPointerCursor((obj) => Boolean(obj))
    .d3VelocityDecay(0.36)
    .d3AlphaDecay(0.032)
    .d3Force(
      "gravity",
      createCentripetalForce(false, () => (props.layoutMode === "force" ? 0.026 : 0)),
    )
    .nodeCanvasObject((node, ctx, globalScale) => {
      if (typeof node.x !== "number" || typeof node.y !== "number") return;
      const isHighlighted = props.highlight.active && props.highlight.nodeIds.has(node.id);
      const isDimmed = props.highlight.active && !isHighlighted;
      const isHovered = !props.hoverSuppressed && hoveredNode?.id === node.id;
      drawHologramNode2D({
        ctx,
        node: node.data,
        x: node.x,
        y: node.y,
        globalScale,
        degree: props.degreeById.get(node.id) ?? 0,
        colorBy: props.colorBy,
        isDark: props.isDark,
        isHighlighted,
        isHovered,
        isDimmed,
        isBlocked: props.blockedNodeIds.has(node.id),
        isPinned: isSimNodePinned(node),
      });
    })
    .nodePointerAreaPaint((node, paintColor, ctx) => {
      if (typeof node.x !== "number" || typeof node.y !== "number") return;
      const r = nodeRadius2D(node.data, props.degreeById.get(node.id) ?? 0) * 1.65;
      ctx.fillStyle = paintColor;
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fill();
    })
    .onRenderFramePost((ctx, globalScale) => {
      renderScreenLabels2D(ctx, globalScale);
    })
    .onDagError(() => undefined)
    .onNodeHover((node) => {
      hoveredNode = node ?? null;
      if (hoveredNode) hoveredLink = null;
      emitCurrentHover();
      forceRedraw2D();
    })
    .onLinkHover((link) => {
      hoveredLink = !hoveredNode && link ? link : null;
      emitCurrentHover();
      applyStyles();
    })
    .onNodeClick((node) => {
      emit("nodeClick", node.data);
    })
    .onNodeRightClick((node, event) => {
      event.preventDefault();
      hoveredNode = null;
      hoveredLink = null;
      emit("hoverChange", null);
      emit("nodeContextMenu", { node: node.data, x: event.clientX, y: event.clientY });
    })
    .onNodeDrag((node, translate) => {
      if (!isDraggingNode) {
        isDraggingNode = true;
        emit("hoverChange", null);
        unlockSimulation();
        if (node.data.nodeType === "project") {
          draggingProjectNode = node;
          syncProjectDragMode();
        }
      }
      if (node.data.nodeType === "project") {
        if (shiftKeyHeld) {
          captureTempChildAnchors(currentNodes, node.data.projectId, false, tempAnchoredNodes);
        } else {
          if (tempAnchoredNodes.size > 0) {
            releaseTempChildAnchors(tempAnchoredNodes, false);
          }
          applyClusterFollowDelta(
            currentNodes,
            node,
            { dx: translate.x, dy: translate.y },
            false,
            { includePinned: true },
          );
        }
      }
    })
    .onNodeDragEnd((node) => {
      isDraggingNode = false;
      draggingProjectNode = null;
      releaseTempChildAnchors(tempAnchoredNodes, false);
      emit("dragStateChange", null);
      if (typeof node.x === "number") node.fx = node.x;
      if (typeof node.y === "number") node.fy = node.y;
      snapshotPositions();
      forceRedraw2D();
      emitPinnedCount();
    })
    .onLinkClick((link) => emit("edgeClick", link.data))
    .onBackgroundClick(() => emit("backgroundClick"));

  if (props.layoutMode !== "force") {
    graph.dagMode(props.layoutMode);
  }

  const savedCam = graphSession.camera2D.value;
  const allNodesCached = props.nodes.length > 0 && props.nodes.every((n) => posCache.has(n.id));

  if (allNodesCached && savedCam) {
    syncGraphData(false, true, true);
    graph.centerAt(savedCam.x, savedCam.y, 0);
    graph.zoom(savedCam.zoom, 0);
  } else if (allNodesCached) {
    syncGraphData(true, true, true);
  } else {
    syncGraphData(true, true, false);
  }

  resizeObserver = new ResizeObserver(() => {
    if (!hostRef.value || !graph) return;
    const w = hostRef.value.clientWidth;
    const h = hostRef.value.clientHeight;
    if (w > 0 && h > 0) graph.width(w).height(h);
  });
  resizeObserver.observe(el);
});

watch(
  () => [props.nodes, props.edges] as const,
  () => syncGraphData(false),
);

watch(
  () => props.hoverSuppressed,
  (suppressed) => {
    if (suppressed) emit("hoverChange", null);
  },
);

watch(
  () =>
    [
      props.highlight,
      props.colorBy,
      props.isDark,
      props.itemLabelMode,
      props.expandedProjectIds,
      props.selectedNodeId,
      props.rightInset,
    ] as const,
  () => applyStyles(),
);

watch(
  () => props.layoutMode,
  (mode) => {
    unlockSimulation();
    graph?.dagMode(mode === "force" ? null : mode);
  },
);

onUnmounted(() => {
  window.removeEventListener("keydown", handleShiftKey);
  window.removeEventListener("keyup", handleShiftKey);
  window.removeEventListener("blur", handleWindowBlur);
  releaseTempChildAnchors(tempAnchoredNodes, false);
  draggingProjectNode = null;
  emit("dragStateChange", null);
  snapshotPositions();
  snapshotCamera();
  lastTopologyKey = "";
  simulationFrozen = false;
  hoveredNode = null;
  hoveredLink = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
  graph?._destructor();
  graph = null;
  currentNodes = [];
  currentLinks = [];
});
</script>

<template>
  <div
    ref="hostRef"
    class="kb-graph-canvas-host"
    data-testid="graph-2d-canvas"
    @pointerdown.capture="handlePointerDownCapture"
    @pointermove="handlePointerMove"
    @pointerleave="handlePointerLeave"
  />
</template>
