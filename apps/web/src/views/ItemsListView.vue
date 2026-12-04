<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { NButton, NDropdown, NTag, useDialog, useMessage } from "naive-ui";
import type { DataTableColumns, DropdownOption } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { kbApi } from "../api";
import type { BoardColumn, CustomField, Item, ItemKind, Label, SavedView, SavedViewQuery as Query } from "../api/types";
import ItemDrawer from "../components/ItemDrawer.vue";
import EmptyState from "../components/EmptyState.vue";
import KbIcon from "../components/KbIcon.vue";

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
const selectedView = ref<string | null>(null);
const viewSelectKey = ref(0);
const loading = ref(false);
const loadError = ref("");
const drawer = ref(false);
const selected = ref<Item | null>(null);
const saveDialog = ref(false);
const viewName = ref("");
const selectedKeys = ref<Array<string | number>>([]);
const bulkAction = ref<"set_priority" | "set_severity" | "set_field" | "add_label">("set_priority");
const bulkNumberValue = ref<number | null>(3);
const bulkTextValue = ref<string | null>("");
const bulkField = ref("");
const bulkPreview = ref<{ planned: Array<{ key: string; before: unknown; after: unknown }>; failures: Array<{ key: string; code: string }> } | null>(null);
const bulkPreviewOpen = ref(false);
const bulkLoading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

const statuses = computed(() => columns.value.flatMap((c) => [{ label: c.name, value: c.id }]));
const canPreviewBulk = computed(() => {
  if (!selectedKeys.value.length) return false;
  if (bulkAction.value === "set_field" && !bulkField.value) return false;
  if (bulkAction.value === "add_label" && !(bulkTextValue.value ?? "").trim()) return false;
  return true;
});

async function loadMeta(): Promise<void> {
  const results = await Promise.allSettled([
    kbApi.board.get(pid.value),
    kbApi.collaboration.listLabels(pid.value),
    kbApi.sprints.list(pid.value),
    kbApi.releases.list(pid.value),
    kbApi.views.list(pid.value),
    kbApi.fields.list(pid.value),
  ]);
  if (results[0].status === "fulfilled") columns.value = results[0].value.columns;
  if (results[1].status === "fulfilled") labels.value = results[1].value.labels;
  if (results[2].status === "fulfilled") sprints.value = results[2].value.sprints;
  if (results[3].status === "fulfilled") releases.value = results[3].value.releases;
  if (results[4].status === "fulfilled") views.value = results[4].value.views;
  if (results[5].status === "fulfilled") fields.value = results[5].value.fields;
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

onMounted(() => { void Promise.all([loadMeta(), load()]); });

function onDrawerShowChange(value: boolean): void {
  drawer.value = value;
  if (!value && route.query.item) {
    const { item: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
}

function searchShortcut(): void { document.querySelector<HTMLInputElement>("[data-testid=search-input] input")?.focus(); }
function createShortcut(): void { void createOnBoard(); }
function refreshShortcut(): void { void load(); }
function escapeShortcut(): void {
  if (drawer.value) onDrawerShowChange(false);
  saveDialog.value = false;
  bulkPreviewOpen.value = false;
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

function clearFilters(): void {
  filters.value.q = "";
  filters.value.statusId = undefined;
  filters.value.kind = undefined;
  filters.value.priority = undefined;
  filters.value.labelId = undefined;
  filters.value.sprintId = undefined;
  filters.value.releaseId = undefined;
  filters.value.includeArchived = false;
  selectedView.value = null;
  void load();
}

async function createOnBoard(): Promise<void> {
  await router.push(`/projects/${pid.value}/board`);
  await nextTick();
  document.querySelector<HTMLElement>("[data-testid=new-item-button]")?.click();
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
const priorityType = (priority: number): "error" | "warning" | "info" | "default" =>
  priority === 1 ? "error" : priority === 2 ? "warning" : priority === 3 ? "info" : "default";
const statusType = (statusId: string): "success" | "info" | "default" => {
  const cat = columns.value.find((c) => c.id === statusId)?.category;
  if (cat === "completed") return "success";
  if (cat === "started") return "info";
  return "default";
};

function rowActionOptions(row: Item): DropdownOption[] {
  return [
    { label: "编辑", key: "edit", props: { "data-testid": `item-edit-${row.key}` } as Record<string, unknown> },
    { label: "删除", key: "delete", props: { "data-testid": `item-delete-${row.key}` } as Record<string, unknown> },
  ];
}

function onRowAction(key: string, row: Item): void {
  if (key === "edit") { openItem(row); return; }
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

const bulkActionDropdownOpen = ref(false);
const bulkValueDropdownOpen = ref(false);
const bulkFieldDropdownOpen = ref(false);
const bulkCustomValueDropdownOpen = ref(false);
function onSelection(keys: Array<string | number>): void { selectedKeys.value = keys; }

function bulkPayload(): Record<string, unknown> {
  if (bulkAction.value === "set_priority") return { priority: Number(bulkNumberValue.value) };
  if (bulkAction.value === "set_severity") return { severity: Number(bulkNumberValue.value) };
  if (bulkAction.value === "set_field") {
    return {
      field: bulkField.value,
      value: fields.value.find((field) => field.key === bulkField.value)?.type === "number" ? bulkNumberValue.value : bulkTextValue.value,
    };
  }
  return { label: String(bulkTextValue.value ?? "").trim() };
}

function previewRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function previewValue(field: string, value: unknown, exists: boolean): string {
  if (!exists || value === null || value === undefined || value === "") return "—";
  if (field === "priority" && typeof value === "number") return priorityLabel(value);
  if (field === "severity" && typeof value === "number") return `S${value}`;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join("、");
  return JSON.stringify(value) ?? String(value);
}

const bulkPreviewRows = computed(() =>
  (bulkPreview.value?.planned ?? []).flatMap((entry) => {
    const before = previewRecord(entry.before);
    const after = previewRecord(entry.after);
    return Object.keys(after).map((field) => ({
      key: entry.key,
      field:
        field === "priority"
          ? "优先级"
          : field === "severity"
            ? "严重度"
            : field === "label"
              ? "标签"
              : (fields.value.find((custom) => custom.key === field)?.name ?? field),
      before: previewValue(field, before[field], Object.prototype.hasOwnProperty.call(before, field)),
      after: previewValue(field, after[field], Object.prototype.hasOwnProperty.call(after, field)),
    }));
  }),
);
const bulkPreviewColumns: DataTableColumns<(typeof bulkPreviewRows.value)[number]> = [
  { title: "KEY", key: "key", width: 110 },
  { title: "变更字段", key: "field", width: 130 },
  { title: "原值", key: "before", width: 180 },
  { title: "新值", key: "after", width: 180 },
];

async function previewBulk(): Promise<void> {
  if (!canPreviewBulk.value) return;
  bulkActionDropdownOpen.value = false;
  bulkValueDropdownOpen.value = false;
  bulkFieldDropdownOpen.value = false;
  bulkCustomValueDropdownOpen.value = false;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  await nextTick();
  bulkLoading.value = true;
  try {
    bulkPreview.value = await kbApi.bulk.preview(pid.value, {
      keys: selectedKeys.value.map(String),
      action: bulkAction.value,
      payload: bulkPayload(),
    });
    bulkPreviewOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "预览批量操作失败");
  } finally {
    bulkLoading.value = false;
  }
}

async function applyBulk(): Promise<void> {
  if (!selectedKeys.value.length) return;
  bulkLoading.value = true;
  try {
    const result = await kbApi.bulk.execute(pid.value, {
      keys: selectedKeys.value.map(String),
      action: bulkAction.value,
      payload: bulkPayload(),
    });
    message.success(`已更新 ${result.changed.length} 个条目${result.failures.length ? `，${result.failures.length} 个失败` : ""}`);
    bulkPreviewOpen.value = false;
    bulkPreview.value = null;
    selectedKeys.value = [];
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "批量操作失败");
  } finally {
    bulkLoading.value = false;
  }
}

const columnsTable: DataTableColumns<Item> = [
  { type: "selection", width: 40 },
  { title: "KEY", key: "key", width: 96, render: (row: Item) => h("span", { class: "item-key" }, row.key) },
  {
    title: "标题",
    key: "title",
    width: 240,
    ellipsis: { tooltip: true },
  },
  {
    title: "类型",
    key: "kind",
    width: 86,
    render: (row: Item) =>
      h(NTag, { size: "small", bordered: false, type: row.kind === "bug" ? "error" : "default" }, { default: () => kindLabel(row.kind) }),
  },
  {
    title: "状态",
    key: "statusId",
    width: 112,
    ellipsis: { tooltip: true },
    render: (row: Item) =>
      h(NTag, { size: "small", bordered: false, type: statusType(row.statusId) }, { default: () => columns.value.find((c) => c.id === row.statusId)?.name ?? row.statusId }),
  },
  {
    title: "优先级",
    key: "priority",
    width: 86,
    render: (row: Item) =>
      h(NTag, { size: "small", bordered: false, type: priorityType(row.priority) }, { default: () => priorityLabel(row.priority) }),
  },
  {
    title: "严重度",
    key: "severity",
    width: 82,
    render: (row: Item) =>
      row.severity
        ? h(NTag, { size: "small", bordered: false, type: row.severity <= 2 ? "error" : "warning" }, { default: () => `S${row.severity}` })
        : "—",
  },
  { title: "迭代", key: "sprintId", width: 120, ellipsis: { tooltip: true }, render: (row: Item) => sprints.value.find((s) => s.id === row.sprintId)?.name ?? "—" },
  { title: "版本", key: "releaseId", width: 120, ellipsis: { tooltip: true }, render: (row: Item) => releases.value.find((r) => r.id === row.releaseId)?.name ?? "—" },
  { title: "截止", key: "dueDate", width: 108, render: (row: Item) => row.dueDate ?? "—" },
  { title: "更新时间", key: "updatedAt", width: 165, render: (row: Item) => new Date(row.updatedAt).toLocaleString("zh-CN") },
  {
    title: "操作",
    key: "actions",
    width: 140,
    fixed: "right",
    render: (row: Item) =>
      h("div", { class: "row-actions" }, [
        h(
          NButton,
          {
            size: "small",
            quaternary: true,
            "data-testid": `item-open-${row.key}`,
            onClick: (event: MouseEvent) => { event.stopPropagation(); openItem(row); },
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
  },
];
</script>

<template>
  <n-layout-content content-style="padding: 20px 24px 24px; max-width: 1360px; margin: 0 auto" class="list-page">
    <div class="list-stack">
      <n-page-header title="条目列表" :subtitle="`共 ${items.length} 条匹配条目`">
        <template #extra>
          <n-flex align="center" :size="10" wrap>
            <n-button-group>
              <n-button data-testid="view-toggle-board" @click="router.push(`/projects/${pid}/board`)">看板</n-button>
              <n-button data-testid="view-toggle-list" type="primary">列表</n-button>
            </n-button-group>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新列表" :loading="loading" @click="load">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载条目列表
            </n-tooltip>
            <n-button type="primary" aria-label="新建条目" @click="createOnBoard">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建条目
            </n-button>
          </n-flex>
        </template>
      </n-page-header>

      <n-card size="small">
        <n-flex align="center" :size="8" wrap>
          <n-input data-testid="search-input" v-model:value="filters.q" clearable size="small" placeholder="搜索条目" style="width: 178px">
            <template #prefix><KbIcon name="iconoven:search" :size="14" /></template>
          </n-input>
          <n-select data-testid="filter-status" v-model:value="filters.statusId" :consistent-menu-width="false" clearable size="small" placeholder="状态" :options="statuses" style="width: 108px" />
          <n-select data-testid="filter-kind" v-model:value="filters.kind" :consistent-menu-width="false" clearable size="small" placeholder="类型" :options="[{label:'缺陷',value:'bug'},{label:'任务',value:'task'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]" style="width: 104px" />
          <n-select v-model:value="filters.priority" :consistent-menu-width="false" clearable size="small" placeholder="优先级" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]" style="width: 96px" />
          <n-select v-model:value="filters.labelId" :consistent-menu-width="false" clearable size="small" placeholder="标签" :options="labels.map((l) => ({ label: l.name, value: l.id }))" style="width: 106px" />
          <n-select v-model:value="filters.sprintId" :consistent-menu-width="false" clearable size="small" placeholder="迭代" :options="sprints.map((s) => ({ label: s.name, value: s.id }))" style="width: 106px" />
          <n-select v-model:value="filters.releaseId" :consistent-menu-width="false" clearable size="small" placeholder="版本" :options="releases.map((r) => ({ label: r.name, value: r.id }))" style="width: 106px" />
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
              style="width: 200px"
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

      <div v-if="selectedKeys.length" class="bulk-sticky-bar">
        <n-card data-testid="bulk-bar" size="small">
          <n-flex align="center" justify="space-between" :size="10" wrap>
            <n-flex align="center" :size="8" wrap>
              <n-tag size="small" type="info" :bordered="false">已选 {{ selectedKeys.length }} 项</n-tag>
              <n-select v-model:value="bulkAction" v-model:show="bulkActionDropdownOpen" :consistent-menu-width="false" size="small" style="width: 132px" :options="[{label:'改优先级',value:'set_priority'},{label:'改严重度',value:'set_severity'},{label:'改字段',value:'set_field'},{label:'加标签',value:'add_label'}]" />
              <n-select v-if="bulkAction === 'set_priority'" v-model:value="bulkNumberValue" v-model:show="bulkValueDropdownOpen" :consistent-menu-width="false" size="small" style="width: 110px" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]" />
              <n-select v-else-if="bulkAction === 'set_severity'" v-model:value="bulkNumberValue" v-model:show="bulkValueDropdownOpen" :consistent-menu-width="false" size="small" style="width: 110px" :options="[1,2,3,4].map((value) => ({ label: `S${value}`, value }))" />
              <template v-else-if="bulkAction === 'set_field'">
                <n-select v-model:value="bulkField" v-model:show="bulkFieldDropdownOpen" :consistent-menu-width="false" size="small" placeholder="选择字段" style="width: 148px" :options="fields.map((field) => ({ label: field.name, value: field.key }))" />
                <n-select v-if="fields.find((field) => field.key === bulkField)?.type === 'select'" v-model:value="bulkTextValue" v-model:show="bulkCustomValueDropdownOpen" :consistent-menu-width="false" size="small" placeholder="选择值" style="width: 148px" :options="(fields.find((field) => field.key === bulkField)?.options ?? []).map((value) => ({ label: value, value }))" />
                <n-input-number v-else-if="fields.find((field) => field.key === bulkField)?.type === 'number'" v-model:value="bulkNumberValue" size="small" placeholder="字段值" style="width: 136px" />
                <n-input v-else :value="bulkTextValue ?? ''" size="small" placeholder="字段值" style="width: 136px" @update:value="bulkTextValue = $event" />
              </template>
              <n-input v-else-if="bulkAction === 'add_label'" :value="bulkTextValue ?? ''" size="small" placeholder="标签名称" style="width: 140px" @update:value="bulkTextValue = $event" />
              <n-button data-testid="bulk-preview-button" size="small" type="primary" :loading="bulkLoading" :disabled="!canPreviewBulk" @click="previewBulk">预览</n-button>
            </n-flex>
            <n-button size="small" quaternary @click="selectedKeys = []">取消选择</n-button>
          </n-flex>
        </n-card>
      </div>

      <n-card class="items-table-card">
        <n-data-table
          :columns="columnsTable"
          :data="items"
          :loading="loading"
          :pagination="{ pageSize: 50 }"
          :row-key="(row: Item) => row.key"
          :checked-row-keys="selectedKeys"
          :scroll-x="1415"
          @update:checked-row-keys="onSelection"
          :row-props="(row: Item) => ({ 'data-testid': `row-${row.key}`, onClick: (event: MouseEvent) => { if (!(event.target as HTMLElement).closest('.n-data-table-td--selection')) openItem(row); } })"
        >
          <template #empty>
            <EmptyState description="没有符合条件的条目" action-label="清除筛选" size="small" @action="clearFilters" />
          </template>
        </n-data-table>
      </n-card>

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

      <n-modal data-testid="bulk-preview-dialog" :show="bulkPreviewOpen" preset="card" title="批量变更预览" class="bulk-preview" :mask-closable="false" @update:show="bulkPreviewOpen = $event">
        <n-space vertical :size="12">
          <n-text depth="3">以下是服务器返回的计划差异，确认后才会写入。</n-text>
          <EmptyState v-if="!bulkPreviewRows.length" description="没有需要变更的条目" size="small" />
          <n-data-table
            v-else
            data-testid="bulk-preview-table"
            :columns="bulkPreviewColumns"
            :data="bulkPreviewRows"
            :row-key="(row: (typeof bulkPreviewRows)[number], index: number) => `${row.key}-${row.field}-${index}`"
            :scroll-x="600"
          />
          <n-alert v-if="bulkPreview?.failures.length" type="warning" :title="`${bulkPreview.failures.length} 项无法处理`">
            {{ bulkPreview.failures.map((f) => `${f.key}（${f.code}）`).join("、") }}
          </n-alert>
          <n-space justify="end" :size="12">
            <n-button @click="bulkPreviewOpen = false">取消</n-button>
            <n-button data-testid="bulk-apply-button" type="primary" :loading="bulkLoading" :disabled="!bulkPreview?.planned.length" @click="applyBulk">确认执行</n-button>
          </n-space>
        </n-space>
      </n-modal>

      <ItemDrawer :show="drawer" :project-id="pid" :item="selected" @update:show="onDrawerShowChange" @changed="load" />
    </div>
  </n-layout-content>
</template>
