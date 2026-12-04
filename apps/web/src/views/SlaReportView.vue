<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from "vue";
import { NNumberAnimation, NTag } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type { SlaReport as Report } from "../api/types";
import KbIcon from "../components/KbIcon.vue";
import EmptyState from "../components/EmptyState.vue";

const range = ref<7 | 30 | 90>(30);
const report = ref<Report | null>(null);
const loading = ref(false);
const error = ref("");

const projectRows = computed(() => report.value?.byProject.filter((row) => row.bugs > 0).sort((a, b) => b.bugs - a.bugs) ?? []);
const responseSamples = computed(() => (report.value?.totals.responseMet ?? 0) + (report.value?.totals.responseBreached ?? 0));
const resolveSamples = computed(() => (report.value?.totals.resolveMet ?? 0) + (report.value?.totals.resolveBreached ?? 0));
const responseRate = computed(() => (responseSamples.value ? Math.round(((report.value?.totals.responseMet ?? 0) / responseSamples.value) * 100) : null));
const resolveRate = computed(() => (resolveSamples.value ? Math.round(((report.value?.totals.resolveMet ?? 0) / resolveSamples.value) * 100) : null));
const averageResponse = computed(() =>
  report.value?.totals.avgResponseMinutes === null || report.value?.totals.avgResponseMinutes === undefined
    ? null
    : Math.round(report.value.totals.avgResponseMinutes),
);

function renderNum(value: number) {
  return h("span", { class: value === 0 ? "num-cell num-zero" : "num-cell" }, String(value));
}

const projectColumns: DataTableColumns<Report["byProject"][number]> = [
  { title: "项目", key: "projectName", width: 220, ellipsis: { tooltip: true } },
  { title: "缺陷数", key: "bugs", width: 110, align: "right", render: (row) => renderNum(row.bugs) },
  { title: "响应达成", key: "responseMet", width: 120, align: "right", render: (row) => renderNum(row.responseMet) },
  { title: "响应超期", key: "responseBreached", width: 120, align: "right", render: (row) => renderNum(row.responseBreached) },
  { title: "解决达成", key: "resolveMet", width: 120, align: "right", render: (row) => renderNum(row.resolveMet) },
  { title: "解决超期", key: "resolveBreached", width: 120, align: "right", render: (row) => renderNum(row.resolveBreached) },
];

const severityColumns: DataTableColumns<Report["bySeverity"][number]> = [
  {
    title: "严重度",
    key: "severity",
    width: 120,
    render: (row) =>
      h(NTag, { size: "small", bordered: false, type: row.severity === 1 ? "error" : row.severity === 2 ? "warning" : "info" }, { default: () => `S${row.severity}` }),
  },
  { title: "缺陷数", key: "bugs", width: 110, align: "right", render: (row) => renderNum(row.bugs) },
  { title: "响应达成", key: "responseMet", width: 120, align: "right", render: (row) => renderNum(row.responseMet) },
  { title: "响应超期", key: "responseBreached", width: 120, align: "right", render: (row) => renderNum(row.responseBreached) },
  { title: "解决达成", key: "resolveMet", width: 120, align: "right", render: (row) => renderNum(row.resolveMet) },
  { title: "解决超期", key: "resolveBreached", width: 120, align: "right", render: (row) => renderNum(row.resolveBreached) },
];

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - range.value + 1);
  const date = (value: Date): string =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  try {
    report.value = await kbApi.reports.sla({ from: date(from), to: date(to) });
  } catch (cause: unknown) {
    error.value = cause instanceof Error ? cause.message : "读取报表失败";
  } finally {
    loading.value = false;
  }
}

watch(range, () => { void load(); });
onMounted(() => { void load(); });
</script>

<template>
  <n-layout-content content-style="padding: 20px 24px 24px; max-width: 1360px; margin: 0 auto">
    <n-space vertical :size="16">
      <n-page-header title="SLA 报表" subtitle="按时间范围查看缺陷响应与解决情况">
        <template #extra>
          <n-flex align="center" :size="10">
            <n-button-group>
              <n-button
                v-for="days in [7, 30, 90] as const"
                :key="days"
                :type="range === days ? 'primary' : 'default'"
                :data-testid="`report-range-${days}`"
                @click="range = days"
              >
                近 {{ days }} 天
              </n-button>
            </n-button-group>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新 SLA 报表" :loading="loading" @click="load">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载 SLA 报表
            </n-tooltip>
          </n-flex>
        </template>
      </n-page-header>

      <n-alert v-if="error" type="error" :title="error">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-skeleton v-if="loading && !report" text :repeat="5" />

      <template v-else-if="report">
        <n-grid cols="1 s:2 l:4" responsive="screen" :x-gap="16" :y-gap="16" data-testid="report-totals">
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="缺陷数">
                <template #default><n-number-animation :from="0" :to="report.totals.bugs" :duration="300" /></template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">统计周期：近 {{ range }} 天</n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="响应达成率">
                <template #default>
                  <template v-if="responseRate !== null"><n-number-animation :from="0" :to="responseRate" :duration="300" />%</template>
                  <template v-else>—</template>
                </template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">
                {{ responseSamples ? `${report.totals.responseMet} / ${responseSamples} 条样本` : "无样本" }}
              </n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="解决达成率">
                <template #default>
                  <template v-if="resolveRate !== null"><n-number-animation :from="0" :to="resolveRate" :duration="300" />%</template>
                  <template v-else>—</template>
                </template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">
                {{ resolveSamples ? `${report.totals.resolveMet} / ${resolveSamples} 条样本` : "无样本" }}
              </n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="平均响应">
                <template #default>
                  <template v-if="averageResponse !== null"><n-number-animation :from="0" :to="averageResponse" :duration="300" /> 分钟</template>
                  <template v-else>—</template>
                </template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">已响应：{{ report.totals.responded }} 条</n-text>
            </n-card>
          </n-grid-item>
        </n-grid>

        <n-card title="按项目">
          <EmptyState v-if="!projectRows.length" description="该范围内没有缺陷" size="small" />
          <n-data-table
            v-else
            data-testid="report-project-rows"
            :loading="loading"
            :columns="projectColumns"
            :data="projectRows"
            :row-key="(row: Report['byProject'][number]) => row.projectId"
            :scroll-x="810"
          />
        </n-card>

        <n-card title="按严重度">
          <EmptyState v-if="!report.bySeverity.length" description="没有严重度数据" size="small" />
          <n-data-table
            v-else
            :loading="loading"
            :columns="severityColumns"
            :data="report.bySeverity"
            :row-key="(row: Report['bySeverity'][number]) => row.severity"
            :scroll-x="710"
          />
        </n-card>
      </template>
    </n-space>
  </n-layout-content>
</template>
