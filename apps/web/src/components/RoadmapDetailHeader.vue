<script setup lang="ts">
import type { DropdownOption } from "naive-ui";
import type { Roadmap, RoadmapTimelineZoom } from "../api/types";

defineProps<{
  roadmap: Roadmap | null;
  switcherOptions: DropdownOption[];
  boardViewMode: "board" | "list";
  timelineZoom: RoadmapTimelineZoom;
  showMilestones: boolean;
  showBlockers: boolean;
}>();

const emit = defineEmits<{
  (e: "back"): void;
  (e: "switch-roadmap", key: string): void;
  (e: "open-picker"): void;
  (e: "update:boardViewMode", mode: "board" | "list"): void;
  (e: "change-zoom", zoom: RoadmapTimelineZoom): void;
  (e: "toggle-milestones"): void;
  (e: "toggle-blockers"): void;
  (e: "open-settings"): void;
}>();
</script>

<template>
  <div class="kb-rm-detail-header">
    <n-flex align="center" :size="8" wrap>
      <n-breadcrumb>
        <n-breadcrumb-item>
          <n-button
            size="small"
            text
            data-testid="roadmap-back-all"
            @click="emit('back')"
          >
            全部路线图
          </n-button>
        </n-breadcrumb-item>
        <n-breadcrumb-item>
          <n-dropdown
            trigger="click"
            :options="switcherOptions"
            @select="(k: string) => emit('switch-roadmap', k)"
          >
            <n-button size="small" quaternary data-testid="roadmap-switcher-btn">
              <span class="kb-rm-current-name">{{ roadmap?.name ?? "加载中..." }}</span>
              <KbIcon name="iconoven:chevron-down" :size="16" style="margin-left: 4px" />
            </n-button>
          </n-dropdown>
        </n-breadcrumb-item>
      </n-breadcrumb>
      <n-tag
        v-if="roadmap"
        size="small"
        :bordered="false"
        :type="roadmap.type === 'timeline' ? 'info' : 'success'"
      >
        {{ roadmap.type === "timeline" ? "时间线" : "看板" }}
      </n-tag>
      <n-tag v-if="roadmap?.autoRuleActive" size="small" :bordered="false" type="warning">
        自动收录生效中
      </n-tag>
    </n-flex>

    <div class="kb-rm-detail-actions">
      <n-button
        size="small"
        type="primary"
        data-testid="roadmap-add-items-btn"
        @click="emit('open-picker')"
      >
        <template #icon><KbIcon name="iconoven:plus" :size="14" /></template>
        添加需求
      </n-button>

      <n-button-group v-if="roadmap?.type === 'board'" size="small">
        <n-button
          :type="boardViewMode === 'board' ? 'primary' : 'default'"
          :secondary="boardViewMode !== 'board'"
          @click="emit('update:boardViewMode', 'board')"
        >
          看板
        </n-button>
        <n-button
          :type="boardViewMode === 'list' ? 'primary' : 'default'"
          :secondary="boardViewMode !== 'list'"
          data-testid="roadmap-mode-list"
          @click="emit('update:boardViewMode', 'list')"
        >
          列表
        </n-button>
      </n-button-group>

      <template v-else-if="roadmap?.type === 'timeline'">
        <n-button-group size="small" data-testid="roadmap-timeline-zoom">
          <n-button
            :type="timelineZoom === 'week' ? 'primary' : 'default'"
            :secondary="timelineZoom !== 'week'"
            @click="emit('change-zoom', 'week')"
          >
            周
          </n-button>
          <n-button
            :type="timelineZoom === 'month' ? 'primary' : 'default'"
            :secondary="timelineZoom !== 'month'"
            @click="emit('change-zoom', 'month')"
          >
            月
          </n-button>
          <n-button
            :type="timelineZoom === 'quarter' ? 'primary' : 'default'"
            :secondary="timelineZoom !== 'quarter'"
            @click="emit('change-zoom', 'quarter')"
          >
            季度
          </n-button>
        </n-button-group>
        <n-button
          size="small"
          :type="showMilestones ? 'primary' : 'default'"
          secondary
          @click="emit('toggle-milestones')"
        >
          <template #icon><KbIcon name="iconoven:flag" :size="13" /></template>
          里程碑
        </n-button>
        <n-button
          size="small"
          :type="showBlockers ? 'primary' : 'default'"
          secondary
          data-testid="roadmap-toggle-blockers"
          @click="emit('toggle-blockers')"
        >
          <template #icon><KbIcon name="iconoven:link" :size="13" /></template>
          阻塞连线
        </n-button>
      </template>

      <n-button
        v-if="roadmap"
        size="small"
        secondary
        data-testid="roadmap-settings-btn"
        @click="emit('open-settings')"
      >
        <template #icon><KbIcon name="iconoven:settings" :size="13" /></template>
        设置
      </n-button>
    </div>
  </div>
</template>
