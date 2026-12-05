<script setup lang="ts">
import { computed, h } from "vue";
import { NButton, NTag, type DataTableColumns } from "naive-ui";
import type { GraphEdge, GraphNode } from "../../../api/types";

const props = defineProps<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  degreeById: ReadonlyMap<string, number>;
}>();

const emit = defineEmits<{
  (event: "selectNode", node: GraphNode): void;
}>();

interface TableRow {
  id: string;
  label: string;
  nodeType: string;
  projectName: string;
  statusText: string;
  archived: boolean;
  degree: number;
  raw: GraphNode;
}

const rows = computed<TableRow[]>(() =>
  props.nodes.map((node) =>
    node.nodeType === "project"
      ? {
          id: node.id,
          label: `${node.name}（${node.keyPrefix}）`,
          nodeType: "项目",
          projectName: node.name,
          statusText: node.archived ? "已归档" : "活跃",
          archived: node.archived,
          degree: props.degreeById.get(node.id) ?? 0,
          raw: node,
        }
      : {
          id: node.id,
          label: `${node.key} · ${node.title}`,
          nodeType: `条目 (${node.kind})`,
          projectName: node.projectName,
          statusText: node.archived ? `${node.statusName} · 已归档` : node.statusName,
          archived: node.archived,
          degree: props.degreeById.get(node.id) ?? 0,
          raw: node,
        },
  ),
);

const columns: DataTableColumns<TableRow> = [
  {
    title: "节点",
    key: "label",
    ellipsis: { tooltip: true },
    render: (row) =>
      h(
        NButton,
        { text: true, type: "primary", onClick: () => emit("selectNode", row.raw) },
        { default: () => row.label },
      ),
  },
  {
    title: "类型",
    key: "nodeType",
    width: 120,
    render: (row) => h(NTag, { size: "small", bordered: false }, { default: () => row.nodeType }),
  },
  { title: "所属项目", key: "projectName", width: 150, ellipsis: { tooltip: true } },
  { title: "状态", key: "statusText", width: 140 },
  { title: "关联边数", key: "degree", width: 96 },
];
</script>

<template>
  <div class="kb-graph-table-wrap" data-testid="graph-data-table">
    <n-space justify="space-between" align="center" style="margin-bottom: 8px">
      <n-text depth="3" style="font-size: 13px">
        共 {{ rows.length }} 个节点、{{ edges.length }} 条关联线（无障碍数据表视图）
      </n-text>
    </n-space>
    <n-data-table
      :columns="columns"
      :data="rows"
      :row-key="(r: TableRow) => r.id"
      :pagination="{ pageSize: 20 }"
      size="small"
    />
  </div>
</template>
