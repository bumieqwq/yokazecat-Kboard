<script setup lang="ts">
import { computed } from "vue";
import type {
  GraphEdgeKind,
  GraphProjectSummary,
  ItemKind,
  Priority,
  StatusCategory,
} from "../../../api/types";
import type { GraphFilterState, GraphHighlightMode } from "../graphEngine";
import type { GraphItemLabelMode } from "../labelLayout";
import { renderOptionWithTooltip } from "../../../utils/selectHelpers";
import { buildModuleTreeOptions } from "../../../utils/moduleTree";

const props = defineProps<{
  filters: GraphFilterState;
  highlightMode: GraphHighlightMode;
  bloomEnabled: boolean;
  itemLabelMode: GraphItemLabelMode;
  animateMotion: boolean;
  isDark: boolean;
  scopeMode: "workspace" | "project";
  activeProject: GraphProjectSummary | null;
}>();

const emit = defineEmits<{
  (event: "update:filters", value: GraphFilterState): void;
  (event: "update:highlightMode", value: GraphHighlightMode): void;
  (event: "update:bloomEnabled", value: boolean): void;
  (event: "update:itemLabelMode", value: GraphItemLabelMode): void;
  (event: "update:animateMotion", value: boolean): void;
}>();

const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "功能 feature", value: "feature" },
  { label: "任务 task", value: "task" },
  { label: "缺陷 bug", value: "bug" },
  { label: "故事 story", value: "story" },
  { label: "杂项 chore", value: "chore" },
  { label: "调研 spike", value: "spike" },
  { label: "文档 doc", value: "doc" },
];

const statusOptions: Array<{ label: string; value: StatusCategory }> = [
  { label: "待排期", value: "backlog" },
  { label: "待开始", value: "unstarted" },
  { label: "进行中", value: "started" },
  { label: "已完成", value: "completed" },
  { label: "已取消", value: "canceled" },
];

const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];

const edgeKindOptions: Array<{ label: string; value: GraphEdgeKind }> = [
  { label: "阻塞连线（blocks）", value: "blocks" },
  { label: "显式关联（relates_to）", value: "relates_to" },
  { label: "重复条目（duplicates）", value: "duplicates" },
  { label: "项目依赖（project_depends）", value: "project_depends" },
  { label: "项目隶属线", value: "belongs_to" },
  { label: "父子任务线", value: "parent_child" },
  { label: "#KEY 引用线", value: "reference" },
  { label: "文档关联（doc_link）", value: "doc_link" },
  { label: "项目间联系线", value: "project_related" },
];

const sprintOptions = computed(() =>
  (props.activeProject?.sprints ?? []).map((s) => ({ label: s.name, value: s.id })),
);
const releaseOptions = computed(() =>
  (props.activeProject?.releases ?? []).map((r) => ({ label: r.name, value: r.id })),
);
const labelOptions = computed(() =>
  (props.activeProject?.labels ?? []).map((l) => ({ label: l.name, value: l.id })),
);
const moduleTreeOptions = computed(() =>
  buildModuleTreeOptions(
    (props.activeProject?.modules ?? []).map((m) => ({
      ...m,
      description: "",
      rank: "",
      directItemCount: 0,
      totalItemCount: 0,
      createdAt: "",
      updatedAt: "",
    })),
  ),
);
const roadmapOptions = computed(() =>
  (props.activeProject?.roadmaps ?? []).map((rm) => ({
    label: `${rm.name}（${rm.type === "timeline" ? "时间线" : "看板"}）`,
    value: rm.id,
  })),
);

function patchFilter<K extends keyof GraphFilterState>(key: K, value: GraphFilterState[K]): void {
  emit("update:filters", { ...props.filters, [key]: value });
}
</script>

<template>
  <div data-testid="graph-filter-panel">
    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">点击高亮范围</span>
      <n-radio-group
        :value="highlightMode"
        size="small"
        @update:value="(v: GraphHighlightMode) => emit('update:highlightMode', v)"
      >
        <n-radio-button value="chain">整条上下游链路</n-radio-button>
        <n-radio-button value="neighbors">仅直接相邻点</n-radio-button>
      </n-radio-group>
    </div>

    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">归档、标签与动效</span>
      <n-space vertical :size="8">
        <n-space justify="space-between" align="center">
          <n-text>显示已归档（项目与任务）</n-text>
          <n-switch
            :value="filters.includeArchived"
            size="small"
            @update:value="(v: boolean) => patchFilter('includeArchived', v)"
          />
        </n-space>
        <n-space justify="space-between" align="center">
          <n-text>隐藏无关联的孤立任务</n-text>
          <n-switch
            :value="filters.hideIsolated"
            size="small"
            @update:value="(v: boolean) => patchFilter('hideIsolated', v)"
          />
        </n-space>
        <n-space justify="space-between" align="center">
          <n-text>显示项目文档节点（ADR/Spec）</n-text>
          <n-switch
            :value="filters.showDocs"
            size="small"
            data-testid="graph-show-docs-toggle"
            @update:value="(v: boolean) => patchFilter('showDocs', v)"
          />
        </n-space>
        <n-space justify="space-between" align="center">
          <n-text>仅看存在阻塞关系的链路</n-text>
          <n-switch
            :value="filters.onlyBlockedChain"
            size="small"
            data-testid="graph-only-blocked-toggle"
            @update:value="(v: boolean) => patchFilter('onlyBlockedChain', v)"
          />
        </n-space>
        <n-space vertical :size="4">
          <n-text>常驻任务标签（L / Shift+L）</n-text>
          <n-radio-group
            :value="itemLabelMode"
            size="small"
            data-testid="graph-item-labels-mode"
            @update:value="(v: GraphItemLabelMode) => emit('update:itemLabelMode', v)"
          >
            <n-radio-button value="off" data-testid="graph-label-mode-off">关闭</n-radio-button>
            <n-radio-button value="key" data-testid="graph-label-mode-key">仅 Key</n-radio-button>
            <n-radio-button value="full" data-testid="graph-label-mode-full">Key+文字</n-radio-button>
          </n-radio-group>
        </n-space>
        <n-space justify="space-between" align="center">
          <n-text>星盘与全息晶体自转</n-text>
          <n-switch
            :value="animateMotion"
            size="small"
            data-testid="graph-motion-toggle"
            @update:value="(v: boolean) => emit('update:animateMotion', v)"
          />
        </n-space>
        <n-space v-if="isDark" justify="space-between" align="center">
          <n-text>暗色深空星光辉光</n-text>
          <n-switch
            :value="bloomEnabled"
            size="small"
            @update:value="(v: boolean) => emit('update:bloomEnabled', v)"
          />
        </n-space>
      </n-space>
    </div>

    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">关系连线类型</span>
      <n-checkbox-group
        :value="filters.edgeKinds"
        @update:value="(v: GraphEdgeKind[]) => patchFilter('edgeKinds', v)"
      >
        <n-space vertical :size="6">
          <n-checkbox v-for="opt in edgeKindOptions" :key="opt.value" :value="opt.value" :label="opt.label" />
        </n-space>
      </n-checkbox-group>
    </div>

    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">条目类型</span>
      <n-select
        :value="filters.kinds"
        :options="kindOptions"
        :consistent-menu-width="false"
        multiple
        clearable
        size="small"
        placeholder="全部类型"
        @update:value="(v: ItemKind[]) => patchFilter('kinds', v)"
      />
    </div>

    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">状态分类</span>
      <n-select
        :value="filters.statusCategories"
        :options="statusOptions"
        :consistent-menu-width="false"
        multiple
        clearable
        size="small"
        placeholder="全部状态"
        @update:value="(v: StatusCategory[]) => patchFilter('statusCategories', v)"
      />
    </div>

    <div class="kb-graph-filter-section">
      <span class="kb-graph-filter-label">优先级</span>
      <n-select
        :value="filters.priorities"
        :options="priorityOptions"
        :consistent-menu-width="false"
        multiple
        clearable
        size="small"
        placeholder="全部优先级"
        @update:value="(v: Priority[]) => patchFilter('priorities', v)"
      />
    </div>

    <template v-if="scopeMode === 'project' && activeProject">
      <n-divider style="margin: 12px 0" />
      <div class="kb-graph-filter-section">
        <span class="kb-graph-filter-label">单项目 · 功能模块（含子模块）</span>
        <n-tree-select
          :value="filters.moduleId"
          :options="moduleTreeOptions"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="全部模块"
          data-testid="graph-filter-module"
          @update:value="(v: string | null) => patchFilter('moduleId', v ?? null)"
        />
      </div>
      <div class="kb-graph-filter-section">
        <span class="kb-graph-filter-label">单项目 · 路线图</span>
        <n-select
          :value="filters.roadmapId"
          :options="roadmapOptions"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          clearable
          size="small"
          placeholder="全部路线图"
          data-testid="graph-filter-roadmap"
          @update:value="(v: string | null) => patchFilter('roadmapId', v)"
        />
      </div>
      <div class="kb-graph-filter-section">
        <span class="kb-graph-filter-label">单项目 · 迭代</span>
        <n-select
          :value="filters.sprintId"
          :options="sprintOptions"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          clearable
          size="small"
          placeholder="全部迭代"
          @update:value="(v: string | null) => patchFilter('sprintId', v)"
        />
      </div>
      <div class="kb-graph-filter-section">
        <span class="kb-graph-filter-label">单项目 · 版本</span>
        <n-select
          :value="filters.releaseId"
          :options="releaseOptions"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          clearable
          size="small"
          placeholder="全部版本"
          @update:value="(v: string | null) => patchFilter('releaseId', v)"
        />
      </div>
      <div class="kb-graph-filter-section">
        <span class="kb-graph-filter-label">单项目 · 标签</span>
        <n-select
          :value="filters.labelId"
          :options="labelOptions"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          clearable
          size="small"
          placeholder="全部标签"
          @update:value="(v: string | null) => patchFilter('labelId', v)"
        />
      </div>
    </template>
  </div>
</template>
