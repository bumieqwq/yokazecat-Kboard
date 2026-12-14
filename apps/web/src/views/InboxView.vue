<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from "vue";
import { NBadge, NButton, NFlex, NSelect, NTag, useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { InboxBug as InboxItem, InboxResponse, Project } from "../api/types";
import { invalidateInboxSummary } from "../composables/useInboxSummary";
import { useTablePagination } from "../composables/useTablePagination";
import KbIcon from "../components/KbIcon.vue";
import EmptyState from "../components/EmptyState.vue";

const router = useRouter();
const message = useMessage();
const items = ref<InboxItem[]>([]);
const warnings = ref<InboxResponse["warnings"]>([]);
const projects = ref<Project[]>([]);
const loading = ref(false);
const error = ref("");
const state = ref<"open" | "overdue" | "all">("open");
const severity = ref<string | null>(null);
const projectId = ref<string | null>(null);
const pendingRows = ref<Record<string, boolean>>({});
const tablePagination = useTablePagination(15);
let loadSeq = 0;

const visibleItems = computed(() => items.value);
const hasActiveFilters = computed(() => Boolean(severity.value || projectId.value || state.value !== "open"));
const severityOptions = [1, 2, 3, 4].map((value) => ({ label: `S${value}`, value: String(value) }));
const stateTabs = [
  { name: "open", label: "未关闭" },
  { name: "overdue", label: "超期" },
  { name: "all", label: "全部" },
] as const;
const projectOptions = computed(() => projects.value.map((project) => ({ label: project.name, value: project.id })));
const stateLabel = (value: string | null): string =>
  ({ breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" } as Record<string, string>)[value ?? ""] ?? "无 SLA";
function dueDate(value: string | null): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "—";
}
function rowId(item: InboxItem): string {
  return `${item.projectId}-${item.key}`;
}

async function load(refresh = false): Promise<void> {
  const current = ++loadSeq;
  loading.value = true;
  error.value = "";
  try {
    const result = await kbApi.inbox.listBugs({
      state: state.value,
      severity: severity.value,
      projectId: projectId.value,
      refresh,
    });
    if (current !== loadSeq) return;
    items.value = result.items;
    warnings.value = result.warnings;
  } catch (cause: unknown) {
    if (current !== loadSeq) return;
    error.value = cause instanceof Error ? cause.message : "读取收件箱失败";
  } finally {
    if (current === loadSeq) loading.value = false;
  }
}

watch([state, severity, projectId], () => { void load(); });
onMounted(async () => {
  await Promise.all([
    load(),
    kbApi.projects
      .list()
      .then((result) => { projects.value = result.projects.filter((project) => project.state === "active"); })
      .catch(() => undefined),
  ]);
});

function resetFilters(): void {
  state.value = "open";
  severity.value = null;
  projectId.value = null;
}

async function setSeverity(item: InboxItem, value: string): Promise<void> {
  const id = rowId(item);
  if (pendingRows.value[id]) return;
  pendingRows.value = { ...pendingRows.value, [id]: true };
  try {
    const detail = await kbApi.items.get(item.projectId, item.key);
    await kbApi.items.patch(item.projectId, item.key, { severity: Number(value), version: detail.item.version });
    message.success("严重度已更新");
    await load(true);
    invalidateInboxSummary();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新严重度失败");
  } finally {
    const next = { ...pendingRows.value };
    delete next[id];
    pendingRows.value = next;
  }
}

async function start(item: InboxItem): Promise<void> {
  const id = rowId(item);
  if (pendingRows.value[id]) return;
  pendingRows.value = { ...pendingRows.value, [id]: true };
  try {
    await kbApi.items.move(item.projectId, item.key, { statusId: "started" });
    message.success("已移到进行中");
    await load(true);
    invalidateInboxSummary();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "移动失败");
  } finally {
    const next = { ...pendingRows.value };
    delete next[id];
    pendingRows.value = next;
  }
}

function open(item: InboxItem): void {
  void router.push(`/projects/${item.projectId}/list?item=${encodeURIComponent(item.key)}`);
}

const columns: DataTableColumns<InboxItem> = [
  { title: "项目", key: "projectName", width: 148, ellipsis: { tooltip: true } },
  { title: "KEY", key: "key", width: 82, render: (item) => h("span", { class: "item-key" }, item.key) },
  { title: "标题", key: "title", minWidth: 180, ellipsis: { tooltip: true } },
  {
    title: "严重度",
    key: "severity",
    width: 108,
    render: (item) =>
      h(NFlex, { align: "center", size: 6, wrap: false }, {
        default: () => [
          h(NBadge, {
            dot: true,
            color: item.severity === 1 ? "#E5484D" : item.severity === 2 ? "#E5A23B" : "#3B82F6",
          }),
          h(NSelect, {
            value: String(item.severity),
            options: severityOptions,
            size: "small",
            consistentMenuWidth: false,
            menuProps: { style: "min-width: 96px" },
            disabled: Boolean(pendingRows.value[rowId(item)]),
            "aria-label": `${item.key} 严重度`,
            "data-testid": `inbox-severity-${item.key}`,
            style: "width: 74px",
            onClick: (event: MouseEvent) => event.stopPropagation(),
            "onUpdate:value": (value: string) => { void setSeverity(item, value); },
          }),
        ],
      }),
  },
  {
    title: "SLA 状态",
    key: "state",
    width: 96,
    render: (item) =>
      h(
        NTag,
        {
          size: "small",
          bordered: false,
          type:
            item.state === "breached"
              ? "error"
              : item.state === "at_risk"
                ? "warning"
                : item.state === "met" || item.state === "on_track"
                  ? "success"
                  : "default",
          round: true,
        },
        { default: () => stateLabel(item.state) },
      ),
  },
  { title: "解决截止", key: "resolveDue", width: 132, ellipsis: { tooltip: true }, render: (item) => dueDate(item.resolveDue) },
  { title: "更新时间", key: "updatedAt", width: 132, ellipsis: { tooltip: true }, render: (item) => dueDate(item.updatedAt) },
  {
    title: "分诊",
    key: "triage",
    width: 114,
    fixed: "right",
    render: (item) =>
      item.statusId === "completed" || item.statusId === "canceled"
        ? h(NTag, { size: "small", bordered: false }, { default: () => item.statusName || "已关闭" })
        : h(
            NButton,
            {
              size: "small",
              secondary: true,
              loading: Boolean(pendingRows.value[rowId(item)]),
              disabled: item.statusId === "started",
              "data-testid": `inbox-start-${item.key}`,
              onClick: (event: MouseEvent) => { event.stopPropagation(); void start(item); },
            },
            { default: () => (item.statusId === "started" ? "进行中" : "移到进行中") },
          ),
  },
];

const rowProps = (item: InboxItem) => ({
  "data-testid": `inbox-row-${item.key}`,
  onClick: () => open(item),
});
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header aria-label="缺陷收件箱" title="缺陷收件箱" subtitle="集中查看并分诊各项目的缺陷">
        <template #extra>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新收件箱" :loading="loading" data-testid="inbox-refresh" @click="load(true)">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载收件箱
          </n-tooltip>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-card size="small">
        <n-space vertical :size="14">
          <n-tabs v-model:value="state" type="line" aria-label="缺陷状态">
            <n-tab v-for="tab in stateTabs" :key="tab.name" :name="tab.name" :tab="tab.label" :data-testid="`inbox-tab-${tab.name}`" />
          </n-tabs>

          <n-flex :size="12" align="center" wrap>
            <n-flex align="center" :size="8">
              <n-text depth="3">严重度</n-text>
              <n-select
                v-model:value="severity"
                :options="severityOptions"
                :consistent-menu-width="false"
                clearable
                size="small"
                style="width: 180px"
                placeholder="全部严重度"
                aria-label="严重度筛选"
                data-testid="inbox-filter-severity"
              />
            </n-flex>
            <n-flex align="center" :size="8">
              <n-text depth="3">项目</n-text>
              <n-select
                v-model:value="projectId"
                :options="projectOptions"
                :consistent-menu-width="false"
                clearable
                size="small"
                style="width: 200px"
                placeholder="全部项目"
                aria-label="项目筛选"
                data-testid="inbox-filter-project"
              />
            </n-flex>
            <n-button v-if="hasActiveFilters" size="small" quaternary @click="resetFilters">清除筛选</n-button>
          </n-flex>

          <n-alert v-if="warnings.length" type="warning" title="部分项目暂不可用" data-testid="inbox-warnings">
            <div v-for="warning in warnings" :key="warning.projectName">{{ warning.projectName }}：{{ warning.reason }}</div>
          </n-alert>
          <n-alert v-if="error" type="error" :title="error">
            <n-button size="small" @click="load(true)">重试读取</n-button>
          </n-alert>

          <n-skeleton v-if="loading && !items.length" text :repeat="5" />
          <EmptyState
            v-else-if="!visibleItems.length && !error"
            description="当前筛选下没有缺陷"
          />
          <n-data-table
            v-else-if="visibleItems.length"
            class="inbox-table"
            :columns="columns"
            :data="visibleItems"
            :loading="loading"
            :pagination="tablePagination"
            :row-key="(item: InboxItem) => `${item.projectId}-${item.key}`"
            :row-props="rowProps"
            :scroll-x="920"
            :scrollbar-props="{ trigger: 'none' }"
          />
        </n-space>
      </n-card>
    </n-space>
  </KbPageShell>
</template>
