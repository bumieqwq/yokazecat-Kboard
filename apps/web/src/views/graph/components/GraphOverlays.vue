<script setup lang="ts">
import type { GraphEdgeKind } from "../../../api/types";

export interface GraphLegendEntry {
  key: string;
  label: string;
  color: string;
  kinds: readonly GraphEdgeKind[];
}

export interface ModuleLegendEntry {
  id: string | null;
  name: string;
  color: string;
  count: number;
}

defineProps<{
  legendEntries: readonly GraphLegendEntry[];
  activeEdgeKinds: ReadonlySet<GraphEdgeKind>;
  moduleColorLegend: readonly ModuleLegendEntry[];
}>();

const emit = defineEmits<{
  (e: "zoom-in"): void;
  (e: "zoom-out"): void;
  (e: "fit"): void;
  (e: "toggle-legend", entry: GraphLegendEntry): void;
}>();

function isActive(entry: GraphLegendEntry, activeSet: ReadonlySet<GraphEdgeKind>): boolean {
  return entry.kinds.some((k) => activeSet.has(k));
}
</script>

<template>
  <n-card
    size="small"
    class="kb-graph-zoom-controls"
    :content-style="{ padding: '2px 4px' }"
    data-testid="graph-zoom-controls"
  >
    <n-flex align="center" :size="2" :wrap="false">
      <n-tooltip trigger="hover">
        <template #trigger>
          <n-button
            size="tiny"
            quaternary
            aria-label="放大星图"
            data-testid="graph-zoom-in"
            @click="emit('zoom-in')"
          >
            <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
          </n-button>
        </template>
        放大视图
      </n-tooltip>
      <n-tooltip trigger="hover">
        <template #trigger>
          <n-button
            size="tiny"
            quaternary
            aria-label="缩小星图"
            data-testid="graph-zoom-out"
            @click="emit('zoom-out')"
          >
            <template #icon><KbIcon name="iconoven:minus" :size="16" /></template>
          </n-button>
        </template>
        缩小视图
      </n-tooltip>
      <n-tooltip trigger="hover">
        <template #trigger>
          <n-button
            size="tiny"
            quaternary
            aria-label="适配全部星图"
            data-testid="graph-fit-btn"
            @click="emit('fit')"
          >
            适配
          </n-button>
        </template>
        适配全部节点（快捷键 F）
      </n-tooltip>
      <n-tooltip trigger="hover" placement="top-start">
        <template #trigger>
          <n-button
            size="tiny"
            quaternary
            aria-label="查看星图快捷键"
            data-testid="graph-shortcuts-hint"
          >
            快捷键
          </n-button>
        </template>
        <n-flex vertical :size="4" style="font-size: 12px">
          <div><n-text code>2</n-text> / <n-text code>3</n-text> 切换 2D / 3D 星图</div>
          <div><n-text code>F</n-text> 适配左侧可视区域全部节点</div>
          <div><n-text code>L</n-text> 切换常驻任务 Key 标签</div>
          <div><n-text code>Shift + L</n-text> 切换常驻任务 Key + 文字标签</div>
          <div><n-text code>Shift + 拖拽</n-text> 单拖项目球（不带动分支）</div>
          <div><n-text code>Esc</n-text> 收起右侧详情并取消选中</div>
        </n-flex>
      </n-tooltip>
    </n-flex>
  </n-card>

  <n-card
    v-if="moduleColorLegend.length > 0"
    size="small"
    class="kb-graph-module-legend"
    :content-style="{ padding: '4px 8px' }"
    data-testid="graph-module-legend"
  >
    <n-scrollbar x-scrollable trigger="hover">
      <n-flex align="center" :size="6" :wrap="false" style="white-space: nowrap">
        <n-text depth="3" style="font-size: 11px; font-weight: 600">模块着色</n-text>
        <n-tag
          v-for="mod in moduleColorLegend"
          :key="mod.id ?? '__none__'"
          size="tiny"
          :bordered="false"
        >
          <n-flex align="center" :size="4" :wrap="false">
            <n-badge dot :color="mod.color" />
            <span>{{ mod.name }} ({{ mod.count }})</span>
          </n-flex>
        </n-tag>
      </n-flex>
    </n-scrollbar>
  </n-card>

  <n-card
    size="small"
    class="kb-graph-legend"
    :content-style="{ padding: '4px 8px' }"
    data-testid="graph-legend"
  >
    <n-scrollbar x-scrollable trigger="hover">
      <n-flex align="center" :size="4" :wrap="false" style="white-space: nowrap">
        <n-tooltip v-for="entry in legendEntries" :key="entry.key" trigger="hover">
          <template #trigger>
            <n-button
              size="tiny"
              quaternary
              :class="{ 'kb-graph-legend-btn-off': !isActive(entry, activeEdgeKinds) }"
              :aria-pressed="isActive(entry, activeEdgeKinds)"
              :data-testid="`graph-legend-${entry.key}`"
              @click="emit('toggle-legend', entry)"
            >
              <n-flex align="center" :size="5" :wrap="false">
                <span class="kb-graph-legend-line" :style="{ background: entry.color }" />
                <span>{{ entry.label }}</span>
              </n-flex>
            </n-button>
          </template>
          {{ isActive(entry, activeEdgeKinds) ? `点击隐藏「${entry.label}」连线` : `点击显示「${entry.label}」连线` }}
        </n-tooltip>
      </n-flex>
    </n-scrollbar>
  </n-card>
</template>
