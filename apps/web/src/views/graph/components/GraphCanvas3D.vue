<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import ForceGraph3D, { type ForceGraph3DInstance, type LinkObject, type NodeObject } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { GraphEdge, GraphEdgeKind, GraphNode } from "../../../api/types";
import {
  clearSpatialSnapshot,
  graphSession,
  type CachedPos3D,
} from "../../../composables/graphSession";
import { drawResolvedLabelsCanvas } from "../canvas2dHelpers";
import {
  resolveEdgeColor,
  type GraphColorBy,
  type GraphLayoutMode,
  type HighlightState,
} from "../graphEngine";
import { HologramAssetPool } from "../hologramAssets";
import {
  buildHologramNode,
  computeNode3DOuterRadius,
  type HoloSpinTarget,
} from "../hologramNodes";
import {
  createLabelCandidate,
  estimateTextPx,
  solveLabelLayout,
  type GraphItemLabelMode,
  type LabelCandidate,
  type MeasureTextFn,
  type PlacedLabel,
} from "../labelLayout";
import {
  applyClusterFollowDelta,
  captureTempChildAnchors,
  checkWebGLAvailable,
  computeAdaptiveLinkHoverPrecision,
  createCentripetalForce,
  createHologramLights,
  createStarfieldBackdrop,
  disposeObject3D,
  isGraph3DLink,
  isGraph3DNode,
  prefersReducedMotion,
  releaseTempChildAnchors,
  resolveEdgeCurvature,
  type Graph3DLink,
  type Graph3DNode,
  type GraphDragBannerState,
} from "../sceneHelpers";
import GraphLabelOverlay from "./GraphLabelOverlay.vue";
import type { GraphHoverState } from "./GraphTooltipCard.vue";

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
  bloomEnabled: boolean;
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
  (event: "webglError"): void;
}>();

const stageWrapRef = ref<HTMLDivElement | null>(null);
const hostRef = ref<HTMLDivElement | null>(null);
const stageWidth = ref(800);
const stageHeight = ref(560);
const overlayLabels = shallowRef<PlacedLabel[]>([]);
const reducedMotion = prefersReducedMotion();

interface OrbitControlsLike {
  target: { x: number; y: number; z: number };
}

function hasControlsTarget(ctrl: object): ctrl is OrbitControlsLike {
  if (!("target" in ctrl)) return false;
  const target = (ctrl as { target?: unknown }).target;
  if (typeof target !== "object" || target === null) return false;
  const t = target as Record<string, unknown>;
  return typeof t.x === "number" && typeof t.y === "number" && typeof t.z === "number";
}

let graph: ForceGraph3DInstance | null = null;
let assetPool: HologramAssetPool | null = null;
let resizeObserver: ResizeObserver | null = null;
let starfield: THREE.Group | null = null;
let hoverRingMesh: THREE.Mesh | null = null;
let hoverRingMat: THREE.MeshBasicMaterial | null = null;
let bloomPass: UnrealBloomPass | null = null;
let rafId: number | null = null;
let lastFrameMs = 0;

interface ActiveEdgeVisualMaterials {
  lineMat: THREE.LineBasicMaterial;
  particleMat: THREE.MeshBasicMaterial;
  particleMesh: THREE.Mesh;
  base: THREE.Color;
  bright: THREE.Color;
  disposeReal: () => void;
}

let currentNodes: Graph3DNode[] = [];
let currentLinks: Graph3DLink[] = [];
let lastTopologyKey = "";
let lastVisualSig = "";
let lastOverlaySig = "";
let simulationFrozen = false;
let isDraggingNode = false;
let shiftKeyHeld = false;
let draggingProjectNode: Graph3DNode | null = null;
let orbitGuardRestore: (() => void) | null = null;
let hoveredNode: Graph3DNode | null = null;
let hoveredLink: Graph3DLink | null = null;
let lastAdaptiveLinkPrecision = 2.8;
let lastReportedPinnedCount = -1;
let pointerX = 0;
let pointerY = 0;
const tempAnchoredNodes = new Map<string, Graph3DNode>();

function isSimNodePinned(node: Graph3DNode): boolean {
  if (tempAnchoredNodes.has(node.id)) return false;
  return (
    typeof node.fx === "number" &&
    typeof node.fy === "number" &&
    typeof node.fz === "number"
  );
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
    captureTempChildAnchors(currentNodes, proj.data.projectId, true, tempAnchoredNodes);
    emit("dragStateChange", {
      mode: "single",
      projectName: proj.data.name,
      branchCount,
    });
  } else {
    releaseTempChildAnchors(tempAnchoredNodes, true);
    emit("dragStateChange", {
      mode: "cluster",
      projectName: proj.data.name,
      branchCount,
    });
  }
}

function hasControlsEnabled(ctrl: object): ctrl is { enabled: boolean } {
  return "enabled" in ctrl && typeof (ctrl as { enabled?: unknown }).enabled === "boolean";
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

const posCache = graphSession.posCache3D;
const spinnersByNode = new Map<string, HoloSpinTarget[]>();
const activeLinkMaterials = new Map<GraphEdgeKind, ActiveEdgeVisualMaterials>();

const ACTIVE_EDGE_HEX: Readonly<Record<GraphEdgeKind, { dark: string; light: string }>> = {
  belongs_to: { dark: "#67E8F9", light: "#0284C7" },
  parent_child: { dark: "#5EEAD4", light: "#0D9488" },
  reference: { dark: "#FCD34D", light: "#D97706" },
  project_related: { dark: "#C4B5FD", light: "#7C3AED" },
  blocks: { dark: "#FDA4AF", light: "#E11D48" },
  relates_to: { dark: "#7DD3FC", light: "#0284C7" },
  duplicates: { dark: "#F9A8D4", light: "#DB2777" },
  project_depends: { dark: "#D8B4FE", light: "#7C3AED" },
  doc_link: { dark: "#C084FC", light: "#9333EA" },
};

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

function initActiveLinkMaterials(): void {
  if (!assetPool) return;
  const kinds: GraphEdgeKind[] = [
    "belongs_to",
    "parent_child",
    "reference",
    "project_related",
    "blocks",
    "relates_to",
    "duplicates",
    "project_depends",
  ];
  for (const kind of kinds) {
    const palette = ACTIVE_EDGE_HEX[kind];
    const base = new THREE.Color(props.isDark ? palette.dark : palette.light);
    const bright = base.clone().lerp(new THREE.Color("#ffffff"), props.isDark ? 0.55 : 0.15);

    const lineMat = new THREE.LineBasicMaterial({
      color: base.clone(),
      transparent: true,
      opacity: props.isDark ? 0.74 : 0.72,
      blending: props.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      depthWrite: false,
    });

    const particleMat = new THREE.MeshBasicMaterial({
      color: bright.clone(),
      transparent: true,
      opacity: 0.96,
      blending: props.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      depthWrite: false,
    });

    const realLineDispose = lineMat.dispose.bind(lineMat);
    const realParticleDispose = particleMat.dispose.bind(particleMat);
    lineMat.dispose = () => undefined;
    particleMat.dispose = () => undefined;

    const particleMesh = new THREE.Mesh(assetPool.particlePulseGeo, particleMat);

    activeLinkMaterials.set(kind, {
      lineMat,
      particleMat,
      particleMesh,
      base,
      bright,
      disposeReal: () => {
        realLineDispose();
        realParticleDispose();
      },
    });
  }
}

function syncActiveLinkMaterialsTheme(): void {
  for (const [kind, entry] of activeLinkMaterials) {
    const palette = ACTIVE_EDGE_HEX[kind];
    entry.base.set(props.isDark ? palette.dark : palette.light);
    entry.bright.copy(entry.base).lerp(new THREE.Color("#ffffff"), props.isDark ? 0.55 : 0.12);

    entry.lineMat.blending = props.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    entry.lineMat.color.copy(entry.base).multiplyScalar(props.isDark ? 1.02 : 1.0);
    entry.lineMat.opacity = props.isDark ? 0.74 : 0.72;
    entry.lineMat.needsUpdate = true;

    entry.particleMat.blending = props.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    entry.particleMat.color.copy(entry.bright).multiplyScalar(props.isDark ? 2.6 : 1.0);
    entry.particleMat.opacity = props.isDark ? 0.96 : 0.88;
    entry.particleMat.needsUpdate = true;
  }
  if (hoverRingMat) {
    hoverRingMat.color.set(props.isDark ? "#67e8f9" : "#0d9488");
    hoverRingMat.opacity = props.isDark ? 0.86 : 0.78;
    hoverRingMat.needsUpdate = true;
  }
}

function getRadioPulseMesh(kind: GraphEdgeKind): THREE.Object3D {
  const entry = activeLinkMaterials.get(kind);
  if (entry) return entry.particleMesh;
  return new THREE.Mesh(
    assetPool?.particlePulseGeo ?? new THREE.SphereGeometry(0.2, 6, 6),
    new THREE.MeshBasicMaterial({ color: "#67E8F9" }),
  );
}

function disposeActiveLinkMaterials(): void {
  for (const entry of activeLinkMaterials.values()) {
    entry.disposeReal();
  }
  activeLinkMaterials.clear();
}

function syncThemeAndBloom(): void {
  if (!graph) return;
  graph.backgroundColor(props.isDark ? "#060A14" : "#F4F7FB");
  if (starfield) starfield.visible = props.isDark;
  if (bloomPass) bloomPass.enabled = props.isDark && props.bloomEnabled;
  syncActiveLinkMaterialsTheme();
}

function buildNodeVisual(rawNode: NodeObject): THREE.Object3D {
  if (!isGraph3DNode(rawNode) || !assetPool) return new THREE.Object3D();
  const isHighlighted = props.highlight.active && props.highlight.nodeIds.has(rawNode.id);
  const isDimmed = props.highlight.active && !isHighlighted;
  const nodeSpinners: HoloSpinTarget[] = [];
  const obj = buildHologramNode({
    node: rawNode.data,
    degree: props.degreeById.get(rawNode.id) ?? 0,
    colorBy: props.colorBy,
    isDark: props.isDark,
    isHighlighted,
    isDimmed,
    isBlocked: props.blockedNodeIds.has(rawNode.id),
    pool: assetPool,
    spinners: nodeSpinners,
  });
  spinnersByNode.set(rawNode.id, nodeSpinners);
  return obj;
}

function applyLinkStyles(): void {
  if (!graph) return;
  const hoveredEdgeId = !props.hoverSuppressed && hoveredLink ? hoveredLink.id : null;
  graph
    .linkWidth(0)
    .linkOpacity(0.58)
    .linkHoverPrecision(lastAdaptiveLinkPrecision)
    .linkCurvature((rawLink: LinkObject) =>
      isGraph3DLink(rawLink) ? resolveEdgeCurvature(rawLink.data) : 0,
    )
    .linkMaterial((rawLink: LinkObject) => {
      if (!isGraph3DLink(rawLink)) return null;
      const isHighlighted =
        hoveredEdgeId === rawLink.id ||
        (props.highlight.active && props.highlight.edgeIds.has(rawLink.id));
      if (!isHighlighted) return null;
      return activeLinkMaterials.get(rawLink.data.kind)?.lineMat ?? null;
    })
    .linkColor((rawLink: LinkObject) => {
      if (!isGraph3DLink(rawLink)) return "#94a3b8";
      const isHighlighted =
        hoveredEdgeId === rawLink.id ||
        (props.highlight.active && props.highlight.edgeIds.has(rawLink.id));
      const isDimmed = props.highlight.active && !isHighlighted;
      return resolveEdgeColor(rawLink.data, props.isDark, isHighlighted, isDimmed);
    })
    .linkDirectionalArrowLength((rawLink: LinkObject) => {
      if (!isGraph3DLink(rawLink)) return 0;
      if (rawLink.data.kind === "blocks" || rawLink.data.kind === "project_depends") return 1.45;
      if (rawLink.data.kind === "parent_child" || rawLink.data.kind === "reference") return 1.15;
      return 0;
    })
    .linkDirectionalArrowRelPos(1)
    .linkDirectionalParticles((rawLink: LinkObject) => {
      if (reducedMotion || !isGraph3DLink(rawLink)) return 0;
      if (props.highlight.active && props.highlight.edgeIds.has(rawLink.id)) return 2;
      return 0;
    })
    .linkDirectionalParticleSpeed(0.0028)
    .linkDirectionalParticleThreeObject((rawLink: LinkObject) =>
      getRadioPulseMesh(isGraph3DLink(rawLink) ? rawLink.data.kind : "belongs_to"),
    );
}

function snapshotPositions(): void {
  for (const prev of currentNodes) {
    if (typeof prev.x === "number" && typeof prev.y === "number" && typeof prev.z === "number") {
      const entry: CachedPos3D = { x: prev.x, y: prev.y, z: prev.z };
      if (typeof prev.fx === "number") entry.fx = prev.fx;
      if (typeof prev.fy === "number") entry.fy = prev.fy;
      if (typeof prev.fz === "number") entry.fz = prev.fz;
      posCache.set(prev.id, entry);
    }
  }
}

function snapshotCamera(): void {
  if (!graph) return;
  const camPos = graph.camera().position;
  const controls = graph.controls();
  const target = hasControlsTarget(controls) ? controls.target : { x: 0, y: 0, z: 0 };
  if (
    Number.isFinite(camPos.x) &&
    Number.isFinite(camPos.y) &&
    Number.isFinite(camPos.z) &&
    Number.isFinite(target.x) &&
    Number.isFinite(target.y) &&
    Number.isFinite(target.z)
  ) {
    graphSession.camera3D.value = {
      pos: { x: camPos.x, y: camPos.y, z: camPos.z },
      lookAt: { x: target.x, y: target.y, z: target.z },
    };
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
  lastOverlaySig = "";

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
    graph.nodeThreeObject((node) => buildNodeVisual(node));
    applyLinkStyles();
    return;
  }

  lastTopologyKey = topologyKey;

  const nextIds = new Set(props.nodes.map((n) => n.id));
  for (const key of spinnersByNode.keys()) {
    if (!nextIds.has(key)) spinnersByNode.delete(key);
  }

  let hasUncachedNode = false;
  const nextNodes: Graph3DNode[] = props.nodes.map((node) => {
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
          z: anchor.z + (Math.random() - 0.5) * 32,
        };
      }
    }
    return { id: node.id, data: node };
  });

  const nextLinks: Graph3DLink[] = props.edges.map((edge) => ({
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
  applyLinkStyles();
  emitPinnedCount();
  if (fitAfter) {
    window.setTimeout(() => fitToView(), 320);
  }
}

const tmpProjVec = new THREE.Vector3();
const tmpCamPos = new THREE.Vector3();
let labelMeasureCtx: CanvasRenderingContext2D | null = null;
const labelMeasureCache = new Map<string, number>();

const measureLabelText: MeasureTextFn = (text, isMono, fontSize) => {
  if (!text) return 0;
  const cacheKey = `${isMono ? "m" : "s"}:${fontSize}:${text}`;
  const cached = labelMeasureCache.get(cacheKey);
  if (cached !== undefined) return cached;
  if (!labelMeasureCtx && typeof document !== "undefined") {
    labelMeasureCtx = document.createElement("canvas").getContext("2d");
  }
  let width: number;
  if (labelMeasureCtx) {
    labelMeasureCtx.font = isMono
      ? `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
      : `600 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif`;
    width = Math.ceil(labelMeasureCtx.measureText(text).width);
  } else {
    width = estimateTextPx(text, isMono, fontSize);
  }
  if (labelMeasureCache.size >= 512) labelMeasureCache.clear();
  labelMeasureCache.set(cacheKey, width);
  return width;
};

function updateScreenLabelsOverlay(force = false): void {
  if (!graph) return;
  const width = stageWidth.value;
  const height = stageHeight.value;
  if (width <= 0 || height <= 0) return;

  const cam = graph.camera();
  cam.getWorldPosition(tmpCamPos);
  const fovRad = ((cam instanceof THREE.PerspectiveCamera ? cam.fov : 50) * Math.PI) / 180;
  const focalPx = (height * 0.5) / Math.tan(fovRad * 0.5);

  const hoveredId = !props.hoverSuppressed && hoveredNode ? hoveredNode.id : null;
  const focusedId = props.selectedNodeId;
  const highlightedCount = props.highlight.active ? props.highlight.nodeIds.size : 0;

  const candidates: LabelCandidate[] = [];
  const sigParts: string[] = [
    `${width}x${height}:${props.rightInset}:${props.isDark ? 1 : 0}:${props.colorBy}:${props.itemLabelMode}:${hoveredId ?? ""}:${focusedId ?? ""}:${highlightedCount}`,
  ];

  for (const node of currentNodes) {
    if (typeof node.x !== "number" || typeof node.y !== "number" || typeof node.z !== "number") {
      continue;
    }
    const isHovered = hoveredId === node.id;
    const isFocused = focusedId === node.id;
    const isHighlighted = props.highlight.active && props.highlight.nodeIds.has(node.id);
    const isDimmed = props.highlight.active && !isHighlighted;
    const isBlocked = props.blockedNodeIds.has(node.id);
    const isCollapsedProject =
      node.data.nodeType === "project" && !props.expandedProjectIds.has(node.data.projectId);

    // 预筛不展示标签的节点，避免无意义的矩阵投影
    if (
      !isHovered &&
      !isFocused &&
      !isHighlighted &&
      node.data.nodeType !== "project" &&
      !(props.itemLabelMode !== "off" && !isDimmed)
    ) {
      continue;
    }

    tmpProjVec.set(node.x, node.y, node.z);
    const camDist = tmpProjVec.distanceTo(tmpCamPos);
    if (camDist < 1) continue;
    tmpProjVec.project(cam);
    // 位于相机背面或裁切面外则不绘制
    if (tmpProjVec.z < -1 || tmpProjVec.z > 1) continue;

    const sx = (tmpProjVec.x * 0.5 + 0.5) * width;
    const sy = (-tmpProjVec.y * 0.5 + 0.5) * height;
    const degree = props.degreeById.get(node.id) ?? 0;
    const worldOuterR = computeNode3DOuterRadius(node.data, degree, isBlocked);
    const screenOuterR = Math.max(6, Math.min(48, (worldOuterR * focalPx) / camDist));

    // 远景柔和渐隐：保证远处项目标签克制且不抢焦点
    const distanceOpacity =
      isHovered || isFocused || isHighlighted
        ? 1
        : Math.max(0.55, Math.min(1, 560 / Math.max(180, camDist)));

    const isPinned = isSimNodePinned(node);
    const candidate = createLabelCandidate({
      node: node.data,
      anchorX: sx,
      anchorY: sy,
      nodeScreenRadius: screenOuterR,
      colorBy: props.colorBy,
      isDark: props.isDark,
      isHovered,
      isFocused,
      isHighlighted,
      isDimmed,
      isBlocked,
      isPinned,
      isCollapsedProject,
      itemLabelMode: props.itemLabelMode,
      highlightedCount,
      depthOrder: tmpProjVec.z,
      distanceOpacity,
    });
    if (!candidate) continue;
    candidates.push(candidate);
    sigParts.push(`${node.id}:${Math.round(sx * 2)},${Math.round(sy * 2)},${Math.round(screenOuterR)},${isPinned ? 1 : 0}`);
  }

  const nextSig = sigParts.join("|");
  if (!force && nextSig === lastOverlaySig) return;
  lastOverlaySig = nextSig;

  overlayLabels.value = solveLabelLayout(
    candidates,
    {
      width,
      height,
      rightInset: props.rightInset,
      topInset: 46,
      bottomInset: 50,
    },
    measureLabelText,
  );
}

function tickMotion(nowMs: number): void {
  rafId = window.requestAnimationFrame(tickMotion);
  const dt = lastFrameMs > 0 ? Math.min(0.05, (nowMs - lastFrameMs) / 1000) : 0.016;
  lastFrameMs = nowMs;

  if (props.highlight.active) {
    const wave =
      reducedMotion || !props.animateMotion
        ? 0.65
        : 0.5 + 0.35 * Math.sin(nowMs * 0.0052) + 0.15 * Math.sin(nowMs * 0.0135);
    for (const entry of activeLinkMaterials.values()) {
      if (props.isDark) {
        entry.lineMat.color.copy(entry.base).multiplyScalar(0.98 + wave * 0.14);
        entry.lineMat.opacity = 0.74;
        entry.particleMat.color.copy(entry.bright).multiplyScalar(2.0 + wave * 2.2);
        entry.particleMat.opacity = 0.78 + wave * 0.22;
      } else {
        entry.lineMat.color.copy(entry.base);
        entry.lineMat.opacity = 0.7;
        entry.particleMat.color.copy(entry.bright);
        entry.particleMat.opacity = 0.55 + wave * 0.45;
      }
    }
  }

  // 实时对齐 3D 悬停指示外环（无需重建节点几何体）
  if (hoverRingMesh && graph) {
    if (
      hoveredNode &&
      !props.hoverSuppressed &&
      !isDraggingNode &&
      typeof hoveredNode.x === "number" &&
      typeof hoveredNode.y === "number" &&
      typeof hoveredNode.z === "number"
    ) {
      const deg = props.degreeById.get(hoveredNode.id) ?? 0;
      const outerR = computeNode3DOuterRadius(
        hoveredNode.data,
        deg,
        props.blockedNodeIds.has(hoveredNode.id),
      );
      hoverRingMesh.visible = true;
      hoverRingMesh.position.set(hoveredNode.x, hoveredNode.y, hoveredNode.z);
      hoverRingMesh.scale.setScalar(outerR * 0.92);
      hoverRingMesh.quaternion.copy(graph.camera().quaternion);
    } else {
      hoverRingMesh.visible = false;
    }
  }

  if (!reducedMotion && props.animateMotion) {
    for (const list of spinnersByNode.values()) {
      for (const item of list) {
        item.object.rotation[item.axis] += item.speed * dt;
      }
    }
  }

  // 按相机到目标点的实时距离自适应调整 1px 细线拾取容差
  if (graph) {
    const cam = graph.camera();
    const controls = graph.controls();
    const t = hasControlsTarget(controls) ? controls.target : { x: 0, y: 0, z: 0 };
    const dist = Math.hypot(cam.position.x - t.x, cam.position.y - t.y, cam.position.z - t.z);
    const nextPrecision = computeAdaptiveLinkHoverPrecision(dist);
    if (Math.abs(nextPrecision - lastAdaptiveLinkPrecision) >= 0.25) {
      lastAdaptiveLinkPrecision = nextPrecision;
      graph.linkHoverPrecision(nextPrecision);
    }
  }

  updateScreenLabelsOverlay(false);
}

function applyRightInsetShift3D(
  camPos: THREE.Vector3,
  lookAt: THREE.Vector3,
  distance: number,
  effectiveRightInset: number,
): void {
  const hostW = hostRef.value?.clientWidth ?? stageWidth.value;
  if (effectiveRightInset > 0 && hostW > effectiveRightInset + 120) {
    const viewDir = lookAt.clone().sub(camPos).normalize();
    const rightAxis = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0)).normalize();
    if (rightAxis.lengthSq() > 0.001) {
      const shiftFrac = (effectiveRightInset / hostW) * 0.42;
      const shiftWorld = distance * shiftFrac;
      lookAt.addScaledVector(rightAxis, shiftWorld);
      camPos.addScaledVector(rightAxis, shiftWorld);
    }
  }
}

function focusNode(nodeId: string, overrideRightInset?: number): void {
  if (!graph) return;
  const target = currentNodes.find((n) => n.id === nodeId);
  if (!target || typeof target.x !== "number" || typeof target.y !== "number" || typeof target.z !== "number") {
    return;
  }
  const distance = target.data.nodeType === "project" ? 165 : 135;
  const baseVec = new THREE.Vector3(target.x, target.y, target.z);
  const camDir = baseVec.lengthSq() > 1 ? baseVec.clone().normalize() : new THREE.Vector3(0, 0.15, 1).normalize();
  const camPos = baseVec.clone().addScaledVector(camDir, distance);
  camPos.y += 18;

  const lookAt = baseVec.clone();
  const effectiveInset = overrideRightInset ?? props.rightInset;
  applyRightInsetShift3D(camPos, lookAt, distance, effectiveInset);

  graph.cameraPosition(
    { x: camPos.x, y: camPos.y, z: camPos.z },
    { x: lookAt.x, y: lookAt.y, z: lookAt.z },
    reducedMotion ? 0 : 600,
  );
}

function focusEdge(edgeId: string, overrideRightInset?: number): void {
  if (!graph) return;
  const link = currentLinks.find((l) => l.id === edgeId);
  if (!link) return;
  const src =
    typeof link.source === "object" && link.source !== null && isGraph3DNode(link.source)
      ? link.source
      : currentNodes.find((n) => n.id === link.data.source);
  const tgt =
    typeof link.target === "object" && link.target !== null && isGraph3DNode(link.target)
      ? link.target
      : currentNodes.find((n) => n.id === link.data.target);
  if (
    !src ||
    !tgt ||
    typeof src.x !== "number" ||
    typeof src.y !== "number" ||
    typeof src.z !== "number" ||
    typeof tgt.x !== "number" ||
    typeof tgt.y !== "number" ||
    typeof tgt.z !== "number"
  ) {
    return;
  }

  const mid = new THREE.Vector3((src.x + tgt.x) / 2, (src.y + tgt.y) / 2, (src.z + tgt.z) / 2);
  const span = Math.hypot(tgt.x - src.x, tgt.y - src.y, tgt.z - src.z);
  const distance = Math.max(130, Math.min(340, span * 1.45 + 90));
  const currentDir = graph.camera().position.clone().sub(mid);
  if (currentDir.lengthSq() < 1) currentDir.set(0, 0.16, 1);
  currentDir.normalize();

  const camPos = mid.clone().addScaledVector(currentDir, distance);
  const lookAt = mid.clone();
  applyRightInsetShift3D(camPos, lookAt, distance, overrideRightInset ?? props.rightInset);

  graph.cameraPosition(
    { x: camPos.x, y: camPos.y, z: camPos.z },
    { x: lookAt.x, y: lookAt.y, z: lookAt.z },
    reducedMotion ? 0 : 520,
  );
}

function unpinAllNodes(): number {
  let released = 0;
  for (const node of currentNodes) {
    if (isSimNodePinned(node)) released += 1;
    delete node.fx;
    delete node.fy;
    delete node.fz;
    const cached = posCache.get(node.id);
    if (cached) {
      delete cached.fx;
      delete cached.fy;
      delete cached.fz;
    }
  }
  if (released > 0 && graph) {
    unlockSimulation();
    graph.d3ReheatSimulation();
    lastOverlaySig = "";
  }
  emitPinnedCount();
  return released;
}

function resetCamera(): void {
  if (!graph) return;
  for (const node of currentNodes) {
    delete node.fx;
    delete node.fy;
    delete node.fz;
  }
  clearSpatialSnapshot("3d", true);
  unlockSimulation();
  graph.d3ReheatSimulation();
  lastOverlaySig = "";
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
    const pts = currentNodes.filter(
      (n): n is Graph3DNode & { x: number; y: number; z: number } =>
        typeof n.x === "number" && typeof n.y === "number" && typeof n.z === "number",
    );
    if (pts.length === 0) {
      graph.zoomToFit(reducedMotion ? 0 : 450, 72);
      return;
    }
    const box = new THREE.Box3();
    for (const p of pts) {
      box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
    }
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const cam = graph.camera();
    const fov = ((cam instanceof THREE.PerspectiveCamera ? cam.fov : 50) * Math.PI) / 180;
    const hostW = hostRef.value?.clientWidth ?? stageWidth.value;
    const visibleW = Math.max(240, hostW - effectiveInset);
    const span = Math.max(size.x * (hostW / visibleW), size.y, size.z, 80);
    const distance = Math.max(150, (span * 0.68) / Math.tan(fov * 0.5));

    const currentDir = cam.position.clone().sub(center);
    if (currentDir.lengthSq() < 1) currentDir.set(0, 0.18, 1);
    currentDir.normalize();
    const camPos = center.clone().addScaledVector(currentDir, distance);
    const lookAt = center.clone();
    applyRightInsetShift3D(camPos, lookAt, distance, effectiveInset);

    graph.cameraPosition(
      { x: camPos.x, y: camPos.y, z: camPos.z },
      { x: lookAt.x, y: lookAt.y, z: lookAt.z },
      reducedMotion ? 0 : 450,
    );
  }, 180);
}

function zoomBy(factor: number): void {
  if (!graph) return;
  const cam = graph.camera();
  const controls = graph.controls();
  const target = hasControlsTarget(controls)
    ? new THREE.Vector3(controls.target.x, controls.target.y, controls.target.z)
    : new THREE.Vector3(0, 0, 0);
  const offset = cam.position.clone().sub(target);
  const nextDist = Math.max(36, Math.min(1800, offset.length() / factor));
  offset.setLength(nextDist);
  const nextPos = target.clone().add(offset);
  graph.cameraPosition(
    { x: nextPos.x, y: nextPos.y, z: nextPos.z },
    { x: target.x, y: target.y, z: target.z },
    reducedMotion ? 0 : 220,
  );
}

async function exportPng(): Promise<Blob | null> {
  if (!graph) return null;
  try {
    graph.postProcessingComposer().render();
  } catch {
    graph.renderer().render(graph.scene(), graph.camera());
  }
  updateScreenLabelsOverlay(true);
  const src = graph.renderer().domElement;
  if (src.width === 0 || src.height === 0) return null;

  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0);

  // 将当前可见的全息牵引折线与玻璃标签卡按实际缩放比合成至导出图
  const scaleX = stageWidth.value > 0 ? src.width / stageWidth.value : 1;
  const scaleY = stageHeight.value > 0 ? src.height / stageHeight.value : 1;
  ctx.save();
  ctx.scale(scaleX, scaleY);
  drawResolvedLabelsCanvas(ctx, overlayLabels.value, props.isDark);
  ctx.restore();

  return new Promise<Blob | null>((resolve) => {
    out.toBlob((blob) => resolve(blob), "image/png");
  });
}

function isNodePinned(nodeId: string): boolean {
  const target = currentNodes.find((n) => n.id === nodeId);
  return Boolean(
    target &&
      typeof target.fx === "number" &&
      typeof target.fy === "number" &&
      typeof target.fz === "number",
  );
}

function togglePinNode(nodeId: string): boolean {
  const target = currentNodes.find((n) => n.id === nodeId);
  if (!target) return false;
  if (isSimNodePinned(target)) {
    delete target.fx;
    delete target.fy;
    delete target.fz;
    const cached = posCache.get(target.id);
    if (cached) {
      delete cached.fx;
      delete cached.fy;
      delete cached.fz;
    }
    unlockSimulation();
    graph?.d3ReheatSimulation();
    lastOverlaySig = "";
    emitPinnedCount();
    return false;
  }
  if (
    typeof target.x === "number" &&
    typeof target.y === "number" &&
    typeof target.z === "number"
  ) {
    target.fx = target.x;
    target.fy = target.y;
    target.fz = target.z;
    lastOverlaySig = "";
    emitPinnedCount();
    return true;
  }
  return false;
}

function handlePointerDownCapture(event: PointerEvent): void {
  shiftKeyHeld = event.shiftKey;
  // 3D OrbitControls 注册早于 DragControls 且默认将 Shift+左键 绑定为镜头平移；
  // 若指针正悬停在节点命中球上按下左键，提前禁用 controls 阻止其误入 PAN 态。
  if (event.button === 0 && hoveredNode && graph) {
    const controls = graph.controls();
    if (controls && hasControlsEnabled(controls) && controls.enabled) {
      controls.enabled = false;
      const restore = () => {
        if (!isDraggingNode && controls && hasControlsEnabled(controls)) {
          controls.enabled = true;
        }
        orbitGuardRestore = null;
      };
      orbitGuardRestore?.();
      orbitGuardRestore = restore;
      window.addEventListener("pointerup", restore, { once: true });
    }
  }
}

function handlePointerMove(event: PointerEvent): void {
  if (shiftKeyHeld !== event.shiftKey) {
    shiftKeyHeld = event.shiftKey;
    if (draggingProjectNode) syncProjectDragMode();
  }
  const wrap = stageWrapRef.value;
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  pointerX = event.clientX - rect.left;
  pointerY = event.clientY - rect.top;
  if (hoveredNode || hoveredLink) {
    emitCurrentHover();
  }
}

function handlePointerLeave(): void {
  hoveredNode = null;
  hoveredLink = null;
  emit("hoverChange", null);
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
  if (!checkWebGLAvailable()) {
    emit("webglError");
    return;
  }

  window.addEventListener("keydown", handleShiftKey);
  window.addEventListener("keyup", handleShiftKey);
  window.addEventListener("blur", handleWindowBlur);

  try {
    stageWidth.value = el.clientWidth || 800;
    stageHeight.value = el.clientHeight || 560;

    assetPool = new HologramAssetPool();
    initActiveLinkMaterials();
    const instance = new ForceGraph3D(el, {
      controlType: "orbit",
      rendererConfig: { antialias: true, preserveDrawingBuffer: true },
    });
    graph = instance
      .width(stageWidth.value)
      .height(stageHeight.value)
      .showNavInfo(false)
      .lights(createHologramLights())
      .nodeThreeObject((node) => buildNodeVisual(node))
      .nodeLabel(() => "")
      .linkLabel(() => "")
      .showPointerCursor((obj) => Boolean(obj))
      .d3VelocityDecay(0.36)
      .d3AlphaDecay(0.032)
      .d3Force(
        "gravity",
        createCentripetalForce(true, () => (props.layoutMode === "force" ? 0.026 : 0)),
      )
      .linkWidth(0)
      .linkOpacity(0.58)
      .onDagError(() => false)
      .onNodeHover((node) => {
        hoveredNode = node && isGraph3DNode(node) ? node : null;
        if (hoveredNode) hoveredLink = null;
        emitCurrentHover();
      })
      .onLinkHover((link) => {
        const nextLink = !hoveredNode && link && isGraph3DLink(link) ? link : null;
        const changed = nextLink?.id !== hoveredLink?.id;
        hoveredLink = nextLink;
        emitCurrentHover();
        if (changed) applyLinkStyles();
      })
      .onNodeClick((node) => {
        if (!isGraph3DNode(node)) return;
        emit("nodeClick", node.data);
      })
      .onNodeRightClick((node, event) => {
        event.preventDefault();
        if (!isGraph3DNode(node)) return;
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
          if (isGraph3DNode(node) && node.data.nodeType === "project") {
            draggingProjectNode = node;
            syncProjectDragMode();
          }
        }
        if (isGraph3DNode(node) && node.data.nodeType === "project") {
          if (shiftKeyHeld) {
            captureTempChildAnchors(currentNodes, node.data.projectId, true, tempAnchoredNodes);
          } else {
            if (tempAnchoredNodes.size > 0) {
              releaseTempChildAnchors(tempAnchoredNodes, true);
            }
            applyClusterFollowDelta(
              currentNodes,
              node,
              { dx: translate.x, dy: translate.y, dz: translate.z },
              true,
              { includePinned: true },
            );
          }
        }
      })
      .onNodeDragEnd((node) => {
        isDraggingNode = false;
        draggingProjectNode = null;
        releaseTempChildAnchors(tempAnchoredNodes, true);
        emit("dragStateChange", null);
        if (typeof node.x === "number") node.fx = node.x;
        if (typeof node.y === "number") node.fy = node.y;
        if (typeof node.z === "number") node.fz = node.z;
        snapshotPositions();
        lastOverlaySig = "";
        emitPinnedCount();
      })
      .onLinkClick((link) => {
        if (isGraph3DLink(link)) emit("edgeClick", link.data);
      })
      .onBackgroundClick(() => emit("backgroundClick"));

    starfield = createStarfieldBackdrop();
    instance.scene().add(starfield);

    hoverRingMat = new THREE.MeshBasicMaterial({
      color: props.isDark ? "#67e8f9" : "#0d9488",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: props.isDark ? 0.86 : 0.78,
      depthWrite: false,
      toneMapped: false,
    });
    hoverRingMesh = new THREE.Mesh(assetPool.hoverRingGeo, hoverRingMat);
    hoverRingMesh.visible = false;
    hoverRingMesh.raycast = () => undefined;
    instance.scene().add(hoverRingMesh);

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(stageWidth.value, stageHeight.value),
      0.36,
      0.32,
      0.56,
    );
    instance.postProcessingComposer().addPass(bloomPass);

    syncThemeAndBloom();
    if (props.layoutMode !== "force") {
      instance.dagMode(props.layoutMode);
    }

    const savedCam = graphSession.camera3D.value;
    const allNodesCached = props.nodes.length > 0 && props.nodes.every((n) => posCache.has(n.id));

    if (allNodesCached && savedCam) {
      syncGraphData(false, true, true);
      instance.cameraPosition(savedCam.pos, savedCam.lookAt, 0);
    } else if (allNodesCached) {
      syncGraphData(true, true, true);
    } else {
      syncGraphData(true, true, false);
    }

    lastFrameMs = 0;
    rafId = window.requestAnimationFrame(tickMotion);

    resizeObserver = new ResizeObserver(() => {
      if (!hostRef.value || !graph) return;
      const w = hostRef.value.clientWidth;
      const h = hostRef.value.clientHeight;
      if (w > 0 && h > 0) {
        stageWidth.value = w;
        stageHeight.value = h;
        graph.width(w).height(h);
        bloomPass?.setSize(w, h);
        lastOverlaySig = "";
      }
    });
    resizeObserver.observe(el);
  } catch {
    emit("webglError");
  }
});

watch(
  () => [props.nodes, props.edges] as const,
  () => syncGraphData(false),
);

watch(
  () => props.bloomEnabled,
  () => {
    syncThemeAndBloom();
  },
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
      props.expandedProjectIds,
      props.blockedNodeIds,
      props.itemLabelMode,
      props.selectedNodeId,
      props.rightInset,
    ] as const,
  () => {
    lastOverlaySig = "";
    updateScreenLabelsOverlay(true);
    const hNodes = props.highlight.active ? Array.from(props.highlight.nodeIds).sort().join(",") : "";
    const hEdges = props.highlight.active ? Array.from(props.highlight.edgeIds).sort().join(",") : "";
    const blockedSig = Array.from(props.blockedNodeIds).sort().join(",");
    const expSig = Array.from(props.expandedProjectIds).sort().join(",");
    const sig = `${props.highlight.active}|${hNodes}|${hEdges}|${props.colorBy}|${props.isDark}|${expSig}|${blockedSig}`;
    if (sig === lastVisualSig) return;
    lastVisualSig = sig;
    syncThemeAndBloom();
    if (!graph) return;
    graph.nodeThreeObject((node) => buildNodeVisual(node));
    applyLinkStyles();
  },
);

watch(
  () => props.layoutMode,
  (mode) => {
    if (!graph) return;
    unlockSimulation();
    graph.dagMode(mode === "force" ? (null as unknown as "td") : mode);
  },
);

onUnmounted(() => {
  window.removeEventListener("keydown", handleShiftKey);
  window.removeEventListener("keyup", handleShiftKey);
  window.removeEventListener("blur", handleWindowBlur);
  if (orbitGuardRestore) {
    window.removeEventListener("pointerup", orbitGuardRestore);
    orbitGuardRestore = null;
  }
  releaseTempChildAnchors(tempAnchoredNodes, true);
  draggingProjectNode = null;
  emit("dragStateChange", null);
  snapshotPositions();
  snapshotCamera();
  lastTopologyKey = "";
  lastVisualSig = "";
  lastOverlaySig = "";
  simulationFrozen = false;
  hoveredNode = null;
  hoveredLink = null;
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
  spinnersByNode.clear();

  if (hoverRingMesh && graph) {
    graph.scene().remove(hoverRingMesh);
    hoverRingMesh = null;
  }
  hoverRingMat?.dispose();
  hoverRingMat = null;

  if (starfield && graph) {
    graph.scene().remove(starfield);
    disposeObject3D(starfield);
    starfield = null;
  }
  bloomPass = null;
  graph?._destructor();
  graph = null;
  currentNodes = [];
  currentLinks = [];
  disposeActiveLinkMaterials();
  assetPool?.dispose();
  assetPool = null;
});
</script>

<template>
  <div
    ref="stageWrapRef"
    class="kb-graph-canvas-wrap"
    @pointerdown.capture="handlePointerDownCapture"
    @pointermove="handlePointerMove"
    @pointerleave="handlePointerLeave"
  >
    <div ref="hostRef" class="kb-graph-canvas-host" data-testid="graph-3d-canvas" />
    <GraphLabelOverlay
      :labels="overlayLabels"
      :width="stageWidth"
      :height="stageHeight"
      :is-dark="isDark"
    />
  </div>
</template>
