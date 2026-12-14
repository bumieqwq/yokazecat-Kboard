<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { ScrollbarInst } from "naive-ui";
import type { Priority, RoadmapTimelineZoom, StatusCategory } from "../api/types";
import EmptyState from "./EmptyState.vue";

export interface TimelineItem {
  id: string;
  key: string;
  title: string;
  projectId?: string;
  projectName?: string;
  projectColor?: string;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  statusColor: string;
  priority: Priority;
  startDate?: string | null | undefined;
  dueDate: string | null;
  version: number;
  subtaskProgress?: { total: number; done: number } | undefined;
  inclusionSource?: "manual" | "auto" | "both" | undefined;
}

export interface TimelineMilestone {
  id: string;
  name: string;
  targetDate: string;
  done: boolean;
  projectName?: string;
  projectColor?: string;
}

const props = withDefaults(
  defineProps<{
    items: TimelineItem[];
    milestones?: TimelineMilestone[];
    blockers?: Array<{ sourceKey: string; targetKey: string }>;
    zoom?: RoadmapTimelineZoom;
    showProjectBadge?: boolean;
    showMilestones?: boolean;
    showBlockers?: boolean;
    canRemove?: boolean;
    emptyText?: string;
  }>(),
  {
    milestones: () => [],
    blockers: () => [],
    zoom: "month",
    showProjectBadge: false,
    showMilestones: true,
    showBlockers: true,
    canRemove: false,
    emptyText: "暂无工作项，点击右上角添加需求开始排期",
  },
);

const emit = defineEmits<{
  (e: "update:zoom", value: RoadmapTimelineZoom): void;
  (e: "open", item: TimelineItem): void;
  (e: "reschedule", payload: { item: TimelineItem; startDate: string; dueDate: string }): void;
  (e: "remove", item: TimelineItem): void;
}>();

const DAY_MS = 86_400_000;
const ZOOM_ORDER: RoadmapTimelineZoom[] = ["quarter", "month", "week"];

const scrollInstRef = ref<ScrollbarInst | null>(null);
const scrollWrapRef = ref<HTMLElement | null>(null);
const fullscreen = ref(false);

interface DragState {
  item: TimelineItem;
  mode: "move" | "resize-start" | "resize-end";
  originX: number;
  origStartDay: number;
  origEndDay: number;
  currentStartDay: number;
  currentEndDay: number;
  moved: boolean;
}

const dragState = ref<DragState | null>(null);

function parseIsoDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

function formatDayToIso(dayIndex: number): string {
  const date = new Date(dayIndex * DAY_MS);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayDayIndex(): number {
  const now = new Date();
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
}

const todayIdx = todayDayIndex();

const pxPerDay = computed(() => {
  if (props.zoom === "week") return 36;
  if (props.zoom === "month") return 20;
  return 8;
});

const dateBounds = computed(() => {
  let minDay = todayIdx - 35;
  let maxDay = todayIdx + 120;

  for (const item of props.items) {
    if (item.startDate) {
      const s = parseIsoDay(item.startDate);
      if (s - 21 < minDay) minDay = s - 21;
      if (s + 45 > maxDay) maxDay = s + 45;
    }
    if (item.dueDate) {
      const e = parseIsoDay(item.dueDate);
      if (e - 21 < minDay) minDay = e - 21;
      if (e + 45 > maxDay) maxDay = e + 45;
    }
  }
  for (const ms of props.milestones) {
    if (ms.targetDate) {
      const t = parseIsoDay(ms.targetDate);
      if (t - 21 < minDay) minDay = t - 21;
      if (t + 45 > maxDay) maxDay = t + 45;
    }
  }

  // Align start to the 1st of that month for crisp calendar headers
  const startDate = new Date(minDay * DAY_MS);
  const alignedStart = Math.floor(
    Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1) / DAY_MS,
  );
  const endDate = new Date(maxDay * DAY_MS);
  const alignedEnd = Math.floor(
    Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, 0) / DAY_MS,
  );

  return {
    startDay: alignedStart,
    endDay: alignedEnd,
    totalDays: Math.max(60, alignedEnd - alignedStart + 1),
  };
});

const canvasWidth = computed(() => dateBounds.value.totalDays * pxPerDay.value);

const todayOffsetPx = computed(
  () => (todayIdx - dateBounds.value.startDay) * pxPerDay.value + pxPerDay.value * 0.5,
);

interface HeaderSegment {
  key: string;
  label: string;
  left: number;
  width: number;
  isWeekend?: boolean;
  isToday?: boolean;
}

const topSegments = computed<HeaderSegment[]>(() => {
  const segments: HeaderSegment[] = [];
  const { startDay, endDay } = dateBounds.value;
  const ppd = pxPerDay.value;

  if (props.zoom === "quarter") {
    let cursor = startDay;
    while (cursor <= endDay) {
      const dt = new Date(cursor * DAY_MS);
      const year = dt.getUTCFullYear();
      const q = Math.floor(dt.getUTCMonth() / 3);
      const nextQStart = Math.floor(Date.UTC(year, (q + 1) * 3, 1) / DAY_MS);
      const segEnd = Math.min(endDay, nextQStart - 1);
      segments.push({
        key: `${year}-Q${q + 1}`,
        label: `${year}年 Q${q + 1}`,
        left: (cursor - startDay) * ppd,
        width: (segEnd - cursor + 1) * ppd,
      });
      cursor = segEnd + 1;
    }
    return segments;
  }

  let cursor = startDay;
  while (cursor <= endDay) {
    const dt = new Date(cursor * DAY_MS);
    const year = dt.getUTCFullYear();
    const month = dt.getUTCMonth();
    const nextMonthStart = Math.floor(Date.UTC(year, month + 1, 1) / DAY_MS);
    const segEnd = Math.min(endDay, nextMonthStart - 1);
    segments.push({
      key: `${year}-${month + 1}`,
      label: `${year}年${month + 1}月`,
      left: (cursor - startDay) * ppd,
      width: (segEnd - cursor + 1) * ppd,
    });
    cursor = segEnd + 1;
  }
  return segments;
});

const subSegments = computed<HeaderSegment[]>(() => {
  const segments: HeaderSegment[] = [];
  const { startDay, endDay } = dateBounds.value;
  const ppd = pxPerDay.value;

  if (props.zoom === "quarter") {
    let cursor = startDay;
    while (cursor <= endDay) {
      const dt = new Date(cursor * DAY_MS);
      const year = dt.getUTCFullYear();
      const month = dt.getUTCMonth();
      const nextMonthStart = Math.floor(Date.UTC(year, month + 1, 1) / DAY_MS);
      const segEnd = Math.min(endDay, nextMonthStart - 1);
      segments.push({
        key: `m-${year}-${month + 1}`,
        label: `${month + 1}月`,
        left: (cursor - startDay) * ppd,
        width: (segEnd - cursor + 1) * ppd,
      });
      cursor = segEnd + 1;
    }
    return segments;
  }

  if (props.zoom === "month") {
    for (let day = startDay; day <= endDay; day++) {
      const dt = new Date(day * DAY_MS);
      const dow = dt.getUTCDay();
      const d = dt.getUTCDate();
      segments.push({
        key: `d-${day}`,
        label: d === 1 || d % 2 === 1 ? String(d) : "",
        left: (day - startDay) * ppd,
        width: ppd,
        isWeekend: dow === 0 || dow === 6,
        isToday: day === todayIdx,
      });
    }
    return segments;
  }

  // week zoom: show every single day with weekday initial
  const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
  for (let day = startDay; day <= endDay; day++) {
    const dt = new Date(day * DAY_MS);
    const dow = dt.getUTCDay();
    segments.push({
      key: `w-${day}`,
      label: `${dt.getUTCDate()} ${weekdayNames[dow]}`,
      left: (day - startDay) * ppd,
      width: ppd,
      isWeekend: dow === 0 || dow === 6,
      isToday: day === todayIdx,
    });
  }
  return segments;
});

const weekendBands = computed(() => {
  if (props.zoom === "quarter") return [];
  const bands: Array<{ key: string; left: number; width: number }> = [];
  const { startDay, endDay } = dateBounds.value;
  const ppd = pxPerDay.value;
  for (let day = startDay; day <= endDay; day++) {
    const dow = new Date(day * DAY_MS).getUTCDay();
    if (dow === 0 || dow === 6) {
      bands.push({ key: `wk-${day}`, left: (day - startDay) * ppd, width: ppd });
    }
  }
  return bands;
});

const visibleMilestones = computed(() => {
  if (!props.showMilestones) return [];
  const raw = props.milestones
    .filter((m) => Boolean(m.targetDate))
    .map((m) => ({
      ...m,
      left: (parseIsoDay(m.targetDate) - dateBounds.value.startDay) * pxPerDay.value + pxPerDay.value * 0.5,
    }))
    .sort((a, b) => a.left - b.left);
  const laneEnds: number[] = [];
  return raw.map((ms) => {
    const estWidth = Math.max(96, ms.name.length * 12 + 38);
    let lane = laneEnds.findIndex((endX) => endX + 12 <= ms.left);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(ms.left + estWidth);
    } else {
      laneEnds[lane] = ms.left + estWidth;
    }
    return { ...ms, lane };
  });
});

const blockedKeySet = computed(() => {
  const set = new Set<string>();
  for (const edge of props.blockers) {
    set.add(edge.targetKey);
  }
  return set;
});

const TIMELINE_HEADER_HEIGHT = 56;
const TIMELINE_MILESTONE_LANE_HEIGHT = 28;
const TIMELINE_ROW_HEIGHT = 40;

const milestoneTrackHeight = computed(() => {
  if (visibleMilestones.value.length === 0) return 0;
  const maxLane = visibleMilestones.value.reduce((acc, m) => Math.max(acc, m.lane), 0);
  return Math.max(34, (maxLane + 1) * TIMELINE_MILESTONE_LANE_HEIGHT + 8);
});

const gridTotalHeight = computed(
  () =>
    TIMELINE_HEADER_HEIGHT +
    milestoneTrackHeight.value +
    props.items.length * TIMELINE_ROW_HEIGHT,
);

const blockerPaths = computed(() => {
  if (!props.showBlockers || props.blockers.length === 0) return [];
  const headerOffset = TIMELINE_HEADER_HEIGHT + milestoneTrackHeight.value;
  const byKey = new Map<string, { index: number; left: number; width: number }>();
  props.items.forEach((item, index) => {
    const span = itemBarSpan(item);
    if (span.scheduled) {
      byKey.set(item.key, { index, left: span.left, width: span.width });
    }
  });
  const paths: Array<{ key: string; d: string; label: string }> = [];
  for (const edge of props.blockers) {
    const src = byKey.get(edge.sourceKey);
    const dst = byKey.get(edge.targetKey);
    if (!src || !dst) continue;
    const x1 = src.left + src.width;
    const y1 = headerOffset + src.index * TIMELINE_ROW_HEIGHT + TIMELINE_ROW_HEIGHT * 0.5;
    const x2 = dst.left;
    const y2 = headerOffset + dst.index * TIMELINE_ROW_HEIGHT + TIMELINE_ROW_HEIGHT * 0.5;
    let d: string;
    if (x2 >= x1 + 14) {
      const midX = x1 + (x2 - x1) * 0.5;
      d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2 - 4} ${y2}`;
    } else {
      const detourY = y1 + (y2 >= y1 ? 16 : -16);
      d = `M ${x1} ${y1} L ${x1 + 12} ${y1} L ${x1 + 12} ${detourY} L ${x2 - 14} ${detourY} L ${x2 - 14} ${y2} L ${x2 - 4} ${y2}`;
    }
    paths.push({
      key: `${edge.sourceKey}->${edge.targetKey}`,
      d,
      label: `${edge.sourceKey} 阻塞 ${edge.targetKey}`,
    });
  }
  return paths;
});

function itemBarSpan(item: TimelineItem): {
  scheduled: boolean;
  startDay: number;
  endDay: number;
  left: number;
  width: number;
  startIso: string;
  endIso: string;
} {
  if (dragState.value && dragState.value.item.id === item.id) {
    const s = dragState.value.currentStartDay;
    const e = dragState.value.currentEndDay;
    return {
      scheduled: true,
      startDay: s,
      endDay: e,
      left: (s - dateBounds.value.startDay) * pxPerDay.value,
      width: Math.max(pxPerDay.value, (e - s + 1) * pxPerDay.value),
      startIso: formatDayToIso(s),
      endIso: formatDayToIso(e),
    };
  }
  if (!item.startDate && !item.dueDate) {
    return {
      scheduled: false,
      startDay: todayIdx,
      endDay: todayIdx,
      left: 0,
      width: 0,
      startIso: "",
      endIso: "",
    };
  }
  const s = parseIsoDay(item.startDate ?? item.dueDate!);
  const e = Math.max(s, parseIsoDay(item.dueDate ?? item.startDate!));
  return {
    scheduled: true,
    startDay: s,
    endDay: e,
    left: (s - dateBounds.value.startDay) * pxPerDay.value,
    width: Math.max(pxPerDay.value, (e - s + 1) * pxPerDay.value),
    startIso: formatDayToIso(s),
    endIso: formatDayToIso(e),
  };
}

function barColorFor(item: TimelineItem): string {
  if (item.statusCategory === "completed") return "var(--kb-success)";
  if (item.statusCategory === "started") return item.projectColor ?? "var(--kb-primary)";
  if (item.statusCategory === "canceled") return "var(--kb-text-muted)";
  return item.statusColor || "#3B82F6";
}

function progressPercent(item: TimelineItem): number {
  if (item.statusCategory === "completed") return 100;
  if (item.subtaskProgress && item.subtaskProgress.total > 0) {
    return Math.round((item.subtaskProgress.done / item.subtaskProgress.total) * 100);
  }
  if (item.statusCategory === "started") return 45;
  return 0;
}

function startDrag(
  event: PointerEvent,
  item: TimelineItem,
  mode: "move" | "resize-start" | "resize-end",
): void {
  if (event.button !== 0) return;
  event.stopPropagation();
  const span = itemBarSpan(item);
  if (!span.scheduled) return;
  dragState.value = {
    item,
    mode,
    originX: event.clientX,
    origStartDay: span.startDay,
    origEndDay: span.endDay,
    currentStartDay: span.startDay,
    currentEndDay: span.endDay,
    moved: false,
  };
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
}

function onPointerMove(event: PointerEvent): void {
  const st = dragState.value;
  if (!st) return;
  const dx = event.clientX - st.originX;
  if (Math.abs(dx) > 4) st.moved = true;
  const deltaDays = Math.round(dx / pxPerDay.value);
  if (st.mode === "move") {
    st.currentStartDay = st.origStartDay + deltaDays;
    st.currentEndDay = st.origEndDay + deltaDays;
  } else if (st.mode === "resize-start") {
    st.currentStartDay = Math.min(st.origEndDay, st.origStartDay + deltaDays);
  } else {
    st.currentEndDay = Math.max(st.origStartDay, st.origEndDay + deltaDays);
  }
}

function onPointerUp(): void {
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
  const st = dragState.value;
  dragState.value = null;
  if (!st) return;
  if (!st.moved) {
    emit("open", st.item);
    return;
  }
  const nextStart = formatDayToIso(st.currentStartDay);
  const nextEnd = formatDayToIso(st.currentEndDay);
  if (nextStart !== st.item.startDate || nextEnd !== st.item.dueDate) {
    emit("reschedule", { item: st.item, startDate: nextStart, dueDate: nextEnd });
  }
}

function quickScheduleItem(item: TimelineItem): void {
  emit("reschedule", {
    item,
    startDate: formatDayToIso(todayIdx),
    dueDate: formatDayToIso(todayIdx + 4),
  });
}

function scrollToToday(smooth = true): void {
  const inst = scrollInstRef.value;
  if (!inst) return;
  const viewW = Math.max(320, (scrollWrapRef.value?.clientWidth ?? 960) - 280);
  const target = Math.max(0, todayOffsetPx.value - viewW * 0.35);
  inst.scrollTo({ left: target, behavior: smooth ? "smooth" : "auto" });
}

function stepZoom(delta: -1 | 1): void {
  const idx = ZOOM_ORDER.indexOf(props.zoom);
  const next = ZOOM_ORDER[Math.min(ZOOM_ORDER.length - 1, Math.max(0, idx + delta))];
  if (next && next !== props.zoom) {
    emit("update:zoom", next);
  }
}

function toggleFullscreen(): void {
  fullscreen.value = !fullscreen.value;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && fullscreen.value) {
    fullscreen.value = false;
  }
}

watch(
  () => props.zoom,
  () => {
    void nextTick(() => scrollToToday(false));
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  void nextTick(() => scrollToToday(false));
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("pointermove", onPointerMove);
  window.removeEventListener("pointerup", onPointerUp);
});

defineExpose({ scrollToToday });
</script>

<template>
  <n-card
    size="small"
    class="kb-timeline-shell"
    :class="{ 'is-fullscreen': fullscreen }"
    content-style="padding: 0; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0;"
    data-testid="timeline-canvas"
  >
    <div v-if="items.length === 0" class="kb-timeline-empty">
      <EmptyState :description="emptyText" />
    </div>

    <div v-else ref="scrollWrapRef" class="kb-timeline-scroll-wrap">
      <n-scrollbar ref="scrollInstRef" x-scrollable trigger="none" class="kb-timeline-frame">
        <div class="kb-timeline-unified">
          <!-- Left frozen label column (sticky left inside unified bidirectional scrollbar) -->
          <div class="kb-timeline-sidebar">
            <div class="kb-timeline-sidebar-header">
              <span>工作项（{{ items.length }}）</span>
              <span class="kb-timeline-sidebar-hint">排期</span>
            </div>
            <div
              v-if="visibleMilestones.length > 0"
              class="kb-timeline-milestone-label"
              :style="{ height: `${milestoneTrackHeight}px` }"
            >
              <KbIcon name="iconoven:flag" :size="16" />
              <span>里程碑（{{ visibleMilestones.length }}）</span>
            </div>
            <div
              v-for="item in items"
              :key="item.id"
              class="kb-timeline-row-label"
              :class="{ 'is-done': item.statusCategory === 'completed' }"
              :data-testid="`timeline-row-${item.key}`"
              tabindex="0"
              role="button"
              @click="emit('open', item)"
              @keydown.enter.prevent="emit('open', item)"
            >
              <n-badge
                v-if="showProjectBadge"
                dot
                :color="item.projectColor || '#39C5BB'"
                :title="item.projectName"
              />
              <span class="kb-timeline-item-key">{{ item.key }}</span>
              <n-ellipsis :line-clamp="1" tooltip class="kb-timeline-item-title">{{ item.title }}</n-ellipsis>
              <n-tag
                v-if="showBlockers && blockedKeySet.has(item.key)"
                size="tiny"
                type="error"
                :bordered="false"
              >
                阻塞
              </n-tag>
              <n-tooltip v-if="!itemBarSpan(item).scheduled">
                <template #trigger>
                  <n-button
                    size="tiny"
                    dashed
                    type="primary"
                    class="kb-timeline-quick-btn"
                    :data-testid="`timeline-quick-schedule-${item.key}`"
                    @click.stop="quickScheduleItem(item)"
                  >
                    <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
                    排期
                  </n-button>
                </template>
                排期至今天起 5 天
              </n-tooltip>
              <n-button
                v-if="canRemove && item.inclusionSource !== 'auto'"
                size="tiny"
                quaternary
                class="kb-timeline-row-remove"
                :aria-label="`将 ${item.key} 移出路线图`"
                @click.stop="emit('remove', item)"
              >
                移出
              </n-button>
            </div>
          </div>

          <!-- Right timeline grid (same vertical & horizontal scroll container) -->
          <div class="kb-timeline-grid" :style="{ width: `${canvasWidth}px` }">
            <!-- Top header tier (months / quarters) -->
            <div class="kb-timeline-header-top">
              <div
                v-for="seg in topSegments"
                :key="seg.key"
                class="kb-timeline-header-cell"
                :style="{ left: `${seg.left}px`, width: `${seg.width}px` }"
              >
                {{ seg.label }}
              </div>
              <n-tag
                size="tiny"
                round
                type="error"
                :bordered="false"
                class="kb-timeline-today-badge"
                data-testid="timeline-today-badge"
                :style="{ left: `${todayOffsetPx}px` }"
              >
                今天
              </n-tag>
            </div>

            <!-- Sub header tier (days / months) -->
            <div class="kb-timeline-header-sub">
              <div
                v-for="seg in subSegments"
                :key="seg.key"
                class="kb-timeline-sub-cell"
                :class="{ 'is-weekend': seg.isWeekend, 'is-today': seg.isToday }"
                :style="{ left: `${seg.left}px`, width: `${seg.width}px` }"
              >
                {{ seg.label }}
              </div>
            </div>

            <!-- Weekend background bands -->
            <div class="kb-timeline-bg-layer" aria-hidden="true">
              <div
                v-for="band in weekendBands"
                :key="band.key"
                class="kb-timeline-weekend-band"
                :style="{ left: `${band.left}px`, width: `${band.width}px` }"
              />
              <div
                class="kb-timeline-today-line"
                data-testid="timeline-today-line"
                :style="{ left: `${todayOffsetPx}px` }"
              />
            </div>

            <!-- Milestone diamond row (collision-stacked lanes) -->
            <div
              v-if="visibleMilestones.length > 0"
              class="kb-timeline-milestone-track"
              :style="{ height: `${milestoneTrackHeight}px` }"
            >
              <n-tooltip
                v-for="ms in visibleMilestones"
                :key="`${ms.projectName ?? ''}-${ms.id}`"
              >
                <template #trigger>
                  <div
                    class="kb-timeline-milestone-pin"
                    :class="{ 'is-done': ms.done }"
                    :style="{ left: `${ms.left}px`, top: `${ms.lane * TIMELINE_MILESTONE_LANE_HEIGHT + 5}px` }"
                  >
                    <span class="kb-timeline-diamond" />
                    <n-tag size="tiny" :bordered="false" type="primary">{{ ms.name }}</n-tag>
                  </div>
                </template>
                {{ ms.projectName ? `${ms.projectName} · ` : "" }}{{ ms.name }}（{{ ms.targetDate }}）
              </n-tooltip>
            </div>

            <!-- Blocker dependency connector overlay -->
            <svg
              v-if="blockerPaths.length > 0"
              class="kb-timeline-blockers-svg"
              :width="canvasWidth"
              :height="gridTotalHeight"
              :viewBox="`0 0 ${canvasWidth} ${gridTotalHeight}`"
              data-testid="timeline-blockers-svg"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="kb-blocker-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--kb-danger)" />
                </marker>
              </defs>
              <path
                v-for="edge in blockerPaths"
                :key="edge.key"
                :d="edge.d"
                class="kb-timeline-blocker-path"
                marker-end="url(#kb-blocker-arrow)"
              >
                <title>{{ edge.label }}</title>
              </path>
            </svg>

            <!-- Item rows with draggable Gantt bars -->
            <div
              v-for="item in items"
              :key="`bar-${item.id}`"
              class="kb-timeline-track-row"
              :class="{ 'is-done': item.statusCategory === 'completed' }"
            >
              <template v-if="itemBarSpan(item).scheduled">
                <div
                  class="kb-timeline-bar"
                  :class="{
                    'is-dragging': dragState?.item.id === item.id,
                    'is-done': item.statusCategory === 'completed',
                    'is-short': itemBarSpan(item).width < 96,
                  }"
                  :data-testid="`timeline-bar-${item.key}`"
                  :style="{
                    left: `${itemBarSpan(item).left}px`,
                    width: `${itemBarSpan(item).width}px`,
                    '--bar-color': barColorFor(item),
                  }"
                  :title="`${item.key} ${item.title}\n${itemBarSpan(item).startIso} 至 ${itemBarSpan(item).endIso}`"
                  @pointerdown="startDrag($event, item, 'move')"
                >
                  <div
                    class="kb-timeline-bar-progress"
                    :style="{ width: `${progressPercent(item)}%` }"
                  />
                  <span
                    class="kb-timeline-handle kb-timeline-handle-left"
                    title="拖拽调整开始日期"
                    @pointerdown.stop="startDrag($event, item, 'resize-start')"
                  />
                  <span v-if="itemBarSpan(item).width >= 96" class="kb-timeline-bar-label">
                    {{ item.title }}
                  </span>
                  <span
                    class="kb-timeline-handle kb-timeline-handle-right"
                    title="拖拽调整截止日期"
                    @pointerdown.stop="startDrag($event, item, 'resize-end')"
                  />
                  <n-tag
                    v-if="dragState?.item.id === item.id && dragState.moved"
                    size="tiny"
                    type="primary"
                    class="kb-timeline-drag-tip"
                  >
                    {{ itemBarSpan(item).startIso }} 至 {{ itemBarSpan(item).endIso }}
                  </n-tag>
                </div>
                <span
                  v-if="itemBarSpan(item).width < 96"
                  class="kb-timeline-bar-ext-label"
                  :data-testid="`timeline-bar-ext-${item.key}`"
                  :style="{ left: `${itemBarSpan(item).left + itemBarSpan(item).width + 8}px` }"
                  :title="`${item.key} ${item.title}`"
                  @click="emit('open', item)"
                >
                  {{ item.title }}
                </span>
              </template>
              <div v-else class="kb-timeline-unscheduled-row">
                <n-button
                  size="tiny"
                  dashed
                  class="kb-timeline-unscheduled-hint"
                  :style="{ left: `${Math.max(16, todayOffsetPx + 12)}px` }"
                  @click="quickScheduleItem(item)"
                >
                  未排期 · 点击设为今日起 5 天
                </n-button>
              </div>
            </div>
          </div>
        </div>
      </n-scrollbar>
    </div>

    <!-- Bottom-right floating toolbar (今天 / 缩放 / 全屏) -->
    <n-card
      size="small"
      class="kb-timeline-float-controls"
      :content-style="{ padding: '4px 8px' }"
      data-testid="timeline-float-controls"
    >
      <n-flex align="center" :size="6" :wrap="false">
        <n-button size="tiny" secondary data-testid="timeline-btn-today" @click="scrollToToday(true)">
          今天
        </n-button>
        <n-button-group size="tiny">
          <n-tooltip>
            <template #trigger>
              <n-button
                secondary
                :disabled="zoom === 'quarter'"
                aria-label="缩小时间刻度"
                @click="stepZoom(-1)"
              >
                <template #icon><KbIcon name="iconoven:minus" :size="16" /></template>
              </n-button>
            </template>
            缩小时间刻度
          </n-tooltip>
          <n-tooltip>
            <template #trigger>
              <n-button
                secondary
                :disabled="zoom === 'week'"
                aria-label="放大时间刻度"
                @click="stepZoom(1)"
              >
                <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
              </n-button>
            </template>
            放大时间刻度
          </n-tooltip>
        </n-button-group>
        <n-button
          size="tiny"
          secondary
          data-testid="timeline-btn-fullscreen"
          @click="toggleFullscreen"
        >
          <template #icon>
            <KbIcon :name="fullscreen ? 'iconoven:minimize' : 'iconoven:maximize'" :size="16" />
          </template>
          {{ fullscreen ? "退出全屏" : "全屏" }}
        </n-button>
      </n-flex>
    </n-card>
  </n-card>
</template>
