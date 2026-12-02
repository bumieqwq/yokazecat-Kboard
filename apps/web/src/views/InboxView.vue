<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRouter } from "vue-router";
import { api } from "../api";
import type { Project } from "../api/types";
import GlobalNav from "../components/GlobalNav.vue";
import KbIcon from "../components/KbIcon.vue";
import EmptyState from "../components/EmptyState.vue";

interface InboxItem { projectId: string; projectName: string; key: string; title: string; severity: number; statusId: string; statusName: string; responseState: string | null; resolveState: string | null; state: string | null; responseDue: string | null; resolveDue: string | null; updatedAt: string; }
interface InboxResponse { items: InboxItem[]; warnings: Array<{ projectName: string; reason: string }> }
const router = useRouter(); const message = useMessage();
const items = ref<InboxItem[]>([]); const warnings = ref<InboxResponse["warnings"]>([]); const projects = ref<Project[]>([]);
const loading = ref(false); const error = ref(""); const state = ref<"open" | "overdue" | "all">("open"); const severity = ref(""); const projectId = ref("");
const visibleItems = computed(() => items.value);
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
</script>

<template>
  <main class="app-shell">
    <header class="topbar"><GlobalNav /><span class="topbar-spacer"/><n-button secondary aria-label="刷新收件箱" :loading="loading" data-testid="inbox-refresh" @click="load(true)"><template #icon><KbIcon name="ic:round-refresh" /></template>刷新</n-button></header>
    <div class="page-content">
      <div class="page-title"><div><p class="eyebrow">跨项目</p><h1>缺陷收件箱</h1><p>集中查看并分诊各项目的缺陷</p></div></div>
      <div class="inbox-tabs" role="tablist" aria-label="缺陷状态">
        <n-button v-for="tab in [{name:'open',label:'未关闭'},{name:'overdue',label:'超期'},{name:'all',label:'全部'}] as const" :key="tab.name" :type="state === tab.name ? 'primary' : 'default'" role="tab" :aria-selected="state === tab.name" :data-testid="`inbox-tab-${tab.name}`" @click="state = tab.name">{{ tab.label }}</n-button>
      </div>
      <div class="inbox-filters"><label>严重度 <select v-model="severity" aria-label="严重度筛选"><option value="">全部</option><option v-for="value in [1,2,3,4]" :key="value" :value="String(value)">S{{ value }}</option></select></label><label>项目 <select v-model="projectId" aria-label="项目筛选"><option value="">全部项目</option><option v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</option></select></label></div>
      <n-alert v-if="warnings.length" type="warning" title="部分项目暂不可用" data-testid="inbox-warnings"><div v-for="warning in warnings" :key="warning.projectName">{{ warning.projectName }}：{{ warning.reason }}</div></n-alert>
      <n-alert v-if="error" type="error" :title="error" />
      <div v-if="loading && !items.length" class="table-loading"><n-skeleton text :repeat="5" /></div>
      <EmptyState v-else-if="!visibleItems.length" description="当前筛选下没有缺陷" />
      <div v-else class="table-scroll"><table class="data-table inbox-table"><thead><tr><th>项目</th><th>KEY</th><th>标题</th><th>严重度</th><th>SLA 状态</th><th>解决截止</th><th>更新时间</th><th>分诊</th></tr></thead><tbody>
        <tr v-for="item in visibleItems" :key="`${item.projectId}-${item.key}`" :data-testid="`inbox-row-${item.key}`" @click="open(item)"><td>{{ item.projectName }}</td><td><strong>{{ item.key }}</strong></td><td>{{ item.title }}</td><td @click.stop><select :data-testid="`inbox-severity-${item.key}`" :value="item.severity" :aria-label="`${item.key} 严重度`" @change="setSeverity(item, ($event.target as HTMLSelectElement).value)"><option v-for="value in [1,2,3,4]" :key="value" :value="value">S{{ value }}</option></select></td><td><span class="sla-state" :class="item.state">{{ stateLabel(item.state) }}</span></td><td>{{ dueDate(item.resolveDue) }}</td><td>{{ dueDate(item.updatedAt) }}</td><td @click.stop><n-button size="small" :data-testid="`inbox-start-${item.key}`" @click="start(item)">移到进行中</n-button></td></tr>
      </tbody></table></div>
    </div>
  </main>
</template>
