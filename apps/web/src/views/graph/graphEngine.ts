import type {
  GraphEdge,
  GraphEdgeKind,
  GraphItemNode,
  GraphNode,
  GraphResponse,
  ItemKind,
  Priority,
  StatusCategory,
} from "../../api/types";

export type GraphColorBy = "project" | "status" | "priority" | "kind";
export type GraphLayoutMode = "force" | "radialout" | "td";
export type GraphHighlightMode = "chain" | "neighbors";

export interface GraphFilterState {
  includeArchived: boolean;
  kinds: ItemKind[];
  statusCategories: StatusCategory[];
  priorities: Priority[];
  sprintId: string | null;
  releaseId: string | null;
  labelId: string | null;
  edgeKinds: GraphEdgeKind[];
  hideIsolated: boolean;
  onlyBlockedChain: boolean;
}

export interface GraphSelection {
  nodeId: string | null;
  edgeId: string | null;
}

export interface VisibleGraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  degreeById: Map<string, number>;
  blockedNodeIds: Set<string>;
}

export interface HighlightState {
  active: boolean;
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

export const AUTO_EXPAND_ITEM_THRESHOLD = 150;

export const ALL_EDGE_KINDS: readonly GraphEdgeKind[] = [
  "belongs_to",
  "parent_child",
  "reference",
  "project_related",
  "blocks",
  "relates_to",
  "duplicates",
  "project_depends",
];

const ITEM_CHAIN_EDGE_KINDS = new Set<GraphEdgeKind>([
  "parent_child",
  "reference",
  "blocks",
  "relates_to",
  "duplicates",
]);

export function createDefaultFilterState(): GraphFilterState {
  return {
    includeArchived: false,
    kinds: [],
    statusCategories: [],
    priorities: [],
    sprintId: null,
    releaseId: null,
    labelId: null,
    edgeKinds: [...ALL_EDGE_KINDS],
    hideIsolated: false,
    onlyBlockedChain: false,
  };
}

/** 总览模式 ≤150 条目默认全展开，超过则收起为项目主星；单项目模式始终展开。 */
export function computeDefaultExpandedProjects(data: GraphResponse): Set<string> {
  if (data.scope === "project" || data.stats.itemCount <= AUTO_EXPAND_ITEM_THRESHOLD) {
    return new Set(data.projects.map((p) => p.id));
  }
  return new Set();
}

function itemMatchesFilters(item: GraphItemNode, filters: GraphFilterState): boolean {
  if (!filters.includeArchived && item.archived) return false;
  if (filters.kinds.length > 0 && !filters.kinds.includes(item.kind)) return false;
  if (filters.statusCategories.length > 0 && !filters.statusCategories.includes(item.statusCategory)) {
    return false;
  }
  if (filters.priorities.length > 0 && !filters.priorities.includes(item.priority)) return false;
  if (filters.sprintId && item.sprintId !== filters.sprintId) return false;
  if (filters.releaseId && item.releaseId !== filters.releaseId) return false;
  if (filters.labelId && !item.labelIds.includes(filters.labelId)) return false;
  return true;
}

export function buildVisibleGraph(
  data: GraphResponse,
  filters: GraphFilterState,
  expandedProjectIds: ReadonlySet<string>,
): VisibleGraphResult {
  const allowedEdgeKinds = new Set<GraphEdgeKind>(filters.edgeKinds);
  const projectNodes: GraphNode[] = [];
  const visibleProjectIds = new Set<string>();

  for (const node of data.nodes) {
    if (node.nodeType !== "project") continue;
    if (!filters.includeArchived && node.archived) continue;
    projectNodes.push(node);
    visibleProjectIds.add(node.projectId);
  }

  const itemNodes: GraphItemNode[] = [];
  const visibleItemIds = new Set<string>();

  for (const node of data.nodes) {
    if (node.nodeType !== "item") continue;
    if (!visibleProjectIds.has(node.projectId)) continue;
    const isExpanded = data.scope === "project" || expandedProjectIds.has(node.projectId);
    if (!isExpanded) continue;
    if (!itemMatchesFilters(node, filters)) continue;
    itemNodes.push(node);
    visibleItemIds.add(node.id);
  }

  const visibleNodeIds = new Set<string>([
    ...projectNodes.map((n) => n.id),
    ...itemNodes.map((n) => n.id),
  ]);

  const edges: GraphEdge[] = [];
  const seenEdgeIds = new Set<string>();
  const hasVisibleParentEdge = new Set<string>();

  for (const edge of data.edges) {
    if (!allowedEdgeKinds.has(edge.kind)) continue;
    if (!filters.includeArchived && edge.archived) continue;
    if (!visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target)) continue;
    if (seenEdgeIds.has(edge.id)) continue;
    seenEdgeIds.add(edge.id);
    edges.push(edge);
    if (edge.kind === "parent_child") {
      hasVisibleParentEdge.add(edge.target);
    }
  }

  // 若子任务的父任务被筛选隐藏，则将子任务临时挂回所属项目主星，避免悬浮脱链
  if (allowedEdgeKinds.has("belongs_to")) {
    for (const item of itemNodes) {
      if (!item.parentKey) continue;
      if (hasVisibleParentEdge.has(item.id)) continue;
      const projectNodeId = `project:${item.projectId}`;
      if (!visibleNodeIds.has(projectNodeId)) continue;
      const syntheticId = `belongs:${projectNodeId}->${item.id}`;
      if (seenEdgeIds.has(syntheticId)) continue;
      seenEdgeIds.add(syntheticId);
      edges.push({
        id: syntheticId,
        source: projectNodeId,
        target: item.id,
        kind: "belongs_to",
        projectId: item.projectId,
        archived: item.archived,
        label: "所属项目",
      });
    }
  }

  let finalNodes: GraphNode[] = [...projectNodes, ...itemNodes];
  let finalEdges = edges;

  if (filters.hideIsolated) {
    const connectedItemIds = new Set<string>();
    for (const edge of finalEdges) {
      if (ITEM_CHAIN_EDGE_KINDS.has(edge.kind)) {
        connectedItemIds.add(edge.source);
        connectedItemIds.add(edge.target);
      }
    }
    const keptIds = new Set<string>([
      ...projectNodes.map((n) => n.id),
      ...itemNodes.filter((n) => connectedItemIds.has(n.id)).map((n) => n.id),
    ]);
    finalNodes = finalNodes.filter((n) => keptIds.has(n.id));
    finalEdges = finalEdges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target));
  }

  if (filters.onlyBlockedChain) {
    const blockNodeIds = new Set<string>();
    for (const edge of finalEdges) {
      if (edge.kind === "blocks") {
        blockNodeIds.add(edge.source);
        blockNodeIds.add(edge.target);
      }
    }
    const anchorProjectIds = new Set<string>();
    for (const node of finalNodes) {
      if (blockNodeIds.has(node.id)) {
        anchorProjectIds.add(`project:${node.projectId}`);
      }
    }
    const keptIds = new Set<string>([...blockNodeIds, ...anchorProjectIds]);
    finalNodes = finalNodes.filter((n) => keptIds.has(n.id));
    finalEdges = finalEdges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target));
  }

  const degreeById = new Map<string, number>();
  const nodeById = new Map<string, GraphNode>();
  for (const node of finalNodes) {
    degreeById.set(node.id, 0);
    nodeById.set(node.id, node);
  }
  const blockedNodeIds = new Set<string>();
  for (const edge of finalEdges) {
    degreeById.set(edge.source, (degreeById.get(edge.source) ?? 0) + 1);
    degreeById.set(edge.target, (degreeById.get(edge.target) ?? 0) + 1);
    if (edge.kind === "blocks") {
      const src = nodeById.get(edge.source);
      const tgt = nodeById.get(edge.target);
      if (
        src &&
        tgt &&
        src.nodeType === "item" &&
        tgt.nodeType === "item" &&
        !src.archived &&
        src.statusCategory !== "completed" &&
        src.statusCategory !== "canceled"
      ) {
        blockedNodeIds.add(tgt.id);
      }
    }
  }

  return { nodes: finalNodes, edges: finalEdges, degreeById, blockedNodeIds };
}

/** 隔离模式：仅保留目标节点的完整上下游连通子图并重算节点度数。 */
export function isolateNodeSubgraph(
  visible: VisibleGraphResult,
  isolatedNodeId: string | null,
): { result: VisibleGraphResult; active: boolean } {
  if (!isolatedNodeId) {
    return { result: visible, active: false };
  }
  const hasTarget = visible.nodes.some((n) => n.id === isolatedNodeId);
  if (!hasTarget) {
    return { result: visible, active: false };
  }
  const chain = computeHighlightState(
    visible.nodes,
    visible.edges,
    { nodeId: isolatedNodeId, edgeId: null },
    "chain",
  );
  if (!chain.active) {
    return { result: visible, active: false };
  }
  const nodes = visible.nodes.filter((n) => chain.nodeIds.has(n.id));
  const edges = visible.edges.filter((e) => chain.edgeIds.has(e.id));
  const degreeById = new Map<string, number>();
  const keptNodeSet = new Set<string>();
  for (const node of nodes) {
    degreeById.set(node.id, 0);
    keptNodeSet.add(node.id);
  }
  for (const edge of edges) {
    degreeById.set(edge.source, (degreeById.get(edge.source) ?? 0) + 1);
    degreeById.set(edge.target, (degreeById.get(edge.target) ?? 0) + 1);
  }
  const blockedNodeIds = new Set<string>();
  for (const id of visible.blockedNodeIds) {
    if (keptNodeSet.has(id)) blockedNodeIds.add(id);
  }
  return { result: { nodes, edges, degreeById, blockedNodeIds }, active: true };
}

/** 计算点击节点或连线后的高亮集合，实现“点击高亮一条线”。 */
export function computeHighlightState(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  selection: GraphSelection,
  mode: GraphHighlightMode,
): HighlightState {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  if (selection.edgeId) {
    const edge = edges.find((e) => e.id === selection.edgeId);
    if (!edge) return { active: false, nodeIds, edgeIds };
    edgeIds.add(edge.id);
    nodeIds.add(edge.source);
    nodeIds.add(edge.target);
    return { active: true, nodeIds, edgeIds };
  }

  if (!selection.nodeId) {
    return { active: false, nodeIds, edgeIds };
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const startNode = nodeMap.get(selection.nodeId);
  if (!startNode) {
    return { active: false, nodeIds, edgeIds };
  }

  nodeIds.add(startNode.id);

  if (mode === "neighbors") {
    for (const edge of edges) {
      if (edge.source === startNode.id || edge.target === startNode.id) {
        edgeIds.add(edge.id);
        nodeIds.add(edge.source);
        nodeIds.add(edge.target);
      }
    }
    return { active: true, nodeIds, edgeIds };
  }

  // chain 模式：
  // - 选中任务时，沿 parent_child + reference 双向追溯整条上下游链路，并仅点亮根端所属项目锚点，不泛洪整个项目无关任务
  // - 选中项目时，点亮项目间关联边与本项目星团内全部连线
  if (startNode.nodeType === "project") {
    const queue: string[] = [startNode.id];
    const visited = new Set<string>([startNode.id]);
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      for (const edge of edges) {
        if (edge.source !== current && edge.target !== current) continue;
        const other = edge.source === current ? edge.target : edge.source;
        const otherNode = nodeMap.get(other);
        if (!otherNode) continue;

        if (
          current === startNode.id &&
          (edge.kind === "project_related" || edge.kind === "project_depends" || edge.kind === "relates_to") &&
          otherNode.nodeType === "project"
        ) {
          edgeIds.add(edge.id);
          nodeIds.add(other);
          continue;
        }
        if (otherNode.projectId === startNode.projectId) {
          edgeIds.add(edge.id);
          nodeIds.add(other);
          if (!visited.has(other)) {
            visited.add(other);
            queue.push(other);
          }
        }
      }
    }
    return { active: true, nodeIds, edgeIds };
  }

  // 选中任务节点：沿任务间关系（parent_child / reference）BFS 追踪完整链路
  const queue: string[] = [startNode.id];
  const visited = new Set<string>([startNode.id]);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    for (const edge of edges) {
      if (!ITEM_CHAIN_EDGE_KINDS.has(edge.kind)) continue;
      if (edge.source !== current && edge.target !== current) continue;
      const other = edge.source === current ? edge.target : edge.source;
      edgeIds.add(edge.id);
      nodeIds.add(other);
      if (!visited.has(other)) {
        visited.add(other);
        queue.push(other);
      }
    }
  }

  // 同时高亮链路中所有节点直连的所属项目锚点线（但不展开项目下其他无关分支）
  for (const edge of edges) {
    if (edge.kind !== "belongs_to") continue;
    if (nodeIds.has(edge.target)) {
      edgeIds.add(edge.id);
      nodeIds.add(edge.source);
    }
  }

  return { active: true, nodeIds, edgeIds };
}

const STATUS_COLORS: Record<StatusCategory, string> = {
  backlog: "#8A8F98",
  unstarted: "#5B8DEF",
  started: "#39C5BB",
  completed: "#43A779",
  canceled: "#A16278",
};

const PRIORITY_COLORS: Record<Priority, string> = {
  0: "#8A8F98",
  1: "#E55353",
  2: "#E5A23B",
  3: "#5B8DEF",
  4: "#43A779",
};

const KIND_COLORS: Record<ItemKind, string> = {
  bug: "#E55353",
  feature: "#39C5BB",
  story: "#7C6EF6",
  task: "#5B8DEF",
  chore: "#8A8F98",
  spike: "#E5A23B",
  doc: "#43A779",
};

export function resolveNodeColor(
  node: GraphNode,
  colorBy: GraphColorBy,
  isDark: boolean,
): string {
  if (node.archived) {
    return isDark ? "#5C6470" : "#9AA1AC";
  }
  if (node.nodeType === "project") {
    return node.color || "#39C5BB";
  }
  switch (colorBy) {
    case "status":
      return STATUS_COLORS[node.statusCategory];
    case "priority":
      return PRIORITY_COLORS[node.priority];
    case "kind":
      return KIND_COLORS[node.kind];
    case "project":
    default:
      return node.projectColor || "#39C5BB";
  }
}

export function resolveEdgeColor(
  edge: GraphEdge,
  isDark: boolean,
  isHighlighted: boolean,
  isDimmed: boolean,
): string {
  if (isDimmed) {
    return isDark ? "rgba(148, 163, 184, 0.1)" : "rgba(100, 116, 139, 0.12)";
  }
  if (edge.archived && !isHighlighted) {
    return isDark ? "rgba(148, 163, 184, 0.24)" : "rgba(148, 163, 184, 0.42)";
  }
  if (isHighlighted) {
    switch (edge.kind) {
      case "blocks":
        return isDark ? "#FDA4AF" : "#E11D48";
      case "relates_to":
        return isDark ? "#7DD3FC" : "#0284C7";
      case "duplicates":
        return isDark ? "#F9A8D4" : "#DB2777";
      case "project_depends":
        return isDark ? "#D8B4FE" : "#7C3AED";
      case "reference":
        return isDark ? "#FCD34D" : "#D97706";
      case "project_related":
        return isDark ? "#C4B5FD" : "#7C3AED";
      case "parent_child":
        return isDark ? "#5EEAD4" : "#0D9488";
      case "belongs_to":
      default:
        return isDark ? "#67E8F9" : "#0284C7";
    }
  }
  switch (edge.kind) {
    case "blocks":
      return isDark ? "rgba(251, 113, 133, 0.78)" : "rgba(225, 29, 72, 0.72)";
    case "relates_to":
      return isDark ? "rgba(56, 189, 248, 0.62)" : "rgba(2, 132, 199, 0.58)";
    case "duplicates":
      return isDark ? "rgba(244, 114, 182, 0.58)" : "rgba(219, 39, 119, 0.54)";
    case "project_depends":
      return isDark ? "rgba(192, 132, 252, 0.72)" : "rgba(124, 58, 237, 0.66)";
    case "reference":
      return isDark ? "rgba(245, 184, 65, 0.58)" : "rgba(217, 119, 6, 0.55)";
    case "project_related":
      return isDark ? "rgba(167, 139, 250, 0.6)" : "rgba(124, 58, 237, 0.52)";
    case "parent_child":
      return isDark ? "rgba(57, 197, 187, 0.52)" : "rgba(13, 148, 136, 0.52)";
    case "belongs_to":
    default:
      return isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.34)";
  }
}
