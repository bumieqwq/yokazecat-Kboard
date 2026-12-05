<script setup lang="ts">
import type { GraphProjectNode } from "../../../api/types";

defineProps<{
  project: GraphProjectNode;
  expanded: boolean;
  isolated: boolean;
  scopeMode: "workspace" | "project";
}>();

const emit = defineEmits<{
  (event: "toggleExpand", projectId: string): void;
  (event: "toggleIsolate", nodeId: string): void;
  (event: "enterSingleProject", projectId: string): void;
  (event: "openBoard", projectId: string): void;
}>();
</script>

<template>
  <n-space vertical :size="16" data-testid="graph-project-panel">
    <n-space align="center" :size="8">
      <n-tag size="small" :bordered="false" :color="{ color: project.color, textColor: '#ffffff' }">
        {{ project.keyPrefix }}
      </n-tag>
      <n-tag size="small" :type="project.archived ? 'default' : 'success'">
        {{ project.archived ? "已归档" : "活跃项目" }}
      </n-tag>
    </n-space>

    <div class="kb-graph-project-stats">
      <div class="kb-graph-stat-box">
        <n-text depth="3" style="font-size: 12px">当前展示条目</n-text>
        <n-text strong style="font-size: 18px">{{ project.itemCount }}</n-text>
      </div>
      <div class="kb-graph-stat-box">
        <n-text depth="3" style="font-size: 12px">未完成</n-text>
        <n-text strong style="font-size: 18px">{{ project.openCount }}</n-text>
      </div>
      <div class="kb-graph-stat-box">
        <n-text depth="3" style="font-size: 12px">已完成</n-text>
        <n-text strong style="font-size: 18px">{{ project.completedCount }}</n-text>
      </div>
    </div>

    <n-text v-if="project.archivedItemCount > 0" depth="3" style="font-size: 12px">
      该项目另有 {{ project.archivedItemCount }} 条已归档条目（可在工具栏开启「显示已归档」查看）。
    </n-text>

    <n-space vertical :size="8">
      <n-button
        v-if="scopeMode === 'workspace'"
        type="primary"
        block
        @click="emit('toggleExpand', project.projectId)"
      >
        {{ expanded ? "收起该项目分支" : "展开该项目全部分支" }}
      </n-button>
      <n-button
        v-if="scopeMode === 'workspace'"
        secondary
        block
        @click="emit('enterSingleProject', project.projectId)"
      >
        切入该项目单项目星图
      </n-button>
      <n-button
        v-if="scopeMode === 'workspace'"
        :type="isolated ? 'warning' : 'default'"
        secondary
        block
        @click="emit('toggleIsolate', project.id)"
      >
        {{ isolated ? "退出子图隔离" : "仅看该项目上下游子图" }}
      </n-button>
      <n-button block @click="emit('openBoard', project.projectId)">
        前往项目看板
      </n-button>
    </n-space>
  </n-space>
</template>
