<script setup lang="ts">
import { computed, h, ref } from "vue";
import { NButton, NSpace, NTag, type DataTableColumns } from "naive-ui";
import type { GraphEdge, GraphNode } from "../../../api/types";
import { useTablePagination } from "../../../composables/useTablePagination";

const props = defineProps<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  degreeById: ReadonlyMap<string, number>;
  blockedNodeIds: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  (event: "selectNode", node: GraphNode): void;
  (event: "deleteEdge", edge: GraphEdge): void;
}>();

const nodePagination = useTablePagination(15);
const edgePagination = useTablePagination(15);

const activeTab = ref<"nodes" | "edges">("nodes");

interface NodeTableRow {
  id: string;
  label: string;
  nodeType: string;
  projectName: string;
  moduleName: string;
  scheduleText: string;
  statusText: string;
  archived: boolean;
  blocked: boolean;
  degree: number;
  raw: GraphNode;
}

interface EdgeTableRow {
  id: string;
  sourceLabel: string;
  sourceNode: GraphNode | null;
  targetLabel: string;
  targetNode: GraphNode | null;
  kindLabel: string;
  explicit: boolean;
  note: string;
  raw: GraphEdge;
}

const nodeById = computed(() => new Map(props.nodes.map((node) => [node.id, node])));

function formatNodeLabel(node: GraphNode | null, fallback: string): string {
  if (!node) return fallback;
  if (node.nodeType === "project") return `${node.name}（${node.keyPrefix}）`;
  if (node.nodeType === "doc") return `[文档] ${node.title}`;
  return `${node.key} · ${node.title}`;
}

const rows = computed<NodeTableRow[]>(() =>
  props.nodes.map((node) => {
    if (node.nodeType === "project") {
      return {
        id: node.id,
        label: `${node.name}（${node.keyPrefix}）`,
        nodeType: "项目",
        projectName: node.name,
        moduleName: "—",
        scheduleText: "—",
        statusText: node.archived ? "已归档" : "活跃",
        archived: node.archived,
        blocked: false,
        degree: props.degreeById.get(node.id) ?? 0,
        raw: node,
      };
    }
    if (node.nodeType === "doc") {
      return {
        id: node.id,
        label: `[${node.category.toUpperCase()}] ${node.title}`,
        nodeType: "项目文档",
        projectName: node.projectName,
        moduleName: node.moduleName ?? "未归类",
        scheduleText: "—",
        statusText: node.archived ? "已归档" : node.pinned ? "置顶" : "正常",
        archived: node.archived,
        blocked: false,
        degree: props.degreeById.get(node.id) ?? 0,
        raw: node,
      };
    }
    return {
      id: node.id,
      label: `${node.key} · ${node.title}`,
      nodeType: `条目 (${node.kind})`,
      projectName: node.projectName,
      moduleName: node.moduleName ?? "未归类",
      scheduleText:
        node.startDate || node.dueDate
          ? `${node.startDate ?? "—"} → ${node.dueDate ?? "—"}`
          : "未排期",
      statusText: node.archived ? `${node.statusName} · 已归档` : node.statusName,
      archived: node.archived,
      blocked: props.blockedNodeIds.has(node.id),
      degree: props.degreeById.get(node.id) ?? 0,
      raw: node,
    };
  }),
);

const edgeRows = computed<EdgeTableRow[]>(() =>
  props.edges.map((edge) => {
    const sourceNode = nodeById.value.get(edge.source) ?? null;
    const targetNode = nodeById.value.get(edge.target) ?? null;
    return {
      id: edge.id,
      sourceLabel: formatNodeLabel(sourceNode, edge.source),
      sourceNode,
      targetLabel: formatNodeLabel(targetNode, edge.target),
      targetNode,
      kindLabel: edge.label,
      explicit: Boolean(edge.explicit),
      note: edge.note ?? "",
      raw: edge,
    };
  }),
);

const nodeColumns: DataTableColumns<NodeTableRow> = [
  {
    title: "节点",
    key: "label",
    ellipsis: { tooltip: true },
    render: (row) =>
      h(
        NSpace,
        { align: "center", size: 6, wrap: false },
        {
          default: () => [
            h(
              NButton,
              { text: true, type: "primary", onClick: () => emit("selectNode", row.raw) },
              { default: () => row.label },
            ),
            ...(row.blocked
              ? [h(NTag, { size: "tiny", type: "error", bordered: false }, { default: () => "被阻塞" })]
              : []),
          ],
        },
      ),
  },
  {
    title: "类型",
    key: "nodeType",
    width: 120,
    render: (row) => h(NTag, { size: "small", bordered: false }, { default: () => row.nodeType }),
  },
  { title: "所属项目", key: "projectName", width: 140, ellipsis: { tooltip: true } },
  { title: "所属模块", key: "moduleName", width: 120, ellipsis: { tooltip: true } },
  { title: "起止排期", key: "scheduleText", width: 168 },
  { title: "状态", key: "statusText", width: 120 },
  { title: "关联边数", key: "degree", width: 96 },
];

const edgeColumns: DataTableColumns<EdgeTableRow> = [
  {
    title: "起点",
    key: "sourceLabel",
    ellipsis: { tooltip: true },
    render: (row) =>
      row.sourceNode
        ? h(
            NButton,
            { text: true, type: "primary", onClick: () => row.sourceNode && emit("selectNode", row.sourceNode) },
            { default: () => row.sourceLabel },
          )
        : row.sourceLabel,
  },
  {
    title: "关系",
    key: "kindLabel",
    width: 126,
    render: (row) =>
      h(
        NTag,
        {
          size: "small",
          bordered: false,
          type: row.raw.kind === "blocks" ? "error" : row.explicit ? "info" : "default",
        },
        { default: () => row.kindLabel },
      ),
  },
  {
    title: "终点",
    key: "targetLabel",
    ellipsis: { tooltip: true },
    render: (row) =>
      row.targetNode
        ? h(
            NButton,
            { text: true, type: "primary", onClick: () => row.targetNode && emit("selectNode", row.targetNode) },
            { default: () => row.targetLabel },
          )
        : row.targetLabel,
  },
  {
    title: "来源",
    key: "explicit",
    width: 84,
    render: (row) =>
      h(
        NTag,
        { size: "small", bordered: false, type: row.explicit ? "success" : "default" },
        { default: () => (row.explicit ? "手动" : "自动") },
      ),
  },
  {
    title: "备注",
    key: "note",
    width: 160,
    ellipsis: { tooltip: true },
    render: (row) => row.note || "—",
  },
  {
    title: "操作",
    key: "actions",
    width: 80,
    render: (row) =>
      row.raw.explicit && row.raw.relationId
        ? h(
            NButton,
            {
              size: "tiny",
              type: "error",
              quaternary: true,
              "data-testid": `graph-table-delete-edge-${row.raw.relationId}`,
              onClick: () => emit("deleteEdge", row.raw),
            },
            { default: () => "删除" },
          )
        : "—",
  },
];
</script>

<template>
  <div class="kb-graph-table-wrap" data-testid="graph-data-table">
    <div class="kb-graph-table-inner">
      <n-space justify="space-between" align="center" style="margin-bottom: 8px; flex: 0 0 auto">
        <n-text depth="3" style="font-size: 13px">
          共 {{ rows.length }} 个节点、{{ edgeRows.length }} 条关联线（无障碍数据表视图）
        </n-text>
      </n-space>
      <n-tabs v-model:value="activeTab" type="line" size="small" class="kb-graph-table-tabs">
        <n-tab-pane name="nodes" :tab="`节点列表 (${rows.length})`" class="kb-graph-table-pane">
          <n-data-table
            :columns="nodeColumns"
            :data="rows"
            :row-key="(r: NodeTableRow) => r.id"
            :pagination="nodePagination"
            :scroll-x="880"
            flex-height
            style="flex: 1 1 auto; min-height: 0"
            :scrollbar-props="{ trigger: 'none' }"
            size="small"
          />
        </n-tab-pane>
        <n-tab-pane name="edges" :tab="`关系连线 (${edgeRows.length})`" class="kb-graph-table-pane">
          <div data-testid="graph-table-edges-pane" style="flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column">
            <n-data-table
              :columns="edgeColumns"
              :data="edgeRows"
              :row-key="(r: EdgeTableRow) => r.id"
              :pagination="edgePagination"
              :scroll-x="820"
              flex-height
              style="flex: 1 1 auto; min-height: 0"
              :scrollbar-props="{ trigger: 'none' }"
              size="small"
            />
          </div>
        </n-tab-pane>
      </n-tabs>
    </div>
  </div>
</template>
