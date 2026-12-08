<script setup lang="ts">
import { computed } from "vue";
import type { GraphProjectSummary } from "../../../api/types";
import KbIcon from "../../../components/KbIcon.vue";
import { renderOptionWithTooltip } from "../../../utils/selectHelpers";
import type { GraphColorBy, GraphLayoutMode, SearchableGraphNode } from "../graphEngine";

const props = defineProps<{
  scopeMode: "workspace" | "project";
  selectedProjectId: string | null;
  projects: readonly GraphProjectSummary[];
  searchableNodes: readonly SearchableGraphNode[];
  colorBy: GraphColorBy;
  layoutMode: GraphLayoutMode;
  viewMode: "3d" | "2d" | "table";
  includeArchived: boolean;
  activeFilterCount: number;
  loading: boolean;
  exporting: boolean;
}>();

const emit = defineEmits<{
  (event: "update:scopeMode", value: "workspace" | "project"): void;
  (event: "update:selectedProjectId", value: string | null): void;
  (event: "update:colorBy", value: GraphColorBy): void;
  (event: "update:layoutMode", value: GraphLayoutMode): void;
  (event: "update:viewMode", value: "3d" | "2d" | "table"): void;
  (event: "update:includeArchived", value: boolean): void;
  (event: "focusNode", nodeId: string): void;
  (event: "expandAll"): void;
  (event: "collapseAll"): void;
  (event: "resetCamera"): void;
  (event: "exportPng"): void;
  (event: "refresh"): void;
  (event: "openFilters"): void;
}>();

const projectOptions = computed(() =>
  props.projects.map((p) => ({
    label: p.archived ? `${p.name}（已归档）` : p.name,
    value: p.id,
  })),
);

const selectedProjectLabel = computed(
  () => projectOptions.value.find((opt) => opt.value === props.selectedProjectId)?.label ?? "",
);

const searchOptions = computed(() =>
  props.searchableNodes.map(({ node, collapsed }) => ({
    label:
      node.nodeType === "project"
        ? `[项目] ${node.name}`
        : node.nodeType === "doc"
          ? `[文档] ${node.title}${collapsed ? "（已收起）" : ""}`
          : `[${node.key}] ${node.title}${collapsed ? "（已收起）" : ""}`,
    value: node.id,
  })),
);

const colorOptions: Array<{ label: string; value: GraphColorBy }> = [
  { label: "按项目着色", value: "project" },
  { label: "按模块着色", value: "module" },
  { label: "按状态着色", value: "status" },
  { label: "按优先级着色", value: "priority" },
  { label: "按类型着色", value: "kind" },
];

const layoutOptions: Array<{ label: string; value: GraphLayoutMode }> = [
  { label: "星团力导向", value: "force" },
  { label: "辐射星轨", value: "radialout" },
  { label: "层次依赖", value: "td" },
];

function handleScopeChange(next: "workspace" | "project"): void {
  emit("update:scopeMode", next);
}

function handleSearchSelect(value: string | null): void {
  if (value) emit("focusNode", value);
}
</script>

<template>
  <n-card
    size="small"
    :bordered="false"
    class="kb-graph-toolbar-card"
    :content-style="{ padding: '8px 12px' }"
    data-testid="graph-toolbar"
  >
    <div class="kb-graph-toolbar">
    <div class="kb-graph-toolbar-group">
      <n-radio-group
        :value="scopeMode"
        size="small"
        @update:value="handleScopeChange"
      >
        <n-radio-button value="workspace" data-testid="graph-scope-workspace">全部总览</n-radio-button>
        <n-radio-button value="project" :disabled="projects.length === 0" data-testid="graph-scope-project">
          单项目视角
        </n-radio-button>
      </n-radio-group>

      <n-select
        v-if="scopeMode === 'project'"
        :value="selectedProjectId"
        :options="projectOptions"
        :consistent-menu-width="false"
        :render-option="renderOptionWithTooltip"
        :title="selectedProjectLabel"
        placeholder="选择项目"
        size="small"
        filterable
        style="width: 196px"
        data-testid="graph-project-select"
        @update:value="(val: string | null) => emit('update:selectedProjectId', val)"
      />

      <n-select
        :value="null"
        :options="searchOptions"
        :consistent-menu-width="false"
        :render-option="renderOptionWithTooltip"
        placeholder="搜索节点"
        size="small"
        filterable
        clearable
        style="width: 208px"
        data-testid="graph-search-select"
        @update:value="handleSearchSelect"
      />

      <n-space align="center" :size="6">
        <n-switch
          :value="includeArchived"
          size="small"
          data-testid="graph-archive-toggle"
          @update:value="(val: boolean) => emit('update:includeArchived', val)"
        />
        <n-text depth="2" style="font-size: 13px">显示已归档</n-text>
      </n-space>
    </div>

    <div class="kb-graph-toolbar-group">
      <n-select
        v-if="viewMode !== 'table'"
        :value="colorBy"
        :options="colorOptions"
        :consistent-menu-width="false"
        size="small"
        style="width: 108px"
        data-testid="graph-color-by-select"
        @update:value="(val: GraphColorBy) => emit('update:colorBy', val)"
      />

      <n-select
        v-if="viewMode !== 'table'"
        :value="layoutMode"
        :options="layoutOptions"
        :consistent-menu-width="false"
        size="small"
        style="width: 110px"
        @update:value="(val: GraphLayoutMode) => emit('update:layoutMode', val)"
      />

      <n-button-group v-if="scopeMode === 'workspace' && viewMode !== 'table'" size="small">
        <n-button @click="emit('expandAll')">展开</n-button>
        <n-button @click="emit('collapseAll')">仅项目</n-button>
      </n-button-group>

      <n-badge :value="activeFilterCount" :show="activeFilterCount > 0" type="info">
        <n-button size="small" data-testid="graph-filter-btn" @click="emit('openFilters')">
          <template #icon>
            <n-icon><KbIcon name="iconoven:sliders" /></n-icon>
          </template>
          筛选
        </n-button>
      </n-badge>

      <n-tooltip v-if="viewMode !== 'table'">
        <template #trigger>
          <n-button size="small" aria-label="重置视角" @click="emit('resetCamera')">
            <template #icon>
              <n-icon><KbIcon name="iconoven:focus" /></n-icon>
            </template>
          </n-button>
        </template>
        重置镜头并解除全部坐标固定
      </n-tooltip>

      <n-tooltip v-if="viewMode !== 'table'">
        <template #trigger>
          <n-button
            size="small"
            :loading="exporting"
            aria-label="导出当前星图为 PNG"
            data-testid="graph-export-png-btn"
            @click="emit('exportPng')"
          >
            <template #icon>
              <n-icon><KbIcon name="iconoven:download" /></n-icon>
            </template>
          </n-button>
        </template>
        导出当前星图为高清 PNG
      </n-tooltip>

      <n-radio-group
        :value="viewMode"
        size="small"
        @update:value="(val: '3d' | '2d' | 'table') => emit('update:viewMode', val)"
      >
        <n-radio-button value="3d" data-testid="graph-view-3d">3D</n-radio-button>
        <n-radio-button value="2d" data-testid="graph-view-2d">2D</n-radio-button>
        <n-radio-button value="table" data-testid="graph-view-table">数据表</n-radio-button>
      </n-radio-group>

      <n-tooltip>
        <template #trigger>
          <n-button size="small" :loading="loading" aria-label="刷新星图" @click="emit('refresh')">
            <template #icon>
              <n-icon><KbIcon name="iconoven:refresh" /></n-icon>
            </template>
          </n-button>
        </template>
        刷新星图数据
      </n-tooltip>
    </div>
    </div>
  </n-card>
</template>
