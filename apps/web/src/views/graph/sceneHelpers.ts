import * as THREE from "three";
import type { LinkObject, NodeObject } from "3d-force-graph";
import type { GraphEdge, GraphNode } from "../../api/types";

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

export function formatNodeTooltipHtml(node: GraphNode): string {
  if (node.nodeType === "project") {
    const tag = node.archived ? " [已归档]" : "";
    return `<div class="kb-graph-tooltip"><strong>${escapeHtml(node.name)}${tag}</strong><br/>前缀：${escapeHtml(node.keyPrefix)} · 条目：${node.itemCount}（进行/待办 ${node.openCount}，已完成 ${node.completedCount}）</div>`;
  }
  const archivedText = node.archived ? " · 已归档" : "";
  return `<div class="kb-graph-tooltip"><strong>${escapeHtml(node.key)}</strong> ${escapeHtml(node.title)}<br/>项目：${escapeHtml(node.projectName)} · 状态：${escapeHtml(node.statusName)}${archivedText}</div>`;
}

export function formatEdgeTooltipHtml(edge: GraphEdge): string {
  const archivedText = edge.archived ? "（含归档）" : "";
  return `<div class="kb-graph-tooltip">${escapeHtml(edge.label)}${archivedText}</div>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
