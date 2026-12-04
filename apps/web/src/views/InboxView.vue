<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from "vue";
import { NButton, NSelect, NTag, useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { useRouter } from "vue-router";
import { api } from "../api";
import type { Project } from "../api/types";
import KbIcon from "../components/KbIcon.vue";
import EmptyState from "../components/EmptyState.vue";

interface InboxItem { projectId: string; projectName: string; key: string; title: string; severity: number; statusId: string; statusName: string; responseState: string | null; resolveState: string | null; state: string | null; responseDue: string | null; resolveDue: string | null; updatedAt: string; }
interface InboxResponse { items: InboxItem[]; warnings: Array<{ projectName: string; reason: string }> }
const router = useRouter(); const message = useMessage();
const items = ref<InboxItem[]>([]); const warnings = ref<InboxResponse["warnings"]>([]); const projects = ref<Project[]>([]);
const loading = ref(false); const error = ref(""); const state = ref<"open" | "overdue" | "all">("open"); const severity = ref(""); const projectId = ref("");
const visibleItems = computed(() => items.value);
const severityOptions = [1, 2, 3, 4].map((value) => ({ label: `S${value}`, value: String(value) }));
const stateTabs = [
  { name: "open", label: "未关闭" },
  { name: "overdue", label: "超期" },
  { name: "all", label: "全部" },
] as const;
const projectOptions = computed(() => projects.value.map((project) => ({ label: project.name, value: project.id })));
const stateLabel = (value: string | null): string => ({ breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" } as Record<string, string>)[value ?? ""] ?? "无 SLA";
function dueDate(value: string | null): string { return value ? new Date(value).toLocaleString("zh-CN") : "—"; }
async function load(refresh = false): Promise<void> {
  loading.value = true; error.value = "";
  const query = new URLSearchParams({ state: state.value });
  if (severity.value) query.set("severity", severity.value);
  if (projectId.value) query.set("projectId", projectId.value);
  if (refresh) query.set("refresh", "1");
  try { const result = await api.get<InboxResponse>(`/api/v1/inbox/bugs?${query}`); items.value = result.items; warnings.value = result.warnings; }
  catch (cause: unknown) { error.value = cause instanceof Error ? cause.message : "读取收件箱失败"; }
  finally { loading.value = false; }
}
watch([state, severity, projectId], () => { void load(); });
onMounted(async () => { await Promise.all([load(), api.get<{ projects: Project[] }>("/api/v1/projects").then((result) => { projects.value = result.projects.filter((project) => project.state === "active"); }).catch(() => undefined)]); });
async function setSeverity(item: InboxItem, value: string): Promise<void> {
  try { const detail = await api.get<{ item: { version: number } }>(`/api/v1/projects/${item.projectId}/items/${item.key}`); await api.patch(`/api/v1/projects/${item.projectId}/items/${item.key}`, { severity: Number(value), version: detail.item.version }); message.success("严重度已更新"); await load(true); }
  catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "更新严重度失败"); }
}
async function start(item: InboxItem): Promise<void> {
  try { await api.post(`/api/v1/projects/${item.projectId}/items/${item.key}/move`, { statusId: "started" }); message.success("已移到进行中"); await load(true); }
  catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "移动失败"); }
}
function open(item: InboxItem): void { void router.push(`/projects/${item.projectId}/board?item=${encodeURIComponent(item.key)}`); }
const columns: DataTableColumns<InboxItem> = [
  { title: "项目", key: "projectName", width: 100, ellipsis: { tooltip: true } },
  { title: "KEY", key: "key", width: 70, render: (item) => h("strong", item.key) },
  { title: "标题", key: "title", width: 350, ellipsis: { tooltip: true } },
  {
    title: "严重度", key: "severity", width: 90,
    render: (item) => h(NSelect, {
      value: String(item.severity), options: severityOptions, size: "small", "aria-label": `${item.key} 严重度`,
      "data-testid": `inbox-severity-${item.key}`,
      onClick: (event: MouseEvent) => event.stopPropagation(),
      "onUpdate:value": (value: string) => { void setSeverity(item, value); },
    }),
  },
  {
    title: "SLA 状态", key: "state", width: 90,
    render: (item) => h(NTag, { type: item.state === "breached" ? "error" : item.state === "at_risk" ? "warning" : item.state === "met" || item.state === "on_track" ? "success" : "default", round: true }, { default: () => stateLabel(item.state) }),
  },
  { title: "解决截止", key: "resolveDue", width: 120, render: (item) => dueDate(item.resolveDue) },
  { title: "更新时间", key: "updatedAt", width: 120, render: (item) => dueDate(item.updatedAt) },
  {
    title: "分诊", key: "triage", width: 120,
    render: (item) => h(NButton, {
      size: "small", "data-testid": `inbox-start-${item.key}`,
      onClick: (event: MouseEvent) => { event.stopPropagation(); void start(item); },
    }, { default: () => "移到进行中" }),
  },
];
const rowProps = (item: InboxItem) => ({
  "data-testid": `inbox-row-${item.key}`,
  onClick: () => open(item),
});
</script>

<template>
  <n-layout-content content-style="padding: 24px; max-width: 1328px; margin: 0 auto"><n-space vertical :size="16">
      <n-page-header aria-label="缺陷收件箱" subtitle="集中查看并分诊各项目的缺陷"><template #title><n-h1>缺陷收件箱</n-h1></template><template #extra><n-space :size="12"><n-tooltip><template #trigger><n-button secondary aria-label="刷新收件箱" :loading="loading" data-testid="inbox-refresh" @click="load(true)"><template #icon><KbIcon name="iconoven:refresh" /></template>刷新</n-button></template>重新加载收件箱</n-tooltip></n-space></template></n-page-header>
      <n-card size="small" class="inbox-content-card">
        <n-space vertical :size="16">
        <n-tabs v-model:value="state" type="line" class="inbox-tabs" aria-label="缺陷状态">
          <n-tab v-for="tab in stateTabs" :key="tab.name" :name="tab.name" :tab="tab.label" :data-testid="`inbox-tab-${tab.name}`" />
        </n-tabs>
        <n-space class="inbox-filters" :size="12" align="center" :wrap="true">
          <n-flex align="center" :size="8"><n-text>严重度</n-text><n-select v-model:value="severity" :options="severityOptions" clearable :clear-value="''" size="small" style="width: 220px" placeholder="全部" aria-label="严重度筛选" data-testid="inbox-filter-severity" /></n-flex>
          <n-flex align="center" :size="8"><n-text>项目</n-text><n-select v-model:value="projectId" :options="projectOptions" clearable :clear-value="''" size="small" style="width: 220px" placeholder="全部" aria-label="项目筛选" data-testid="inbox-filter-project" /></n-flex>
        </n-space>
        <n-alert v-if="warnings.length" type="warning" title="部分项目暂不可用" data-testid="inbox-warnings"><div v-for="warning in warnings" :key="warning.projectName">{{ warning.projectName }}：{{ warning.reason }}</div></n-alert>
        <n-alert v-if="error" type="error" :title="error" />
        <div v-if="loading && !items.length" class="table-loading"><n-skeleton text :repeat="5" /></div>
        <EmptyState v-else-if="!visibleItems.length" description="当前筛选下没有缺陷" />
        <n-data-table v-else class="inbox-table" :columns="columns" :data="visibleItems" :loading="loading" :row-key="(item: InboxItem) => `${item.projectId}-${item.key}`" :row-props="rowProps" :scroll-x="960" />
        </n-space>
      </n-card>
  </n-space></n-layout-content>
</template>
