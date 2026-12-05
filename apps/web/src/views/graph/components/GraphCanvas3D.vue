<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import ForceGraph3D, { type ForceGraph3DInstance, type LinkObject, type NodeObject } from "3d-force-graph";
import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { GraphEdge, GraphEdgeKind, GraphNode } from "../../../api/types";
import {
  clearSpatialSnapshot,
  graphSession,
  type CachedPos3D,
} from "../../../composables/graphSession";
import {
  resolveEdgeColor,
  type GraphColorBy,
  type GraphLayoutMode,
  type HighlightState,
} from "../graphEngine";
import { HologramAssetPool } from "../hologramAssets";
import { buildHologramNode, type HoloSpinTarget } from "../hologramNodes";
import {
  checkWebGLAvailable,
  createCentripetalForce,
  createHologramLights,
  createStarfieldBackdrop,
  disposeObject3D,
  formatEdgeTooltipHtml,
  formatNodeTooltipHtml,
  isGraph3DLink,
  isGraph3DNode,
  prefersReducedMotion,
  resolveEdgeCurvature,
  type Graph3DLink,
  type Graph3DNode,
} from "../sceneHelpers";

const props = defineProps<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  degreeById: ReadonlyMap<string, number>;
  blockedNodeIds: ReadonlySet<string>;
  highlight: HighlightState;
  expandedProjectIds: ReadonlySet<string>;
  colorBy: GraphColorBy;
  layoutMode: GraphLayoutMode;
  isDark: boolean;
  bloomEnabled: boolean;
  showItemLabels: boolean;
  animateMotion: boolean;
  rightInset: number;
}>();

const emit = defineEmits<{
  (event: "nodeClick", node: GraphNode): void;
  (event: "nodeContextMenu", payload: { node: GraphNode; x: number; y: number }): void;
  (event: "edgeClick", edge: GraphEdge): void;
  (event: "backgroundClick"): void;
  (event: "webglError"): void;
}>();

const hostRef = ref<HTMLDivElement | null>(null);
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
let simulationFrozen = false;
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
};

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

    // 激活线：常驻低一级柔光（1px 线粗不变）
    const lineMat = new THREE.LineBasicMaterial({
      color: base.clone(),
      transparent: true,
      opacity: props.isDark ? 0.74 : 0.72,
      blending: props.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      depthWrite: false,
    });

    // 电波脉冲粒子（必须返回单个 THREE.Mesh 供 three-forcegraph 提取 geometry/material）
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
    // 防止 three-forcegraph 切换高亮状态时误释放共享材质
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
  const isCollapsedProject =
    rawNode.data.nodeType === "project" && !props.expandedProjectIds.has(rawNode.data.projectId);
  const nodeSpinners: HoloSpinTarget[] = [];
  const obj = buildHologramNode({
    node: rawNode.data,
    degree: props.degreeById.get(rawNode.id) ?? 0,
    colorBy: props.colorBy,
    isDark: props.isDark,
    isHighlighted,
    isDimmed,
    isCollapsedProject,
    isBlocked: props.blockedNodeIds.has(rawNode.id),
    showItemLabels: props.showItemLabels,
    pool: assetPool,
    spinners: nodeSpinners,
  });
  spinnersByNode.set(rawNode.id, nodeSpinners);
  return obj;
}

function applyLinkStyles(): void {
  if (!graph) return;
  graph
    // 统一极细 1px 纯平面细线（无 3D 圆柱），激活时线粗不变，仅通过脉冲粒子与辉光呼吸凸显
    .linkWidth(0)
    .linkOpacity(0.58)
    .linkHoverPrecision(2.8)
    .linkCurvature((rawLink: LinkObject) =>
      isGraph3DLink(rawLink) ? resolveEdgeCurvature(rawLink.data) : 0,
    )
    .linkMaterial((rawLink: LinkObject) => {
      if (!isGraph3DLink(rawLink)) return null;
      const isHighlighted = props.highlight.active && props.highlight.edgeIds.has(rawLink.id);
      if (!isHighlighted) return null;
      return activeLinkMaterials.get(rawLink.data.kind)?.lineMat ?? null;
    })
    .linkColor((rawLink: LinkObject) => {
      if (!isGraph3DLink(rawLink)) return "#94a3b8";
      const isHighlighted = props.highlight.active && props.highlight.edgeIds.has(rawLink.id);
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
    // 激活链路：大间隔（2 颗）、缓慢流动、极小电波脉冲光点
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

  const topologyKey = buildTopologyKey();
  if (!forceReplace && lastTopologyKey !== "" && topologyKey === lastTopologyKey) {
    // 后台静默同步仅变更元数据（标题/状态等）时原地更新，避免重跑力导向导致画面抖动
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

  // 全部节点命中坐标缓存且要求冻结时，保持 cooldownTicks(0)，彻底消除切页/切模式导致的斥力向外扩散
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
  if (fitAfter) {
    window.setTimeout(() => graph?.zoomToFit(reducedMotion ? 0 : 500, 60), 320);
  }
}

function tickMotion(nowMs: number): void {
  rafId = window.requestAnimationFrame(tickMotion);
  const dt = lastFrameMs > 0 ? Math.min(0.05, (nowMs - lastFrameMs) / 1000) : 0.016;
  lastFrameMs = nowMs;

  // 激活线保持低一级常驻辉光，流动电波脉冲做更亮的波动辉光（线粗不变）
  if (props.highlight.active) {
    const wave =
      reducedMotion || !props.animateMotion
        ? 0.65
        : 0.5 + 0.35 * Math.sin(nowMs * 0.0052) + 0.15 * Math.sin(nowMs * 0.0135);
    for (const entry of activeLinkMaterials.values()) {
      if (props.isDark) {
        // 线条：克制的低一级常驻辉光
        entry.lineMat.color.copy(entry.base).multiplyScalar(0.98 + wave * 0.14);
        entry.lineMat.opacity = 0.74;
        // 极细电波粒子：更高一级的波动强辉光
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

  if (reducedMotion || !props.animateMotion) return;

  for (const list of spinnersByNode.values()) {
    for (const item of list) {
      item.object.rotation[item.axis] += item.speed * dt;
    }
  }
}

function focusNode(nodeId: string): void {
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

  // 若右侧嵌入式侧栏展开，将注视点向相机右方向微调，使目标节点稳定落在左侧可见星空正中
  const lookAt = baseVec.clone();
  const hostW = hostRef.value?.clientWidth ?? 0;
  if (props.rightInset > 0 && hostW > props.rightInset + 120) {
    const viewDir = lookAt.clone().sub(camPos).normalize();
    const rightAxis = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0)).normalize();
    const shiftFrac = (props.rightInset / hostW) * 0.42;
    const shiftWorld = distance * shiftFrac;
    lookAt.addScaledVector(rightAxis, shiftWorld);
    camPos.addScaledVector(rightAxis, shiftWorld);
  }

  graph.cameraPosition(
    { x: camPos.x, y: camPos.y, z: camPos.z },
    { x: lookAt.x, y: lookAt.y, z: lookAt.z },
    reducedMotion ? 0 : 600,
  );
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
  graph.zoomToFit(reducedMotion ? 0 : 500, 60);
}

function fitToView(): void {
  if (!graph) return;
  const pad = props.rightInset > 0 ? 96 : 60;
  window.setTimeout(() => graph?.zoomToFit(reducedMotion ? 0 : 450, pad), 180);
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
  const canvas = graph.renderer().domElement;
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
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
  if (
    typeof target.fx === "number" &&
    typeof target.fy === "number" &&
    typeof target.fz === "number"
  ) {
    delete target.fx;
    delete target.fy;
    delete target.fz;
    unlockSimulation();
    graph?.d3ReheatSimulation();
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
    return true;
  }
  return false;
}

defineExpose({ focusNode, resetCamera, fitToView, zoomBy, togglePinNode, isNodePinned, exportPng });

onMounted(() => {
  const el = hostRef.value;
  if (!el) return;
  if (!checkWebGLAvailable()) {
    emit("webglError");
    return;
  }

  try {
    assetPool = new HologramAssetPool();
    initActiveLinkMaterials();
    const instance = new ForceGraph3D(el, {
      controlType: "orbit",
      rendererConfig: { antialias: true, preserveDrawingBuffer: true },
    });
    graph = instance
      .width(el.clientWidth || 800)
      .height(el.clientHeight || 560)
      .showNavInfo(false)
      .lights(createHologramLights())
      .nodeThreeObject((node) => buildNodeVisual(node))
      .nodeLabel((node) =>
        isGraph3DNode(node) ? formatNodeTooltipHtml(node.data, props.blockedNodeIds.has(node.id)) : "",
      )
      .linkLabel((link) => (isGraph3DLink(link) ? formatEdgeTooltipHtml(link.data) : ""))
      .d3VelocityDecay(0.36)
      .d3AlphaDecay(0.032)
      .d3Force(
        "gravity",
        createCentripetalForce(true, () => (props.layoutMode === "force" ? 0.045 : 0)),
      )
      .linkWidth(0)
      .linkOpacity(0.58)
      .onDagError(() => false)
      .onNodeClick((node) => {
        if (!isGraph3DNode(node)) return;
        emit("nodeClick", node.data);
        focusNode(node.id);
      })
      .onNodeRightClick((node, event) => {
        event.preventDefault();
        if (!isGraph3DNode(node)) return;
        emit("nodeContextMenu", { node: node.data, x: event.clientX, y: event.clientY });
      })
      .onNodeDragEnd((node) => {
        if (typeof node.x === "number") node.fx = node.x;
        if (typeof node.y === "number") node.fy = node.y;
        if (typeof node.z === "number") node.fz = node.z;
      })
      .onLinkClick((link) => {
        if (isGraph3DLink(link)) emit("edgeClick", link.data);
      })
      .onBackgroundClick(() => emit("backgroundClick"));

    starfield = createStarfieldBackdrop();
    instance.scene().add(starfield);

    // 提高辉光阈值，仅让晶核与高亮连线克制发光，保持星盘刻度与测地线框锐利清晰
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(el.clientWidth || 800, el.clientHeight || 560),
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
      // 切页或 2D/3D 切回：冻结力导向不触发二次斥力脉冲，严格零漂移复原坐标与镜头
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
        graph.width(w).height(h);
        bloomPass?.setSize(w, h);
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
  () =>
    [
      props.highlight,
      props.colorBy,
      props.isDark,
      props.expandedProjectIds,
      props.blockedNodeIds,
      props.showItemLabels,
    ] as const,
  () => {
    const hNodes = props.highlight.active ? Array.from(props.highlight.nodeIds).sort().join(",") : "";
    const hEdges = props.highlight.active ? Array.from(props.highlight.edgeIds).sort().join(",") : "";
    const blockedSig = Array.from(props.blockedNodeIds).sort().join(",");
    const expSig = Array.from(props.expandedProjectIds).sort().join(",");
    const sig = `${props.highlight.active}|${hNodes}|${hEdges}|${props.colorBy}|${props.isDark}|${expSig}|${blockedSig}|${props.showItemLabels}`;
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
  snapshotPositions();
  snapshotCamera();
  lastTopologyKey = "";
  lastVisualSig = "";
  simulationFrozen = false;
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
  spinnersByNode.clear();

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
  <div ref="hostRef" class="kb-graph-canvas-host" data-testid="graph-3d-canvas" />
</template>
