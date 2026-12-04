<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { NNumberAnimation } from "naive-ui";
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
const responseRate = computed(() => responseSamples.value ? Math.round((report.value?.totals.responseMet ?? 0) / responseSamples.value * 100) : null);
const resolveRate = computed(() => resolveSamples.value ? Math.round((report.value?.totals.resolveMet ?? 0) / resolveSamples.value * 100) : null);
const averageResponse = computed(() => report.value?.totals.avgResponseMinutes === null || report.value?.totals.avgResponseMinutes === undefined ? null : Math.round(report.value.totals.avgResponseMinutes));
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
  <n-layout-content content-style="padding: 24px; max-width: 1328px; margin: 0 auto"><n-space vertical :size="16">
      <n-page-header title="SLA 报表" subtitle="按时间范围查看缺陷响应与解决情况"><template #extra><n-space :size="12"><n-tooltip><template #trigger><n-button secondary aria-label="刷新 SLA 报表" :loading="loading" @click="load"><template #icon><KbIcon name="iconoven:refresh" /></template>刷新</n-button></template>重新加载 SLA 报表</n-tooltip></n-space></template></n-page-header>
      <n-button-group class="range-buttons"><n-button v-for="days in [7,30,90] as const" :key="days" :type="range === days ? 'primary' : 'default'" :data-testid="`report-range-${days}`" @click="range = days">近 {{ days }} 天</n-button></n-button-group>
      <n-alert v-if="error" type="error" :title="error" />
      <div v-if="loading && !report" class="table-loading"><n-skeleton text :repeat="4" /></div>
      <template v-else-if="report">
        <n-grid :cols="4" responsive="screen" :x-gap="14" :y-gap="14" data-testid="report-totals">
          <n-grid-item><n-card><n-statistic label="缺陷数"><template #default><n-number-animation :from="0" :to="report.totals.bugs" :duration="300" /></template></n-statistic></n-card></n-grid-item><n-grid-item><n-card><n-statistic label="响应达成率"><template #default><template v-if="responseRate !== null"><n-number-animation :from="0" :to="responseRate" :duration="300" />%</template><template v-else>—</template></template></n-statistic><small v-if="responseSamples">{{ report.totals.responseMet }} / {{ responseSamples }}</small><small v-else>无样本</small></n-card></n-grid-item><n-grid-item><n-card><n-statistic label="解决达成率"><template #default><template v-if="resolveRate !== null"><n-number-animation :from="0" :to="resolveRate" :duration="300" />%</template><template v-else>—</template></template></n-statistic><small v-if="resolveSamples">{{ report.totals.resolveMet }} / {{ resolveSamples }}</small><small v-else>无样本</small></n-card></n-grid-item><n-grid-item><n-card><n-statistic label="平均响应"><template #default><template v-if="averageResponse !== null"><n-number-animation :from="0" :to="averageResponse" :duration="300" /> 分钟</template><template v-else>—</template></template></n-statistic></n-card></n-grid-item>
        </n-grid>
        <n-card><template #header><n-h3>按项目</n-h3></template><EmptyState v-if="!projectRows.length" description="该范围内没有缺陷" /><n-data-table v-else data-testid="report-project-rows" :columns="projectColumns" :data="projectRows" :row-key="(row: Report['byProject'][number]) => row.projectId" :scroll-x="790" /></n-card>
        <n-card><template #header><n-h3>按严重度</n-h3></template><EmptyState v-if="!report.bySeverity.length" description="没有严重度数据" /><n-data-table v-else :columns="severityColumns" :data="report.bySeverity" :row-key="(row: Report['bySeverity'][number]) => row.severity" :scroll-x="710" /></n-card>
      </template>
  </n-space></n-layout-content>
</template>
