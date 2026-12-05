<script setup lang="ts">
import type { GraphEdge, GraphNode } from "../../../api/types";

defineProps<{
  edge: GraphEdge;
  sourceNode: GraphNode | null;
  targetNode: GraphNode | null;
}>();

const emit = defineEmits<{
  (event: "selectNode", node: GraphNode): void;
}>();

function labelFor(node: GraphNode | null, fallback: string): string {
  if (!node) return fallback;
  return node.nodeType === "project" ? `${node.name}（${node.keyPrefix}）` : `${node.key} · ${node.title}`;
}
</script>

<template>
  <n-space vertical :size="14" data-testid="graph-edge-panel">
    <n-space align="center" :size="8">
      <n-tag size="small" type="warning">{{ edge.label }}</n-tag>
      <n-tag v-if="edge.archived" size="small" type="default">含已归档</n-tag>
    </n-space>

    <div class="kb-graph-edge-endpoint">
      <n-space vertical :size="2" style="min-width: 0; flex: 1">
        <n-text depth="3" style="font-size: 12px">关系起点</n-text>
        <n-ellipsis style="font-size: 13px">{{ labelFor(sourceNode, edge.source) }}</n-ellipsis>
      </n-space>
      <n-button v-if="sourceNode" size="tiny" secondary @click="emit('selectNode', sourceNode)">
        查看
      </n-button>
    </div>

    <div class="kb-graph-edge-endpoint">
      <n-space vertical :size="2" style="min-width: 0; flex: 1">
        <n-text depth="3" style="font-size: 12px">关系终点</n-text>
        <n-ellipsis style="font-size: 13px">{{ labelFor(targetNode, edge.target) }}</n-ellipsis>
      </n-space>
      <n-button v-if="targetNode" size="tiny" secondary @click="emit('selectNode', targetNode)">
        查看
      </n-button>
    </div>
  </n-space>
</template>
