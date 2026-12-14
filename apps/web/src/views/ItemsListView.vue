<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  NButton,
  NDropdown,
  NTag,
  useDialog,
  useMessage,
} from "naive-ui";
import type { DataTableColumns, DataTableSortState, DropdownOption } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { kbApi } from "../api";
import type {
  BoardColumn,
  CustomField,
  ExportFormat,
  Item,
  ItemSortField,
  Label,
  Priority,
  ProjectModule,
  SavedView,
  SavedViewQuery as Query,
} from "../api/types";
import { webModules } from "../modules";
import { downloadExportFile } from "../utils/fileDownload";
import { flattenModuleSelectOptions } from "../utils/moduleTree";
import { renderOptionWithTooltip } from "../utils/selectHelpers";
import { useSplitSize } from "../composables/useSplitSize";
import { createStaticPagination, useTablePagination } from "../composables/useTablePagination";
import CreateItemDialog from "../components/CreateItemDialog.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import EmptyState from "../components/EmptyState.vue";
import KbIcon from "../components/KbIcon.vue";
import MarkdownImportModal from "../components/MarkdownImportModal.vue";
import ModuleTreeSidebar from "../components/ModuleTreeSidebar.vue";
import TableInlineCell from "../components/TableInlineCell.vue";
import TableColumnConfigModal, {
  type TableColumnPreference,
} from "../components/TableColumnConfigModal.vue";
import BulkActionPanel from "../components/BulkActionPanel.vue";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const dialog = useDialog();
const pid = computed(() => String(route.params.pid));

type Named = { id: string; name: string };

const filters = ref<Query>({});
const items = ref<Item[]>([]);
const columns = ref<BoardColumn[]>([]);
const labels = ref<Label[]>([]);
const sprints = ref<Named[]>([]);
const releases = ref<Named[]>([]);
const views = ref<SavedView[]>([]);
const fields = ref<CustomField[]>([]);
const projectModules = ref<ProjectModule[]>([]);
const moduleTotalCount = ref(0);
const moduleUnassignedCount = ref(0);
const moduleSidebarCollapsed = ref(false);
const listSplitSize = useSplitSize("kb.split.list", 0.2, 0.14, 0.36);
const flatPagination = useTablePagination(15);
const groupedPagination = createStaticPagination(10, [10, 20, 50]);
const groupBy = ref<"none" | "module" | "status" | "priority">("none");
const collapsedGroups = ref<Record<string, boolean>>({});
const createModalOpen = ref(false);
const createSubmitting = ref(false);
const createError = ref("");
const selectedView = ref<string | null>(null);
const viewSelectKey = ref(0);
const loading = ref(false);
const loadError = ref("");
const drawer = ref(false);
const selected = ref<Item | null>(null);
const saveDialog = ref(false);
const viewName = ref("");
const colConfigOpen = ref(false);
const colPreferences = ref<TableColumnPreference[]>([]);
const selectedKeys = ref<Array<string | number>>([]);
const bulkPanelRef = ref<{ closePreview: () => void } | null>(null);
const savingCells = ref<Record<string, boolean>>({});
let timer: ReturnType<typeof setTimeout> | undefined;

const DEFAULT_CONFIGURABLE_COLUMNS: ReadonlyArray<{ key: string; label: string; visible: boolean }> = [
  { key: "kind", label: "类型", visible: true },
  { key: "moduleId", label: "模块", visible: true },
  { key: "statusId", label: "状态", visible: true },
  { key: "priority", label: "优先级", visible: true },
  { key: "severity", label: "严重度", visible: true },
  { key: "sprintId", label: "迭代", visible: true },
  { key: "releaseId", label: "版本", visible: true },
  { key: "startDate", label: "开始", visible: false },
  { key: "dueDate", label: "截止", visible: true },
  { key: "updatedAt", label: "更新时间", visible: true },
];

const statuses = computed(() => columns.value.map((c) => ({ label: c.name, value: c.id })));
const doneStatusIds = computed(
  () => new Set(columns.value.filter((c) => c.category === "completed" || c.category === "canceled").map((c) => c.id)),
);
const priorityOptions = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];
const sprintOptions = computed(() => sprints.value.map((s) => ({ label: s.name, value: s.id })));
const releaseOptions = computed(() => releases.value.map((r) => ({ label: r.name, value: r.id })));
const moduleSelectOptions = computed(() => flattenModuleSelectOptions(projectModules.value));
const moduleNameById = computed(() => new Map(projectModules.value.map((m) => [m.id, m.name])));
const defaultStatusColumn = computed(
  () => columns.value.find((c) => c.isDefault) ?? columns.value[0] ?? { id: "backlog", name: "待排期" },
);
const activeModuleTitle = computed(() => {
  if (!filters.value.moduleId) return "条目列表";
  if (filters.value.moduleId === "__unassigned__") return "条目列表 · 未归类";
  return `条目列表 · ${moduleNameById.value.get(filters.value.moduleId) ?? "功能模块"}`;
});
const groupByOptions = [
  { label: "不分组", value: "none" as const },
  { label: "按模块分组", value: "module" as const },
  { label: "按状态分组", value: "status" as const },
  { label: "按优先级分组", value: "priority" as const },
];

function colStorageKey(): string {
  return `kboard:table-cols:${pid.value}`;
}

function buildDefaultColumnPrefs(): TableColumnPreference[] {
  return [
    ...DEFAULT_CONFIGURABLE_COLUMNS.map((c) => ({ ...c })),
    ...fields.value.map((f) => ({ key: `field:${f.key}`, label: f.name, visible: true })),
  ];
}

function loadColumnPreferences(): void {
  const defaults = buildDefaultColumnPrefs();
  const byKey = new Map(defaults.map((c) => [c.key, c]));
  try {
    const raw = localStorage.getItem(colStorageKey());
    if (!raw) {
      colPreferences.value = defaults;
      return;
    }
    const saved = JSON.parse(raw) as Array<{ key?: string; visible?: boolean }>;
    const merged: TableColumnPreference[] = [];
    const seen = new Set<string>();
    for (const entry of saved) {
      if (!entry.key || !byKey.has(entry.key) || seen.has(entry.key)) continue;
      const base = byKey.get(entry.key)!;
      merged.push({ key: base.key, label: base.label, visible: entry.visible !== false });
      seen.add(entry.key);
    }
    for (const def of defaults) {
      if (!seen.has(def.key)) merged.push(def);
    }
    colPreferences.value = merged;
  } catch {
    colPreferences.value = defaults;
  }
}

function saveColumnPreferences(next: TableColumnPreference[]): void {
  colPreferences.value = next;
  try {
    localStorage.setItem(
      colStorageKey(),
      JSON.stringify(next.map((c) => ({ key: c.key, visible: c.visible }))),
    );
  } catch {
    // 忽略受限存储异常
  }
}

function resetColumnPreferences(): void {
  const defaults = buildDefaultColumnPrefs();
  saveColumnPreferences(defaults);
  message.success("已恢复默认列配置");
}

async function loadModules(): Promise<void> {
  try {
    const res = await kbApi.projectModules.list(pid.value);
    projectModules.value = res.modules;
    moduleTotalCount.value = res.totalCount;
    moduleUnassignedCount.value = res.unassignedCount;
  } catch {
    projectModules.value = [];
    moduleTotalCount.value = 0;
    moduleUnassignedCount.value = 0;
  }
}

async function loadMeta(): Promise<void> {
  const results = await Promise.allSettled([
    kbApi.board.get(pid.value),
    kbApi.collaboration.listLabels(pid.value),
    kbApi.sprints.list(pid.value),
    kbApi.releases.list(pid.value),
    kbApi.views.list(pid.value),
    kbApi.fields.list(pid.value),
    kbApi.projectModules.list(pid.value),
  ]);
  if (results[0].status === "fulfilled") columns.value = results[0].value.columns;
  if (results[1].status === "fulfilled") labels.value = results[1].value.labels;
  if (results[2].status === "fulfilled") sprints.value = results[2].value.sprints;
  if (results[3].status === "fulfilled") releases.value = results[3].value.releases;
  if (results[4].status === "fulfilled") views.value = results[4].value.views;
  if (results[5].status === "fulfilled") fields.value = results[5].value.fields;
  if (results[6].status === "fulfilled") {
    projectModules.value = results[6].value.modules;
    moduleTotalCount.value = results[6].value.totalCount;
    moduleUnassignedCount.value = results[6].value.unassignedCount;
  }
  loadColumnPreferences();
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    items.value = (await kbApi.items.search(pid.value, { ...filters.value, limit: 200 })).items;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取列表失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

function scheduleLoad(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void load(), filters.value.q ? 260 : 0);
}

watch(
  filters,
  () => {
    const current = views.value.find((view) => view.id === selectedView.value);
    if (current && normalizeQuery(current.query) !== normalizeQuery(filters.value)) selectedView.value = null;
    scheduleLoad();
  },
  { deep: true },
);

watch(
  () => pid.value,
  () => {
    void Promise.all([loadMeta(), load()]);
  },
);

watch(
  () => route.query.item,
  async (key) => {
    if (typeof key === "string") {
      try {
        selected.value = (await kbApi.items.get(pid.value, key)).item;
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

onMounted(() => {
  void Promise.all([loadMeta(), load()]);
});

function onDrawerShowChange(value: boolean): void {
  drawer.value = value;
  if (!value && route.query.item) {
    const { item: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
}

function searchShortcut(): void {
  document.querySelector<HTMLInputElement>("[data-testid=search-input] input")?.focus();
}
function createShortcut(): void {
  createError.value = "";
  createModalOpen.value = true;
}
function refreshShortcut(): void {
  void load();
}
function escapeShortcut(): void {
  if (drawer.value) onDrawerShowChange(false);
  saveDialog.value = false;
  bulkPanelRef.value?.closePreview();
  colConfigOpen.value = false;
}

window.addEventListener("kb:shortcut:create", createShortcut);
window.addEventListener("kb:shortcut:refresh", refreshShortcut);
window.addEventListener("kb:shortcut:search", searchShortcut);
window.addEventListener("kb:shortcut:escape", escapeShortcut);
onBeforeUnmount(() => {
  window.removeEventListener("kb:shortcut:create", createShortcut);
  window.removeEventListener("kb:shortcut:refresh", refreshShortcut);
  window.removeEventListener("kb:shortcut:search", searchShortcut);
  window.removeEventListener("kb:shortcut:escape", escapeShortcut);
  if (timer) clearTimeout(timer);
});

function openItem(item: Item): void {
  selected.value = item;
  drawer.value = true;
  void router.replace({ query: { ...route.query, item: item.key } });
}

async function openItemByKey(key: string): Promise<void> {
  const existing = items.value.find((entry) => entry.key === key);
  if (existing) {
    openItem(existing);
    return;
  }
  try {
    const res = await kbApi.items.get(pid.value, key);
    openItem(res.item);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : `无法打开条目 ${key}`);
  }
}

function clearFilters(): void {
  filters.value.q = "";
  filters.value.statusId = undefined;
  filters.value.kind = undefined;
  filters.value.priority = undefined;
  filters.value.labelId = undefined;
  filters.value.sprintId = undefined;
  filters.value.releaseId = undefined;
  filters.value.moduleId = undefined;
  filters.value.includeArchived = false;
  filters.value.sortBy = undefined;
  filters.value.sortDir = undefined;
  selectedView.value = null;
  void load();
}

function selectModule(moduleId: string | null): void {
  filters.value.moduleId = moduleId ?? undefined;
}

async function handleCreateSubmit(payload: {
  title: string;
  kind: Item["kind"];
  priority: Priority;
  statusId: string;
  body: string;
  moduleId?: string | null;
  fields: Record<string, unknown>;
}): Promise<void> {
  if (createSubmitting.value) return;
  createSubmitting.value = true;
  createError.value = "";
  try {
    const created = await kbApi.items.create(pid.value, {
      title: payload.title,
      kind: payload.kind,
      priority: payload.priority,
      statusId: payload.statusId,
      body: payload.body,
      ...(payload.moduleId !== undefined ? { moduleId: payload.moduleId } : {}),
    });
    if (Object.keys(payload.fields).length > 0) {
      await kbApi.items.patch(pid.value, created.item.key, {
        version: created.item.version,
        fields: payload.fields,
      });
    }
    createModalOpen.value = false;
    message.success(`已创建条目 ${created.item.key}`);
    await Promise.all([load(), loadModules()]);
  } catch (cause: unknown) {
    createError.value = cause instanceof Error ? cause.message : "创建条目失败";
  } finally {
    createSubmitting.value = false;
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([load(), loadModules()]);
}

function applyView(id: string | null): void {
  selectedView.value = id;
  if (!id) return;
  const view = views.value.find((entry) => entry.id === id);
  if (view) filters.value = { ...view.query };
}

async function saveView(): Promise<void> {
  const name = viewName.value.trim();
  if (!name) return;
  try {
    const { view } = await kbApi.views.create(pid.value, { name, query: filters.value });
    views.value.push(view);
    selectedView.value = view.id;
    saveDialog.value = false;
    viewName.value = "";
    message.success("视图已保存");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存视图失败");
  }
}

async function deleteView(id: string | null): Promise<void> {
  if (!id) return;
  try {
    await kbApi.views.delete(pid.value, id);
    views.value = views.value.filter((view) => view.id !== id);
    if (selectedView.value === id) selectedView.value = null;
    viewSelectKey.value += 1;
    message.success("视图已删除");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除视图失败");
  }
}

const kindLabel = (kind: string) =>
  ({ bug: "缺陷", task: "任务", feature: "功能", story: "用户故事", chore: "维护", spike: "调研", doc: "文档" } as Record<string, string>)[kind] ?? kind;
function normalizeQuery(query: Query): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null && value !== "")
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  );
}
const priorityLabel = (priority: number) => ({ 0: "无", 1: "紧急", 2: "高", 3: "中", 4: "低" } as Record<number, string>)[priority] ?? "无";

function dateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function cellBusyKey(rowKey: string, colKey: string): string {
  return `${rowKey}:${colKey}`;
}

async function inlineMoveStatus(row: Item, nextStatusId: string): Promise<void> {
  if (row.statusId === nextStatusId) return;
  const busyKey = cellBusyKey(row.key, "statusId");
  const prevStatus = row.statusId;
  row.statusId = nextStatusId;
  savingCells.value[busyKey] = true;
  try {
    const res = await kbApi.items.move(pid.value, row.key, { statusId: nextStatusId });
    row.version = res.item.version;
    row.updatedAt = res.item.updatedAt;
  } catch (cause: unknown) {
    row.statusId = prevStatus;
    message.error(cause instanceof Error ? cause.message : "更新状态失败，已回滚");
  } finally {
    savingCells.value[busyKey] = false;
  }
}

async function inlinePatchItem(
  row: Item,
  colKey: string,
  changes: Record<string, unknown>,
  applyOptimistic: () => () => void,
): Promise<void> {
  const busyKey = cellBusyKey(row.key, colKey);
  const rollback = applyOptimistic();
  savingCells.value[busyKey] = true;
  try {
    const res = await kbApi.items.patch(pid.value, row.key, {
      version: row.version,
      ...changes,
    });
    row.version = res.item.version;
    row.updatedAt = res.item.updatedAt;
  } catch (cause: unknown) {
    rollback();
    message.error(cause instanceof Error ? cause.message : "保存失败，已回滚");
  } finally {
    savingCells.value[busyKey] = false;
  }
}

async function inlinePatchCustomField(
  row: Item,
  field: CustomField,
  value: string | number | null,
): Promise<void> {
  const prevMap = { ...(row.customFieldValues ?? {}) };
  const nextStr = value === null || value === "" ? undefined : String(value);
  if ((prevMap[field.key] ?? undefined) === nextStr) return;
  await inlinePatchItem(
    row,
    `field:${field.key}`,
    { fields: { [field.key]: value === "" ? null : value } },
    () => {
      const nextMap = { ...prevMap };
      if (nextStr === undefined) delete nextMap[field.key];
      else nextMap[field.key] = nextStr;
      row.customFieldValues = nextMap;
      return () => {
        row.customFieldValues = prevMap;
      };
    },
  );
}

const SORTABLE_KEYS = new Set<ItemSortField>(["key", "statusId", "priority", "dueDate", "updatedAt"]);

function onSorterChange(sorter: DataTableSortState | DataTableSortState[] | null): void {
  const active = Array.isArray(sorter) ? sorter[0] : sorter;
  if (!active || !active.order || !SORTABLE_KEYS.has(active.columnKey as ItemSortField)) {
    filters.value.sortBy = undefined;
    filters.value.sortDir = undefined;
    return;
  }
  filters.value.sortBy = active.columnKey as ItemSortField;
  filters.value.sortDir = active.order === "ascend" ? "asc" : "desc";
}

function sortOrderFor(key: ItemSortField): "ascend" | "descend" | false {
  if (filters.value.sortBy !== key) return false;
  return filters.value.sortDir === "asc" ? "ascend" : "descend";
}

function rowActionOptions(row: Item): DropdownOption[] {
  return [
    { label: "编辑", key: "edit", props: { "data-testid": `item-edit-${row.key}` } as Record<string, unknown> },
    { label: "删除", key: "delete", props: { "data-testid": `item-delete-${row.key}` } as Record<string, unknown> },
  ];
}

function onRowAction(key: string, row: Item): void {
  if (key === "edit") {
    openItem(row);
    return;
  }
  if (key === "delete") {
    dialog.warning({
      title: "删除条目",
      content: `确定归档条目“${row.key}”吗？`,
      positiveText: "删除条目",
      negativeText: "取消",
      onPositiveClick: async () => {
        try {
          await kbApi.items.archive(pid.value, row.key);
          message.success(`条目“${row.key}”已删除`);
          await load();
        } catch (cause: unknown) {
          message.error(cause instanceof Error ? cause.message : "删除条目失败");
        }
      },
    });
  }
}

function onSelection(keys: Array<string | number>): void {
  selectedKeys.value = keys;
}

function buildConfigurableColumn(colKey: string): DataTableColumns<Item>[number] | null {
  if (colKey === "kind") {
    return {
      title: "类型",
      key: "kind",
      width: 82,
      render: (row: Item) =>
        h(NTag, { size: "small", bordered: false, type: row.kind === "bug" ? "error" : "default" }, { default: () => kindLabel(row.kind) }),
    };
  }
  if (colKey === "moduleId") {
    return {
      title: "模块",
      key: "moduleId",
      width: 142,
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "select",
          clearable: true,
          value: row.moduleId ?? null,
          options: moduleSelectOptions.value,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, "moduleId")]),
          testId: `inline-module-${row.key}`,
          onCommit: (val: string | number | null) => {
            const next = typeof val === "string" ? val : null;
            if (next === (row.moduleId ?? null)) return;
            const prev = row.moduleId ?? null;
            void inlinePatchItem(row, "moduleId", { moduleId: next }, () => {
              row.moduleId = next;
              return () => {
                row.moduleId = prev;
              };
            }).then(() => loadModules());
          },
        }),
    };
  }
  if (colKey === "statusId") {
    return {
      title: "状态",
      key: "statusId",
      width: 132,
      sorter: true,
      sortOrder: sortOrderFor("statusId"),
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "select",
          value: row.statusId,
          options: statuses.value,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, "statusId")]),
          testId: `inline-status-${row.key}`,
          onCommit: (val: string | number | null) => {
            if (typeof val === "string") void inlineMoveStatus(row, val);
          },
        }),
    };
  }
  if (colKey === "priority") {
    return {
      title: "优先级",
      key: "priority",
      width: 102,
      sorter: true,
      sortOrder: sortOrderFor("priority"),
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "select",
          value: row.priority,
          options: priorityOptions,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, "priority")]),
          testId: `inline-priority-${row.key}`,
          onCommit: (raw: string | number | null) => {
            if (typeof raw !== "number") return;
            const val = raw as Priority;
            if (val === row.priority) return;
            const prev = row.priority;
            void inlinePatchItem(row, "priority", { priority: val }, () => {
              row.priority = val;
              return () => {
                row.priority = prev;
              };
            });
          },
        }),
    };
  }
  if (colKey === "severity") {
    return {
      title: "严重度",
      key: "severity",
      width: 82,
      render: (row: Item) =>
        row.severity
          ? h(NTag, { size: "small", bordered: false, type: row.severity <= 2 ? "error" : "warning" }, { default: () => `S${row.severity}` })
          : "—",
    };
  }
  if (colKey === "sprintId") {
    return {
      title: "迭代",
      key: "sprintId",
      width: 138,
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "select",
          clearable: true,
          value: row.sprintId,
          options: sprintOptions.value,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, "sprintId")]),
          testId: `inline-sprint-${row.key}`,
          onCommit: (val: string | number | null) => {
            const next = typeof val === "string" ? val : null;
            if (next === row.sprintId) return;
            const prev = row.sprintId;
            void inlinePatchItem(row, "sprintId", { sprintId: next }, () => {
              row.sprintId = next;
              return () => {
                row.sprintId = prev;
              };
            });
          },
        }),
    };
  }
  if (colKey === "releaseId") {
    return {
      title: "版本",
      key: "releaseId",
      width: 138,
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "select",
          clearable: true,
          value: row.releaseId,
          options: releaseOptions.value,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, "releaseId")]),
          testId: `inline-release-${row.key}`,
          onCommit: (val: string | number | null) => {
            const next = typeof val === "string" ? val : null;
            if (next === row.releaseId) return;
            const prev = row.releaseId;
            void inlinePatchItem(row, "releaseId", { releaseId: next }, () => {
              row.releaseId = next;
              return () => {
                row.releaseId = prev;
              };
            });
          },
        }),
    };
  }
  if (colKey === "startDate") {
    return {
      title: "开始",
      key: "startDate",
      width: 136,
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "date",
          value: row.startDate ?? null,
          testId: `inline-start-${row.key}`,
          onCommit: (val: string | number | null) => {
            const next = typeof val === "string" ? val : null;
            if (next === (row.startDate ?? null)) return;
            const prev = row.startDate ?? null;
            void inlinePatchItem(row, "startDate", { startDate: next }, () => {
              row.startDate = next;
              return () => {
                row.startDate = prev;
              };
            });
          },
        }),
    };
  }
  if (colKey === "dueDate") {
    return {
      title: "截止",
      key: "dueDate",
      width: 136,
      sorter: true,
      sortOrder: sortOrderFor("dueDate"),
      render: (row: Item) =>
        h(TableInlineCell, {
          kind: "date",
          value: row.dueDate,
          testId: `inline-due-${row.key}`,
          onCommit: (val: string | number | null) => {
            const next = typeof val === "string" ? val : null;
            if (next === row.dueDate) return;
            const prev = row.dueDate;
            void inlinePatchItem(row, "dueDate", { dueDate: next }, () => {
              row.dueDate = next;
              return () => {
                row.dueDate = prev;
              };
            });
          },
        }),
    };
  }
  if (colKey === "updatedAt") {
    return {
      title: "更新时间",
      key: "updatedAt",
      width: 162,
      sorter: true,
      sortOrder: sortOrderFor("updatedAt"),
      render: (row: Item) => new Date(row.updatedAt).toLocaleString("zh-CN"),
    };
  }
  if (colKey.startsWith("field:")) {
    const fieldKey = colKey.slice(6);
    const field = fields.value.find((f) => f.key === fieldKey);
    if (!field) return null;
    return {
      title: field.name,
      key: colKey,
      width: 138,
      render: (row: Item) => {
        const raw = row.customFieldValues?.[field.key];
        const cellKind = field.type === "select" ? "select" : field.type === "number" ? "number" : field.type === "date" ? "date" : "text";
        const cellVal =
          cellKind === "number"
            ? raw !== undefined && raw !== "" ? Number(raw) : null
            : raw ?? null;
        return h(TableInlineCell, {
          kind: cellKind,
          clearable: true,
          value: cellVal,
          options: field.type === "select" ? field.options.map((opt) => ({ label: opt, value: opt })) : undefined,
          loading: Boolean(savingCells.value[cellBusyKey(row.key, colKey)]),
          testId: `inline-field-${field.key}-${row.key}`,
          onCommit: (val: string | number | null) => void inlinePatchCustomField(row, field, val),
        });
      },
    };
  }
  return null;
}

const columnsTable = computed<DataTableColumns<Item>>(() => {
  const base: DataTableColumns<Item> = [
    { type: "selection", width: 40 },
    {
      title: "#",
      key: "__index",
      width: 48,
      align: "right",
      render: (_row: Item, index: number) => h("span", { class: "num-cell kb-list-row-index" }, String(index + 1)),
    },
    {
      title: "KEY",
      key: "key",
      width: 98,
      sorter: true,
      sortOrder: sortOrderFor("key"),
      render: (row: Item) => h("span", { class: "item-key" }, row.key),
    },
    {
      title: "标题",
      key: "title",
      width: 240,
      ellipsis: { tooltip: true },
      render: (row: Item) =>
        h("div", { style: "display:flex;align-items:center;gap:6px;min-width:0" }, [
          h("span", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, row.title),
          ...(row.subtaskProgress && row.subtaskProgress.total > 0
            ? [
                h(
                  NTag,
                  { size: "tiny", round: true, bordered: false },
                  { default: () => `${row.subtaskProgress?.done ?? 0}/${row.subtaskProgress?.total ?? 0}` },
                ),
              ]
            : []),
        ]),
    },
  ];

  const prefs = colPreferences.value.length ? colPreferences.value : buildDefaultColumnPrefs();
  for (const pref of prefs) {
    if (!pref.visible) continue;
    const col = buildConfigurableColumn(pref.key);
    if (col) base.push(col);
  }

  base.push({
    title: "操作",
    key: "actions",
    width: 136,
    fixed: "right",
    render: (row: Item) =>
      h("div", { class: "row-actions" }, [
        h(
          NButton,
          {
            size: "small",
            quaternary: true,
            "data-testid": `item-open-${row.key}`,
            onClick: (event: MouseEvent) => {
              event.stopPropagation();
              openItem(row);
            },
          },
          { default: () => "打开" },
        ),
        h(
          NDropdown,
          { trigger: "click", options: rowActionOptions(row), onSelect: (key: string) => onRowAction(key, row) },
          {
            default: () =>
              h(
                NButton,
                {
                  quaternary: true,
                  size: "small",
                  "aria-label": "更多操作",
                  "data-testid": `item-more-${row.key}`,
                  onClick: (event: MouseEvent) => event.stopPropagation(),
                },
                { default: () => "更多" },
              ),
          },
        ),
      ]),
  });

  return base;
});

const exportEnabled = computed(() => webModules.isEnabled("mod.export"));
const importModalOpen = ref(false);
const exporting = ref(false);
const exportOptions: DropdownOption[] = [
  { label: "导出为 Markdown 报告", key: "markdown" },
  { label: "导出为 CSV 表格（Excel）", key: "csv" },
  { label: "导出为 JSON 数据", key: "json" },
];

async function handleExport(format: string): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const res = await kbApi.export.exportProject(pid.value, {
      format: format as ExportFormat,
      ...(filters.value.sprintId ? { sprintId: filters.value.sprintId } : {}),
      ...(filters.value.releaseId ? { releaseId: filters.value.releaseId } : {}),
      ...(filters.value.statusId ? { statusId: filters.value.statusId } : {}),
      ...(filters.value.includeArchived ? { includeArchived: true } : {}),
    });
    downloadExportFile(res);
    message.success(`已导出 ${res.count} 条条目（${res.filename}）`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "导出失败");
  } finally {
    exporting.value = false;
  }
}

const groupedColumnsTable = computed<DataTableColumns<Item>>(() => columnsTable.value);

const tableScrollX = computed(() =>
  columnsTable.value.reduce((sum, col) => sum + (typeof col.width === "number" ? col.width : 120), 20),
);

const STATUS_CAT_ORDER: Record<string, number> = {
  started: 0,
  unstarted: 1,
  backlog: 2,
  completed: 3,
  canceled: 4,
};

const groupedSections = computed<Array<{ id: string; title: string; items: Item[] }>>(() => {
  if (groupBy.value === "none") return [];
  const buckets = new Map<string, { id: string; title: string; items: Item[] }>();
  const push = (id: string, title: string, item: Item) => {
    const existing = buckets.get(id);
    if (existing) existing.items.push(item);
    else buckets.set(id, { id, title, items: [item] });
  };
  for (const item of items.value) {
    if (groupBy.value === "module") {
      const mid = item.moduleId ?? "__unassigned__";
      const label = item.moduleId ? (moduleNameById.value.get(item.moduleId) ?? "未知模块") : "未归类";
      push(mid, label, item);
    } else if (groupBy.value === "status") {
      const statusName = columns.value.find((c) => c.id === item.statusId)?.name ?? item.statusId;
      push(item.statusId, statusName, item);
    } else {
      push(`p-${item.priority}`, `优先级：${priorityLabel(item.priority)}`, item);
    }
  }
  const result = [...buckets.values()];
  if (groupBy.value === "status") {
    const catById = new Map(columns.value.map((c) => [c.id, STATUS_CAT_ORDER[c.category] ?? 99]));
    result.sort((a, b) => (catById.get(a.id) ?? 99) - (catById.get(b.id) ?? 99));
  }
  return result;
});

const orderedVisibleKeys = computed(() =>
  groupBy.value === "none"
    ? items.value.map((i) => i.key)
    : groupedSections.value.flatMap((g) => g.items.map((i) => i.key)),
);

function toggleGroupCollapse(id: string): void {
  collapsedGroups.value[id] = !collapsedGroups.value[id];
}

function buildRowProps(row: Item): Record<string, unknown> {
  return {
    "data-testid": `row-${row.key}`,
    class: doneStatusIds.value.has(row.statusId) ? "kb-list-row-done" : undefined,
    onClick: (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest(".n-data-table-td--selection, .inline-cell-wrap")) {
        openItem(row);
      }
    },
  };
}
</script>

<template>
  <div class="list-page kb-page-fluid is-wide is-fill">
    <div class="list-stack kb-fill-stack">
      <n-page-header :title="activeModuleTitle" :subtitle="`共 ${items.length} 条匹配条目`">
        <template #extra>
          <n-flex align="center" :size="10" wrap>
            <n-button
              v-if="moduleSidebarCollapsed"
              secondary
              size="small"
              data-testid="module-expand-button"
              @click="moduleSidebarCollapsed = false"
            >
              <template #icon><KbIcon name="iconoven:folder-open" :size="15" /></template>
              模块目录
            </n-button>
            <n-button
              secondary
              data-testid="view-goto-roadmaps"
              @click="router.push(`/projects/${pid}/roadmaps`)"
            >
              <template #icon><KbIcon name="iconoven:roadmap" :size="15" /></template>
              路线图
            </n-button>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="列配置" data-testid="table-col-config-button" @click="colConfigOpen = true">
                  <template #icon><KbIcon name="iconoven:columns" :size="16" /></template>列配置
                </n-button>
              </template>
              自定义显示列与顺序
            </n-tooltip>
            <n-dropdown
              v-if="exportEnabled"
              trigger="click"
              :options="exportOptions"
              @select="handleExport"
            >
              <n-button
                secondary
                :loading="exporting"
                data-testid="export-menu-button"
                aria-label="导出条目"
              >
                <template #icon><KbIcon name="iconoven:download" :size="16" /></template>
                导出
              </n-button>
            </n-dropdown>
            <n-button
              v-if="exportEnabled"
              secondary
              data-testid="import-markdown-button"
              aria-label="从 Markdown 导入"
              @click="importModalOpen = true"
            >
              <template #icon><KbIcon name="iconoven:upload" :size="16" /></template>
              导入 MD
            </n-button>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新列表" :loading="loading" @click="refreshAll">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载条目列表与模块目录
            </n-tooltip>
            <n-button type="primary" data-testid="list-new-item-button" aria-label="新建条目" @click="createShortcut">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建条目
            </n-button>
          </n-flex>
        </template>
      </n-page-header>

      <n-split
        direction="horizontal"
        :size="moduleSidebarCollapsed ? 0 : listSplitSize"
        :min="0.14"
        :max="0.36"
        :disabled="moduleSidebarCollapsed"
        class="kb-workbench-split"
        :class="{ 'is-left-collapsed': moduleSidebarCollapsed }"
        @update:size="(v: number) => { if (!moduleSidebarCollapsed) listSplitSize = v; }"
      >
        <template #1>
          <div class="kb-split-pane kb-split-pane-left">
            <ModuleTreeSidebar
              :project-id="pid"
              :modules="projectModules"
              :total-count="moduleTotalCount"
              :unassigned-count="moduleUnassignedCount"
              :selected-module-id="filters.moduleId ?? null"
              :collapsed="moduleSidebarCollapsed"
              @select="selectModule"
              @changed="refreshAll"
              @update:collapsed="moduleSidebarCollapsed = $event"
            />
          </div>
        </template>
        <template #2>
          <div class="kb-split-pane kb-split-pane-right">
            <div class="kb-list-main">
          <n-card size="small">
            <n-flex align="center" :size="8" wrap>
              <n-input data-testid="search-input" v-model:value="filters.q" clearable size="small" placeholder="搜索条目" style="width: 172px">
                <template #prefix><KbIcon name="iconoven:search" :size="14" /></template>
              </n-input>
              <n-select data-testid="filter-status" v-model:value="filters.statusId" :consistent-menu-width="false" clearable size="small" placeholder="状态" :options="statuses" style="width: 104px" />
              <n-select data-testid="filter-kind" v-model:value="filters.kind" :consistent-menu-width="false" clearable size="small" placeholder="类型" :options="[{label:'缺陷',value:'bug'},{label:'任务',value:'task'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]" style="width: 100px" />
              <n-select v-model:value="filters.priority" :consistent-menu-width="false" clearable size="small" placeholder="优先级" :options="priorityOptions" style="width: 94px" />
              <n-select v-model:value="filters.labelId" :consistent-menu-width="false" :render-option="renderOptionWithTooltip" clearable size="small" placeholder="标签" :options="labels.map((l) => ({ label: l.name, value: l.id }))" style="width: 104px" />
              <n-select v-model:value="filters.sprintId" :consistent-menu-width="false" :render-option="renderOptionWithTooltip" clearable size="small" placeholder="迭代" :options="sprintOptions" style="width: 104px" />
              <n-select v-model:value="filters.releaseId" :consistent-menu-width="false" :render-option="renderOptionWithTooltip" clearable size="small" placeholder="版本" :options="releaseOptions" style="width: 104px" />
              <n-select
                v-model:value="groupBy"
                :consistent-menu-width="false"
                size="small"
                style="width: 112px"
                data-testid="list-group-select"
                :options="groupByOptions"
              />
              <n-checkbox v-model:checked="filters.includeArchived">含归档</n-checkbox>
              <n-button data-testid="filter-clear" size="small" quaternary @click="clearFilters">清空</n-button>
            </n-flex>

            <n-divider style="margin: 10px 0" />

            <n-flex align="center" justify="space-between" :size="10" wrap>
              <n-flex align="center" :size="8" wrap>
                <n-text depth="3" style="font-size: 12px">已保存视图</n-text>
                <n-select
                  :key="viewSelectKey"
                  data-testid="view-select"
                  v-model:value="selectedView"
                  :consistent-menu-width="false"
                  clearable
                  size="small"
                  placeholder="选择已保存视图"
                  :options="views.map((v) => ({ label: v.name, value: v.id }))"
                  style="width: 196px"
                  @update:value="applyView"
                />
                <n-flex v-for="view in views" :key="view.id" align="center" :size="2" :wrap="false">
                  <n-button size="tiny" :type="selectedView === view.id ? 'primary' : 'tertiary'" @click="applyView(view.id)">
                    {{ view.name }}
                  </n-button>
                  <n-popconfirm positive-text="删除视图" negative-text="取消" @positive-click="deleteView(view.id)">
                    <template #trigger>
                      <n-button size="tiny" quaternary type="error" :data-testid="`view-delete-${view.id}`" :aria-label="`删除 ${view.name}`">
                        <template #icon><KbIcon name="iconoven:trash" :size="14" /></template>
                      </n-button>
                    </template>
                    确定删除已保存视图“{{ view.name }}”？
                  </n-popconfirm>
                </n-flex>
              </n-flex>
              <n-button secondary size="small" @click="saveDialog = true">保存当前筛选</n-button>
            </n-flex>
          </n-card>

          <n-alert v-if="loadError" type="error" :title="loadError">
            <n-button size="small" @click="load">重试读取列表</n-button>
          </n-alert>

          <BulkActionPanel
            ref="bulkPanelRef"
            :project-id="pid"
            :selected-keys="selectedKeys.map(String)"
            :statuses="statuses"
            :sprints="sprintOptions"
            :releases="releaseOptions"
            :modules="moduleSelectOptions"
            :fields="fields"
            @clear="selectedKeys = []"
            @applied="refreshAll"
          />

          <n-card v-if="groupBy === 'none'" class="items-table-card kb-flex-table-card">
            <n-data-table
              :columns="columnsTable"
              :data="items"
              :loading="loading"
              :pagination="flatPagination"
              :row-key="(row: Item) => row.key"
              :checked-row-keys="selectedKeys"
              :scroll-x="tableScrollX"
              flex-height
              style="flex: 1 1 auto; min-height: 0"
              :scrollbar-props="{ trigger: 'none' }"
              :row-props="buildRowProps"
              @update:checked-row-keys="onSelection"
              @update:sorter="onSorterChange"
            >
              <template #empty>
                <EmptyState description="没有符合条件的条目" action-label="清除筛选" size="small" @action="clearFilters" />
              </template>
            </n-data-table>
          </n-card>

          <n-scrollbar v-else class="kb-workbench-pane-scroll">
            <n-space vertical :size="12" data-testid="list-grouped-container">
              <n-card v-if="loading && !groupedSections.length">
                <n-skeleton text :repeat="6" />
              </n-card>
              <n-card v-else-if="!groupedSections.length">
                <EmptyState description="没有符合条件的条目" action-label="清除筛选" size="small" @action="clearFilters" />
              </n-card>
              <n-card
                v-for="group in groupedSections"
                :key="group.id"
                size="small"
                class="items-table-card"
                :data-testid="`list-group-${group.id}`"
              >
                <template #header>
                  <n-button
                    text
                    class="kb-list-group-header"
                    @click="toggleGroupCollapse(group.id)"
                  >
                    <template #icon>
                      <KbIcon :name="collapsedGroups[group.id] ? 'iconoven:chevron-right' : 'iconoven:chevron-down'" :size="16" />
                    </template>
                    <n-flex align="center" :size="8" :wrap="false">
                      <n-text strong>{{ group.title }}</n-text>
                      <n-tag size="tiny" round :bordered="false">{{ group.items.length }}</n-tag>
                    </n-flex>
                  </n-button>
                </template>
                <n-data-table
                  v-if="!collapsedGroups[group.id]"
                  :columns="groupedColumnsTable"
                  :data="group.items"
                  :loading="loading"
                  :pagination="groupedPagination"
                  :row-key="(row: Item) => row.key"
                  :checked-row-keys="selectedKeys"
                  :scroll-x="tableScrollX"
                  :scrollbar-props="{ trigger: 'none' }"
                  :row-props="buildRowProps"
                  size="small"
                  @update:checked-row-keys="onSelection"
                  @update:sorter="onSorterChange"
                />
              </n-card>
            </n-space>
          </n-scrollbar>
            </div>
          </div>
        </template>
      </n-split>

      <TableColumnConfigModal
        :show="colConfigOpen"
        :columns="colPreferences"
        @update:show="colConfigOpen = $event"
        @update:columns="saveColumnPreferences"
        @reset="resetColumnPreferences"
      />

      <CreateItemDialog
        :show="createModalOpen"
        :submitting="createSubmitting"
        :status-id="defaultStatusColumn.id"
        :status-name="defaultStatusColumn.name"
        :project-id="pid"
        :default-module-id="filters.moduleId ?? null"
        :error="createError"
        @update:show="createModalOpen = $event"
        @submit="handleCreateSubmit"
      />

      <n-modal :show="saveDialog" preset="card" title="保存当前筛选" class="create-dialog" @update:show="saveDialog = $event">
        <n-form @submit.prevent="saveView">
          <n-form-item label="视图名称" required>
            <n-input v-model:value="viewName" placeholder="视图名称" />
          </n-form-item>
          <n-space justify="end" :size="12" style="margin-top: 8px">
            <n-button @click="saveDialog = false">取消</n-button>
            <n-button data-testid="view-save-button" type="primary" :disabled="!viewName.trim()" @click="saveView">保存</n-button>
          </n-space>
        </n-form>
      </n-modal>

      <ItemDrawer
        :show="drawer"
        :project-id="pid"
        :item="selected"
        :item-keys="orderedVisibleKeys"
        @update:show="onDrawerShowChange"
        @changed="refreshAll"
        @navigate="openItemByKey"
      />
      <MarkdownImportModal
        v-if="exportEnabled"
        :show="importModalOpen"
        :project-id="pid"
        :statuses="statuses.map((s) => ({ id: s.value, name: s.label }))"
        :sprint-id="filters.sprintId ?? null"
        :release-id="filters.releaseId ?? null"
        @update:show="importModalOpen = $event"
        @imported="refreshAll"
      />
    </div>
  </div>
</template>
