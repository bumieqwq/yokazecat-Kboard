<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import type { CustomField, Item, ItemKind, Label, Priority, Project } from "../api/types";
import { useBoard } from "../composables/useBoard";
import { useRealtime } from "../composables/useRealtime";
import { useTopbar } from "../composables/useTopbar";
import { useUndoBar } from "../composables/useUndoBar";
import {
  buildProjectedColumns,
  buildSwimlanes,
  createDefaultBoardFilters,
  hasActiveBoardFilters,
  type BoardFilters,
  type BoardGroupBy,
  type BoardSortBy,
  type BoardSwimlaneBy,
} from "../composables/useBoardProjection";
import { kbApi } from "../api";
import { webModules } from "../modules";
import AgentChangesDrawer from "../components/AgentChangesDrawer.vue";
import BoardColumn from "../components/BoardColumn.vue";
import BoardColumnManagerModal from "../components/BoardColumnManagerModal.vue";
import BulkActionPanel from "../components/BulkActionPanel.vue";
import CreateItemDialog from "../components/CreateItemDialog.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import EmptyState from "../components/EmptyState.vue";
import type { CardQuickAction } from "../components/ItemCard.vue";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const topbar = useTopbar();
const undoBar = useUndoBar();

const projectId = computed(() => String(route.params.pid));
const board = useBoard(projectId.value);
const project = ref<Project | null>(null);
const drawer = ref(false);
const selected = ref<Item | null>(null);
const createDialog = ref(false);
const createSubmitting = ref(false);
const createError = ref("");
const createStatus = ref("");
const columnManagerOpen = ref(false);
const saveViewOpen = ref(false);
const saveViewName = ref("");
const savingView = ref(false);
const online = useRealtime(projectId.value, board.load);

interface NamedOption { id: string; name: string; }
const sprints = ref<NamedOption[]>([]);
const releases = ref<NamedOption[]>([]);
const labels = ref<Label[]>([]);
const fields = ref<CustomField[]>([]);

const filters = ref<BoardFilters>(createDefaultBoardFilters());
const groupBy = ref<BoardGroupBy>("status");
const swimlaneBy = ref<BoardSwimlaneBy>("none");
const sortBy = ref<BoardSortBy>("manual");
const collapsedLanes = ref<Record<string, boolean>>({});

const COLLAPSE_STORAGE_KEY = computed(() => `kb.board.collapsed.${projectId.value}`);
const collapsedColumns = ref<Record<string, boolean>>({});

function loadCollapsedColumns(): void {
  try {
    const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY.value);
    collapsedColumns.value = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    collapsedColumns.value = {};
  }
}
function toggleColumnCollapse(columnId: string): void {
  collapsedColumns.value = {
    ...collapsedColumns.value,
    [columnId]: !collapsedColumns.value[columnId],
  };
  try {
    window.localStorage.setItem(COLLAPSE_STORAGE_KEY.value, JSON.stringify(collapsedColumns.value));
  } catch {
    /* ignore storage error */
  }
}

const selectFields = computed(() => fields.value.filter((f) => f.type === "select"));
const statusOptions = computed(() => board.columns.value.map((c) => ({ id: c.id, name: c.name })));

const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "缺陷", value: "bug" },
  { label: "任务", value: "task" },
  { label: "功能", value: "feature" },
  { label: "用户故事", value: "story" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];
const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无优先级", value: 0 },
];
const groupByOptions = computed(() => [
  { label: "按状态分列", value: "status" },
  { label: "按优先级分列", value: "priority" },
  { label: "按迭代分列", value: "sprint" },
  ...selectFields.value.map((f) => ({ label: `按字段：${f.name}`, value: `field:${f.key}` })),
]);
const swimlaneOptions = [
  { label: "无泳道", value: "none" },
  { label: "按优先级泳道", value: "priority" },
  { label: "按类型泳道", value: "kind" },
  { label: "按标签泳道", value: "label" },
  { label: "按版本泳道", value: "release" },
];
const sortOptions: Array<{ label: string; value: BoardSortBy }> = [
  { label: "手动拖拽序", value: "manual" },
  { label: "按优先级", value: "priority" },
  { label: "按截止日期", value: "dueDate" },
  { label: "按最近更新", value: "updatedAt" },
];

const projectionMeta = computed(() => ({
  sprints: sprints.value,
  releases: releases.value,
  labels: labels.value,
  selectFields: selectFields.value,
}));

const activeFilter = computed(() => hasActiveBoardFilters(filters.value));
const visibleColumns = computed(() =>
  buildProjectedColumns(
    board.columns.value,
    groupBy.value,
    filters.value,
    sortBy.value,
    projectionMeta.value,
  ),
);
const swimlanes = computed(() =>
  buildSwimlanes(visibleColumns.value, swimlaneBy.value, projectionMeta.value),
);
const visibleCount = computed(() => visibleColumns.value.reduce((sum, col) => sum + col.count, 0));
const hasCollapsedColumns = computed(() =>
  groupBy.value === "status" && visibleColumns.value.some((col) => Boolean(collapsedColumns.value[col.id])),
);
const subtitleText = computed(() =>
  activeFilter.value
    ? `显示 ${visibleCount.value} / ${board.itemCount.value} 个未归档条目`
    : `${board.itemCount.value} 个未归档条目`,
);

function clearFilters(): void {
  filters.value = createDefaultBoardFilters();
}

watch(
  () => online.connected.value,
  (connected) => topbar.setRealtime({ active: true, connected }),
  { immediate: true },
);

onMounted(async () => {
  loadCollapsedColumns();
  await Promise.all([
    board.load(),
    kbApi.projects.get(projectId.value).then((result) => { project.value = result.project; }).catch(() => undefined),
    kbApi.sprints.list(projectId.value).then((result) => { sprints.value = result.sprints; }).catch(() => undefined),
    kbApi.releases.list(projectId.value).then((result) => { releases.value = result.releases; }).catch(() => undefined),
    kbApi.collaboration.listLabels(projectId.value).then((result) => { labels.value = result.labels; }).catch(() => undefined),
    kbApi.fields.list(projectId.value).then((result) => { fields.value = result.fields; }).catch(() => undefined),
  ]);
});

watch(
  () => route.query.item,
  async (key) => {
    if (typeof key === "string") {
      try {
        selected.value = (await kbApi.items.get(projectId.value, key)).item;
        drawer.value = true;
      } catch {
        drawer.value = false;
      }
    } else {
      drawer.value = false;
    }
  },
  { immediate: true },
);

function onDrawerShowChange(value: boolean): void {
  drawer.value = value;
  if (!value && route.query.item) {
    const { item: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
}

function openCreate(columnId: string): void {
  createError.value = "";
  const isStatusCol = board.columns.value.some((c) => c.id === columnId);
  createStatus.value = isStatusCol ? columnId : (board.columns.value[0]?.id ?? "");
  createDialog.value = true;
}

async function createItem(input: {
  title: string;
  kind: Item["kind"];
  priority: Item["priority"];
  statusId: string;
  body: string;
  fields: Record<string, unknown>;
}): Promise<void> {
  if (createSubmitting.value) return;
  createSubmitting.value = true;
  createError.value = "";
  try {
    await board.createItem(input);
    createDialog.value = false;
    message.success("条目已创建");
  } catch (cause: unknown) {
    createError.value = cause instanceof Error ? cause.message : "创建条目失败，请重试";
    message.error(createError.value);
  } finally {
    createSubmitting.value = false;
  }
}

async function handleInlineCreate(columnId: string, title: string): Promise<void> {
  const defaultStatusId = board.columns.value[0]?.id ?? "backlog";
  let statusId = defaultStatusId;
  let priority: Priority = 0;
  let sprintId: string | null | undefined;
  let extraFields: Record<string, unknown> | undefined;

  if (groupBy.value === "status") {
    statusId = columnId;
  } else if (groupBy.value === "priority" && columnId.startsWith("priority:")) {
    priority = Number(columnId.slice(9)) as Priority;
  } else if (groupBy.value === "sprint" && columnId.startsWith("sprint:")) {
    const raw = columnId.slice(7);
    sprintId = raw === "none" ? null : raw;
  } else if (groupBy.value.startsWith("field:") && columnId.startsWith("field:")) {
    const fieldKey = groupBy.value.slice(6);
    const raw = columnId.slice(`field:${fieldKey}:`.length);
    if (raw !== "__none__") extraFields = { [fieldKey]: raw };
  }

  try {
    const created = await kbApi.items.create(projectId.value, {
      title,
      kind: "task",
      priority,
      statusId,
      ...(sprintId !== undefined ? { sprintId } : {}),
    });
    if (extraFields) {
      await kbApi.items.patch(projectId.value, created.item.key, {
        version: created.item.version,
        fields: extraFields,
      });
    }
    await board.load();
    message.success(`已快速创建 ${created.item.key}`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "快速建卡失败");
  }
}

async function move(itemKey: string, targetId: string, beforeKey?: string): Promise<void> {
  const item = board.columns.value.flatMap((column) => column.items).find((entry) => entry.key === itemKey);
  if (!item) return;

  if (groupBy.value === "status") {
    const previousStatus = item.statusId;
    try {
      await board.move(item, targetId, beforeKey);
      if (previousStatus !== targetId) {
        const targetName = board.columns.value.find((c) => c.id === targetId)?.name ?? targetId;
        undoBar.show({
          label: `已将 ${item.key} 移至「${targetName}」`,
          undo: async () => {
            await kbApi.items.move(projectId.value, item.key, { statusId: previousStatus });
            await board.load();
          },
        });
      }
      message.success("条目已移动");
    } catch {
      message.error("移动失败，已恢复原位置");
      await board.load();
    }
    return;
  }

  try {
    if (groupBy.value === "priority" && targetId.startsWith("priority:")) {
      const nextPriority = Number(targetId.slice(9)) as Priority;
      if (nextPriority === item.priority) return;
      const prevPriority = item.priority;
      await kbApi.items.patch(projectId.value, item.key, { version: item.version, priority: nextPriority });
      await board.load();
      undoBar.show({
        label: `已修改 ${item.key} 的优先级`,
        undo: async () => {
          const latest = await kbApi.items.get(projectId.value, item.key);
          await kbApi.items.patch(projectId.value, item.key, { version: latest.item.version, priority: prevPriority });
          await board.load();
        },
      });
      return;
    }

    if (groupBy.value === "sprint" && targetId.startsWith("sprint:")) {
      const raw = targetId.slice(7);
      const nextSprint = raw === "none" ? null : raw;
      if (nextSprint === item.sprintId) return;
      const prevSprint = item.sprintId;
      await kbApi.items.patch(projectId.value, item.key, { version: item.version, sprintId: nextSprint });
      await board.load();
      undoBar.show({
        label: `已调整 ${item.key} 所属迭代`,
        undo: async () => {
          const latest = await kbApi.items.get(projectId.value, item.key);
          await kbApi.items.patch(projectId.value, item.key, { version: latest.item.version, sprintId: prevSprint });
          await board.load();
        },
      });
      return;
    }

    if (groupBy.value.startsWith("field:") && targetId.startsWith("field:")) {
      const fieldKey = groupBy.value.slice(6);
      const raw = targetId.slice(`field:${fieldKey}:`.length);
      const nextVal = raw === "__none__" ? null : raw;
      const prevVal = item.customFieldValues?.[fieldKey] ?? null;
      if (nextVal === prevVal) return;
      await kbApi.items.patch(projectId.value, item.key, {
        version: item.version,
        fields: { [fieldKey]: nextVal },
      });
      await board.load();
      undoBar.show({
        label: `已更新 ${item.key} 的字段值`,
        undo: async () => {
          const latest = await kbApi.items.get(projectId.value, item.key);
          await kbApi.items.patch(projectId.value, item.key, {
            version: latest.item.version,
            fields: { [fieldKey]: prevVal },
          });
          await board.load();
        },
      });
    }
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新失败，已刷新看板");
    await board.load();
  }
}

async function handleCardQuickAction(item: Item, action: CardQuickAction): Promise<void> {
  if (action.type === "copy") {
    try {
      await navigator.clipboard.writeText(item.key);
      message.success(`已复制编号 ${item.key}`);
    } catch {
      message.info(`条目编号：${item.key}`);
    }
    return;
  }

  if (action.type === "move") {
    const prev = item.statusId;
    try {
      await kbApi.items.move(projectId.value, item.key, { statusId: action.statusId });
      await board.load();
      const targetName = board.columns.value.find((c) => c.id === action.statusId)?.name ?? action.statusId;
      undoBar.show({
        label: `已将 ${item.key} 移至「${targetName}」`,
        undo: async () => {
          await kbApi.items.move(projectId.value, item.key, { statusId: prev });
          await board.load();
        },
      });
    } catch (cause: unknown) {
      message.error(cause instanceof Error ? cause.message : "移动失败");
    }
    return;
  }

  if (action.type === "priority") {
    const prev = item.priority;
    if (prev === action.priority) return;
    try {
      await kbApi.items.patch(projectId.value, item.key, {
        version: item.version,
        priority: action.priority,
      });
      await board.load();
      undoBar.show({
        label: `已更新 ${item.key} 优先级`,
        undo: async () => {
          const latest = await kbApi.items.get(projectId.value, item.key);
          await kbApi.items.patch(projectId.value, item.key, { version: latest.item.version, priority: prev });
          await board.load();
        },
      });
    } catch (cause: unknown) {
      message.error(cause instanceof Error ? cause.message : "更新优先级失败");
    }
    return;
  }

  if (action.type === "archive") {
    try {
      await kbApi.items.archive(projectId.value, item.key);
      await board.load();
      undoBar.show({
        label: `已归档 ${item.key} 到回收站`,
        undo: async () => {
          await kbApi.trash.restore(projectId.value, item.key);
          await board.load();
        },
      });
    } catch (cause: unknown) {
      message.error(cause instanceof Error ? cause.message : "归档失败");
    }
  }
}

async function triggerUndo(): Promise<void> {
  try {
    const ok = await undoBar.trigger();
    if (ok) message.success("已撤销上一步操作");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "撤销失败");
  }
}

async function saveAsView(): Promise<void> {
  const name = saveViewName.value.trim();
  if (!name || savingView.value) return;
  savingView.value = true;
  try {
    await kbApi.views.create(projectId.value, {
      name,
      query: {
        ...(filters.value.q.trim() ? { q: filters.value.q.trim() } : {}),
        ...(filters.value.kind ? { kind: filters.value.kind } : {}),
        ...(filters.value.priority !== null ? { priority: filters.value.priority } : {}),
        ...(filters.value.labelId ? { labelId: filters.value.labelId } : {}),
        ...(filters.value.sprintId ? { sprintId: filters.value.sprintId } : {}),
        ...(filters.value.releaseId ? { releaseId: filters.value.releaseId } : {}),
      },
    });
    saveViewOpen.value = false;
    saveViewName.value = "";
    message.success("筛选条件已存为保存视图");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存视图失败");
  } finally {
    savingView.value = false;
  }
}

async function openItemByKey(key: string): Promise<void> {
  const existing = board.columns.value.flatMap((c) => c.items).find((item) => item.key === key);
  if (existing) {
    selected.value = existing;
    drawer.value = true;
    void router.replace({ query: { ...route.query, item: existing.key } });
    return;
  }
  try {
    const res = await kbApi.items.get(projectId.value, key);
    selected.value = res.item;
    drawer.value = true;
    void router.replace({ query: { ...route.query, item: res.item.key } });
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : `无法打开条目 ${key}`);
  }
}

const multiSelectMode = ref(false);
const selectedBoardKeys = ref<string[]>([]);
const agentReviewOpen = ref(false);
const isMobile = ref(false);
const mobileFiltersOpen = ref(false);
const mobileActiveColId = ref("");
const mcpEnabled = computed(() => webModules.isEnabled("mod.mcp"));
const agentModifiedCount = computed(() =>
  board.columns.value
    .flatMap((column) => column.items)
    .filter((item) => item.modifiedByAgent).length,
);

const activeMobileColumn = computed(() => {
  if (!visibleColumns.value.length) return null;
  return (
    visibleColumns.value.find((col) => col.id === mobileActiveColId.value) ??
    visibleColumns.value[0] ??
    null
  );
});

watch(
  visibleColumns,
  (cols) => {
    if (!cols.length) {
      mobileActiveColId.value = "";
      return;
    }
    if (!cols.some((col) => col.id === mobileActiveColId.value)) {
      mobileActiveColId.value = cols[0]!.id;
    }
  },
  { immediate: true },
);

let mobileBoardMedia: MediaQueryList | null = null;
function onMobileBoardChange(event: MediaQueryListEvent): void {
  isMobile.value = event.matches;
}
onMounted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    mobileBoardMedia = window.matchMedia("(max-width: 767px)");
    isMobile.value = mobileBoardMedia.matches;
    mobileBoardMedia.addEventListener("change", onMobileBoardChange);
  }
});

function toggleBoardSelectMode(): void {
  multiSelectMode.value = !multiSelectMode.value;
  if (!multiSelectMode.value) selectedBoardKeys.value = [];
}

function toggleSelectBoardItem(item: Item): void {
  if (!multiSelectMode.value) multiSelectMode.value = true;
  if (selectedBoardKeys.value.includes(item.key)) {
    selectedBoardKeys.value = selectedBoardKeys.value.filter((k) => k !== item.key);
  } else {
    selectedBoardKeys.value = [...selectedBoardKeys.value, item.key];
  }
}

function clearBoardSelection(): void {
  selectedBoardKeys.value = [];
  multiSelectMode.value = false;
}

const bulkStatusOptions = computed(() =>
  board.columns.value.map((c) => ({ label: c.name, value: c.id })),
);
const bulkSprintOptions = computed(() =>
  sprints.value.map((s) => ({ label: s.name, value: s.id })),
);
const bulkReleaseOptions = computed(() =>
  releases.value.map((r) => ({ label: r.name, value: r.id })),
);

function createShortcut(): void { openCreate(board.columns.value[0]?.id ?? ""); }
function refreshShortcut(): void { void board.load(); }
function escapeShortcut(): void {
  if (drawer.value) onDrawerShowChange(false);
  if (agentReviewOpen.value) agentReviewOpen.value = false;
  if (createDialog.value && !createSubmitting.value) createDialog.value = false;
  if (columnManagerOpen.value) columnManagerOpen.value = false;
  if (saveViewOpen.value) saveViewOpen.value = false;
}

window.addEventListener("kb:shortcut:create", createShortcut);
window.addEventListener("kb:shortcut:refresh", refreshShortcut);
window.addEventListener("kb:shortcut:escape", escapeShortcut);
onBeforeUnmount(() => {
  topbar.clearRealtime();
  mobileBoardMedia?.removeEventListener("change", onMobileBoardChange);
  window.removeEventListener("kb:shortcut:create", createShortcut);
  window.removeEventListener("kb:shortcut:refresh", refreshShortcut);
  window.removeEventListener("kb:shortcut:escape", escapeShortcut);
});
</script>

<template>
  <n-layout-content class="board-page">
    <n-page-header class="board-page-header" :title="project?.name ?? '条目'" :subtitle="subtitleText">
      <template #extra>
        <n-flex :size="8" align="center" wrap>
          <n-button-group>
            <n-button data-testid="view-toggle-board" type="primary">看板</n-button>
            <n-button data-testid="view-toggle-list" @click="router.push(`/projects/${projectId}/list`)">列表</n-button>
          </n-button-group>
          <n-button secondary data-testid="manage-columns-button" aria-label="管理看板状态列" @click="columnManagerOpen = true">
            <template #icon><KbIcon name="iconoven:sliders" :size="16" /></template>
            管理列
          </n-button>
          <n-button
            :type="multiSelectMode ? 'primary' : 'default'"
            :secondary="!multiSelectMode"
            data-testid="board-multiselect-toggle"
            aria-label="批量多选"
            @click="toggleBoardSelectMode"
          >
            <template #icon><KbIcon name="iconoven:check-square" :size="16" /></template>
            {{ multiSelectMode ? `退出多选（${selectedBoardKeys.length}）` : "多选" }}
          </n-button>
          <n-button
            v-if="mcpEnabled"
            secondary
            data-testid="board-agent-review-button"
            aria-label="审阅 Agent 变更"
            @click="agentReviewOpen = true"
          >
            <template #icon><KbIcon name="iconoven:robot" :size="16" /></template>
            {{ agentModifiedCount > 0 ? `Agent 审阅（${agentModifiedCount}）` : "Agent 审阅" }}
          </n-button>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新看板" :loading="board.loading.value" @click="board.load()">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载看板条目
          </n-tooltip>
          <n-button
            v-if="isMobile"
            :type="mobileFiltersOpen || activeFilter ? 'primary' : 'default'"
            :secondary="!(mobileFiltersOpen || activeFilter)"
            data-testid="mobile-filters-toggle"
            aria-label="展开或收起筛选栏"
            @click="mobileFiltersOpen = !mobileFiltersOpen"
          >
            <template #icon><KbIcon name="iconoven:sliders" :size="16" /></template>
            筛选
          </n-button>
          <n-button data-testid="new-item-button" aria-label="新建条目" type="primary" @click="openCreate(board.columns.value[0]?.id ?? '')">
            <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建条目
          </n-button>
        </n-flex>
      </template>
    </n-page-header>

    <div v-show="!isMobile || mobileFiltersOpen" class="board-controls" data-testid="board-toolbar">
      <n-flex align="center" :size="8" wrap>
        <n-input
          v-model:value="filters.q"
          clearable
          size="small"
          placeholder="搜索编号或标题"
          style="width: 170px"
          data-testid="board-search-input"
        />
        <n-select
          v-model:value="groupBy"
          :consistent-menu-width="false"
          size="small"
          :options="groupByOptions"
          style="width: 132px"
          data-testid="board-groupby-select"
        />
        <n-select
          v-model:value="swimlaneBy"
          :consistent-menu-width="false"
          size="small"
          :options="swimlaneOptions"
          style="width: 132px"
          data-testid="board-swimlane-select"
        />
        <n-select
          v-model:value="sortBy"
          :consistent-menu-width="false"
          size="small"
          :options="sortOptions"
          style="width: 120px"
          data-testid="board-sort-select"
        />
        <n-select
          v-model:value="filters.kind"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="类型"
          :options="kindOptions"
          style="width: 102px"
          data-testid="board-kind-filter"
        />
        <n-select
          v-model:value="filters.priority"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="优先级"
          :options="priorityOptions"
          style="width: 102px"
          data-testid="board-priority-filter"
        />
        <n-select
          v-if="labels.length"
          v-model:value="filters.labelId"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="标签"
          :options="labels.map((l) => ({ label: l.name, value: l.id }))"
          style="width: 124px"
          data-testid="board-label-filter"
        />
        <n-select
          v-if="sprints.length"
          v-model:value="filters.sprintId"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="全部迭代"
          :options="sprints.map((s) => ({ label: s.name, value: s.id }))"
          style="width: 150px"
          data-testid="board-sprint-filter"
        />
        <n-select
          v-if="releases.length"
          v-model:value="filters.releaseId"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="版本"
          :options="releases.map((r) => ({ label: r.name, value: r.id }))"
          style="width: 124px"
          data-testid="board-release-filter"
        />
        <n-checkbox v-model:checked="filters.overdueOnly" size="small" data-testid="board-overdue-filter">
          仅超期
        </n-checkbox>
        <n-button
          v-if="activeFilter"
          size="small"
          secondary
          data-testid="board-save-view"
          @click="saveViewOpen = true"
        >
          存为视图
        </n-button>
        <n-button v-if="activeFilter" size="small" quaternary data-testid="board-clear-filters" @click="clearFilters">
          清除筛选
        </n-button>
      </n-flex>
    </div>

    <n-alert v-if="board.error.value" type="error" :title="board.error.value" class="board-alert">
      <n-button size="small" @click="board.load()">重试</n-button>
    </n-alert>

    <n-scrollbar v-if="board.loading.value && !board.columns.value.length" class="board-scrollbar" :x-scrollable="true" :y-scrollable="false" content-style="height: 100%" data-testid="board-scroll">
      <div class="board-grid">
        <n-card v-for="index in 4" :key="index" size="small"><n-skeleton text :repeat="5" /></n-card>
      </div>
    </n-scrollbar>

    <EmptyState
      v-else-if="!board.columns.value.length && !board.error.value"
      description="无法读取看板状态"
      action-label="重试"
      @action="board.load()"
    />

    <EmptyState
      v-else-if="activeFilter && visibleCount === 0"
      description="没有符合条件的条目"
      action-label="清除筛选"
      @action="clearFilters"
    />

    <div
      v-else-if="isMobile && visibleColumns.length && activeMobileColumn"
      class="board-mobile-shell"
      data-testid="board-mobile-view"
    >
      <div class="board-mobile-tabs" data-testid="mobile-column-tabs">
        <n-button
          v-for="column in visibleColumns"
          :key="column.id"
          size="small"
          :type="activeMobileColumn.id === column.id ? 'primary' : 'default'"
          :secondary="activeMobileColumn.id !== column.id"
          :data-testid="`mobile-col-tab-${column.id}`"
          @click="mobileActiveColId = column.id"
        >
          {{ column.name }}（{{ column.items.length }}）
        </n-button>
      </div>
      <div class="board-mobile-column-wrap">
        <BoardColumn
          :key="activeMobileColumn.id"
          :column="activeMobileColumn"
          :filtered="activeFilter"
          :collapsible="false"
          :collapsed="false"
          :inline-create-enabled="true"
          :status-options="statusOptions"
          :select-mode="multiSelectMode"
          :selected-keys="selectedBoardKeys"
          @create="openCreate"
          @inline-create="handleInlineCreate"
          @open="selected = $event; drawer = true"
          @drop="move"
          @quick-action="handleCardQuickAction"
          @toggle-select="toggleSelectBoardItem"
        />
      </div>
    </div>

    <n-scrollbar
      v-else-if="swimlaneBy !== 'none'"
      class="board-scrollbar"
      :x-scrollable="true"
      data-testid="board-scroll"
    >
      <div class="board-swimlane-wrap" data-testid="board-swimlanes">
        <div v-for="lane in swimlanes" :key="lane.id" :data-testid="`swimlane-${lane.id}`">
          <div
            class="board-swimlane-header"
            @click="collapsedLanes = { ...collapsedLanes, [lane.id]: !collapsedLanes[lane.id] }"
          >
            <KbIcon name="iconoven:chevron-down" :size="16" />
            <n-text strong>{{ lane.label }}</n-text>
            <n-tag size="small" round :bordered="false">{{ lane.count }}</n-tag>
          </div>
          <div v-show="!collapsedLanes[lane.id]" class="board-swimlane-grid">
            <BoardColumn
              v-for="column in lane.columns"
              :key="`${lane.id}-${column.id}`"
              :column="column"
              :filtered="activeFilter"
              :status-options="statusOptions"
              :inline-create-enabled="false"
              :select-mode="multiSelectMode"
              :selected-keys="selectedBoardKeys"
              @create="openCreate"
              @open="selected = $event; drawer = true"
              @drop="move"
              @quick-action="handleCardQuickAction"
              @toggle-select="toggleSelectBoardItem"
            />
          </div>
        </div>
      </div>
    </n-scrollbar>

    <n-scrollbar
      v-else-if="visibleColumns.length"
      class="board-scrollbar"
      :x-scrollable="true"
      :y-scrollable="false"
      content-style="height: 100%"
      data-testid="board-scroll"
    >
      <div class="board-grid" :class="{ 'has-collapsed': hasCollapsedColumns }">
        <BoardColumn
          v-for="column in visibleColumns"
          :key="column.id"
          :column="column"
          :filtered="activeFilter"
          :collapsible="groupBy === 'status'"
          :collapsed="groupBy === 'status' && Boolean(collapsedColumns[column.id])"
          :inline-create-enabled="true"
          :status-options="statusOptions"
          :select-mode="multiSelectMode"
          :selected-keys="selectedBoardKeys"
          @toggle-collapse="toggleColumnCollapse"
          @create="openCreate"
          @inline-create="handleInlineCreate"
          @open="selected = $event; drawer = true"
          @drop="move"
          @quick-action="handleCardQuickAction"
          @toggle-select="toggleSelectBoardItem"
        />
      </div>
    </n-scrollbar>

    <div v-if="undoBar.entry.value" class="board-undo-bar" data-testid="board-undo-bar" aria-live="polite">
      <n-card size="small">
        <n-flex align="center" justify="space-between" :size="12" :wrap="false">
          <n-flex align="center" :size="8" :wrap="false">
            <KbIcon name="iconoven:undo" :size="16" />
            <n-text>{{ undoBar.entry.value.label }}</n-text>
          </n-flex>
          <n-flex align="center" :size="6" :wrap="false">
            <n-button
              size="small"
              type="primary"
              :loading="undoBar.undoing.value"
              data-testid="board-undo-trigger"
              @click="triggerUndo"
            >
              撤销
            </n-button>
            <n-button size="small" quaternary @click="undoBar.dismiss()">关闭</n-button>
          </n-flex>
        </n-flex>
      </n-card>
    </div>

    <BoardColumnManagerModal
      v-model:show="columnManagerOpen"
      :project-id="projectId"
      :columns="board.columns.value"
      @changed="board.load()"
    />

    <n-modal
      v-model:show="saveViewOpen"
      preset="card"
      title="将当前筛选存为视图"
      style="width: min(420px, 92vw)"
      data-testid="board-save-view-modal"
    >
      <n-space vertical :size="12">
        <n-input
          v-model:value="saveViewName"
          placeholder="输入视图名称（如：本周高优缺陷）"
          data-testid="board-save-view-name"
          @keydown.enter.prevent="saveAsView"
        />
        <n-flex justify="end" :size="8">
          <n-button quaternary @click="saveViewOpen = false">取消</n-button>
          <n-button
            type="primary"
            :disabled="!saveViewName.trim()"
            :loading="savingView"
            data-testid="board-save-view-submit"
            @click="saveAsView"
          >
            保存视图
          </n-button>
        </n-flex>
      </n-space>
    </n-modal>

    <CreateItemDialog
      v-model:show="createDialog"
      :project-id="projectId"
      :submitting="createSubmitting"
      :error="createError"
      :status-id="createStatus"
      :status-name="board.columns.value.find((column) => column.id === createStatus)?.name ?? ''"
      @submit="createItem"
    />
    <BulkActionPanel
      :project-id="projectId"
      :selected-keys="selectedBoardKeys"
      :statuses="bulkStatusOptions"
      :sprints="bulkSprintOptions"
      :releases="bulkReleaseOptions"
      :fields="fields"
      :floating="true"
      @clear="clearBoardSelection"
      @applied="board.load()"
    />

    <ItemDrawer :show="drawer" :project-id="projectId" :item="selected" @update:show="onDrawerShowChange" @changed="board.load()" @navigate="openItemByKey" />
    <AgentChangesDrawer
      v-if="mcpEnabled"
      :show="agentReviewOpen"
      :project-id="projectId"
      @update:show="agentReviewOpen = $event"
      @rolled-back="board.load()"
      @open-item="(_pid, key) => { agentReviewOpen = false; void openItemByKey(key); }"
    />
  </n-layout-content>
</template>
