<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { NButton, NTag, useMessage, type DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type {
  BoardColumn as BoardColumnType,
  CustomField,
  Item,
  ItemKind,
  Label,
  Priority,
  ProjectModule,
  Roadmap,
  RoadmapAutoRule,
  RoadmapBoardGroupBy,
  RoadmapDetail,
  RoadmapMemberItem,
  RoadmapTimelineZoom,
  RoadmapType,
} from "../api/types";
import BoardColumn from "../components/BoardColumn.vue";
import BoardColumnManagerModal from "../components/BoardColumnManagerModal.vue";
import BulkActionPanel from "../components/BulkActionPanel.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import RoadmapDetailHeader from "../components/RoadmapDetailHeader.vue";
import RoadmapItemPickerModal from "../components/RoadmapItemPickerModal.vue";
import TimelineCanvas, { type TimelineItem, type TimelineMilestone } from "../components/TimelineCanvas.vue";
import type { CardQuickAction } from "../components/ItemCard.vue";
import {
  buildSwimlanes,
  isItemOverdue,
  type BoardSwimlaneBy,
} from "../composables/useBoardProjection";
import { buildModuleTreeOptions, flattenModuleSelectOptions } from "../utils/moduleTree";
import { useRealtime } from "../composables/useRealtime";
import { useTopbar } from "../composables/useTopbar";
import { useTablePagination } from "../composables/useTablePagination";

const route = useRoute();
const router = useRouter();
const message = useMessage();

const pid = computed(() => String(route.params.pid));
const rid = computed(() => String(route.params.rid));

const loading = ref(false);
const loadError = ref("");
const detail = ref<RoadmapDetail | null>(null);
const siblingRoadmaps = ref<Roadmap[]>([]);
const modules = ref<ProjectModule[]>([]);
const sprints = ref<Array<{ id: string; name: string }>>([]);
const releases = ref<Array<{ id: string; name: string }>>([]);
const labels = ref<Label[]>([]);
const fields = ref<CustomField[]>([]);

const pickerOpen = ref(false);
const columnManagerOpen = ref(false);
const settingsOpen = ref(false);
const settingsSaving = ref(false);
const drawerOpen = ref(false);
const selectedItem = ref<Item | null>(null);

// Board mode controls (inherited from removed standalone BoardView)
const boardViewMode = ref<"board" | "list">("board");
const listPagination = useTablePagination(15);
const groupBy = ref<RoadmapBoardGroupBy>("status");
const swimlaneBy = ref<BoardSwimlaneBy>("none");
const collapsedLanes = ref<Record<string, boolean>>({});
const filterQ = ref("");
const filterPriority = ref<Priority | null>(null);
const filterKind = ref<ItemKind | null>(null);
const filterOverdueOnly = ref(false);
const selectMode = ref(false);
const selectedKeys = ref<string[]>([]);
const isCompactBoard = ref(false);
const mobileColumnId = ref<string>("");

function syncCompactBoard(): void {
  isCompactBoard.value = typeof window !== "undefined" && window.innerWidth < 768;
}

// Timeline mode controls
const timelineZoom = ref<RoadmapTimelineZoom>("month");
const showMilestones = ref(true);
const showBlockers = ref(true);

// In-place Roadmap Settings form state
const formName = ref("");
const formType = ref<RoadmapType>("board");
const formCategory = ref("默认");
const formDescription = ref("");
const formAutoEnabled = ref(false);
const formAutoModuleId = ref<string | null>(null);
const formAutoIncludeChild = ref(true);
const formAutoReleaseId = ref<string | null>(null);
const formAutoSprintId = ref<string | null>(null);
const formAutoPriorities = ref<Priority[]>([]);
const formAutoKinds = ref<ItemKind[]>([]);

const roadmap = computed(() => detail.value?.roadmap ?? null);
const existingKeys = computed(() => (detail.value?.items ?? []).map((item) => item.key));
const itemKeys = computed(() => existingKeys.value);

const moduleTreeOptions = computed(() => buildModuleTreeOptions(modules.value));
const bulkModuleOptions = computed(() => flattenModuleSelectOptions(modules.value));
const sprintOptions = computed(() => sprints.value.map((s) => ({ label: s.name, value: s.id })));
const releaseOptions = computed(() => releases.value.map((r) => ({ label: r.name, value: r.id })));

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

const switcherOptions = computed(() =>
  siblingRoadmaps.value.map((rm) => ({
    label: `${rm.name}（${rm.type === "timeline" ? "时间线" : "看板"}）`,
    key: rm.id,
  })),
);

const categoryOptions = computed(() => {
  const names = new Set<string>(["默认"]);
  for (const rm of siblingRoadmaps.value) {
    if (rm.category) names.add(rm.category);
  }
  return Array.from(names).map((name) => ({ label: name, value: name }));
});

const statusOptions = computed(() =>
  (detail.value?.columns ?? []).map((col) => ({ id: col.id, name: col.name })),
);
const bulkStatusOptions = computed(() =>
  (detail.value?.columns ?? []).map((col) => ({ label: col.name, value: col.id })),
);

const groupByOptions: Array<{ label: string; value: RoadmapBoardGroupBy }> = [
  { label: "按状态分列", value: "status" },
  { label: "按优先级分列", value: "priority" },
  { label: "按迭代分列", value: "sprint" },
  { label: "按版本分列", value: "release" },
];

const swimlaneOptions: Array<{ label: string; value: BoardSwimlaneBy }> = [
  { label: "不设泳道", value: "none" },
  { label: "按优先级泳道", value: "priority" },
  { label: "按类型泳道", value: "kind" },
  { label: "按标签泳道", value: "label" },
  { label: "按版本泳道", value: "release" },
];

const hasBoardFilters = computed(() =>
  Boolean(
    filterQ.value.trim() ||
      filterPriority.value !== null ||
      filterKind.value !== null ||
      filterOverdueOnly.value,
  ),
);

function clearBoardFilters(): void {
  filterQ.value = "";
  filterPriority.value = null;
  filterKind.value = null;
  filterOverdueOnly.value = false;
}

const filteredItems = computed<RoadmapMemberItem[]>(() => {
  const raw = detail.value?.items ?? [];
  if (!hasBoardFilters.value) return raw;
  const q = filterQ.value.trim().toLowerCase();
  return raw.filter((item) => {
    if (filterPriority.value !== null && item.priority !== filterPriority.value) return false;
    if (filterKind.value !== null && item.kind !== filterKind.value) return false;
    if (filterOverdueOnly.value && !isItemOverdue(item)) return false;
    if (q) {
      const hay = `${item.key} ${item.title}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});

const projectedBoardColumns = computed<BoardColumnType[]>(() => {
  const d = detail.value;
  if (!d) return [];
  const sourceItems = filteredItems.value;
  if (groupBy.value === "status") {
    return d.columns.map((col) => {
      const items = sourceItems.filter((item) => item.statusId === col.id);
      return { ...col, count: items.length, items };
    });
  }
  if (groupBy.value === "priority") {
    const defs: Array<{ id: string; value: Priority; name: string; color: string }> = [
      { id: "priority:1", value: 1, name: "紧急", color: "#E5484D" },
      { id: "priority:2", value: 2, name: "高", color: "#E5A23B" },
      { id: "priority:3", value: 3, name: "中", color: "#3B82F6" },
      { id: "priority:4", value: 4, name: "低", color: "#43A779" },
      { id: "priority:0", value: 0, name: "无优先级", color: "#8A8F98" },
    ];
    return defs.map((def, position) => {
      const items = sourceItems.filter((item) => item.priority === def.value);
      return {
        id: def.id,
        name: def.name,
        category: "unstarted",
        color: def.color,
        position,
        wipLimit: null,
        isDefault: false,
        count: items.length,
        items,
      };
    });
  }
  if (groupBy.value === "sprint") {
    const cols: BoardColumnType[] = sprints.value.map((sp, position) => {
      const items = sourceItems.filter((item) => item.sprintId === sp.id);
      return {
        id: `sprint:${sp.id}`,
        name: sp.name,
        category: "started",
        color: "#39C5BB",
        position,
        wipLimit: null,
        isDefault: false,
        count: items.length,
        items,
      };
    });
    const unassigned = sourceItems.filter((item) => !item.sprintId);
    cols.push({
      id: "sprint:__none__",
      name: "未分配迭代",
      category: "backlog",
      color: "#8A8F98",
      position: cols.length,
      wipLimit: null,
      isDefault: false,
      count: unassigned.length,
      items: unassigned,
    });
    return cols;
  }
  const cols: BoardColumnType[] = releases.value.map((rel, position) => {
    const items = sourceItems.filter((item) => item.releaseId === rel.id);
    return {
      id: `release:${rel.id}`,
      name: rel.name,
      category: "started",
      color: "#6366F1",
      position,
      wipLimit: null,
      isDefault: false,
      count: items.length,
      items,
    };
  });
  const unassigned = sourceItems.filter((item) => !item.releaseId);
  cols.push({
    id: "release:__none__",
    name: "未分配版本",
    category: "backlog",
    color: "#8A8F98",
    position: cols.length,
    wipLimit: null,
    isDefault: false,
    count: unassigned.length,
    items: unassigned,
  });
  return cols;
});

const swimlanes = computed(() =>
  buildSwimlanes(projectedBoardColumns.value, swimlaneBy.value, {
    sprints: sprints.value,
    releases: releases.value,
    labels: labels.value,
    selectFields: fields.value.filter((f) => f.type === "select"),
    modules: modules.value,
  }),
);

const timelineItems = computed<TimelineItem[]>(() =>
  (detail.value?.items ?? []).map((item) => ({
    id: item.id,
    key: item.key,
    title: item.title,
    statusId: item.statusId,
    statusName: item.statusName,
    statusCategory: item.statusCategory,
    statusColor: item.statusColor,
    priority: item.priority,
    startDate: item.startDate,
    dueDate: item.dueDate,
    version: item.version,
    subtaskProgress: item.subtaskProgress,
    inclusionSource: item.inclusionSource,
  })),
);

const timelineMilestones = computed<TimelineMilestone[]>(() =>
  (detail.value?.milestones ?? [])
    .filter((ms) => Boolean(ms.dueDate))
    .map((ms) => ({
      id: ms.id,
      name: ms.name,
      targetDate: ms.dueDate!,
      done: ms.status === "reached",
    })),
);

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [d, list] = await Promise.all([
      kbApi.roadmaps.get(pid.value, rid.value),
      kbApi.roadmaps.list(pid.value),
    ]);
    detail.value = d;
    siblingRoadmaps.value = list.roadmaps;
    if (d.roadmap.config.groupBy) groupBy.value = d.roadmap.config.groupBy;
    if (d.roadmap.config.defaultView) boardViewMode.value = d.roadmap.config.defaultView;
    if (d.roadmap.config.zoom) timelineZoom.value = d.roadmap.config.zoom;
    if (d.roadmap.config.showMilestones !== undefined) {
      showMilestones.value = d.roadmap.config.showMilestones;
    }
    if (d.roadmap.config.showBlockers !== undefined) {
      showBlockers.value = d.roadmap.config.showBlockers;
    }
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "加载路线图详情失败";
  } finally {
    loading.value = false;
  }
}

async function loadMeta(): Promise<void> {
  try {
    const [mods, sp, rel, lbls, flds] = await Promise.all([
      kbApi.projectModules.list(pid.value).catch(() => ({ modules: [] })),
      kbApi.sprints.list(pid.value).catch(() => ({ sprints: [] })),
      kbApi.releases.list(pid.value).catch(() => ({ releases: [] })),
      kbApi.collaboration.listLabels(pid.value).catch(() => ({ labels: [] })),
      kbApi.fields.list(pid.value).catch(() => ({ fields: [] })),
    ]);
    modules.value = mods.modules;
    sprints.value = sp.sprints.map((s) => ({ id: s.id, name: s.name }));
    releases.value = rel.releases.map((r) => ({ id: r.id, name: r.name }));
    labels.value = lbls.labels;
    fields.value = flds.fields;
  } catch {
    /* ignore */
  }
}

const { setRealtime, clearRealtime } = useTopbar();
const realtime = useRealtime(pid, load);
watch(
  () => realtime.connected.value,
  (connected) => {
    setRealtime({ active: true, connected });
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  clearRealtime();
});

function openSettingsModal(): void {
  const rm = roadmap.value;
  if (!rm) return;
  formName.value = rm.name;
  formType.value = rm.type;
  formCategory.value = rm.category;
  formDescription.value = rm.description;
  const rule = rm.autoRule;
  formAutoEnabled.value = Boolean(rule && rule.enabled !== false);
  formAutoModuleId.value = rule?.moduleId ?? null;
  formAutoIncludeChild.value = rule?.includeChildModules !== false;
  formAutoReleaseId.value = rule?.releaseId ?? null;
  formAutoSprintId.value = rule?.sprintId ?? null;
  formAutoPriorities.value = [...(rule?.priorities ?? [])];
  formAutoKinds.value = [...(rule?.kinds ?? [])];
  settingsOpen.value = true;
}

function buildAutoRulePayload(): RoadmapAutoRule | null {
  if (!formAutoEnabled.value) return null;
  const hasAny =
    Boolean(formAutoModuleId.value) ||
    Boolean(formAutoReleaseId.value) ||
    Boolean(formAutoSprintId.value) ||
    formAutoPriorities.value.length > 0 ||
    formAutoKinds.value.length > 0;
  if (!hasAny) return null;
  return {
    enabled: true,
    moduleId: formAutoModuleId.value,
    includeChildModules: formAutoIncludeChild.value,
    releaseId: formAutoReleaseId.value,
    sprintId: formAutoSprintId.value,
    ...(formAutoPriorities.value.length ? { priorities: formAutoPriorities.value } : {}),
    ...(formAutoKinds.value.length ? { kinds: formAutoKinds.value } : {}),
  };
}

async function saveSettings(): Promise<void> {
  const name = formName.value.trim();
  if (!name || settingsSaving.value) return;
  settingsSaving.value = true;
  try {
    await kbApi.roadmaps.patch(pid.value, rid.value, {
      name,
      type: formType.value,
      category: formCategory.value.trim() || "默认",
      description: formDescription.value.trim(),
      autoRule: buildAutoRulePayload(),
    });
    settingsOpen.value = false;
    message.success("路线图设置已保存");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存路线图设置失败");
  } finally {
    settingsSaving.value = false;
  }
}

function onSwitchRoadmap(nextId: string | number): void {
  const id = String(nextId);
  if (id !== rid.value) {
    void router.push(`/projects/${pid.value}/roadmaps/${id}`);
  }
}

function openItemDrawer(item: Item | TimelineItem): void {
  const full = detail.value?.items.find((entry) => entry.key === item.key);
  if (full) {
    selectedItem.value = full;
    drawerOpen.value = true;
  }
}

function onNavigateSibling(key: string): void {
  const full = detail.value?.items.find((entry) => entry.key === key);
  if (full) selectedItem.value = full;
}

function toggleSelectKey(item: Item): void {
  const idx = selectedKeys.value.indexOf(item.key);
  if (idx >= 0) selectedKeys.value.splice(idx, 1);
  else selectedKeys.value.push(item.key);
}

function toggleSelectMode(): void {
  selectMode.value = !selectMode.value;
  if (!selectMode.value) selectedKeys.value = [];
}

async function handleBoardDrop(
  itemKey: string,
  targetColumnId: string,
  beforeKey?: string,
): Promise<void> {
  const item = detail.value?.items.find((entry) => entry.key === itemKey);
  if (!item) return;
  try {
    if (groupBy.value === "status") {
      await kbApi.items.move(pid.value, item.key, {
        statusId: targetColumnId,
        ...(beforeKey ? { beforeKey } : {}),
      });
    } else if (groupBy.value === "priority") {
      const nextPriority = Number(targetColumnId.replace("priority:", "")) as Priority;
      await kbApi.items.patch(pid.value, item.key, {
        version: item.version,
        priority: nextPriority,
      });
    } else if (groupBy.value === "sprint") {
      const raw = targetColumnId.replace("sprint:", "");
      await kbApi.items.patch(pid.value, item.key, {
        version: item.version,
        sprintId: raw === "__none__" ? null : raw,
      });
    } else if (groupBy.value === "release") {
      const raw = targetColumnId.replace("release:", "");
      await kbApi.items.patch(pid.value, item.key, {
        version: item.version,
        releaseId: raw === "__none__" ? null : raw,
      });
    }
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "拖拽更新失败");
  }
}

async function handleInlineCreate(columnId: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) return;
  try {
    const payload: Parameters<typeof kbApi.items.create>[1] = {
      title: trimmed,
      kind: "task",
      ...(groupBy.value === "status" ? { statusId: columnId } : {}),
      ...(groupBy.value === "priority"
        ? { priority: Number(columnId.replace("priority:", "")) as Priority }
        : {}),
      ...(groupBy.value === "sprint" && !columnId.endsWith("__none__")
        ? { sprintId: columnId.replace("sprint:", "") }
        : {}),
      ...(groupBy.value === "release" && !columnId.endsWith("__none__")
        ? { releaseId: columnId.replace("release:", "") }
        : {}),
    };
    const created = await kbApi.items.create(pid.value, payload);
    await kbApi.roadmaps.addItems(pid.value, rid.value, [created.item.key]);
    message.success(`已创建 ${created.item.key} 并纳入本路线图`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "快速创建失败");
  }
}

async function handleQuickAction(item: Item, action: CardQuickAction): Promise<void> {
  try {
    if (action.type === "move") {
      await kbApi.items.move(pid.value, item.key, { statusId: action.statusId });
    } else if (action.type === "priority") {
      await kbApi.items.patch(pid.value, item.key, {
        version: item.version,
        priority: action.priority,
      });
    } else if (action.type === "archive") {
      await kbApi.roadmaps.removeItem(pid.value, rid.value, item.key);
      message.success(`已将 ${item.key} 移出本路线图（未删除原工作项）`);
    }
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "操作失败");
  }
}

async function handleRemoveFromRoadmap(item: { key: string }): Promise<void> {
  try {
    await kbApi.roadmaps.removeItem(pid.value, rid.value, item.key);
    message.success(`已将 ${item.key} 移出路线图（原工作项保留）`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "移出失败");
  }
}

async function handleTimelineReschedule(payload: {
  item: TimelineItem;
  startDate: string;
  dueDate: string;
}): Promise<void> {
  try {
    await kbApi.items.patch(pid.value, payload.item.key, {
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

async function onZoomChange(zoom: RoadmapTimelineZoom): Promise<void> {
  timelineZoom.value = zoom;
  if (roadmap.value) {
    try {
      await kbApi.roadmaps.patch(pid.value, rid.value, {
        config: { ...roadmap.value.config, zoom },
      });
    } catch {
      /* non-fatal */
    }
  }
}

async function onGroupByChange(next: RoadmapBoardGroupBy): Promise<void> {
  groupBy.value = next;
  if (roadmap.value) {
    try {
      await kbApi.roadmaps.patch(pid.value, rid.value, {
        config: { ...roadmap.value.config, groupBy: next },
      });
    } catch {
      /* non-fatal */
    }
  }
}

const listColumns = computed<DataTableColumns<RoadmapMemberItem>>(() => [
  {
    title: "KEY",
    key: "key",
    width: 100,
    render: (row) => h("span", { class: "item-key" }, row.key),
  },
  {
    title: "标题",
    key: "title",
    minWidth: 220,
    render: (row) =>
      h(
        "a",
        {
          class: "kb-rm-name-link",
          onClick: (e: MouseEvent) => {
            e.preventDefault();
            openItemDrawer(row);
          },
        },
        row.title,
      ),
  },
  {
    title: "状态",
    key: "statusName",
    width: 112,
    render: (row) =>
      h(NTag, { size: "small", bordered: false }, { default: () => row.statusName }),
  },
  {
    title: "排期区间",
    key: "dates",
    width: 185,
    render: (row) =>
      h(
        "span",
        { class: "num-cell" },
        row.startDate || row.dueDate
          ? `${row.startDate ?? "—"} → ${row.dueDate ?? "—"}`
          : "未排期",
      ),
  },
  {
    title: "来源",
    key: "inclusionSource",
    width: 92,
    render: (row) =>
      h(
        NTag,
        {
          size: "tiny",
          bordered: false,
          type: row.inclusionSource === "auto" ? "warning" : "default",
        },
        {
          default: () =>
            row.inclusionSource === "auto"
              ? "自动"
              : row.inclusionSource === "both"
                ? "手动+自动"
                : "手动",
        },
      ),
  },
  {
    title: "操作",
    key: "actions",
    width: 110,
    render: (row) =>
      row.inclusionSource !== "auto"
        ? h(
            NButton,
            {
              size: "tiny",
              quaternary: true,
              type: "error",
              onClick: () => void handleRemoveFromRoadmap(row),
            },
            { default: () => "移出路线图" },
          )
        : h("span", { style: "font-size:12px;color:var(--kb-text-muted)" }, "规则收录"),
  },
]);

watch([pid, rid], () => {
  selectMode.value = false;
  selectedKeys.value = [];
  clearBoardFilters();
  void Promise.all([load(), loadMeta()]);
});

watch(projectedBoardColumns, (cols) => {
  if (cols.length && !cols.some((c) => c.id === mobileColumnId.value)) {
    mobileColumnId.value = cols[0]?.id ?? "";
  }
}, { immediate: true });

onMounted(() => {
  syncCompactBoard();
  window.addEventListener("resize", syncCompactBoard);
  void Promise.all([load(), loadMeta()]);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", syncCompactBoard);
});
</script>

<template>
  <div class="kb-page-fluid is-wide is-fill kb-roadmap-detail-page" data-testid="roadmap-detail-view">
    <!-- Breadcrumb + Primary Actions Header -->
    <RoadmapDetailHeader
      :roadmap="roadmap"
      :switcher-options="switcherOptions"
      :board-view-mode="boardViewMode"
      :timeline-zoom="timelineZoom"
      :show-milestones="showMilestones"
      :show-blockers="showBlockers"
      @back="router.push(`/projects/${pid}/roadmaps`)"
      @switch-roadmap="onSwitchRoadmap"
      @open-picker="pickerOpen = true"
      @update:board-view-mode="boardViewMode = $event"
      @change-zoom="onZoomChange"
      @toggle-milestones="showMilestones = !showMilestones"
      @toggle-blockers="showBlockers = !showBlockers"
      @open-settings="openSettingsModal"
    />

    <!-- Structured board toolbar: left filters, right grouping/columns/bulk controls -->
    <n-card
      v-if="roadmap?.type === 'board'"
      size="small"
      data-testid="roadmap-board-filters"
    >
      <n-flex align="center" justify="space-between" :size="10" wrap>
        <n-flex align="center" :size="8" wrap>
          <n-input
            v-model:value="filterQ"
            size="small"
            clearable
            placeholder="筛选当前路线图 KEY 或标题..."
            style="width: 240px"
          >
            <template #prefix><KbIcon name="iconoven:search" :size="16" /></template>
          </n-input>
          <n-select
            v-model:value="filterPriority"
            size="small"
            clearable
            placeholder="优先级"
            :consistent-menu-width="false"
            :options="priorityOptions"
            style="width: 100px"
          />
          <n-select
            v-model:value="filterKind"
            size="small"
            clearable
            placeholder="类型"
            :consistent-menu-width="false"
            :options="kindOptions"
            style="width: 108px"
          />
          <n-checkbox v-model:checked="filterOverdueOnly" size="small">仅看超期</n-checkbox>
          <n-button v-if="hasBoardFilters" size="tiny" quaternary @click="clearBoardFilters">
            清空筛选
          </n-button>
        </n-flex>

        <n-flex align="center" :size="8" wrap>
          <n-select
            :value="groupBy"
            size="small"
            :consistent-menu-width="false"
            :options="groupByOptions"
            data-testid="roadmap-board-groupby"
            style="width: 122px"
            @update:value="onGroupByChange"
          />
          <n-select
            v-model:value="swimlaneBy"
            size="small"
            :consistent-menu-width="false"
            :options="swimlaneOptions"
            data-testid="roadmap-swimlane-select"
            style="width: 126px"
          />
          <n-button
            size="small"
            secondary
            data-testid="manage-columns-button"
            @click="columnManagerOpen = true"
          >
            <template #icon><KbIcon name="iconoven:columns" :size="16" /></template>
            状态列
          </n-button>
          <n-button
            size="small"
            :type="selectMode ? 'primary' : 'default'"
            secondary
            data-testid="roadmap-select-mode-btn"
            @click="toggleSelectMode"
          >
            {{ selectMode ? `已选 ${selectedKeys.length}` : "多选" }}
          </n-button>
        </n-flex>
      </n-flex>
    </n-card>

    <!-- Error state with retry (never blank screen) -->
    <n-alert
      v-if="loadError"
      type="error"
      :title="loadError"
      data-testid="roadmap-detail-error"
    >
      <n-space :size="8" style="margin-top: 8px">
        <n-button size="tiny" secondary @click="load">重试</n-button>
        <n-button size="tiny" quaternary @click="router.push(`/projects/${pid}/roadmaps`)">
          返回全部路线图
        </n-button>
      </n-space>
    </n-alert>

    <n-skeleton v-else-if="loading && !detail" text :repeat="6" />

    <!-- Empty guidance card when 0 items in roadmap -->
    <n-card
      v-else-if="detail && detail.items.length === 0"
      size="small"
      data-testid="roadmap-empty-state"
    >
      <n-empty description="当前路线图尚未收录任何工作项">
        <template #extra>
          <n-space :size="8" justify="center">
            <n-button size="small" type="primary" @click="pickerOpen = true">
              从需求池挑选或新建
            </n-button>
            <n-button size="small" secondary @click="openSettingsModal">
              配置智能自动收录规则
            </n-button>
          </n-space>
        </template>
      </n-empty>
    </n-card>

    <!-- Board Type Body -->
    <template v-else-if="roadmap?.type === 'board'">
      <n-scrollbar
        v-if="boardViewMode === 'board'"
        x-scrollable
        trigger="none"
        class="kb-roadmap-board-stage"
        :class="{ 'is-swimlane-stage': swimlaneBy !== 'none' }"
        :content-style="swimlaneBy !== 'none' ? 'height: auto; min-height: 100%; min-width: 100%;' : 'height: 100%; min-width: 100%;'"
        data-testid="roadmap-board-stage"
      >
        <div v-if="swimlaneBy !== 'none'" class="board-swimlane-wrap" data-testid="roadmap-swimlanes">
          <div v-for="lane in swimlanes" :key="lane.id" class="kb-rm-swimlane-block">
            <n-button
              size="small"
              quaternary
              class="board-swimlane-header"
              @click="collapsedLanes[lane.id] = !collapsedLanes[lane.id]"
            >
              <template #icon>
                <KbIcon
                  :name="collapsedLanes[lane.id] ? 'iconoven:chevron-right' : 'iconoven:chevron-down'"
                  :size="16"
                />
              </template>
              <n-flex align="center" :size="8" :wrap="false">
                <span>{{ lane.label }}</span>
                <n-tag size="tiny" round :bordered="false">{{ lane.count }}</n-tag>
              </n-flex>
            </n-button>
            <div v-show="!collapsedLanes[lane.id]" class="board-grid kb-roadmap-board-grid is-swimlane">
              <BoardColumn
                v-for="col in lane.columns"
                :key="`${lane.id}-${col.id}`"
                :column="col"
                :filtered="hasBoardFilters"
                :inline-create-enabled="true"
                :status-options="statusOptions"
                :select-mode="selectMode"
                :selected-keys="selectedKeys"
                archive-label="移出此路线图"
                @create="pickerOpen = true"
                @inline-create="handleInlineCreate"
                @open="openItemDrawer"
                @drop="handleBoardDrop"
                @quick-action="handleQuickAction"
                @toggle-select="toggleSelectKey"
              />
            </div>
          </div>
        </div>

        <template v-else-if="isCompactBoard">
          <n-tabs
            v-if="projectedBoardColumns.length"
            v-model:value="mobileColumnId"
            type="segment"
            size="small"
            data-testid="roadmap-mobile-col-tabs"
            style="margin-bottom: 10px"
          >
            <n-tab
              v-for="col in projectedBoardColumns"
              :key="col.id"
              :name="col.id"
              :tab="`${col.name} (${col.items.length})`"
            />
          </n-tabs>
          <div class="board-grid kb-roadmap-board-grid" style="grid-auto-columns: minmax(0, 1fr)">
            <BoardColumn
              v-for="col in projectedBoardColumns.filter((c) => c.id === (mobileColumnId || projectedBoardColumns[0]?.id))"
              :key="col.id"
              :column="col"
              :filtered="hasBoardFilters"
              :inline-create-enabled="true"
              :status-options="statusOptions"
              :select-mode="selectMode"
              :selected-keys="selectedKeys"
              archive-label="移出此路线图"
              @create="pickerOpen = true"
              @inline-create="handleInlineCreate"
              @open="openItemDrawer"
              @drop="handleBoardDrop"
              @quick-action="handleQuickAction"
              @toggle-select="toggleSelectKey"
            />
          </div>
        </template>

        <div v-else class="board-grid kb-roadmap-board-grid">
          <BoardColumn
            v-for="col in projectedBoardColumns"
            :key="col.id"
            :column="col"
            :filtered="hasBoardFilters"
            :inline-create-enabled="true"
            :status-options="statusOptions"
            :select-mode="selectMode"
            :selected-keys="selectedKeys"
            archive-label="移出此路线图"
            @create="pickerOpen = true"
            @inline-create="handleInlineCreate"
            @open="openItemDrawer"
            @drop="handleBoardDrop"
            @quick-action="handleQuickAction"
            @toggle-select="toggleSelectKey"
          />
        </div>
      </n-scrollbar>

      <n-card v-else :bordered="true" size="small" class="kb-flex-table-card">
        <n-data-table
          :columns="listColumns"
          :data="filteredItems"
          :pagination="listPagination"
          :row-key="(row: RoadmapMemberItem) => row.id"
          :bordered="false"
          flex-height
          style="flex: 1 1 auto; min-height: 0"
          :scrollbar-props="{ trigger: 'none' }"
          size="small"
        />
      </n-card>
    </template>

    <!-- Timeline Type Body -->
    <template v-else-if="roadmap?.type === 'timeline'">
      <TimelineCanvas
        :items="timelineItems"
        :milestones="timelineMilestones"
        :blockers="detail?.blockers ?? []"
        :zoom="timelineZoom"
        :show-milestones="showMilestones"
        :show-blockers="showBlockers"
        :can-remove="true"
        @update:zoom="onZoomChange"
        @open="openItemDrawer"
        @reschedule="handleTimelineReschedule"
        @remove="handleRemoveFromRoadmap"
      />
    </template>

    <!-- Inherited BulkActionPanel -->
    <BulkActionPanel
      v-if="selectMode && selectedKeys.length > 0"
      :project-id="pid"
      :selected-keys="selectedKeys"
      :statuses="bulkStatusOptions"
      :sprints="sprintOptions"
      :releases="releaseOptions"
      :modules="bulkModuleOptions"
      :fields="fields"
      :floating="true"
      @clear="selectedKeys = []"
      @applied="selectedKeys = []; void load()"
    />

    <!-- Inherited BoardColumnManagerModal -->
    <BoardColumnManagerModal
      v-model:show="columnManagerOpen"
      :project-id="pid"
      :columns="detail?.columns ?? []"
      @changed="load"
    />

    <!-- In-place Roadmap Settings Modal -->
    <n-modal
      :show="settingsOpen"
      preset="card"
      title="路线图设置"
      class="create-dialog"
      data-testid="roadmap-settings-modal"
      @update:show="settingsOpen = $event"
    >
      <n-form label-placement="top" @submit.prevent="saveSettings">
        <n-form-item label="路线图名称" required>
          <n-input v-model:value="formName" maxlength="80" data-testid="roadmap-settings-name" />
        </n-form-item>
        <n-grid :cols="2" :x-gap="12">
          <n-grid-item>
            <n-form-item label="模式类型">
              <n-select
                v-model:value="formType"
                :consistent-menu-width="false"
                :options="[
                  { label: '看板型（分列推进）', value: 'board' },
                  { label: '时间线型（甘特排期）', value: 'timeline' },
                ]"
              />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="归属类别">
              <n-select
                v-model:value="formCategory"
                :consistent-menu-width="false"
                filterable
                tag
                :options="categoryOptions"
              />
            </n-form-item>
          </n-grid-item>
        </n-grid>
        <n-form-item label="说明（可选）">
          <n-input v-model:value="formDescription" type="textarea" :autosize="{ minRows: 2, maxRows: 3 }" />
        </n-form-item>
        <n-card size="small" embedded>
          <template #header>
            <n-flex vertical :size="2">
              <n-text strong style="font-size: 13px">智能自动收录规则</n-text>
              <n-text depth="3" style="font-size: 12px; font-weight: 400">命中条件的工作项自动汇入，与手动勾选并存</n-text>
            </n-flex>
          </template>
          <template #header-extra>
            <n-switch v-model:value="formAutoEnabled" />
          </template>
          <n-collapse-transition :show="formAutoEnabled">
            <div>
              <n-grid :cols="2" :x-gap="10">
                <n-grid-item>
                  <n-form-item label="所属功能模块（含子模块）">
                    <n-tree-select
                      v-model:value="formAutoModuleId"
                      clearable
                      :consistent-menu-width="false"
                      placeholder="不限模块"
                      :options="moduleTreeOptions"
                    />
                  </n-form-item>
                </n-grid-item>
              <n-grid-item>
                <n-form-item label="所属版本">
                  <n-select
                    v-model:value="formAutoReleaseId"
                    clearable
                    placeholder="不限版本"
                    :consistent-menu-width="false"
                    :options="releaseOptions"
                  />
                </n-form-item>
              </n-grid-item>
            </n-grid>
            <n-grid :cols="2" :x-gap="10">
              <n-grid-item>
                <n-form-item label="所属迭代">
                  <n-select
                    v-model:value="formAutoSprintId"
                    clearable
                    placeholder="不限迭代"
                    :consistent-menu-width="false"
                    :options="sprintOptions"
                  />
                </n-form-item>
              </n-grid-item>
              <n-grid-item>
                <n-form-item label="优先级">
                  <n-select
                    v-model:value="formAutoPriorities"
                    multiple
                    clearable
                    placeholder="不限"
                    :consistent-menu-width="false"
                    :options="priorityOptions"
                  />
                </n-form-item>
              </n-grid-item>
            </n-grid>
            <n-form-item label="条目类型">
              <n-select
                v-model:value="formAutoKinds"
                multiple
                clearable
                placeholder="不限"
                :consistent-menu-width="false"
                :options="kindOptions"
              />
            </n-form-item>
            </div>
          </n-collapse-transition>
        </n-card>
        <n-space justify="end" :size="8" style="margin-top: 14px">
          <n-button size="small" @click="settingsOpen = false">取消</n-button>
          <n-button
            size="small"
            type="primary"
            data-testid="roadmap-settings-save"
            :loading="settingsSaving"
            :disabled="!formName.trim()"
            @click="saveSettings"
          >
            保存设置
          </n-button>
        </n-space>
      </n-form>
    </n-modal>

    <!-- Item Picker Modal -->
    <RoadmapItemPickerModal
      v-model:show="pickerOpen"
      :project-id="pid"
      :roadmap-id="rid"
      :existing-keys="existingKeys"
      :modules="modules"
      :columns="detail?.columns ?? []"
      @added="load"
    />

    <!-- Shared Item Drawer -->
    <ItemDrawer
      v-model:show="drawerOpen"
      :project-id="pid"
      :item="selectedItem"
      :item-keys="itemKeys"
      @changed="load"
      @navigate="onNavigateSibling"
    />
  </div>
</template>
