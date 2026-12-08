import { describe, expect, it } from "vitest";
import type { GraphItemNode, GraphProjectNode } from "../../api/types";
import {
  createLabelCandidate,
  decideLabelPolicy,
  estimateTextPx,
  solveLabelLayout,
  truncateByVisualWidth,
  visualTextWidth,
  type LabelCandidate,
} from "./labelLayout";

function makeProjectNode(id: string, name: string, keyPrefix: string): GraphProjectNode {
  return {
    id: `project:${id}`,
    nodeType: "project",
    projectId: id,
    name,
    keyPrefix,
    color: "#39C5BB",
    state: "active",
    archived: false,
    itemCount: 4,
    openCount: 3,
    completedCount: 1,
    archivedItemCount: 0,
  };
}

function makeItemNode(projectId: string, key: string, title: string): GraphItemNode {
  return {
    id: `item:${projectId}:${key}`,
    nodeType: "item",
    projectId,
    projectName: "星图项目",
    projectColor: "#39C5BB",
    itemId: key,
    key,
    title,
    kind: "task",
    statusId: "started",
    statusName: "进行中",
    statusCategory: "started",
    priority: 2,
    sprintId: null,
    releaseId: null,
    labelIds: [],
    parentKey: null,
    dueDate: null,
    archived: false,
    updatedAt: "2026-12-07T00:00:00Z",
  };
}

describe("labelLayout 全息牵引卡防堆叠与密度分层求解器", () => {
  it("按全半角视觉宽度精准截断，不因中文过宽撑爆卡片", () => {
    expect(visualTextWidth("REL-1")).toBe(5);
    expect(visualTextWidth("权限校验")).toBe(8);
    expect(truncateByVisualWidth("权限校验接入测试模块超长标题", 14)).toBe("权限校验接入...");
    expect(truncateByVisualWidth("short", 14)).toBe("short");
  });

  it("A+C 密度策略：平时仅项目与悬停展示全卡，高亮超 4 点时非焦点邻居降为紧凑 KEY", () => {
    const item = makeItemNode("p1", "REL-2", "权限校验接入");
    const idle = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      itemLabelMode: "off",
      highlightedCount: 0,
    });
    expect(idle.include).toBe(false);

    const focused = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: true,
      isHighlighted: true,
      isDimmed: false,
      isBlocked: false,
      itemLabelMode: "off",
      highlightedCount: 6,
    });
    expect(focused).toEqual({ include: true, variant: "full", priority: 90 });

    const crowdedNeighbor = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: false,
      isHighlighted: true,
      isDimmed: false,
      isBlocked: false,
      itemLabelMode: "off",
      highlightedCount: 6,
    });
    expect(crowdedNeighbor).toEqual({ include: true, variant: "compact", priority: 52 });

    const blockedInChain = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: false,
      isHighlighted: true,
      isDimmed: false,
      isBlocked: true,
      itemLabelMode: "off",
      highlightedCount: 6,
    });
    expect(blockedInChain).toEqual({ include: true, variant: "full", priority: 82 });
  });

  it("密集 5 节点高亮集群经求解后互不重叠、避让右侧 440px 侧栏并生成有效牵引折线", () => {
    const p1 = makeProjectNode("p1", "验收项目64", "REL");
    const p2 = makeProjectNode("p2", "验收项目65", "DEP");
    const i1 = makeItemNode("p1", "REL-1", "底层认证模块");
    const i2 = makeItemNode("p1", "REL-2", "权限校验接入");
    const i3 = makeItemNode("p2", "DEP-1", "门户登录联调");

    // 模拟 2D 截图中 5 个几乎挤在同一点的密集节点
    const raw: Array<[GraphProjectNode | GraphItemNode, number, number, boolean, boolean]> = [
      [i2, 520, 320, true, false],
      [i3, 505, 336, false, true],
      [i1, 534, 304, false, false],
      [p1, 540, 328, false, false],
      [p2, 514, 352, false, false],
    ];

    const candidates: LabelCandidate[] = [];
    for (const [node, ax, ay, isFocused, isBlocked] of raw) {
      const c = createLabelCandidate({
        node,
        anchorX: ax,
        anchorY: ay,
        nodeScreenRadius: node.nodeType === "project" ? 16 : 9,
        colorBy: "project",
        isDark: true,
        isHovered: false,
        isFocused,
        isHighlighted: true,
        isDimmed: false,
        isBlocked,
        isCollapsedProject: false,
        itemLabelMode: "off",
        highlightedCount: 5,
      });
      if (c) candidates.push(c);
    }

    const viewport = { width: 1200, height: 760, rightInset: 440 };
    const placed = solveLabelLayout(candidates, viewport);
    expect(placed.length).toBe(5);

    const maxRight = viewport.width - viewport.rightInset - 10;
    for (const item of placed) {
      expect(item.x).toBeGreaterThanOrEqual(10);
      expect(item.x + item.width).toBeLessThanOrEqual(maxRight + 1);
      // 牵引线起点到终点应具备非零长度
      const len = Math.hypot(item.endX - item.startX, item.endY - item.startY);
      expect(len).toBeGreaterThan(6);
    }

    // 验证两两卡片矩形完全无重叠
    for (let a = 0; a < placed.length; a += 1) {
      for (let b = a + 1; b < placed.length; b += 1) {
        const ra = placed[a]!;
        const rb = placed[b]!;
        const ox = Math.min(ra.x + ra.width, rb.x + rb.width) - Math.max(ra.x, rb.x);
        const oy = Math.min(ra.y + ra.height, rb.y + rb.height) - Math.max(ra.y, rb.y);
        expect(ox > 0 && oy > 0).toBe(false);
      }
    }
  });

  it("节点固定态 isPinned 准确透传至 PlacedLabel 并预留锚定微标宽度", () => {
    const p1 = makeProjectNode("p1", "主星项目", "CORE");
    const free = createLabelCandidate({
      node: p1,
      anchorX: 400,
      anchorY: 300,
      nodeScreenRadius: 16,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: true,
      isHighlighted: true,
      isDimmed: false,
      isBlocked: false,
      isPinned: false,
      isCollapsedProject: false,
      itemLabelMode: "off",
      highlightedCount: 1,
    })!;
    const pinned = createLabelCandidate({
      node: p1,
      anchorX: 400,
      anchorY: 300,
      nodeScreenRadius: 16,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: true,
      isHighlighted: true,
      isDimmed: false,
      isBlocked: false,
      isPinned: true,
      isCollapsedProject: false,
      itemLabelMode: "off",
      highlightedCount: 1,
    })!;
    const [placedFree] = solveLabelLayout([free], { width: 1200, height: 760, rightInset: 0 });
    const [placedPinned] = solveLabelLayout([pinned], { width: 1200, height: 760, rightInset: 0 });
    expect(placedFree?.isPinned).toBe(false);
    expect(placedPinned?.isPinned).toBe(true);
    expect(placedPinned!.width).toBeGreaterThan(placedFree!.width);
  });

  it("中长项目名与后缀不再过早截断，且窄字符估算不过度虚胖并输出准确 attachSide", () => {
    const p1 = makeProjectNode("p1", "MCP 联调测试-38291", "MCP");
    const p2 = makeProjectNode("p2", "容器验收-CON-01", "CON");
    const c1 = createLabelCandidate({
      node: p1,
      anchorX: 320,
      anchorY: 260,
      nodeScreenRadius: 18,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      isCollapsedProject: false,
      itemLabelMode: "off",
      highlightedCount: 0,
    })!;
    const c2 = createLabelCandidate({
      node: p2,
      anchorX: 1120,
      anchorY: 260,
      nodeScreenRadius: 18,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      isCollapsedProject: false,
      itemLabelMode: "off",
      highlightedCount: 0,
    })!;

    expect(c1.titleText).toBe("MCP 联调测试-38291");
    expect(c2.titleText).toBe("容器验收-CON-01");
    // 含空格与连字符的窄字符估算应低于纯宽字符
    expect(estimateTextPx("A - 1.0", false, 11.5)).toBeLessThan(estimateTextPx("AAAAAAA", false, 11.5));

    const placed = solveLabelLayout([c1, c2], { width: 1200, height: 760, rightInset: 0 });
    expect(placed.length).toBe(2);
    for (const item of placed) {
      if (item.attachSide === "left") {
        expect(Math.abs(item.endX - item.x)).toBeLessThanOrEqual(1);
      } else if (item.attachSide === "right") {
        expect(Math.abs(item.endX - (item.x + item.width))).toBeLessThanOrEqual(1);
      } else if (item.attachSide === "top") {
        expect(Math.abs(item.endY - item.y)).toBeLessThanOrEqual(1);
      } else {
        expect(Math.abs(item.endY - (item.y + item.height))).toBeLessThanOrEqual(1);
      }
    }
  });

  it("常驻标签三态策略：L 仅 Key（compact）、Shift+L 常驻 Key+文字（full）且渲染非空标题", () => {
    const item = makeItemNode("p1", "CLOUD-1", "实现多租户令牌桶分布式限流网关");
    const keyPolicy = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      itemLabelMode: "key",
      highlightedCount: 0,
    });
    expect(keyPolicy).toEqual({ include: true, variant: "compact", priority: 30 });

    const fullPolicy = decideLabelPolicy({
      node: item,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      itemLabelMode: "full",
      highlightedCount: 0,
    });
    expect(fullPolicy).toEqual({ include: true, variant: "full", priority: 32 });

    const candidateKey = createLabelCandidate({
      node: item,
      anchorX: 400,
      anchorY: 300,
      nodeScreenRadius: 9,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      isCollapsedProject: false,
      itemLabelMode: "key",
      highlightedCount: 0,
    })!;
    const candidateFull = createLabelCandidate({
      node: item,
      anchorX: 400,
      anchorY: 300,
      nodeScreenRadius: 9,
      colorBy: "project",
      isDark: true,
      isHovered: false,
      isFocused: false,
      isHighlighted: false,
      isDimmed: false,
      isBlocked: false,
      isCollapsedProject: false,
      itemLabelMode: "full",
      highlightedCount: 0,
    })!;

    const [placedKey] = solveLabelLayout([candidateKey], { width: 1200, height: 760, rightInset: 0 });
    const [placedFull] = solveLabelLayout([candidateFull], { width: 1200, height: 760, rightInset: 0 });
    expect(placedKey?.variant).toBe("compact");
    expect(placedKey?.titleText).toBe("");
    expect(placedFull?.variant).toBe("full");
    expect(placedFull?.badgeText).toBe("CLOUD-1");
    expect(placedFull?.titleText.length).toBeGreaterThan(0);
    expect(placedFull!.width).toBeGreaterThan(placedKey!.width);
  });
});
