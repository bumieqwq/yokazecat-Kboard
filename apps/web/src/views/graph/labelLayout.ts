import type { GraphNode } from "../../api/types";
import { resolveNodeColor, type GraphColorBy } from "./graphEngine";

export type LabelVariant = "full" | "compact";
export type GraphItemLabelMode = "off" | "key" | "full";
export type LabelAttachSide = "left" | "right" | "top" | "bottom";

export interface LabelCandidate {
  id: string;
  node: GraphNode;
  anchorX: number;
  anchorY: number;
  nodeScreenRadius: number;
  accentColor: string;
  badgeText: string;
  titleText: string;
  suffixText: string;
  variant: LabelVariant;
  priority: number;
  opacity: number;
  depthOrder: number;
  isHighlighted: boolean;
  isFocused: boolean;
  isHovered: boolean;
  isBlocked: boolean;
  isDimmed: boolean;
  isPinned: boolean;
  isProject: boolean;
}

export interface LabelViewport {
  width: number;
  height: number;
  rightInset: number;
  topInset?: number;
  bottomInset?: number;
}

export interface PlacedLabel {
  id: string;
  nodeId: string;
  isProject: boolean;
  variant: LabelVariant;
  badgeText: string;
  titleText: string;
  suffixText: string;
  accentColor: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  isHighlighted: boolean;
  isFocused: boolean;
  isHovered: boolean;
  isBlocked: boolean;
  isDimmed: boolean;
  isPinned: boolean;
  anchorX: number;
  anchorY: number;
  startX: number;
  startY: number;
  elbowX: number;
  elbowY: number;
  endX: number;
  endY: number;
  attachSide: LabelAttachSide;
  overlapped: boolean;
}

export interface MeasureTextFn {
  (text: string, isMono: boolean, fontSize: number): number;
}

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ProtectedCircle {
  id: string;
  x: number;
  y: number;
  r: number;
}

interface SlotPlacement {
  x: number;
  y: number;
  startX: number;
  startY: number;
  elbowX: number;
  elbowY: number;
  endX: number;
  endY: number;
  attachSide: LabelAttachSide;
}

const CARD_HEIGHT_FULL = 24;
const CARD_HEIGHT_COMPACT = 20;
const CARD_GAP = 6;

// 8 方向优先序列：右上、正上、左上、正右、正左、右下、正下、左下
const SLOT_ANGLES: readonly number[] = [
  -0.56,
  -Math.PI / 2,
  -Math.PI + 0.56,
  0,
  Math.PI,
  0.56,
  Math.PI / 2,
  Math.PI - 0.56,
];

/** 计算中英文混合视觉宽度（全角计 2，半角计 1）。 */
export function visualTextWidth(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    width += code > 0x2e7f ? 2 : 1;
  }
  return width;
}

/** 按全半角视觉宽度安全截断文本，避免中文标签过宽或英文过早截断。 */
export function truncateByVisualWidth(text: string, maxUnits: number): string {
  if (visualTextWidth(text) <= maxUnits) return text;
  let units = 0;
  let end = 0;
  const budget = Math.max(2, maxUnits - 2);
  for (let i = 0; i < text.length; i += 1) {
    const step = text.charCodeAt(i) > 0x2e7f ? 2 : 1;
    if (units + step > budget) break;
    units += step;
    end = i + 1;
  }
  return `${text.slice(0, end)}...`;
}

export interface LabelPolicyInput {
  node: GraphNode;
  isHovered: boolean;
  isFocused: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isBlocked: boolean;
  itemLabelMode: GraphItemLabelMode;
  highlightedCount: number;
}

export interface LabelPolicyResult {
  include: boolean;
  variant: LabelVariant;
  priority: number;
}

/** A+C 融合信息密度分层策略：平时克制聚焦，高亮时主次分明。 */
export function decideLabelPolicy(input: LabelPolicyInput): LabelPolicyResult {
  const { node, isHovered, isFocused, isHighlighted, isDimmed, isBlocked, itemLabelMode, highlightedCount } = input;
  if (isHovered) {
    return { include: true, variant: "full", priority: 100 };
  }
  if (isFocused) {
    return { include: true, variant: "full", priority: 90 };
  }
  if (isBlocked && isHighlighted) {
    return { include: true, variant: "full", priority: 82 };
  }
  if (node.nodeType === "project") {
    return { include: true, variant: "full", priority: isHighlighted ? 74 : 60 };
  }
  if (isHighlighted) {
    return {
      include: true,
      variant: highlightedCount <= 4 || itemLabelMode === "full" ? "full" : "compact",
      priority: 52,
    };
  }
  if (itemLabelMode === "full" && !isDimmed) {
    return { include: true, variant: "full", priority: 32 };
  }
  if (itemLabelMode === "key" && !isDimmed) {
    return { include: true, variant: "compact", priority: 30 };
  }
  return { include: false, variant: "compact", priority: 0 };
}

export interface CreateCandidateOptions {
  node: GraphNode;
  anchorX: number;
  anchorY: number;
  nodeScreenRadius: number;
  colorBy: GraphColorBy;
  isDark: boolean;
  isHovered: boolean;
  isFocused: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isBlocked: boolean;
  isPinned?: boolean;
  isCollapsedProject: boolean;
  itemLabelMode: GraphItemLabelMode;
  highlightedCount: number;
  depthOrder?: number;
  distanceOpacity?: number;
}

/** 根据节点状态与 A+C 分层策略构造屏幕空间标签候选。 */
export function createLabelCandidate(options: CreateCandidateOptions): LabelCandidate | null {
  const policy = decideLabelPolicy(options);
  if (!policy.include) return null;

  const { node, isDark, isDimmed, isHighlighted, isFocused, isHovered, isBlocked, isCollapsedProject } = options;
  const accentColor = isBlocked && !node.archived
    ? (isDark ? "#fb7185" : "#e11d48")
    : resolveNodeColor(node, options.colorBy, isDark);

  let badgeText = "";
  let titleText = "";
  let suffixText = "";
  if (node.nodeType === "project") {
    badgeText = node.keyPrefix;
    titleText = truncateByVisualWidth(node.name, isHovered || isFocused ? 38 : 26);
    const parts: string[] = [];
    if (node.archived) parts.push("归档");
    if (isCollapsedProject && node.itemCount > 0) parts.push(`+${node.itemCount}`);
    suffixText = parts.join(" ");
  } else if (node.nodeType === "doc") {
    badgeText = node.category.toUpperCase();
    const titleBudget = isHovered ? 38 : isFocused ? 28 : isHighlighted ? 22 : 18;
    titleText = truncateByVisualWidth(node.title, titleBudget);
    if (node.archived) suffixText = "归档";
  } else {
    badgeText = node.key;
    const titleBudget = isHovered ? 38 : isFocused || isBlocked ? 28 : isHighlighted ? 22 : 18;
    titleText = truncateByVisualWidth(node.title, titleBudget);
    if (node.archived) suffixText = "归档";
  }

  // 降暗态保留 >= 0.44 有效透明度，确保暗/浅双主题均清晰可辨
  const baseOpacity = isHovered || isFocused || isHighlighted ? 0.98 : isDimmed ? 0.46 : 0.92;
  const distFactor = options.distanceOpacity ?? 1;

  return {
    id: node.id,
    node,
    anchorX: options.anchorX,
    anchorY: options.anchorY,
    nodeScreenRadius: Math.max(4, options.nodeScreenRadius),
    accentColor,
    badgeText,
    titleText,
    suffixText,
    variant: policy.variant,
    priority: policy.priority,
    opacity: Math.max(0.28, Math.min(1, baseOpacity * distFactor)),
    depthOrder: options.depthOrder ?? 0,
    isHighlighted,
    isFocused,
    isHovered,
    isBlocked,
    isDimmed,
    isPinned: Boolean(options.isPinned),
    isProject: node.nodeType === "project",
  };
}

const NARROW_ASCII_RE = /[ .,\-_/:()[\]iIl1|!'`]/;

export function estimateTextPx(text: string, isMono: boolean, fontSize: number): number {
  if (!text) return 0;
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    const code = text.charCodeAt(i);
    if (code > 0x2e7f) {
      width += fontSize * 1.0;
    } else if (isMono) {
      width += fontSize * 0.6;
    } else if (NARROW_ASCII_RE.test(ch)) {
      width += fontSize * 0.36;
    } else {
      width += fontSize * 0.56;
    }
  }
  return Math.ceil(width);
}

function computeCardBoxSize(
  candidate: LabelCandidate,
  variant: LabelVariant,
  measureText?: MeasureTextFn,
): { width: number; height: number } {
  const measure = measureText ?? estimateTextPx;
  const badgeW = measure(candidate.badgeText, true, 10.5) + 8;
  const pinW = candidate.isPinned ? 13 : 0;
  if (variant === "compact") {
    const suffixW = candidate.suffixText ? measure(candidate.suffixText, false, 10) + 5 : 0;
    return {
      width: Math.max(46, Math.ceil(15 + badgeW + suffixW + pinW + 3)),
      height: CARD_HEIGHT_COMPACT,
    };
  }
  const titleW = candidate.titleText ? measure(candidate.titleText, false, 11.5) + 5 : 0;
  const suffixW = candidate.suffixText ? measure(candidate.suffixText, false, 10) + 5 : 0;
  const maxCardW = candidate.isHovered || candidate.isFocused ? 420 : 340;
  return {
    width: Math.max(72, Math.min(maxCardW, Math.ceil(15 + badgeW + titleW + suffixW + pinW + 4))),
    height: CARD_HEIGHT_FULL,
  };
}

function rectOverlapArea(a: RectBox, b: RectBox, gap: number): number {
  const ox = Math.min(a.x + a.w + gap, b.x + b.w) - Math.max(a.x - gap, b.x);
  if (ox <= 0) return 0;
  const oy = Math.min(a.y + a.h + gap, b.y + b.h) - Math.max(a.y - gap, b.y);
  if (oy <= 0) return 0;
  return ox * oy;
}

function rectIntersectsCircle(rect: RectBox, c: ProtectedCircle): number {
  const nearestX = Math.max(rect.x, Math.min(c.x, rect.x + rect.w));
  const nearestY = Math.max(rect.y, Math.min(c.y, rect.y + rect.h));
  const dx = nearestX - c.x;
  const dy = nearestY - c.y;
  const distSq = dx * dx + dy * dy;
  if (distSq >= c.r * c.r) return 0;
  const pen = c.r - Math.sqrt(distSq);
  return pen * pen * 2.5;
}

function buildSlotPlacement(
  candidate: LabelCandidate,
  angle: number,
  tether: number,
  w: number,
  h: number,
  bounds: { left: number; right: number; top: number; bottom: number },
): SlotPlacement | null {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const startR = candidate.nodeScreenRadius + 3;
  const startX = candidate.anchorX + cos * startR;
  const startY = candidate.anchorY + sin * startR;
  const elbowX = candidate.anchorX + cos * tether;
  const elbowY = candidate.anchorY + sin * tether;

  let x = 0;
  let y = 0;
  let endX = elbowX;
  let endY = elbowY;
  let attachSide: LabelAttachSide = "left";

  if (cos > 0.25) {
    x = elbowX + 10;
    y = elbowY - h / 2;
    endX = x;
    endY = elbowY;
    attachSide = "left";
  } else if (cos < -0.25) {
    x = elbowX - 10 - w;
    y = elbowY - h / 2;
    endX = x + w;
    endY = elbowY;
    attachSide = "right";
  } else if (sin < 0) {
    x = elbowX - w / 2;
    y = elbowY - 4 - h;
    endX = elbowX;
    endY = y + h;
    attachSide = "bottom";
  } else {
    x = elbowX - w / 2;
    y = elbowY + 4;
    endX = elbowX;
    endY = y;
    attachSide = "top";
  }

  // 严格限制在左侧可见画布安全区内（避开右侧侧栏和画布边缘）
  const maxX = Math.max(bounds.left, bounds.right - w);
  const maxY = Math.max(bounds.top, bounds.bottom - h);
  x = Math.max(bounds.left, Math.min(maxX, x));
  y = Math.max(bounds.top, Math.min(maxY, y));

  // 重新将终点贴合到限位后的卡片最近边缘
  if (cos > 0.25) {
    endX = x;
    endY = Math.max(y + 4, Math.min(y + h - 4, elbowY));
  } else if (cos < -0.25) {
    endX = x + w;
    endY = Math.max(y + 4, Math.min(y + h - 4, elbowY));
  } else if (sin < 0) {
    endX = Math.max(x + 8, Math.min(x + w - 8, elbowX));
    endY = y + h;
  } else {
    endX = Math.max(x + 8, Math.min(x + w - 8, elbowX));
    endY = y;
  }

  // 若限位导致卡片压回自身节点核心，则放弃该槽位
  const selfCircle: ProtectedCircle = {
    id: candidate.id,
    x: candidate.anchorX,
    y: candidate.anchorY,
    r: candidate.nodeScreenRadius + 2,
  };
  if (rectIntersectsCircle({ x, y, w, h }, selfCircle) > 0) {
    return null;
  }

  return { x, y, startX, startY, elbowX, elbowY, endX, endY, attachSide };
}

function evaluatePenalty(
  rect: RectBox,
  candidateId: string,
  placedRects: readonly RectBox[],
  protectedCircles: readonly ProtectedCircle[],
): { labelOverlap: number; totalPenalty: number } {
  let labelOverlap = 0;
  for (const prev of placedRects) {
    labelOverlap += rectOverlapArea(rect, prev, CARD_GAP);
  }
  let circlePenalty = 0;
  for (const circle of protectedCircles) {
    if (circle.id === candidateId) continue;
    circlePenalty += rectIntersectsCircle(rect, circle);
  }
  return { labelOverlap, totalPenalty: labelOverlap + circlePenalty };
}

/**
 * 屏幕空间全息标签防堆叠与科技牵引折线求解器（3D/2D 共用）。
 * 优先按优先级寻找零重叠槽位；空间拥挤时非焦点自动降级为紧凑 KEY；
 * 仅在极端饱和时为高优先级节点选最小重叠面积槽位，避免无序糊团。
 */
export function solveLabelLayout(
  candidates: readonly LabelCandidate[],
  viewport: LabelViewport,
  measureText?: MeasureTextFn,
): PlacedLabel[] {
  if (candidates.length === 0 || viewport.width < 120 || viewport.height < 80) {
    return [];
  }

  const bounds = {
    left: 10,
    right: Math.max(130, viewport.width - Math.max(0, viewport.rightInset) - 10),
    top: viewport.topInset ?? 44,
    bottom: Math.max(96, viewport.height - (viewport.bottomInset ?? 48)),
  };

  const sorted = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.depthOrder - b.depthOrder;
  });

  const protectedCircles: ProtectedCircle[] = sorted
    .filter((c) => c.priority >= 50)
    .map((c) => ({
      id: c.id,
      x: c.anchorX,
      y: c.anchorY,
      r: Math.min(28, c.nodeScreenRadius + 3),
    }));

  const placed: PlacedLabel[] = [];
  const placedRects: RectBox[] = [];

  for (const candidate of sorted) {
    // 跳过已完全滑出可见画布的锚点
    if (
      candidate.anchorX < -40 ||
      candidate.anchorX > bounds.right + 40 ||
      candidate.anchorY < -40 ||
      candidate.anchorY > viewport.height + 40
    ) {
      continue;
    }

    const r = candidate.nodeScreenRadius;
    const rings = candidate.priority >= 60
      ? [Math.max(18, r + 14), Math.max(42, r + 36), Math.max(68, r + 62)]
      : candidate.variant === "full"
        ? [Math.max(18, r + 14), Math.max(40, r + 34), Math.max(64, r + 56)]
        : [Math.max(18, r + 14), Math.max(40, r + 34)];

    const variantsToTry: LabelVariant[] =
      candidate.variant === "full" && !candidate.isHovered && !candidate.isFocused
        ? ["full", "compact"]
        : [candidate.variant];

    let chosen: {
      variant: LabelVariant;
      slot: SlotPlacement;
      w: number;
      h: number;
      overlapped: boolean;
    } | null = null;

    let bestFallback: {
      variant: LabelVariant;
      slot: SlotPlacement;
      w: number;
      h: number;
      penalty: number;
    } | null = null;

    for (const variant of variantsToTry) {
      const { width: w, height: h } = computeCardBoxSize(candidate, variant, measureText);
      for (const tether of rings) {
        for (const angle of SLOT_ANGLES) {
          const slot = buildSlotPlacement(candidate, angle, tether, w, h, bounds);
          if (!slot) continue;
          const rect: RectBox = { x: slot.x, y: slot.y, w, h };
          const { labelOverlap, totalPenalty } = evaluatePenalty(
            rect,
            candidate.id,
            placedRects,
            protectedCircles,
          );
          if (labelOverlap === 0 && totalPenalty === 0) {
            chosen = { variant, slot, w, h, overlapped: false };
            break;
          }
          if (!bestFallback || totalPenalty < bestFallback.penalty) {
            bestFallback = { variant, slot, w, h, penalty: totalPenalty };
          }
        }
        if (chosen) break;
      }
      if (chosen) break;
    }

    // 未找到完全无重叠槽位：次级常驻标签（priority <= 32）自动退让隐藏；核心标签选最小重叠槽位
    if (!chosen) {
      if (candidate.priority <= 32 || !bestFallback) continue;
      chosen = {
        variant: bestFallback.variant,
        slot: bestFallback.slot,
        w: bestFallback.w,
        h: bestFallback.h,
        overlapped: bestFallback.penalty > 0,
      };
    }

    const { variant, slot, w, h, overlapped } = chosen;
    placedRects.push({ x: slot.x, y: slot.y, w, h });
    placed.push({
      id: candidate.id,
      nodeId: candidate.id,
      isProject: candidate.isProject,
      variant,
      badgeText: candidate.badgeText,
      titleText: variant === "full" ? candidate.titleText : "",
      suffixText: candidate.suffixText,
      accentColor: candidate.accentColor,
      x: Math.round(slot.x),
      y: Math.round(slot.y),
      width: w,
      height: h,
      opacity: candidate.opacity,
      isHighlighted: candidate.isHighlighted,
      isFocused: candidate.isFocused,
      isHovered: candidate.isHovered,
      isBlocked: candidate.isBlocked,
      isDimmed: candidate.isDimmed,
      isPinned: candidate.isPinned,
      anchorX: candidate.anchorX,
      anchorY: candidate.anchorY,
      startX: slot.startX,
      startY: slot.startY,
      elbowX: slot.elbowX,
      elbowY: slot.elbowY,
      endX: slot.endX,
      endY: slot.endY,
      attachSide: slot.attachSide,
      overlapped,
    });
  }

  return placed;
}
