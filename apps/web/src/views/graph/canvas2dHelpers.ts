import type { GraphNode, ItemKind } from "../../api/types";
import { resolveNodeColor, type GraphColorBy } from "./graphEngine";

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
  isDimmed: boolean;
  isCollapsedProject: boolean;
  isBlocked: boolean;
  isPinned: boolean;
  showItemLabels: boolean;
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

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
}

function drawLabel2D(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  isDark: boolean,
  isHighlighted: boolean,
  isDimmed: boolean,
): void {
  ctx.save();
  ctx.font = `${isHighlighted ? 600 : 500} ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.globalAlpha = isDimmed ? 0.18 : 0.94;

  const metrics = ctx.measureText(text);
  const padX = fontSize * 0.45;
  const padY = fontSize * 0.22;
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize + padY * 2;

  ctx.fillStyle = isDark
    ? isHighlighted
      ? "rgba(6, 12, 26, 0.72)"
      : "rgba(6, 12, 26, 0.45)"
    : isHighlighted
      ? "rgba(255, 255, 255, 0.88)"
      : "rgba(248, 250, 252, 0.72)";
  ctx.beginPath();
  ctx.roundRect(x - boxW / 2, y - boxH, boxW, boxH, fontSize * 0.25);
  ctx.fill();

  ctx.fillStyle = isDark ? (isHighlighted ? "#ffffff" : "#e2e8f0") : isHighlighted ? "#020617" : "#1e293b";
  ctx.fillText(text, x, y - padY);
  ctx.restore();
}

export function nodeRadius2D(node: GraphNode, degree: number): number {
  if (node.nodeType === "project") {
    return 7.5 + Math.min(5, Math.log2(node.itemCount + 1) * 1.25);
  }
  return Math.min(5.2, 3.0 + Math.log2(degree + 1) * 0.65 + (node.priority === 1 ? 0.6 : 0));
}

/** 在 2D Canvas 上按全息星盘视觉绘制项目主星与 7 类嵌套全息晶体。 */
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
    isDimmed,
    isCollapsedProject,
    isBlocked,
    isPinned,
    showItemLabels,
  } = options;

  const color = resolveNodeColor(node, colorBy, isDark);
  const radius = nodeRadius2D(node, degree);
  const strokeWidth = Math.max(0.55, 1.05 / Math.sqrt(Math.max(0.5, globalScale)));

  ctx.save();
  ctx.globalAlpha = isDimmed ? 0.16 : node.archived && !isHighlighted ? 0.48 : 0.96;

  if (node.nodeType === "project") {
    // 1. 精密刻度星盘外圈（12 刻度 + 3 段科技弧）
    const dialR = radius * 1.62;
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth * 0.85;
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

    // 2. 外层六边形全息线框罩
    if (isDark && isHighlighted) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
    }
    drawRegularPolygon(ctx, x, y, radius, 6, Math.PI / 6);
    ctx.strokeStyle = isDark ? "#e2e8f0" : color;
    ctx.lineWidth = strokeWidth;
    if (node.archived) ctx.setLineDash([2.5, 2.5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. 内层切面发光晶核
    if (!node.archived || isHighlighted) {
      drawRegularPolygon(ctx, x, y, radius * 0.56, 6, 0);
      ctx.fillStyle = color;
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    if (isPinned) {
      ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
      ctx.beginPath();
      ctx.arc(x + dialR * 0.72, y - dialR * 0.72, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const suffix = isCollapsedProject && node.itemCount > 0 ? ` (+${node.itemCount})` : "";
    const archivedTag = node.archived ? " [归档]" : "";
    const labelText = `${truncateText(node.name, 14)}${archivedTag}${suffix}`;
    const fontSize = Math.max(3.6, Math.min(11, 11.5 / Math.pow(globalScale, 0.65)));
    drawLabel2D(ctx, labelText, x, y - dialR - 2.2, fontSize, isDark, isHighlighted, isDimmed);
    ctx.restore();
    return;
  }

  // 任务节点：按 ItemKind 绘双层嵌套多边形
  const spec = shapeSpecForKind(node.kind);
  if (isDark && isHighlighted) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
  }

  // 外层棱线框
  drawRegularPolygon(ctx, x, y, radius, spec.sides, spec.rotation);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  if (node.archived) ctx.setLineDash([2, 2]);
  ctx.stroke();
  ctx.setLineDash([]);

  // 内层实心晶核（归档任务仅绘空壳线框）
  if (!node.archived || isHighlighted) {
    drawRegularPolygon(ctx, x, y, radius * 0.55, spec.sides, spec.rotation);
    ctx.fillStyle = color;
    ctx.fill();
  }

  ctx.shadowBlur = 0;

  // P1 紧急任务红色定位圈
  if (node.priority === 1 && !node.archived) {
    ctx.strokeStyle = isDark ? "#fb7185" : "#dc2626";
    ctx.lineWidth = strokeWidth * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.45, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 被未完成前置阻塞的任务叠加外层珊瑚红虚线警示圈
  if (isBlocked && !node.archived) {
    ctx.strokeStyle = isDark ? "#fb7185" : "#e11d48";
    ctx.lineWidth = strokeWidth * 1.05;
    ctx.setLineDash([2.8, 2.0]);
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (isPinned) {
    ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
    ctx.beginPath();
    ctx.arc(x + radius * 0.95, y - radius * 0.95, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  if (isHighlighted || (showItemLabels && !isDimmed)) {
    const label = isHighlighted ? `${node.key} ${truncateText(node.title, 14)}` : node.key;
    const baseSize = isHighlighted ? 10 : 8.5;
    const fontSize = Math.max(3.2, Math.min(10, baseSize / Math.pow(globalScale, 0.65)));
    drawLabel2D(ctx, label, x, y - radius - 2.2, fontSize, isDark, isHighlighted, false);
  }

  ctx.restore();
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

  // 从淡出尾迹过渡到高光白亮前端的极细锥形电波光丝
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
