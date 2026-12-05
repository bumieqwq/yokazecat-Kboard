import * as THREE from "three";
import SpriteText from "three-spritetext";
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
  isCollapsedProject: boolean;
  isBlocked: boolean;
  showItemLabels: boolean;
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

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
}

function adjustColorForWire(hex: string, isDark: boolean): THREE.Color {
  const base = new THREE.Color(hex);
  const target = new THREE.Color(isDark ? "#ffffff" : "#0f172a");
  return base.clone().lerp(target, isDark ? 0.34 : 0.24);
}

function createFloatingLabel(options: {
  text: string;
  height: number;
  yOffset: number;
  isDark: boolean;
  isDimmed: boolean;
  isHighlighted: boolean;
}): SpriteText {
  const { text, height, yOffset, isDark, isDimmed, isHighlighted } = options;
  const textColor = isDark ? (isHighlighted ? "#ffffff" : "#e2e8f0") : isHighlighted ? "#020617" : "#1e293b";
  const sprite = new SpriteText(text, height, textColor);
  sprite.backgroundColor = isDark
    ? isHighlighted
      ? "rgba(6, 12, 26, 0.68)"
      : "rgba(6, 12, 26, 0.42)"
    : isHighlighted
      ? "rgba(255, 255, 255, 0.86)"
      : "rgba(248, 250, 252, 0.66)";
  sprite.padding = [1.0, 2.4];
  sprite.borderRadius = 2.5;
  sprite.position.set(0, yOffset, 0);
  sprite.material.opacity = isDimmed ? 0.16 : 0.96;
  return sprite;
}

/** 全息星盘视觉：构建项目全息星盘仪与 7 类嵌套全息晶体任务节点。 */
export function buildHologramNode(options: BuildHologramNodeOptions): THREE.Object3D {
  const {
    node,
    degree,
    colorBy,
    isDark,
    isHighlighted,
    isDimmed,
    isCollapsedProject,
    isBlocked,
    showItemLabels,
    pool,
    spinners,
  } = options;

  const baseHex = resolveNodeColor(node, colorBy, isDark);
  const wireColor = adjustColorForWire(baseHex, isDark);
  const group = new THREE.Group();

  if (node.nodeType === "project") {
    const radius = 6.2 + Math.min(5.2, Math.log2(node.itemCount + 1) * 1.3);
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
      group.add(coreMesh);
      spinners.push({ object: coreMesh, axis: "y", speed: 0.22 });
    }

    // 2. 暗色下的柔和内部光晕 Sprite（克制半径，不遮蔽外层线框）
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
      group.add(halo);
    }

    // 3. 外层测地线全息线框球（EdgesGeometry，锐利无杂乱斜线）
    const cageMat = new THREE.LineBasicMaterial({
      color: wireColor,
      transparent: true,
      opacity: isDimmed ? 0.12 : isHighlighted ? 0.96 : node.archived ? 0.45 : isDark ? 0.72 : 0.78,
    });
    const cageLines = new THREE.LineSegments(pool.projectCageGeo, cageMat);
    cageLines.scale.setScalar(radius * 0.98);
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
    group.add(topPin);

    const bottomPin = new THREE.Mesh(pool.projectPinGeo, pinMat);
    bottomPin.scale.setScalar(radius * 0.42);
    bottomPin.rotation.x = Math.PI;
    bottomPin.position.set(0, -radius * 1.18, 0);
    group.add(bottomPin);

    // 5. 程序化精密刻度星盘主环（倾斜载体 + Z 轴平滑自转）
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
    group.add(gimbalRing);
    spinners.push({ object: gimbalRing, axis: "y", speed: 0.11 });

    // 7. 轻量化项目悬浮标签
    const suffix = isCollapsedProject && node.itemCount > 0 ? ` (+${node.itemCount})` : "";
    const archivedTag = node.archived ? " [归档]" : "";
    const labelText = `${truncateText(node.name, 14)}${archivedTag}${suffix}`;
    group.add(
      createFloatingLabel({
        text: labelText,
        height: 3.5,
        yOffset: radius * 1.52 + 3.2,
        isDark,
        isDimmed,
        isHighlighted,
      }),
    );

    return group;
  }

  // 任务节点：按 ItemKind 呈现双层嵌套全息晶体
  const shape = pool.itemShapes[node.kind];
  const radius = Math.min(5.2, 2.8 + Math.log2(degree + 1) * 0.72 + (node.priority === 1 ? 0.65 : 0));
  const coreOpacity = isDimmed ? 0.14 : 0.92;

  // 已归档任务：仅保留冷灰半透明线框外壳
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
    if (node.kind === "task") {
      coreMesh.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    }
    group.add(coreMesh);
  }

  // 外层全息线框晶壳
  const shellMat = new THREE.LineBasicMaterial({
    color: wireColor,
    transparent: true,
    opacity: isDimmed ? 0.12 : isHighlighted ? 0.98 : node.archived ? 0.42 : isDark ? 0.74 : 0.78,
  });
  const shellLines = new THREE.LineSegments(shape.cage, shellMat);
  shellLines.scale.setScalar(radius * 1.02);
  if (node.kind === "task") {
    shellLines.rotation.set(Math.PI / 4, Math.PI / 4, 0);
  }
  group.add(shellLines);

  if (isHighlighted || node.priority === 1 || node.kind === "bug") {
    spinners.push({ object: shellLines, axis: "y", speed: isHighlighted ? 0.45 : 0.22 });
  }

  // P1 紧急任务附带旋转全息定位环
  if (node.priority === 1 && !node.archived) {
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
    group.add(reticle);
    spinners.push({ object: reticle, axis: "z", speed: -0.36 });
  }

  // 被未完成前置任务阻塞时，叠加外层珊瑚红正交警示环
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
    group.add(blockedRing);
    spinners.push({ object: blockedRing, axis: "x", speed: 0.42 });
  }

  // 任务标签：高亮展示 KEY + 标题；常驻开关打开时展示紧凑 KEY
  if (isHighlighted) {
    group.add(
      createFloatingLabel({
        text: `${node.key} ${truncateText(node.title, 14)}`,
        height: 2.3,
        yOffset: radius + 3.2,
        isDark,
        isDimmed: false,
        isHighlighted: true,
      }),
    );
  } else if (showItemLabels && !isDimmed) {
    group.add(
      createFloatingLabel({
        text: node.key,
        height: 2.3,
        yOffset: radius + 2.8,
        isDark,
        isDimmed: false,
        isHighlighted: false,
      }),
    );
  }

  return group;
}
