import * as THREE from "three";
import type { GraphNode, ItemKind } from "../../api/types";
import { resolveNodeColor, type GraphColorBy } from "./graphEngine";
import type { HologramAssetPool } from "./hologramAssets";

export interface HoloSpinTarget {
  object: THREE.Object3D;
  axis: "x" | "y" | "z";
  speed: number;
}

export interface BuildHologramNodeOptions {
  node: GraphNode;
  degree: number;
  colorBy: GraphColorBy;
  isDark: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isBlocked: boolean;
  pool: HologramAssetPool;
  spinners: HoloSpinTarget[];
}

export const ITEM_KIND_SHAPE_NAMES: Readonly<Record<ItemKind, string>> = {
  feature: "八面体晶核",
  bug: "二十面体警示核",
  story: "十二面体晶核",
  task: "立方晶格",
  spike: "六棱锥信标",
  doc: "六角棱柱",
  chore: "四面体微星",
};

/** 计算 3D 节点主体几何半径（不含外部星盘/警示环）。 */
export function computeNode3DBaseRadius(node: GraphNode, degree: number): number {
  if (node.nodeType === "project") {
    return 6.2 + Math.min(5.2, Math.log2(node.itemCount + 1) * 1.3);
  }
  if (node.nodeType === "doc") {
    return Math.min(4.6, 2.7 + Math.log2(degree + 1) * 0.55 + (node.pinned ? 0.45 : 0));
  }
  return Math.min(5.2, 2.8 + Math.log2(degree + 1) * 0.72 + (node.priority === 1 ? 0.65 : 0));
}

/** 计算 3D 节点含外圈星盘或警示环的完整包围半径，用于屏幕牵引线起点与悬停外环贴合。 */
export function computeNode3DOuterRadius(node: GraphNode, degree: number, isBlocked: boolean): number {
  const base = computeNode3DBaseRadius(node, degree);
  if (node.nodeType === "project") {
    return base * 1.58;
  }
  if (node.nodeType === "doc") {
    return base * 1.24;
  }
  if (isBlocked && !node.archived) return base * 1.78;
  if (node.priority === 1 && !node.archived) return base * 1.46;
  return base * 1.12;
}

function adjustColorForWire(hex: string, isDark: boolean): THREE.Color {
  const base = new THREE.Color(hex);
  const target = new THREE.Color(isDark ? "#ffffff" : "#0f172a");
  return base.clone().lerp(target, isDark ? 0.34 : 0.24);
}

function disableRaycast(obj: THREE.Object3D): void {
  obj.raycast = () => undefined;
}

function createRootHitSphere(pool: HologramAssetPool, hitRadius: number): THREE.Mesh {
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
  });
  const mesh = new THREE.Mesh(pool.hitSphereGeo, hitMat);
  mesh.scale.setScalar(hitRadius);
  mesh.renderOrder = -10;
  return mesh;
}

/**
 * 全息星盘视觉：构建项目全息星盘仪与 7 类嵌套全息晶体任务节点。
 * - 全部装饰性网格/旋转星盘/光晕均关闭 raycast，统一由根部未旋转命中球承接拾取与拖拽，
 *   根治透明方角误触、归档任务穿透与旋转子物体拖拽偏移问题；
 * - 3D 标签已迁至屏幕空间全息牵引层，彻底免疫 Bloom 糊字与几何穿模。
 */
export function buildHologramNode(options: BuildHologramNodeOptions): THREE.Object3D {
  const { node, degree, colorBy, isDark, isHighlighted, isDimmed, isBlocked, pool, spinners } = options;

  const baseHex = resolveNodeColor(node, colorBy, isDark);
  const wireColor = adjustColorForWire(baseHex, isDark);
  const group = new THREE.Group();
  const radius = computeNode3DBaseRadius(node, degree);

  if (node.nodeType === "project") {
    // 唯一根部命中球：覆盖晶笼与星盘主体，不含透明方角
    group.add(createRootHitSphere(pool, radius * 1.18));

    const baseOpacity = isDimmed ? 0.14 : node.archived && !isHighlighted ? 0.44 : 0.95;

    // 1. 内层切面发光晶核（归档项目改为休眠空壳，不放实心核）
    if (!node.archived || isHighlighted) {
      const coreMat = new THREE.MeshStandardMaterial({
        color: baseHex,
        emissive: baseHex,
        emissiveIntensity: isDark ? (isHighlighted ? 0.78 : 0.36) : isHighlighted ? 0.24 : 0.08,
        flatShading: true,
        roughness: 0.28,
        metalness: 0.34,
        transparent: baseOpacity < 0.95,
        opacity: baseOpacity,
      });
      const coreMesh = new THREE.Mesh(pool.projectCoreGeo, coreMat);
      coreMesh.scale.setScalar(radius * 0.54);
      disableRaycast(coreMesh);
      group.add(coreMesh);
      spinners.push({ object: coreMesh, axis: "y", speed: 0.22 });
    }

    // 2. 暗色下的柔和内部光晕 Sprite（关闭射线避免透明方框抢占）
    if (isDark && !isDimmed && !node.archived) {
      const haloMat = new THREE.SpriteMaterial({
        map: pool.coreHaloTexture,
        color: baseHex,
        transparent: true,
        opacity: isHighlighted ? 0.5 : 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(radius * 2.25);
      disableRaycast(halo);
      group.add(halo);
    }

    // 3. 外层测地线全息线框球
    const cageMat = new THREE.LineBasicMaterial({
      color: wireColor,
      transparent: true,
      opacity: isDimmed ? 0.12 : isHighlighted ? 0.96 : node.archived ? 0.45 : isDark ? 0.72 : 0.78,
    });
    const cageLines = new THREE.LineSegments(pool.projectCageGeo, cageMat);
    cageLines.scale.setScalar(radius * 0.98);
    disableRaycast(cageLines);
    group.add(cageLines);
    spinners.push({ object: cageLines, axis: "y", speed: -0.14 });

    // 4. 上下极轴定位细针
    const pinMat = new THREE.MeshBasicMaterial({
      color: wireColor,
      transparent: true,
      opacity: isDimmed ? 0.1 : isHighlighted ? 0.9 : 0.58,
    });
    const topPin = new THREE.Mesh(pool.projectPinGeo, pinMat);
    topPin.scale.setScalar(radius * 0.42);
    topPin.position.set(0, radius * 1.18, 0);
    disableRaycast(topPin);
    group.add(topPin);

    const bottomPin = new THREE.Mesh(pool.projectPinGeo, pinMat);
    bottomPin.scale.setScalar(radius * 0.42);
    bottomPin.rotation.x = Math.PI;
    bottomPin.position.set(0, -radius * 1.18, 0);
    disableRaycast(bottomPin);
    group.add(bottomPin);

    // 5. 程序化精密刻度星盘主环（倾斜载体 + Z 轴平滑自转，关闭射线避免拖拽坐标偏移）
    const dialPivot = new THREE.Group();
    dialPivot.rotation.set(Math.PI / 2.7, 0, Math.PI / 10);
    const dialMat = new THREE.MeshBasicMaterial({
      map: pool.astrolabeDialTexture,
      color: wireColor,
      transparent: true,
      opacity: isDimmed ? 0.1 : isHighlighted ? 0.95 : node.archived ? 0.38 : isDark ? 0.78 : 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const dialPlane = new THREE.Mesh(pool.projectDialGeo, dialMat);
    dialPlane.scale.setScalar(radius * 3.15);
    disableRaycast(dialPlane);
    dialPivot.add(dialPlane);
    group.add(dialPivot);
    spinners.push({ object: dialPlane, axis: "z", speed: 0.18 });

    // 6. 反倾角精密辅助轨环
    const gimbalMat = new THREE.MeshBasicMaterial({
      color: wireColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isDimmed ? 0.08 : isHighlighted ? 0.76 : isDark ? 0.44 : 0.42,
      depthWrite: false,
    });
    const gimbalRing = new THREE.Mesh(pool.projectGimbalGeo, gimbalMat);
    gimbalRing.scale.setScalar(radius * 1.12);
    gimbalRing.rotation.set(Math.PI / 3.2, Math.PI / 4, 0);
    disableRaycast(gimbalRing);
    group.add(gimbalRing);
    spinners.push({ object: gimbalRing, axis: "y", speed: 0.11 });

    return group;
  }

  // 任务 / 文档节点：统一根部命中球（归档空壳同样稳定可点中）
  group.add(createRootHitSphere(pool, Math.max(4.0, radius * 1.32)));

  const effectiveKind: ItemKind = node.nodeType === "doc" ? "doc" : node.kind;
  const shape = pool.itemShapes[effectiveKind];
  const coreOpacity = isDimmed ? 0.14 : 0.92;

  if (!node.archived || isHighlighted) {
    const coreMat = new THREE.MeshStandardMaterial({
      color: baseHex,
      emissive: baseHex,
      emissiveIntensity: isDark ? (isHighlighted ? 0.85 : 0.34) : isHighlighted ? 0.25 : 0.08,
      flatShading: true,
      roughness: 0.32,
      metalness: 0.26,
      transparent: coreOpacity < 0.95,
      opacity: coreOpacity,
    });
    const coreMesh = new THREE.Mesh(shape.core, coreMat);
    coreMesh.scale.setScalar(radius * 0.56);
    if (effectiveKind === "task") {
      coreMesh.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    }
    disableRaycast(coreMesh);
    group.add(coreMesh);
  }

  const shellMat = new THREE.LineBasicMaterial({
    color: wireColor,
    transparent: true,
    opacity: isDimmed ? 0.12 : isHighlighted ? 0.98 : node.archived ? 0.42 : isDark ? 0.74 : 0.78,
  });
  const shellLines = new THREE.LineSegments(shape.cage, shellMat);
  shellLines.scale.setScalar(radius * 1.02);
  if (effectiveKind === "task") {
    shellLines.rotation.set(Math.PI / 4, Math.PI / 4, 0);
  }
  disableRaycast(shellLines);
  group.add(shellLines);

  const isUrgent = node.nodeType === "item" && node.priority === 1;
  if (isHighlighted || isUrgent || effectiveKind === "bug") {
    spinners.push({ object: shellLines, axis: "y", speed: isHighlighted ? 0.45 : 0.22 });
  }

  if (isUrgent && !node.archived) {
    const reticleMat = new THREE.MeshBasicMaterial({
      color: isDark ? "#fb7185" : "#dc2626",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isDimmed ? 0.1 : isHighlighted ? 0.9 : 0.62,
      depthWrite: false,
    });
    const reticle = new THREE.Mesh(pool.reticleRingGeo, reticleMat);
    reticle.scale.setScalar(radius * 0.96);
    reticle.rotation.x = Math.PI / 2.8;
    disableRaycast(reticle);
    group.add(reticle);
    spinners.push({ object: reticle, axis: "z", speed: -0.36 });
  }

  if (isBlocked && !node.archived) {
    const blockedMat = new THREE.MeshBasicMaterial({
      color: isDark ? "#fb7185" : "#e11d48",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isDimmed ? 0.14 : isHighlighted ? 0.95 : 0.78,
      depthWrite: false,
    });
    const blockedRing = new THREE.Mesh(pool.reticleRingGeo, blockedMat);
    blockedRing.scale.setScalar(radius * 1.18);
    blockedRing.rotation.y = Math.PI / 3;
    disableRaycast(blockedRing);
    group.add(blockedRing);
    spinners.push({ object: blockedRing, axis: "x", speed: 0.42 });
  }

  return group;
}
