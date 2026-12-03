<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { DataTableColumns } from "naive-ui";
import { api } from "../api";
import KbIcon from "../components/KbIcon.vue";
import EmptyState from "../components/EmptyState.vue";
interface Counts { bugs: number; responseMet: number; responseBreached: number; resolveMet: number; resolveBreached: number; }
interface Report { range: { from: string; to: string }; totals: Counts & { responded: number; resolved: number; avgResponseMinutes: number | null }; byProject: Array<Counts & { projectId: string; projectName: string }>; bySeverity: Array<Counts & { severity: number }>; }
const range = ref<7 | 30 | 90>(30); const report = ref<Report | null>(null); const loading = ref(false); const error = ref("");
const projectRows = computed(() => report.value?.byProject.filter((row) => row.bugs > 0).sort((a, b) => b.bugs - a.bugs) ?? []);
const responseSamples = computed(() => (report.value?.totals.responseMet ?? 0) + (report.value?.totals.responseBreached ?? 0));
const resolveSamples = computed(() => (report.value?.totals.resolveMet ?? 0) + (report.value?.totals.resolveBreached ?? 0));
const responseRate = computed(() => responseSamples.value ? `${Math.round((report.value?.totals.responseMet ?? 0) / responseSamples.value * 100)}%` : "—");
const resolveRate = computed(() => resolveSamples.value ? `${Math.round((report.value?.totals.resolveMet ?? 0) / resolveSamples.value * 100)}%` : "—");
const projectColumns: DataTableColumns<Report["byProject"][number]> = [
  { title: "项目", key: "projectName", width: 200 },
  { title: "缺陷数", key: "bugs", width: 110 },
  { title: "响应达成", key: "responseMet", width: 120 },
  { title: "响应超期", key: "responseBreached", width: 120 },
  { title: "解决达成", key: "resolveMet", width: 120 },
  { title: "解决超期", key: "resolveBreached", width: 120 },
];
const severityColumns: DataTableColumns<Report["bySeverity"][number]> = [
  { title: "严重度", key: "severity", width: 120, render: (row) => `S${row.severity}` },
  { title: "缺陷数", key: "bugs", width: 110 },
  { title: "响应达成", key: "responseMet", width: 120 },
  { title: "响应超期", key: "responseBreached", width: 120 },
  { title: "解决达成", key: "resolveMet", width: 120 },
  { title: "解决超期", key: "resolveBreached", width: 120 },
];
function formatAverage(value: number | null): string { return value === null ? "—" : `${Math.round(value)} 分钟`; }
async function load(): Promise<void> {
  loading.value = true; error.value = "";
  const to = new Date(); const from = new Date(); from.setDate(from.getDate() - range.value + 1);
  const date = (value: Date): string => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  try { report.value = await api.get<Report>(`/api/v1/reports/sla?from=${date(from)}&to=${date(to)}`); }
  catch (cause: unknown) { error.value = cause instanceof Error ? cause.message : "读取报表失败"; }
  finally { loading.value = false; }
}
watch(range, () => { void load(); }); onMounted(() => { void load(); });
</script>

<template>
  <main class="app-shell">
    <header class="topbar"><span class="topbar-spacer"/><n-tooltip><template #trigger><n-button secondary aria-label="刷新 SLA 报表" :loading="loading" @click="load"><template #icon><KbIcon name="ic:round-refresh" /></template>刷新</n-button></template>重新加载 SLA 报表</n-tooltip></header>
    <div class="page-content">
      <div class="page-title"><div><p class="eyebrow">服务质量</p><h1>SLA 报表</h1><p>按时间范围查看缺陷响应与解决情况</p></div></div>
      <n-button-group class="range-buttons"><n-button v-for="days in [7,30,90] as const" :key="days" :type="range === days ? 'primary' : 'default'" :data-testid="`report-range-${days}`" @click="range = days">近 {{ days }} 天</n-button></n-button-group>
      <n-alert v-if="error" type="error" :title="error" />
      <div v-if="loading && !report" class="table-loading"><n-skeleton text :repeat="4" /></div>
      <template v-else-if="report">
        <section class="report-cards" data-testid="report-totals">
          <n-card><n-statistic label="缺陷数" :value="report.totals.bugs" /></n-card><n-card><n-statistic label="响应达成率" :value="responseRate" /><small v-if="responseSamples">{{ report.totals.responseMet }} / {{ responseSamples }}</small><small v-else>无样本</small></n-card><n-card><n-statistic label="解决达成率" :value="resolveRate" /><small v-if="resolveSamples">{{ report.totals.resolveMet }} / {{ resolveSamples }}</small><small v-else>无样本</small></n-card><n-card><n-statistic label="平均响应" :value="formatAverage(report.totals.avgResponseMinutes)" /></n-card>
        </section>
        <h2 class="section-title">按项目</h2>
        <EmptyState v-if="!projectRows.length" description="该范围内没有缺陷" />
        <div v-else class="table-scroll"><n-data-table data-testid="report-project-rows" :columns="projectColumns" :data="projectRows" :row-key="(row: Report['byProject'][number]) => row.projectId" :scroll-x="790" /></div>
        <h2 class="section-title">按严重度</h2>
        <EmptyState v-if="!report.bySeverity.length" description="没有严重度数据" />
        <div v-else class="table-scroll"><n-data-table :columns="severityColumns" :data="report.bySeverity" :row-key="(row: Report['bySeverity'][number]) => row.severity" :scroll-x="710" /></div>
      </template>
    </div>
  </main>
</template>
