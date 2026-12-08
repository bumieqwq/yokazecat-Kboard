import type { GraphNode, ItemKind } from "../../api/types";
import { resolveNodeColor, type GraphColorBy } from "./graphEngine";
import type { PlacedLabel } from "./labelLayout";

export interface DrawNode2DOptions {
  ctx: CanvasRenderingContext2D;
  node: GraphNode;
  x: number;
  y: number;
  globalScale: number;
  degree: number;
  colorBy: GraphColorBy;
  isDark: boolean;
  isHighlighted: boolean;
  isHovered: boolean;
  isDimmed: boolean;
  isBlocked: boolean;
  isPinned: boolean;
}

function drawRegularPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i * Math.PI * 2) / sides;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function shapeSpecForKind(kind: ItemKind): { sides: number; rotation: number } {
  switch (kind) {
    case "feature":
      return { sides: 4, rotation: 0 };
    case "bug":
      return { sides: 6, rotation: 0 };
    case "story":
      return { sides: 5, rotation: -Math.PI / 2 };
    case "task":
      return { sides: 4, rotation: Math.PI / 4 };
    case "spike":
      return { sides: 3, rotation: -Math.PI / 2 };
    case "doc":
      return { sides: 6, rotation: Math.PI / 6 };
    case "chore":
    default:
      return { sides: 3, rotation: Math.PI / 2 };
  }
}

export function nodeRadius2D(node: GraphNode, degree: number): number {
  if (node.nodeType === "project") {
    return 7.5 + Math.min(5, Math.log2(node.itemCount + 1) * 1.25);
  }
  if (node.nodeType === "doc") {
    return Math.min(4.8, 2.9 + Math.log2(degree + 1) * 0.55 + (node.pinned ? 0.4 : 0));
  }
  return Math.min(5.2, 3.0 + Math.log2(degree + 1) * 0.65 + (node.priority === 1 ? 0.6 : 0));
}

/** 计算 2D 节点含外圈星盘或警示环的完整世界半径，供牵引线贴环定位。 */
export function nodeOuterRadius2D(node: GraphNode, degree: number, isBlocked: boolean): number {
  const base = nodeRadius2D(node, degree);
  if (node.nodeType === "project") return base * 1.62;
  if (node.nodeType === "doc") return base * 1.18;
  if (isBlocked && !node.archived) return base * 1.74;
  if (node.priority === 1 && !node.archived) return base * 1.48;
  return base * 1.08;
}

/** 在 2D Canvas 上按全息星盘视觉绘制项目主星与 7 类嵌套全息晶体（标签已拆至顶层防堆叠绘制）。 */
export function drawHologramNode2D(options: DrawNode2DOptions): void {
  const {
    ctx,
    node,
    x,
    y,
    globalScale,
    degree,
    colorBy,
    isDark,
    isHighlighted,
    isHovered,
    isDimmed,
    isBlocked,
    isPinned,
  } = options;

  const color = resolveNodeColor(node, colorBy, isDark);
  const radius = nodeRadius2D(node, degree);
  const strokeWidth = Math.max(0.55, 1.05 / Math.sqrt(Math.max(0.5, globalScale)));

  ctx.save();
  ctx.globalAlpha = isHovered || isHighlighted ? 0.98 : isDimmed ? 0.2 : node.archived ? 0.5 : 0.96;

  if (node.nodeType === "project") {
    const dialR = radius * 1.62;
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth * (isHovered ? 1.15 : 0.85);
    ctx.beginPath();
    ctx.arc(x, y, dialR, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 12; i += 1) {
      const rad = (i * Math.PI * 2) / 12;
      const tickLen = i % 3 === 0 ? radius * 0.28 : radius * 0.14;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(rad) * (dialR - tickLen), y + Math.sin(rad) * (dialR - tickLen));
      ctx.lineTo(x + Math.cos(rad) * dialR, y + Math.sin(rad) * dialR);
      ctx.stroke();
    }

    if (isHovered) {
      ctx.strokeStyle = isDark ? "#67e8f9" : "#0d9488";
      ctx.lineWidth = strokeWidth * 1.2;
      ctx.beginPath();
      ctx.arc(x, y, dialR * 1.14, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (isDark && (isHighlighted || isHovered)) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
    }
    drawRegularPolygon(ctx, x, y, radius, 6, Math.PI / 6);
    ctx.strokeStyle = isDark ? "#e2e8f0" : color;
    ctx.lineWidth = strokeWidth;
    if (node.archived) ctx.setLineDash([2.5, 2.5]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!node.archived || isHighlighted || isHovered) {
      drawRegularPolygon(ctx, x, y, radius * 0.56, 6, 0);
      ctx.fillStyle = color;
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    if (isPinned) {
      drawPinnedDiamond2D(ctx, x + dialR * 0.72, y - dialR * 0.72, 2.5, isDark);
    }

    ctx.restore();
    return;
  }

  const spec = shapeSpecForKind(node.nodeType === "doc" ? "doc" : node.kind);
  if (isDark && (isHighlighted || isHovered)) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
  }

  drawRegularPolygon(ctx, x, y, radius, spec.sides, spec.rotation);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth * (isHovered ? 1.25 : 1);
  if (node.archived) ctx.setLineDash([2, 2]);
  ctx.stroke();
  ctx.setLineDash([]);

  if (!node.archived || isHighlighted || isHovered) {
    drawRegularPolygon(ctx, x, y, radius * 0.55, spec.sides, spec.rotation);
    ctx.fillStyle = color;
    ctx.fill();
  }

  ctx.shadowBlur = 0;

  if (node.nodeType === "item" && node.priority === 1 && !node.archived) {
    ctx.strokeStyle = isDark ? "#fb7185" : "#dc2626";
    ctx.lineWidth = strokeWidth * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.45, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (isBlocked && !node.archived) {
    ctx.strokeStyle = isDark ? "#fb7185" : "#e11d48";
    ctx.lineWidth = strokeWidth * 1.05;
    ctx.setLineDash([2.8, 2.0]);
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (isHovered) {
    ctx.strokeStyle = isDark ? "#67e8f9" : "#0d9488";
    ctx.lineWidth = strokeWidth * 1.15;
    ctx.beginPath();
    ctx.arc(x, y, nodeOuterRadius2D(node, degree, isBlocked) + 1.8, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (isPinned) {
    drawPinnedDiamond2D(ctx, x + radius * 0.96, y - radius * 0.96, 2.0, isDark);
  }

  ctx.restore();
}

function drawPinnedDiamond2D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  isDark: boolean,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
  ctx.fillStyle = isDark ? "#67e8f9" : "#0f766e";
  ctx.fill();
  ctx.strokeStyle = isDark ? "#060a14" : "#ffffff";
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.restore();
}

const FONT_SANS = '500 11.5px "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';
const FONT_SANS_BOLD = '600 11.5px "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';
const FONT_MONO = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FONT_SUFFIX = '500 10px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

/** 供 2D 独立标签层与 3D 导出 PNG 共用的屏幕像素级全息玻璃牵引卡片绘制器。 */
export function drawResolvedLabelsCanvas(
  ctx: CanvasRenderingContext2D,
  labels: readonly PlacedLabel[],
  isDark: boolean,
): void {
  if (labels.length === 0) return;

  // 1. 先绘制所有科技牵引折线与节点环锚点，保证线位于所有卡片之下
  for (const item of labels) {
    const active = item.isHighlighted || item.isFocused || item.isHovered;
    ctx.save();
    ctx.globalAlpha = Math.min(0.95, item.opacity * (active ? 0.92 : 0.62));
    ctx.strokeStyle = item.accentColor;
    ctx.lineWidth = item.isHovered || item.isFocused ? 1.25 : 1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(item.startX, item.startY);
    ctx.lineTo(item.elbowX, item.elbowY);
    ctx.lineTo(item.endX, item.endY);
    ctx.stroke();

    ctx.fillStyle = item.accentColor;
    ctx.beginPath();
    ctx.arc(item.startX, item.startY, item.isHovered || item.isFocused ? 2.5 : 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. 按逆序绘制卡片（低优先级先画，焦点/悬停在最顶层）
  for (let i = labels.length - 1; i >= 0; i -= 1) {
    const item = labels[i];
    if (!item) continue;
    const active = item.isHighlighted || item.isFocused || item.isHovered;
    const radius = 5;

    ctx.save();
    ctx.globalAlpha = item.opacity;

    // 轻薄全息玻璃底板
    ctx.fillStyle = isDark
      ? active
        ? "rgba(8, 16, 34, 0.88)"
        : "rgba(8, 15, 30, 0.74)"
      : active
        ? "rgba(255, 255, 255, 0.95)"
        : "rgba(255, 255, 255, 0.88)";

    ctx.beginPath();
    ctx.roundRect(item.x, item.y, item.width, item.height, radius);
    ctx.fill();

    // 1px 全息细边框（激活或阻塞时强化主题色边线）
    ctx.strokeStyle = item.isBlocked
      ? isDark
        ? "rgba(251, 113, 133, 0.78)"
        : "rgba(225, 29, 72, 0.55)"
      : active
        ? item.accentColor
        : isDark
          ? "rgba(148, 163, 184, 0.34)"
          : "rgba(15, 23, 42, 0.16)";
    ctx.lineWidth = active ? 1.15 : 0.85;
    ctx.stroke();

    // 左侧 2.5px 状态/项目竖条
    ctx.fillStyle = item.accentColor;
    ctx.beginPath();
    ctx.roundRect(item.x + 1, item.y + 3, 2.5, item.height - 6, 1.5);
    ctx.fill();

    const midY = item.y + item.height / 2 + 0.5;
    let cursorX = item.x + 8;

    // 等宽 KEY / 项目前缀微胶囊
    ctx.font = FONT_MONO;
    const badgeTextW = ctx.measureText(item.badgeText).width;
    const badgePillW = badgeTextW + 8;
    const badgePillH = item.height - 8;
    const badgePillY = item.y + 4;

    ctx.fillStyle = isDark ? "rgba(57, 197, 187, 0.16)" : "rgba(13, 148, 136, 0.12)";
    ctx.beginPath();
    ctx.roundRect(cursorX, badgePillY, badgePillW, badgePillH, 3);
    ctx.fill();

    ctx.fillStyle = item.isBlocked
      ? isDark
        ? "#fda4af"
        : "#be123c"
      : isDark
        ? "#67e8f9"
        : "#0f766e";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(item.badgeText, cursorX + 4, midY);
    cursorX += badgePillW + 5;

    // 主标题（仅 full 模式）
    if (item.titleText) {
      let suffixW = 0;
      if (item.suffixText) {
        ctx.font = FONT_SUFFIX;
        suffixW = Math.ceil(ctx.measureText(item.suffixText).width) + 6;
      }
      ctx.font = active ? FONT_SANS_BOLD : FONT_SANS;
      ctx.fillStyle = isDark ? (active ? "#f8fafc" : "#e2e8f0") : active ? "#020617" : "#1e293b";
      const pinReserve = item.isPinned ? 13 : 0;
      const suffixReserve = (suffixW > 0 ? suffixW : 0) + pinReserve + 7;
      const maxTitleW = Math.max(16, item.x + item.width - cursorX - suffixReserve);
      ctx.fillText(item.titleText, cursorX, midY, maxTitleW);
      cursorX += Math.min(ctx.measureText(item.titleText).width, maxTitleW) + 5;
    }

    // 尾缀计数/归档微标
    if (item.suffixText) {
      ctx.font = FONT_SUFFIX;
      ctx.fillStyle = isDark ? "#94a3b8" : "#64748b";
      ctx.fillText(item.suffixText, cursorX, midY);
    }

    // 已固定菱形锚定微标
    if (item.isPinned) {
      const px = item.x + item.width - 8;
      const py = item.y + item.height / 2;
      drawPinnedDiamond2D(ctx, px, py, 3.2, isDark);
    }

    ctx.restore();
  }
}

export interface LinkCurve2DGeometry {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  controlPoints: readonly number[] | null;
}

function computeCurveTangentAngle(x: number, y: number, geom: LinkCurve2DGeometry): number {
  const { sx, sy, tx, ty, controlPoints } = geom;
  const chordX = tx - sx;
  const chordY = ty - sy;
  if (!controlPoints || controlPoints.length < 2) {
    return Math.atan2(chordY, chordX);
  }
  const cpx = controlPoints[0] ?? (sx + tx) / 2;
  const cpy = controlPoints[1] ?? (sy + ty) / 2;
  const lenSq = Math.max(1e-6, chordX * chordX + chordY * chordY);
  const t = Math.min(1, Math.max(0, ((x - sx) * chordX + (y - sy) * chordY) / lenSq));
  const dx = 2 * (1 - t) * (cpx - sx) + 2 * t * (tx - cpx);
  const dy = 2 * (1 - t) * (cpy - sy) + 2 * t * (ty - cpy);
  return Math.atan2(dy, dx);
}

/** 绘制 2D 激活态连线：保持与未激活一致的极细线粗，叠加低一级平稳常驻辉光。 */
export function drawActiveLink2D(
  ctx: CanvasRenderingContext2D,
  geom: LinkCurve2DGeometry,
  color: string,
  isDark: boolean,
  globalScale: number,
): void {
  const lineWidth = Math.max(0.55, 0.75 / Math.sqrt(Math.max(0.6, globalScale)));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(geom.sx, geom.sy);
  if (geom.controlPoints && geom.controlPoints.length === 2) {
    ctx.quadraticCurveTo(geom.controlPoints[0] ?? geom.sx, geom.controlPoints[1] ?? geom.sy, geom.tx, geom.ty);
  } else {
    ctx.lineTo(geom.tx, geom.ty);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.globalAlpha = isDark ? 0.74 : 0.72;
  if (isDark) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 4.5;
  }
  ctx.stroke();
  ctx.restore();
}

/** 绘制 2D 极细锥形电波光丝脉冲（沿曲线切线方向滑行，与 3D 电波粒子统一风格）。 */
export function drawRadioPulseParticle2D(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  geom: LinkCurve2DGeometry,
  color: string,
  isDark: boolean,
  globalScale: number,
  animate: boolean,
): void {
  const nowMs = Date.now();
  const wave = animate
    ? 0.5 + 0.35 * Math.sin(nowMs * 0.0052) + 0.15 * Math.sin(nowMs * 0.0135)
    : 0.7;
  const invScale = 1 / Math.sqrt(Math.max(0.6, globalScale));
  const length = Math.max(3.8, 6.4 * invScale);
  const headHalfW = Math.max(0.32, 0.52 * invScale);
  const tailHalfW = Math.max(0.12, 0.18 * invScale);
  const angle = computeCurveTangentAngle(x, y, geom);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const grad = ctx.createLinearGradient(-length * 0.65, 0, length * 0.35, 0);
  grad.addColorStop(0, "rgba(255, 255, 255, 0)");
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, isDark ? "#ffffff" : color);

  if (isDark) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 6 + wave * 11;
  }
  ctx.globalAlpha = isDark ? 0.76 + wave * 0.24 : 0.65 + wave * 0.35;
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(length * 0.35, -headHalfW);
  ctx.lineTo(length * 0.35, headHalfW);
  ctx.lineTo(-length * 0.65, tailHalfW);
  ctx.lineTo(-length * 0.65, -tailHalfW);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
