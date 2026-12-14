<script setup lang="ts">
import type { GraphEdge, GraphNode } from "../../../api/types";

defineProps<{
  edge: GraphEdge;
  sourceNode: GraphNode | null;
  targetNode: GraphNode | null;
  deleting?: boolean;
}>();

const emit = defineEmits<{
  (event: "selectNode", node: GraphNode): void;
  (event: "deleteEdge", edge: GraphEdge): void;
}>();

function labelFor(node: GraphNode | null, fallback: string): string {
  if (!node) return fallback;
  if (node.nodeType === "project") return `${node.name}（${node.keyPrefix}）`;
  if (node.nodeType === "doc") return `[文档] ${node.title}`;
  return `${node.key} · ${node.title}`;
}
</script>

<template>
  <n-space vertical :size="14" data-testid="graph-edge-panel">
    <n-space align="center" :size="8">
      <n-tag size="small" :type="edge.kind === 'blocks' ? 'error' : 'warning'">{{ edge.label }}</n-tag>
      <n-tag size="small" :type="edge.explicit ? 'info' : 'default'" :bordered="false">
        {{ edge.explicit ? "手动显式连线" : "自动推导连线" }}
      </n-tag>
      <n-tag v-if="edge.archived" size="small" type="default">含已归档</n-tag>
    </n-space>

    <n-text v-if="edge.note" depth="2" style="font-size: 13px">
      备注：{{ edge.note }}
    </n-text>

    <n-card size="small" embedded :content-style="{ padding: '10px 12px' }">
      <n-flex align="center" justify="space-between" :size="8" :wrap="false">
        <n-space vertical :size="2" style="min-width: 0; flex: 1">
          <n-text depth="3" style="font-size: 12px">关系起点</n-text>
          <n-ellipsis style="font-size: 13px">{{ labelFor(sourceNode, edge.source) }}</n-ellipsis>
        </n-space>
        <n-button v-if="sourceNode" size="tiny" secondary @click="emit('selectNode', sourceNode)">
          查看
        </n-button>
      </n-flex>
    </n-card>

    <n-card size="small" embedded :content-style="{ padding: '10px 12px' }">
      <n-flex align="center" justify="space-between" :size="8" :wrap="false">
        <n-space vertical :size="2" style="min-width: 0; flex: 1">
          <n-text depth="3" style="font-size: 12px">关系终点</n-text>
          <n-ellipsis style="font-size: 13px">{{ labelFor(targetNode, edge.target) }}</n-ellipsis>
        </n-space>
        <n-button v-if="targetNode" size="tiny" secondary @click="emit('selectNode', targetNode)">
          查看
        </n-button>
      </n-flex>
    </n-card>

    <n-popconfirm
      v-if="edge.explicit && edge.relationId"
      positive-text="确认删除"
      negative-text="取消"
      @positive-click="emit('deleteEdge', edge)"
    >
      <template #trigger>
        <n-button
          type="error"
          secondary
          block
          size="small"
          :loading="Boolean(deleting)"
          data-testid="graph-edge-delete-btn"
        >
          删除此显式连线
        </n-button>
      </template>
      确定删除这条显式关联连线？
    </n-popconfirm>
    <n-text v-else depth="3" style="font-size: 12px">
      该连线由父子层级、#KEY 引用或共享 Git 仓库自动推导生成。
    </n-text>
  </n-space>
</template>
