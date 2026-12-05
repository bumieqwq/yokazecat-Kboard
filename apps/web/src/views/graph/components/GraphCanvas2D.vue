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
  resolveEdgeColor,
  type GraphColorBy,
  type GraphLayoutMode,
  type HighlightState,
} from "../graphEngine";
import {
  drawActiveLink2D,
  drawHologramNode2D,
  drawRadioPulseParticle2D,
  nodeRadius2D,
  type LinkCurve2DGeometry,
} from "../canvas2dHelpers";
import {
  formatEdgeTooltipHtml,
  formatNodeTooltipHtml,
  prefersReducedMotion,
  resolveEdgeCurvature,
} from "../sceneHelpers";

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
  highlight: HighlightState;
  expandedProjectIds: ReadonlySet<string>;
  colorBy: GraphColorBy;
  layoutMode: GraphLayoutMode;
  isDark: boolean;
  showItemLabels: boolean;
  animateMotion: boolean;
}>();

const emit = defineEmits<{
  (event: "nodeClick", node: GraphNode): void;
  (event: "nodeContextMenu", payload: { node: GraphNode; x: number; y: number }): void;
  (event: "edgeClick", edge: GraphEdge): void;
  (event: "backgroundClick"): void;
}>();

const hostRef = ref<HTMLDivElement | null>(null);
const reducedMotion = prefersReducedMotion();

let graph: ForceGraph<Graph2DNode, Graph2DLink> | null = null;
let resizeObserver: ResizeObserver | null = null;
let currentNodes: Graph2DNode[] = [];
let currentLinks: Graph2DLink[] = [];
let lastTopologyKey = "";
const posCache = graphSession.posCache2D;

function applyStyles(): void {
  if (!graph) return;
  graph
    .backgroundColor(props.isDark ? "#060A14" : "#F4F7FB")
    .linkCurvature((link) => resolveEdgeCurvature(link.data))
    .linkWidth(0.75)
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
      const isHighlighted = props.highlight.active && props.highlight.edgeIds.has(link.id);
      const isDimmed = props.highlight.active && !isHighlighted;
      return resolveEdgeColor(link.data, props.isDark, isHighlighted, isDimmed);
    })
    .linkDirectionalArrowLength((link) =>
      link.data.kind === "parent_child" || link.data.kind === "reference" ? 2.0 : 0,
    )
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

function syncGraphData(fitAfter = false, forceReplace = false): void {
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

  const nextNodes: Graph2DNode[] = props.nodes.map((node) => {
    const cached = posCache.get(node.id);
    if (cached) return { id: node.id, data: node, ...cached };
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

  currentNodes = nextNodes;
  currentLinks = nextLinks;
  graph.graphData({ nodes: nextNodes, links: nextLinks });
  applyStyles();
  if (fitAfter) {
    window.setTimeout(() => graph?.zoomToFit(reducedMotion ? 0 : 450, 60), 260);
  }
}

function focusNode(nodeId: string): void {
  if (!graph) return;
  const target = currentNodes.find((n) => n.id === nodeId);
  if (!target || typeof target.x !== "number" || typeof target.y !== "number") return;
  graph.centerAt(target.x, target.y, reducedMotion ? 0 : 450);
  graph.zoom(target.data.nodeType === "project" ? 2.6 : 3.4, reducedMotion ? 0 : 450);
}

function resetCamera(): void {
  if (!graph) return;
  for (const node of currentNodes) {
    delete node.fx;
    delete node.fy;
  }
  clearSpatialSnapshot("2d", true);
  graph.d3ReheatSimulation();
  graph.zoomToFit(reducedMotion ? 0 : 450, 60);
}

function fitToView(): void {
  if (!graph) return;
  window.setTimeout(() => graph?.zoomToFit(reducedMotion ? 0 : 450, 60), 180);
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
  if (typeof target.fx === "number" && typeof target.fy === "number") {
    delete target.fx;
    delete target.fy;
    graph?.d3ReheatSimulation();
    return false;
  }
  if (typeof target.x === "number" && typeof target.y === "number") {
    target.fx = target.x;
    target.fy = target.y;
    return true;
  }
  return false;
}

defineExpose({ focusNode, resetCamera, fitToView, togglePinNode, isNodePinned, exportPng });

onMounted(() => {
  const el = hostRef.value;
  if (!el) return;

  const instance = new ForceGraph<Graph2DNode, Graph2DLink>(el);
  graph = instance
    .width(el.clientWidth || 800)
    .height(el.clientHeight || 560)
    .nodeLabel((node) => formatNodeTooltipHtml(node.data))
    .linkLabel((link) => formatEdgeTooltipHtml(link.data))
    .nodeCanvasObject((node, ctx, globalScale) => {
      if (typeof node.x !== "number" || typeof node.y !== "number") return;
      const isHighlighted = props.highlight.active && props.highlight.nodeIds.has(node.id);
      const isDimmed = props.highlight.active && !isHighlighted;
      const isCollapsedProject =
        node.data.nodeType === "project" && !props.expandedProjectIds.has(node.data.projectId);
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
        isDimmed,
        isCollapsedProject,
        isPinned: typeof node.fx === "number" && typeof node.fy === "number",
        showItemLabels: props.showItemLabels,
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
    .onDagError(() => undefined)
    .onNodeClick((node) => {
      emit("nodeClick", node.data);
      focusNode(node.id);
    })
    .onNodeRightClick((node, event) => {
      event.preventDefault();
      emit("nodeContextMenu", { node: node.data, x: event.clientX, y: event.clientY });
    })
    .onNodeDragEnd((node) => {
      if (typeof node.x === "number") node.fx = node.x;
      if (typeof node.y === "number") node.fy = node.y;
    })
    .onLinkClick((link) => emit("edgeClick", link.data))
    .onBackgroundClick(() => emit("backgroundClick"));

  if (props.layoutMode !== "force") {
    graph.dagMode(props.layoutMode);
  }

  const savedCam = graphSession.camera2D.value;
  const restoring =
    Boolean(savedCam) &&
    props.nodes.length > 0 &&
    props.nodes.every((n) => posCache.has(n.id));

  if (restoring && savedCam) {
    graph.cooldownTicks(0);
    syncGraphData(false, true);
    graph.centerAt(savedCam.x, savedCam.y, 0);
    graph.zoom(savedCam.zoom, 0);
    window.requestAnimationFrame(() => {
      graph?.cooldownTicks(Infinity);
    });
  } else {
    syncGraphData(true, true);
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
  () => [props.highlight, props.colorBy, props.isDark, props.showItemLabels, props.expandedProjectIds] as const,
  () => applyStyles(),
);

watch(
  () => props.layoutMode,
  (mode) => {
    graph?.dagMode(mode === "force" ? null : mode);
  },
);

onUnmounted(() => {
  snapshotPositions();
  snapshotCamera();
  lastTopologyKey = "";
  resizeObserver?.disconnect();
  resizeObserver = null;
  graph?._destructor();
  graph = null;
  currentNodes = [];
  currentLinks = [];
});
</script>

<template>
  <div ref="hostRef" class="kb-graph-canvas-host" data-testid="graph-2d-canvas" />
</template>
