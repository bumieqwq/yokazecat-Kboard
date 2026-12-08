import * as THREE from "three";
import type { LinkObject, NodeObject } from "3d-force-graph";
import type { GraphEdge, GraphNode } from "../../api/types";

export interface GraphDragBannerState {
  mode: "cluster" | "single";
  projectName: string;
  branchCount: number;
}

export interface Graph3DNode extends NodeObject {
  id: string;
  data: GraphNode;
}

export interface Graph3DLink extends LinkObject {
  id: string;
  data: GraphEdge;
}

export function isGraph3DNode(obj: NodeObject): obj is Graph3DNode {
  return "data" in obj && typeof obj.id === "string";
}

export function isGraph3DLink(obj: LinkObject): obj is Graph3DLink {
  return "data" in obj && "id" in obj && typeof obj.id === "string";
}

export function checkWebGLAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return ctx !== null;
  } catch {
    return false;
  }
}

export interface SimNodeLike {
  id?: string | number | undefined;
  data?: GraphNode | undefined;
  x?: number | undefined;
  y?: number | undefined;
  z?: number | undefined;
  vx?: number | undefined;
  vy?: number | undefined;
  vz?: number | undefined;
  fx?: number | undefined;
  fy?: number | undefined;
  fz?: number | undefined;
}

const LOCAL_ORBIT_SOFT_RADIUS = 48;

/**
 * 分层局部星团引力：
 * - 项目主星与无归属孤立节点受指向世界原点的温和向心约束，避免星团持续向外扩散；
 * - 任务子节点不再被拉向世界原点 (0,0,0)，而是柔和收敛于所属项目主星当前坐标，
 *   彻底解决拖动项目球远离原点时子分支始终朝原点偏斜拉扯的问题；
 * - 在非力导向 DAG 模式下 strength 自动归零，不干扰层次/辐射布局。
 */
export function createCentripetalForce<N extends SimNodeLike>(
  is3D: boolean,
  getStrength: () => number,
): ((alpha: number) => void) & { initialize: (nextNodes: N[]) => void } {
  let simNodes: N[] = [];
  let projectById = new Map<string, N>();

  const force = (alpha: number): void => {
    const strength = getStrength();
    if (strength <= 0) return;
    const k = strength * alpha;

    for (const node of simNodes) {
      if (typeof node.fx === "number" || typeof node.fy === "number") continue;
      if (typeof node.x !== "number" || typeof node.y !== "number") continue;
      if (typeof node.vx !== "number" || typeof node.vy !== "number") continue;

      if (node.data?.nodeType === "item") {
        const parent = projectById.get(node.data.projectId);
        if (parent && typeof parent.x === "number" && typeof parent.y === "number") {
          const dx = node.x - parent.x;
          const dy = node.y - parent.y;
          const dz =
            is3D && typeof node.z === "number" && typeof parent.z === "number"
              ? node.z - parent.z
              : 0;
          const dist = Math.hypot(dx, dy, dz);
          const localK = k * (dist > LOCAL_ORBIT_SOFT_RADIUS ? 0.55 : 0.14);
          node.vx -= dx * localK;
          node.vy -= dy * localK;
          if (is3D && typeof node.fz !== "number" && typeof node.vz === "number") {
            node.vz -= dz * localK;
          }
          continue;
        }
      }

      node.vx -= node.x * k;
      node.vy -= node.y * k;
      if (is3D && typeof node.fz !== "number" && typeof node.z === "number" && typeof node.vz === "number") {
        node.vz -= node.z * k;
      }
    }
  };

  force.initialize = (nextNodes: N[]) => {
    simNodes = nextNodes;
    projectById = new Map<string, N>();
    for (const node of nextNodes) {
      if (node.data?.nodeType === "project") {
        projectById.set(node.data.projectId, node);
      }
    }
  };
  return force;
}

export interface ClusterFollowOptions {
  /** 是否同时平移已固定子分支（同步更新 fx/fy/fz 以保持相对阵型），默认 true。 */
  includePinned?: boolean;
}

/**
 * 拖动项目主星时整团弹性跟随：默认将同项目下所有子任务（含已固定子分支）同步平移，
 * 对已固定子分支一并更新 fx/fy(/fz)，确保手工摆好的星团相对阵型整体搬家不脱节；
 * 按住 Shift 单拖项目球时由调用方改用临时锚定而不调用本函数。
 */
export function applyClusterFollowDelta<N extends SimNodeLike>(
  nodes: readonly N[],
  draggedNode: N,
  delta: { dx: number; dy: number; dz?: number },
  is3D: boolean,
  options: ClusterFollowOptions = {},
): number {
  if (draggedNode.data?.nodeType !== "project") return 0;
  const projectId = draggedNode.data.projectId;
  const includePinned = options.includePinned ?? true;
  const dz = delta.dz ?? 0;
  if (delta.dx === 0 && delta.dy === 0 && (!is3D || dz === 0)) return 0;

  let moved = 0;
  for (const node of nodes) {
    if (node.data?.nodeType !== "item" || node.data.projectId !== projectId) continue;
    const isPinned =
      typeof node.fx === "number" ||
      typeof node.fy === "number" ||
      (is3D && typeof node.fz === "number");
    if (isPinned && !includePinned) continue;

    if (typeof node.x === "number") node.x += delta.dx;
    if (typeof node.y === "number") node.y += delta.dy;
    if (is3D && typeof node.z === "number") node.z += dz;

    if (isPinned) {
      if (typeof node.fx === "number") node.fx += delta.dx;
      if (typeof node.fy === "number") node.fy += delta.dy;
      if (is3D && typeof node.fz === "number") node.fz += dz;
    }
    moved += 1;
  }
  return moved;
}

/**
 * Shift 单拖项目球期间：将同项目下原本未固定的子分支临时锚定在当前位置，
 * 阻止 D3 拖拽期间的高能量弹簧把分支顺带拉走；返回被临时锚定的节点集合供精准还原。
 */
export function captureTempChildAnchors<N extends SimNodeLike>(
  nodes: readonly N[],
  projectId: string,
  is3D: boolean,
  existing: Map<string, N>,
): number {
  let added = 0;
  for (const node of nodes) {
    if (node.data?.nodeType !== "item" || node.data.projectId !== projectId) continue;
    const id = typeof node.id === "string" ? node.id : node.data.id;
    if (existing.has(id)) continue;
    const alreadyPinned =
      typeof node.fx === "number" ||
      typeof node.fy === "number" ||
      (is3D && typeof node.fz === "number");
    if (alreadyPinned) continue;
    if (typeof node.x !== "number" || typeof node.y !== "number") continue;
    if (is3D && typeof node.z !== "number") continue;

    node.fx = node.x;
    node.fy = node.y;
    if (is3D) node.fz = node.z;
    existing.set(id, node);
    added += 1;
  }
  return added;
}

/** 释放 Shift 单拖期间施加的临时子分支锚点，绝不触碰用户原本固定的节点。 */
export function releaseTempChildAnchors<N extends SimNodeLike>(
  tempAnchored: Map<string, N>,
  is3D: boolean,
): number {
  let released = 0;
  for (const node of tempAnchored.values()) {
    delete node.fx;
    delete node.fy;
    if (is3D) delete node.fz;
    released += 1;
  }
  tempAnchored.clear();
  return released;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** 创建双层深空星空背景（远景微星 + 近景柔光星尘），仅暗色主题下显示。 */
export function createStarfieldBackdrop(): THREE.Group {
  const group = new THREE.Group();
  group.name = "kb-starfield";
  group.add(createStarLayer(900, 520, 1400, 1.9, 0.52));
  group.add(createStarLayer(220, 260, 620, 3.0, 0.42));
  return group;
}

function createStarLayer(
  count: number,
  minRadius: number,
  maxRadius: number,
  size: number,
  opacity: number,
): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color("#dbeafe"),
    new THREE.Color("#99f6e4"),
    new THREE.Color("#c7d2fe"),
    new THREE.Color("#f8fafc"),
  ];

  for (let i = 0; i < count; i += 1) {
    const radius = minRadius + Math.random() * (maxRadius - minRadius);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);

    const tint = palette[i % palette.length] ?? palette[0];
    if (tint) {
      colors[i * 3] = tint.r;
      colors[i * 3 + 1] = tint.g;
      colors[i * 3 + 2] = tint.b;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.raycast = () => undefined;
  return points;
}

/** 创建冷暖平衡的全息立体灯光组，凸显切面晶体明暗棱角。 */
export function createHologramLights(): THREE.Light[] {
  const ambient = new THREE.AmbientLight("#dbeafe", 0.72);
  const hemi = new THREE.HemisphereLight("#e0f2fe", "#1e293b", 0.58);
  const keyLight = new THREE.DirectionalLight("#ffffff", 1.15);
  keyLight.position.set(160, 220, 180);
  const rimLight = new THREE.DirectionalLight("#39c5bb", 0.65);
  rimLight.position.set(-180, -90, -140);
  return [ambient, hemi, keyLight, rimLight];
}

export function resolveEdgeCurvature(edge: GraphEdge): number {
  switch (edge.kind) {
    case "blocks":
      return 0.22;
    case "duplicates":
      return 0.26;
    case "relates_to":
      return 0.12;
    case "project_depends":
      return 0.18;
    case "reference":
      return 0.18;
    case "project_related":
      return 0.14;
    case "parent_child":
      return 0.06;
    case "belongs_to":
    default:
      return 0;
  }
}

/** 按相机到观察目标的距离动态计算 3D 1px 细线拾取精度，远景易点中、近景不误吸邻近节点。 */
export function computeAdaptiveLinkHoverPrecision(cameraDistance: number): number {
  if (!Number.isFinite(cameraDistance) || cameraDistance <= 0) return 2.8;
  return Math.max(1.2, Math.min(7.5, Number((cameraDistance * 0.011).toFixed(2))));
}

export function disposeObject3D(root: THREE.Object3D): void {
  const disposedMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if ("geometry" in obj && obj.geometry instanceof THREE.BufferGeometry) {
      obj.geometry.dispose();
    }
    if ("material" in obj && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.Material && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          mat.dispose();
        }
      }
    }
  });
}
