<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type {
  Item,
  ItemKind,
  Priority,
  RoadmapTimelineZoom,
  StatusCategory,
  WorkspaceRoadmapItem,
  WorkspaceRoadmapResponse,
} from "../api/types";
import ItemDrawer from "../components/ItemDrawer.vue";
import TimelineCanvas, { type TimelineItem, type TimelineMilestone } from "../components/TimelineCanvas.vue";

const message = useMessage();

const loading = ref(false);
const loadError = ref("");
const data = ref<WorkspaceRoadmapResponse | null>(null);

const viewMode = ref<"timeline" | "board">("timeline");
const timelineZoom = ref<RoadmapTimelineZoom>("month");
const showMilestones = ref(true);

// Filters
const selectedProjectIds = ref<string[]>([]);
const filterPriority = ref<Priority | null>(null);
const filterKind = ref<ItemKind | null>(null);
const searchQuery = ref("");
const onlyScheduled = ref(false);
const includeDone = ref(true);

// Drawer state
const drawerOpen = ref(false);
const drawerProjectId = ref("");
const selectedItem = ref<Item | null>(null);

const projectFilterOptions = computed(() =>
  (data.value?.projects ?? []).map((p) => ({
    label: `${p.name} (${p.itemCount})`,
    value: p.id,
  })),
);

const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];

const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "功能", value: "feature" },
  { label: "任务", value: "task" },
  { label: "用户故事", value: "story" },
  { label: "缺陷", value: "bug" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];

const timelineItems = computed<TimelineItem[]>(() =>
  (data.value?.items ?? []).map((item) => ({
    id: `${item.projectId}:${item.id}`,
    key: item.key,
    title: item.title,
    projectId: item.projectId,
    projectName: item.projectName,
    projectColor: item.projectColor,
    statusId: item.statusId,
    statusName: item.statusName,
    statusCategory: item.statusCategory,
    statusColor: item.statusColor,
    priority: item.priority,
    startDate: item.startDate,
    dueDate: item.dueDate,
    version: item.version,
    subtaskProgress: item.subtaskProgress,
  })),
);

const timelineMilestones = computed<TimelineMilestone[]>(() =>
  (data.value?.milestones ?? []).map((ms) => ({
    id: ms.id,
    name: ms.name,
    targetDate: ms.targetDate,
    done: ms.done,
    projectName: ms.projectName,
    projectColor: ms.projectColor,
  })),
);

const boardGroups = computed(() => {
  const defs: Array<{ key: StatusCategory; label: string; color: string }> = [
    { key: "backlog", label: "待排期", color: "#8A8F98" },
    { key: "unstarted", label: "待开始", color: "#3B82F6" },
    { key: "started", label: "进行中", color: "#39C5BB" },
    { key: "completed", label: "已完成", color: "#2BA471" },
  ];
  const all = data.value?.items ?? [];
  return defs.map((def) => ({
    ...def,
    items: all.filter((item) => item.statusCategory === def.key),
  }));
});

const summaryStats = computed(() => {
  const items = data.value?.items ?? [];
  const total = items.length;
  const scheduled = items.filter((i) => i.startDate || i.dueDate).length;
  const completed = items.filter((i) => i.statusCategory === "completed").length;
  return {
    projects: data.value?.projects.length ?? 0,
    total,
    scheduled,
    completed,
  };
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    data.value = await kbApi.roadmaps.workspace({
      ...(selectedProjectIds.value.length ? { projectIds: selectedProjectIds.value } : {}),
      ...(filterPriority.value !== null ? { priority: filterPriority.value } : {}),
      ...(filterKind.value !== null ? { kind: filterKind.value } : {}),
      ...(searchQuery.value.trim() ? { q: searchQuery.value.trim() } : {}),
      ...(onlyScheduled.value ? { onlyScheduled: true } : {}),
      includeDone: includeDone.value,
    });
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "加载跨项目总路线图失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

async function openWorkspaceItem(projectId: string, key: string): Promise<void> {
  try {
    const res = await kbApi.items.get(projectId, key);
    drawerProjectId.value = projectId;
    selectedItem.value = res.item;
    drawerOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "读取工作项详情失败");
  }
}

function onOpenTimelineItem(item: TimelineItem): void {
  if (item.projectId) {
    void openWorkspaceItem(item.projectId, item.key);
  }
}

async function onRescheduleTimelineItem(payload: {
  item: TimelineItem;
  startDate: string;
  dueDate: string;
}): Promise<void> {
  const projectId = payload.item.projectId;
  if (!projectId) return;
  try {
    await kbApi.items.patch(projectId, payload.item.key, {
      version: payload.item.version,
      startDate: payload.startDate,
      dueDate: payload.dueDate,
    });
    message.success(`已更新 ${payload.item.key} 排期：${payload.startDate} → ${payload.dueDate}`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "排期更新失败");
    await load();
  }
}

async function moveWorkspaceCard(item: WorkspaceRoadmapItem, targetCategory: StatusCategory): Promise<void> {
  const proj = data.value?.projects.find((p) => p.id === item.projectId);
  const targetStatus = proj?.statuses.find((s) => s.category === targetCategory);
  if (!targetStatus || targetStatus.id === item.statusId) return;
  try {
    await kbApi.items.move(item.projectId, item.key, { statusId: targetStatus.id });
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "状态更新失败");
  }
}

let draggedWsItem: WorkspaceRoadmapItem | null = null;
function onBoardCardDragStart(item: WorkspaceRoadmapItem): void {
  draggedWsItem = item;
}
function onBoardGroupDrop(category: StatusCategory): void {
  if (!draggedWsItem) return;
  const target = draggedWsItem;
  draggedWsItem = null;
  void moveWorkspaceCard(target, category);
}

watch([selectedProjectIds, filterPriority, filterKind, onlyScheduled, includeDone], () => {
  void load();
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(searchQuery, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void load(), 220);
});

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="kb-page-fluid is-wide is-fill kb-workspace-roadmap-page" data-testid="workspace-roadmap-view">
    <n-page-header
      title="跨项目总路线图"
      :subtitle="`聚合 ${summaryStats.projects} 个活跃项目 · 共 ${summaryStats.total} 项需求（已排期 ${summaryStats.scheduled} / 已完成 ${summaryStats.completed}）`"
    >
      <template #extra>
        <n-space :size="8" align="center" wrap>
          <n-button-group size="small" data-testid="ws-roadmap-mode-switch">
            <n-button
              :type="viewMode === 'timeline' ? 'primary' : 'default'"
              :secondary="viewMode !== 'timeline'"
              @click="viewMode = 'timeline'"
            >
              总时间线
            </n-button>
            <n-button
              :type="viewMode === 'board' ? 'primary' : 'default'"
              :secondary="viewMode !== 'board'"
              @click="viewMode = 'board'"
            >
              总看板
            </n-button>
          </n-button-group>

          <n-button-group v-if="viewMode === 'timeline'" size="small">
            <n-button
              :type="timelineZoom === 'week' ? 'primary' : 'default'"
              :secondary="timelineZoom !== 'week'"
              @click="timelineZoom = 'week'"
            >
              周
            </n-button>
            <n-button
              :type="timelineZoom === 'month' ? 'primary' : 'default'"
              :secondary="timelineZoom !== 'month'"
              @click="timelineZoom = 'month'"
            >
              月
            </n-button>
            <n-button
              :type="timelineZoom === 'quarter' ? 'primary' : 'default'"
              :secondary="timelineZoom !== 'quarter'"
              @click="timelineZoom = 'quarter'"
            >
              季度
            </n-button>
          </n-button-group>

          <n-button
            v-if="viewMode === 'timeline'"
            size="small"
            :type="showMilestones ? 'primary' : 'default'"
            secondary
            @click="showMilestones = !showMilestones"
          >
            <template #icon><KbIcon name="iconoven:flag" :size="13" /></template>
            里程碑
          </n-button>
        </n-space>
      </template>
    </n-page-header>

    <n-card size="small">
      <n-flex align="center" :size="8" wrap>
        <n-input
          v-model:value="searchQuery"
          size="small"
          clearable
          placeholder="搜索跨项目 KEY 或标题..."
          style="width: 248px"
        >
          <template #prefix><KbIcon name="iconoven:search" :size="16" /></template>
        </n-input>
        <n-select
          v-model:value="selectedProjectIds"
          size="small"
          multiple
          clearable
          max-tag-count="responsive"
          placeholder="全部项目"
          :consistent-menu-width="false"
          :options="projectFilterOptions"
          style="width: 210px"
        />
        <n-select
          v-model:value="filterPriority"
          size="small"
          clearable
          placeholder="优先级"
          :consistent-menu-width="false"
          :options="priorityOptions"
          style="width: 108px"
        />
        <n-select
          v-model:value="filterKind"
          size="small"
          clearable
          placeholder="类型"
          :consistent-menu-width="false"
          :options="kindOptions"
          style="width: 112px"
        />
        <n-checkbox v-model:checked="onlyScheduled" size="small">仅看已排期</n-checkbox>
        <n-checkbox v-model:checked="includeDone" size="small">显示已完成</n-checkbox>
      </n-flex>
    </n-card>

    <n-alert v-if="loadError" type="error" :title="loadError" data-testid="ws-roadmap-error">
      <n-button size="small" @click="load">重试加载</n-button>
    </n-alert>

    <n-skeleton v-if="loading && !data" text :repeat="6" />

    <!-- Workspace Timeline Mode -->
    <TimelineCanvas
      v-else-if="viewMode === 'timeline'"
      :items="timelineItems"
      :milestones="timelineMilestones"
      :zoom="timelineZoom"
      :show-project-badge="true"
      :show-milestones="showMilestones"
      empty-text="当前筛选条件下暂无工作项"
      @update:zoom="timelineZoom = $event"
      @open="onOpenTimelineItem"
      @reschedule="onRescheduleTimelineItem"
    />

    <!-- Workspace Board Mode (grouped by standard status category, viewport-locked with per-column scrollbar) -->
    <n-scrollbar v-else x-scrollable trigger="none" class="kb-ws-rm-board-scroll" data-testid="ws-roadmap-board">
      <div class="kb-ws-rm-board">
        <n-card
          v-for="group in boardGroups"
          :key="group.key"
          size="small"
          class="kb-ws-rm-col"
          content-style="padding: 8px; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column;"
          @dragover.prevent
          @drop.prevent="onBoardGroupDrop(group.key)"
        >
          <template #header>
            <n-flex align="center" :size="8" :wrap="false">
              <n-badge dot :color="group.color" />
              <n-text strong style="font-size: 13px">{{ group.label }}</n-text>
            </n-flex>
          </template>
          <template #header-extra>
            <n-tag size="small" round :bordered="false">{{ group.items.length }}</n-tag>
          </template>
          <n-scrollbar class="kb-ws-rm-col-scroll">
            <n-flex vertical :size="8" style="padding: 2px">
              <n-card
                v-for="item in group.items"
                :key="`${item.projectId}:${item.id}`"
                size="small"
                hoverable
                class="kb-ws-rm-card"
                :class="{ 'is-done': item.statusCategory === 'completed' }"
                tabindex="0"
                role="button"
                draggable="true"
                @dragstart="onBoardCardDragStart(item)"
                @click="openWorkspaceItem(item.projectId, item.key)"
                @keydown.enter.prevent="openWorkspaceItem(item.projectId, item.key)"
              >
                <n-flex vertical :size="6">
                  <n-flex align="center" justify="space-between" :size="6" :wrap="false">
                    <n-flex align="center" :size="5" :wrap="false" style="min-width: 0">
                      <n-badge dot :color="item.projectColor" />
                      <n-ellipsis :line-clamp="1" style="font-size: 11px">
                        <n-text depth="3">{{ item.projectName }}</n-text>
                      </n-ellipsis>
                    </n-flex>
                    <span class="item-key">{{ item.key }}</span>
                  </n-flex>
                  <n-ellipsis :line-clamp="2" tooltip>
                    <n-text strong style="font-size: 13px">{{ item.title }}</n-text>
                  </n-ellipsis>
                  <n-flex align="center" justify="space-between" :size="6">
                    <n-tag size="tiny" :bordered="false">{{ item.statusName }}</n-tag>
                    <n-text v-if="item.startDate || item.dueDate" depth="3" class="num-cell" style="font-size: 11px">
                      {{ item.startDate ?? "—" }} 至 {{ item.dueDate ?? "—" }}
                    </n-text>
                  </n-flex>
                </n-flex>
              </n-card>
              <n-empty v-if="group.items.length === 0" size="small" description="暂无条目" />
            </n-flex>
          </n-scrollbar>
        </n-card>
      </div>
    </n-scrollbar>

    <ItemDrawer
      v-if="drawerProjectId"
      v-model:show="drawerOpen"
      :project-id="drawerProjectId"
      :item="selectedItem"
      @changed="load"
    />
  </div>
</template>
