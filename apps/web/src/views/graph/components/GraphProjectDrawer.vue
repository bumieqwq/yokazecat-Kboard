<script setup lang="ts">
import { computed, ref } from "vue";
import type { GraphEdge, GraphProjectNode, GraphProjectSummary } from "../../../api/types";
import { renderOptionWithTooltip } from "../../../utils/selectHelpers";

const props = defineProps<{
  project: GraphProjectNode;
  expanded: boolean;
  isolated: boolean;
  scopeMode: "workspace" | "project";
  allProjects: readonly GraphProjectSummary[];
  projectLinks: readonly GraphEdge[];
}>();

const emit = defineEmits<{
  (event: "toggleExpand", projectId: string): void;
  (event: "toggleIsolate", nodeId: string): void;
  (event: "enterSingleProject", projectId: string): void;
  (event: "openRoute", payload: { projectId: string; suffix: "roadmaps" | "list" | "docs" | "calendar" }): void;
  (
    event: "createProjectLink",
    payload: { targetProjectId: string; kind: "project_depends" | "relates_to" },
  ): void;
  (event: "deleteProjectLink", edge: GraphEdge): void;
}>();

const targetProjectId = ref<string | null>(null);
const linkKind = ref<"project_depends" | "relates_to">("project_depends");

const projectOptions = computed(() =>
  props.allProjects
    .filter((p) => p.id !== props.project.projectId)
    .map((p) => ({ label: p.name, value: p.id })),
);

const projectNameByNodeId = computed(() => {
  const map = new Map<string, string>();
  for (const p of props.allProjects) {
    map.set(`project:${p.id}`, p.name);
  }
  return map;
});

function peerLabel(edge: GraphEdge): string {
  const isOutgoing = edge.source === props.project.id;
  const peerNodeId = isOutgoing ? edge.target : edge.source;
  const name = projectNameByNodeId.value.get(peerNodeId) ?? peerNodeId;
  if (edge.kind === "project_depends") {
    return isOutgoing ? `依赖 → ${name}` : `被依赖 ← ${name}`;
  }
  return `关联 ↔ ${name}`;
}

function handleAddLink(): void {
  if (!targetProjectId.value) return;
  emit("createProjectLink", { targetProjectId: targetProjectId.value, kind: linkKind.value });
  targetProjectId.value = null;
}
</script>

<template>
  <n-space vertical :size="16" data-testid="graph-project-panel">
    <n-space align="center" :size="8">
      <n-tag size="small" :bordered="false">
        <n-flex align="center" :size="5" :wrap="false">
          <n-badge dot :color="project.color" />
          <span>{{ project.keyPrefix }}</span>
        </n-flex>
      </n-tag>
      <n-tag size="small" :type="project.archived ? 'default' : 'success'">
        {{ project.archived ? "已归档" : "活跃项目" }}
      </n-tag>
    </n-space>

    <n-grid :cols="3" :x-gap="8">
      <n-grid-item>
        <n-card size="small" embedded :content-style="{ padding: '8px 10px' }">
          <n-statistic label="当前展示" :value="project.itemCount" tabular-nums />
        </n-card>
      </n-grid-item>
      <n-grid-item>
        <n-card size="small" embedded :content-style="{ padding: '8px 10px' }">
          <n-statistic label="未完成" :value="project.openCount" tabular-nums />
        </n-card>
      </n-grid-item>
      <n-grid-item>
        <n-card size="small" embedded :content-style="{ padding: '8px 10px' }">
          <n-statistic label="已完成" :value="project.completedCount" tabular-nums />
        </n-card>
      </n-grid-item>
    </n-grid>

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
      <n-button
        block
        secondary
        type="primary"
        data-testid="graph-project-open-roadmaps"
        @click="emit('openRoute', { projectId: project.projectId, suffix: 'roadmaps' })"
      >
        前往项目路线图
      </n-button>
      <n-flex :size="6">
        <n-button
          size="small"
          secondary
          style="flex: 1"
          @click="emit('openRoute', { projectId: project.projectId, suffix: 'list' })"
        >
          列表
        </n-button>
        <n-button
          size="small"
          secondary
          style="flex: 1"
          @click="emit('openRoute', { projectId: project.projectId, suffix: 'docs' })"
        >
          文档
        </n-button>
        <n-button
          size="small"
          secondary
          style="flex: 1"
          @click="emit('openRoute', { projectId: project.projectId, suffix: 'calendar' })"
        >
          日历
        </n-button>
      </n-flex>
    </n-space>

    <n-divider v-if="scopeMode === 'workspace' && projectOptions.length > 0" style="margin: 4px 0" />

    <n-space v-if="scopeMode === 'workspace' && projectOptions.length > 0" vertical :size="8">
      <span class="kb-graph-filter-label">项目显式依赖与关联</span>
      <div v-if="projectLinks.length > 0">
        <div
          v-for="edge in projectLinks"
          :key="edge.id"
          class="subtask-row"
          data-testid="project-link-row"
        >
          <n-ellipsis style="flex: 1; min-width: 0; font-size: 13px">{{ peerLabel(edge) }}</n-ellipsis>
          <n-button
            size="tiny"
            quaternary
            data-testid="project-link-delete-btn"
            @click="emit('deleteProjectLink', edge)"
          >
            移除
          </n-button>
        </div>
      </div>
      <n-text v-else depth="3" style="font-size: 12px">暂无手动建立的项目间依赖或关联</n-text>

      <n-flex :size="6" :wrap="false">
        <n-select
          v-model:value="linkKind"
          :consistent-menu-width="false"
          size="small"
          style="width: 102px; flex: 0 0 auto"
          :options="[
            { label: '依赖项目', value: 'project_depends' },
            { label: '关联项目', value: 'relates_to' },
          ]"
          data-testid="project-link-kind-select"
        />
        <n-select
          v-model:value="targetProjectId"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          size="small"
          filterable
          clearable
          style="flex: 1; min-width: 0"
          placeholder="选择目标项目"
          :options="projectOptions"
          data-testid="project-link-target-select"
        />
      </n-flex>
      <n-button
        size="small"
        type="primary"
        secondary
        block
        :disabled="!targetProjectId"
        data-testid="project-link-add-btn"
        @click="handleAddLink"
      >
        添加项目连线
      </n-button>
    </n-space>
  </n-space>
</template>
