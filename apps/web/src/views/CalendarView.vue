<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type {
  CalendarItem,
  CalendarMilestone,
  CalendarResponse,
  Item,
  Priority,
} from "../api/types";
import { useProjects } from "../composables/useProjects";
import ItemDrawer from "../components/ItemDrawer.vue";

const DAY_MS = 86_400_000;
const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

const route = useRoute();
const message = useMessage();
const projectsStore = useProjects();

const projectIdProp = computed(() =>
  route.params.pid ? String(route.params.pid) : null,
);
const isWorkspace = computed(() => !projectIdProp.value);

const viewMode = ref<"month" | "week">("month");
const anchorDate = ref<Date>(startOfLocalDay(new Date()));
const filterProjectId = ref<string | null>(null);
const filterPriority = ref<Priority | null>(null);
const includeDone = ref(true);
const showUnscheduled = ref(false);

const loading = ref(false);
const loadError = ref("");
const calendarData = ref<CalendarResponse | null>(null);

const drawerOpen = ref(false);
const drawerProjectId = ref("");
const selectedItem = ref<Item | null>(null);

// Quick create item on a specific calendar date
const quickCreateOpen = ref(false);
const quickCreateDate = ref("");
const quickCreateTitle = ref("");
const quickCreateProjectId = ref<string | null>(null);
const quickCreatePriority = ref<Priority>(2);
const quickCreateSubmitting = ref(false);

const MAX_MONTH_VISIBLE_ITEMS = 3;

const dragOverDate = ref<string | null>(null);
let draggedCalItem: CalendarItem | null = null;

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseLocalIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
}

function addDays(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
}

function mondayOfWeek(d: Date): Date {
  const dow = d.getDay(); // 0=Sun, 1=Mon
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDays(d, diff);
}

const todayIso = toIsoDate(new Date());

const gridCells = computed(() => {
  const cells: Array<{ iso: string; day: number; inCurrentMonth: boolean; isToday: boolean; isWeekend: boolean }> = [];
  if (viewMode.value === "month") {
    const firstOfMonth = new Date(anchorDate.value.getFullYear(), anchorDate.value.getMonth(), 1);
    const start = mondayOfWeek(firstOfMonth);
    const currentMonth = anchorDate.value.getMonth();
    for (let i = 0; i < 42; i++) {
      const dt = addDays(start, i);
      const iso = toIsoDate(dt);
      const dow = dt.getDay();
      cells.push({
        iso,
        day: dt.getDate(),
        inCurrentMonth: dt.getMonth() === currentMonth,
        isToday: iso === todayIso,
        isWeekend: dow === 0 || dow === 6,
      });
    }
    return cells;
  }

  const start = mondayOfWeek(anchorDate.value);
  for (let i = 0; i < 7; i++) {
    const dt = addDays(start, i);
    const iso = toIsoDate(dt);
    const dow = dt.getDay();
    cells.push({
      iso,
      day: dt.getDate(),
      inCurrentMonth: true,
      isToday: iso === todayIso,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
});

const queryRange = computed(() => {
  const first = gridCells.value[0]?.iso ?? todayIso;
  const last = gridCells.value[gridCells.value.length - 1]?.iso ?? todayIso;
  return { from: first, to: last };
});

const headerTitle = computed(() => {
  const y = anchorDate.value.getFullYear();
  const m = anchorDate.value.getMonth() + 1;
  if (viewMode.value === "month") {
    return `${y}年${m}月`;
  }
  return `${queryRange.value.from} 至 ${queryRange.value.to}`;
});

const projectFilterOptions = computed(() =>
  projectsStore.projects.value
    .filter((p) => p.state === "active")
    .map((p) => ({ label: p.name, value: p.id })),
);

const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];

function itemsForDay(iso: string): CalendarItem[] {
  const list = calendarData.value?.items ?? [];
  return list
    .filter((item) => {
      const start = item.startDate ?? item.dueDate;
      const end = item.dueDate ?? item.startDate;
      if (!start || !end) return false;
      return iso >= start && iso <= end;
    })
    .sort((a, b) => {
      const aStart = a.startDate ?? a.dueDate ?? "";
      const bStart = b.startDate ?? b.dueDate ?? "";
      if (aStart !== bStart) return aStart.localeCompare(bStart);
      return a.key.localeCompare(b.key);
    });
}

function visibleItemsForDay(iso: string): CalendarItem[] {
  const all = itemsForDay(iso);
  if (viewMode.value === "week") return all;
  return all.slice(0, MAX_MONTH_VISIBLE_ITEMS);
}

function overflowItemsForDay(iso: string): CalendarItem[] {
  const all = itemsForDay(iso);
  if (viewMode.value === "week" || all.length <= MAX_MONTH_VISIBLE_ITEMS) return [];
  return all.slice(MAX_MONTH_VISIBLE_ITEMS);
}

function daySpanMeta(
  item: CalendarItem,
  iso: string,
): { isMultiDay: boolean; isStart: boolean; isEnd: boolean; isMid: boolean; showFullLabel: boolean } {
  const start = item.startDate ?? item.dueDate ?? iso;
  const end = item.dueDate ?? item.startDate ?? iso;
  const isMultiDay = start !== end;
  const isStart = iso === start;
  const isEnd = iso === end;
  const isMid = isMultiDay && !isStart && !isEnd;
  const isMonday = parseLocalIso(iso).getDay() === 1;
  const showFullLabel = !isMultiDay || isStart || isMonday || viewMode.value === "week";
  return { isMultiDay, isStart, isEnd, isMid, showFullLabel };
}

function openQuickCreate(iso: string): void {
  quickCreateDate.value = iso;
  quickCreateTitle.value = "";
  quickCreatePriority.value = 2;
  quickCreateProjectId.value =
    projectIdProp.value ?? filterProjectId.value ?? projectFilterOptions.value[0]?.value ?? null;
  quickCreateOpen.value = true;
}

async function submitQuickCreate(): Promise<void> {
  const title = quickCreateTitle.value.trim();
  const targetPid = projectIdProp.value ?? quickCreateProjectId.value;
  if (!title || !targetPid || quickCreateSubmitting.value) return;
  quickCreateSubmitting.value = true;
  try {
    const created = await kbApi.items.create(targetPid, {
      title,
      kind: "task",
      priority: quickCreatePriority.value,
      startDate: quickCreateDate.value,
      dueDate: quickCreateDate.value,
    });
    quickCreateOpen.value = false;
    message.success(`已创建 ${created.item.key} 并排期至 ${quickCreateDate.value}`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "快速创建工作项失败");
  } finally {
    quickCreateSubmitting.value = false;
  }
}

function milestonesForDay(iso: string): CalendarMilestone[] {
  return (calendarData.value?.milestones ?? []).filter((m) => m.targetDate === iso);
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const range = queryRange.value;
    if (projectIdProp.value) {
      calendarData.value = await kbApi.calendar.project(projectIdProp.value, {
        from: range.from,
        to: range.to,
        ...(filterPriority.value !== null ? { priority: filterPriority.value } : {}),
        includeDone: includeDone.value,
      });
    } else {
      calendarData.value = await kbApi.calendar.workspace({
        from: range.from,
        to: range.to,
        ...(filterProjectId.value ? { projectId: filterProjectId.value } : {}),
        ...(filterPriority.value !== null ? { priority: filterPriority.value } : {}),
        includeDone: includeDone.value,
      });
    }
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "加载日历排期失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

function goToday(): void {
  anchorDate.value = startOfLocalDay(new Date());
}

function stepPeriod(delta: -1 | 1): void {
  if (viewMode.value === "month") {
    anchorDate.value = new Date(
      anchorDate.value.getFullYear(),
      anchorDate.value.getMonth() + delta,
      1,
    );
  } else {
    anchorDate.value = addDays(anchorDate.value, delta * 7);
  }
}

async function openCalendarItem(item: CalendarItem): Promise<void> {
  try {
    const res = await kbApi.items.get(item.projectId, item.key);
    drawerProjectId.value = item.projectId;
    selectedItem.value = res.item;
    drawerOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "读取工作项失败");
  }
}

function onDragStart(item: CalendarItem, event: DragEvent): void {
  draggedCalItem = item;
  event.dataTransfer?.setData("text/plain", item.key);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}

function onDragLeaveCell(iso: string): void {
  if (dragOverDate.value === iso) {
    dragOverDate.value = null;
  }
}

async function onDropOnDate(targetIso: string): Promise<void> {
  dragOverDate.value = null;
  const item = draggedCalItem;
  draggedCalItem = null;
  if (!item) return;

  let nextStart: string;
  let nextDue: string;
  if (item.startDate && item.dueDate) {
    const spanDays = Math.max(
      0,
      Math.round(
        (parseLocalIso(item.dueDate).getTime() - parseLocalIso(item.startDate).getTime()) / DAY_MS,
      ),
    );
    nextStart = targetIso;
    nextDue = toIsoDate(addDays(parseLocalIso(targetIso), spanDays));
  } else if (item.startDate && !item.dueDate) {
    nextStart = targetIso;
    nextDue = targetIso;
  } else {
    nextStart = targetIso;
    nextDue = targetIso;
  }

  try {
    await kbApi.items.patch(item.projectId, item.key, {
      version: item.version,
      startDate: nextStart,
      dueDate: nextDue,
    });
    message.success(
      nextStart === nextDue
        ? `已将 ${item.key} 排期至 ${nextDue}`
        : `已将 ${item.key} 排期调整为 ${nextStart} → ${nextDue}`,
    );
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "拖拽调整排期失败");
  }
}

watch([projectIdProp, viewMode, anchorDate, filterProjectId, filterPriority, includeDone], () => {
  void load();
});

onMounted(() => {
  if (isWorkspace.value && projectsStore.projects.value.length === 0) {
    void projectsStore.load();
  }
  void load();
});
</script>

<template>
  <div class="kb-page-fluid is-wide is-fill kb-calendar-page" data-testid="calendar-view">
    <n-card size="small">
      <n-flex align="center" justify="space-between" :size="12" wrap>
        <n-flex align="center" :size="10" :wrap="false">
          <n-button size="small" secondary data-testid="cal-today-btn" @click="goToday">今天</n-button>
          <n-button-group size="small">
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="上一周期" data-testid="cal-prev-btn" @click="stepPeriod(-1)">
                  <template #icon><KbIcon name="iconoven:chevron-left" :size="16" /></template>
                </n-button>
              </template>
              上一周期
            </n-tooltip>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="下一周期" data-testid="cal-next-btn" @click="stepPeriod(1)">
                  <template #icon><KbIcon name="iconoven:chevron-right" :size="16" /></template>
                </n-button>
              </template>
              下一周期
            </n-tooltip>
          </n-button-group>
          <n-text strong style="font-size: 17px" data-testid="cal-header-title">{{ headerTitle }}</n-text>
        </n-flex>

        <n-flex align="center" :size="10" wrap>
          <n-select
            v-if="isWorkspace"
            v-model:value="filterProjectId"
            size="small"
            clearable
            placeholder="全部项目"
            :consistent-menu-width="false"
            :options="projectFilterOptions"
            style="width: 150px"
          />
          <n-select
            v-model:value="filterPriority"
            size="small"
            clearable
            placeholder="优先级"
            :consistent-menu-width="false"
            :options="priorityOptions"
            style="width: 102px"
          />
          <n-checkbox v-model:checked="includeDone" size="small">已完成</n-checkbox>
          <n-button
            size="small"
            secondary
            data-testid="cal-unscheduled-toggle"
            @click="showUnscheduled = !showUnscheduled"
          >
            未排期 ({{ calendarData?.unscheduledCount ?? 0 }})
          </n-button>
          <n-button-group size="small" data-testid="cal-mode-switch">
            <n-button
              :type="viewMode === 'month' ? 'primary' : 'default'"
              :secondary="viewMode !== 'month'"
              @click="viewMode = 'month'"
            >
              月视图
            </n-button>
            <n-button
              :type="viewMode === 'week' ? 'primary' : 'default'"
              :secondary="viewMode !== 'week'"
              data-testid="cal-week-btn"
              @click="viewMode = 'week'"
            >
              周视图
            </n-button>
          </n-button-group>
        </n-flex>
      </n-flex>
    </n-card>

    <n-alert v-if="loadError" type="error" :title="loadError" data-testid="calendar-error">
      <n-button size="small" @click="load">重试加载</n-button>
    </n-alert>

    <div class="kb-calendar-body">
      <n-spin :show="loading" class="kb-calendar-spin">
        <n-card size="small" content-style="padding: 0; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden;" class="kb-calendar-grid-wrap">
          <div class="kb-calendar-weekdays">
            <div v-for="wd in WEEKDAYS" :key="wd" class="kb-calendar-weekday">{{ wd }}</div>
          </div>

          <n-scrollbar class="kb-calendar-grid-scroll">
            <div
              class="kb-calendar-grid"
              :class="{ 'is-week': viewMode === 'week' }"
              data-testid="calendar-grid"
            >
            <div
              v-for="cell in gridCells"
              :key="cell.iso"
              class="kb-calendar-cell"
              :class="{
                'is-outside': !cell.inCurrentMonth,
                'is-today': cell.isToday,
                'is-weekend': cell.isWeekend,
                'is-drag-over': dragOverDate === cell.iso,
              }"
              :data-testid="`cal-cell-${cell.iso}`"
              @dragover.prevent="dragOverDate = cell.iso"
              @dragleave="onDragLeaveCell(cell.iso)"
              @drop.prevent="onDropOnDate(cell.iso)"
            >
              <div class="kb-calendar-cell-head">
                <n-flex align="center" :size="4" :wrap="false">
                  <n-tag v-if="cell.isToday" size="tiny" round type="error" :bordered="false">
                    {{ cell.day }} 今天
                  </n-tag>
                  <span v-else class="kb-calendar-day-num">{{ cell.day }}</span>
                </n-flex>
                <n-tooltip>
                  <template #trigger>
                    <n-button
                      size="tiny"
                      quaternary
                      circle
                      class="kb-calendar-cell-add"
                      :data-testid="`cal-cell-add-${cell.iso}`"
                      :aria-label="`在 ${cell.iso} 新建排期工作项`"
                      @click.stop="openQuickCreate(cell.iso)"
                    >
                      <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
                    </n-button>
                  </template>
                  在该日期快速创建工作项
                </n-tooltip>
              </div>

              <div class="kb-calendar-cell-events">
                <n-tag
                  v-for="ms in milestonesForDay(cell.iso)"
                  :key="`ms-${ms.projectId}-${ms.id}`"
                  size="tiny"
                  type="primary"
                  :bordered="false"
                  class="kb-calendar-ms-pill"
                  :class="{ 'is-done': ms.done }"
                  :title="`${ms.projectName} · 里程碑：${ms.name}`"
                >
                  <template #icon><KbIcon name="iconoven:flag" :size="16" /></template>
                  {{ ms.name }}
                </n-tag>

                <div
                  v-for="item in visibleItemsForDay(cell.iso)"
                  :key="`${item.projectId}-${item.id}`"
                  class="kb-calendar-item-pill"
                  :class="{
                    'is-done': item.statusCategory === 'completed',
                    'is-span-start': daySpanMeta(item, cell.iso).isMultiDay && daySpanMeta(item, cell.iso).isStart,
                    'is-span-mid': daySpanMeta(item, cell.iso).isMid,
                    'is-span-end': daySpanMeta(item, cell.iso).isMultiDay && daySpanMeta(item, cell.iso).isEnd,
                  }"
                  :style="{ '--pill-accent': item.projectColor }"
                  :data-testid="`cal-item-${item.key}`"
                  draggable="true"
                  :title="`${item.projectName} · ${item.key} ${item.title}${item.startDate && item.dueDate && item.startDate !== item.dueDate ? `\n${item.startDate} 至 ${item.dueDate}` : ''}`"
                  @dragstart="onDragStart(item, $event)"
                  @click="openCalendarItem(item)"
                >
                  <template v-if="daySpanMeta(item, cell.iso).showFullLabel">
                    <span v-if="isWorkspace" class="kb-calendar-item-dot" />
                    <span class="kb-calendar-item-key">{{ item.key }}</span>
                    <span class="kb-calendar-item-title">{{ item.title }}</span>
                  </template>
                  <span v-else class="kb-calendar-item-cont" aria-hidden="true">· {{ item.key }}</span>
                </div>

                <n-popover
                  v-if="overflowItemsForDay(cell.iso).length > 0"
                  trigger="click"
                  placement="bottom-start"
                  :style="{ width: '280px', maxWidth: '90vw' }"
                >
                  <template #trigger>
                    <n-button
                      size="tiny"
                      text
                      type="primary"
                      style="justify-content: flex-start; font-weight: 600"
                      :data-testid="`cal-more-${cell.iso}`"
                    >
                      +{{ overflowItemsForDay(cell.iso).length }} 更多
                    </n-button>
                  </template>
                  <n-scrollbar style="max-height: 280px">
                    <n-list hoverable clickable :show-divider="true" size="small">
                      <template #header>
                        <n-text strong style="font-size: 12px">{{ cell.iso }}（共 {{ itemsForDay(cell.iso).length }} 项）</n-text>
                      </template>
                      <n-list-item
                        v-for="item in itemsForDay(cell.iso)"
                        :key="`pop-${item.projectId}-${item.id}`"
                        @click="openCalendarItem(item)"
                      >
                        <n-flex align="center" :size="6" :wrap="false">
                          <n-badge v-if="isWorkspace" dot :color="item.projectColor" />
                          <span class="item-key">{{ item.key }}</span>
                          <n-ellipsis :line-clamp="1" tooltip style="flex: 1; min-width: 0; font-size: 12px">
                            {{ item.title }}
                          </n-ellipsis>
                        </n-flex>
                      </n-list-item>
                    </n-list>
                  </n-scrollbar>
                </n-popover>
              </div>
            </div>
          </div>
          </n-scrollbar>
        </n-card>
      </n-spin>

      <!-- Collapsible Unscheduled Drawer/Sidebar -->
      <n-card
        v-if="showUnscheduled"
        size="small"
        class="kb-calendar-unscheduled"
        content-style="padding: 8px; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column;"
        data-testid="cal-unscheduled-panel"
      >
        <template #header>
          <n-flex vertical :size="2">
            <n-text strong style="font-size: 13px">未排期工作项（{{ calendarData?.unscheduledCount ?? 0 }}）</n-text>
            <n-text depth="3" style="font-size: 11px; font-weight: 400">拖拽到左侧日期格即可排期</n-text>
          </n-flex>
        </template>
        <n-scrollbar class="kb-calendar-unscheduled-list">
          <n-empty
            v-if="!calendarData || calendarData.unscheduled.length === 0"
            size="small"
            description="所有工作项均已排期"
            style="padding: 24px 0"
          />
          <n-list v-else hoverable clickable bordered size="small">
            <n-list-item
              v-for="item in calendarData?.unscheduled ?? []"
              :key="`un-${item.projectId}-${item.id}`"
              draggable="true"
              @dragstart="onDragStart(item, $event)"
              @click="openCalendarItem(item)"
            >
              <n-thing content-style="margin-top: 2px">
                <template #header>
                  <n-flex align="center" :size="6" :wrap="false">
                    <n-badge v-if="isWorkspace" dot :color="item.projectColor" />
                    <span class="item-key">{{ item.key }}</span>
                    <n-tag size="tiny" :bordered="false">{{ item.statusName }}</n-tag>
                  </n-flex>
                </template>
                <n-ellipsis :line-clamp="1" tooltip style="font-size: 12px">{{ item.title }}</n-ellipsis>
              </n-thing>
            </n-list-item>
          </n-list>
        </n-scrollbar>
      </n-card>
    </div>

    <n-modal
      v-model:show="quickCreateOpen"
      preset="card"
      :title="`在 ${quickCreateDate} 新建排期工作项`"
      class="create-dialog"
      data-testid="cal-quick-create-modal"
    >
      <n-form label-placement="top" @submit.prevent="submitQuickCreate">
        <n-form-item v-if="isWorkspace" label="目标项目" required>
          <n-select
            v-model:value="quickCreateProjectId"
            :consistent-menu-width="false"
            placeholder="请选择项目"
            :options="projectFilterOptions"
            data-testid="cal-quick-create-project"
          />
        </n-form-item>
        <n-form-item label="标题" required>
          <n-input
            v-model:value="quickCreateTitle"
            placeholder="输入工作项标题（自动设置起止日期为当天）"
            data-testid="cal-quick-create-title"
          />
        </n-form-item>
        <n-form-item label="优先级">
          <n-select
            v-model:value="quickCreatePriority"
            :consistent-menu-width="false"
            :options="priorityOptions"
          />
        </n-form-item>
        <n-space justify="end" :size="8">
          <n-button @click="quickCreateOpen = false">取消</n-button>
          <n-button
            type="primary"
            :loading="quickCreateSubmitting"
            :disabled="!quickCreateTitle.trim() || !(projectIdProp || quickCreateProjectId)"
            data-testid="cal-quick-create-submit"
            @click="submitQuickCreate"
          >
            创建并排期
          </n-button>
        </n-space>
      </n-form>
    </n-modal>

    <ItemDrawer
      v-if="drawerProjectId"
      v-model:show="drawerOpen"
      :project-id="drawerProjectId"
      :item="selectedItem"
      @changed="load"
    />
  </div>
</template>
