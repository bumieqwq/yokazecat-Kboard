<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NNumberAnimation } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import type { EChartsCoreOption } from "echarts/core";
import { useRoute } from "vue-router";
import { kbApi } from "../api";
import type {
  DistributionRow as Distribution,
  ThroughputRow as Throughput,
  VelocityRow as Velocity,
} from "../api/types";
import EmptyState from "../components/EmptyState.vue";
import EChartBox, { type ChartThemePalette } from "../components/EChartBox.vue";

const route = useRoute();
const pid = computed(() => String(route.params.pid));
const velocity = ref<Velocity[]>([]);
const throughput = ref<Throughput[]>([]);
const byKind = ref<Distribution[]>([]);
const byPriority = ref<Distribution[]>([]);
const bySeverity = ref<Distribution[]>([]);
const byStatus = ref<Distribution[]>([]);
const missing = ref(0);
const names = ref<Record<string, string>>({});
const loading = ref(false);
const error = ref("");
const metric = ref<"count" | "points">("count");
const viewMode = ref<"both" | "chart" | "table">("both");

const kindLabels: Record<string, string> = {
  task: "任务",
  bug: "缺陷",
  feature: "功能",
  story: "用户故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};
const priorityLabels: Record<string, string> = { "0": "无", "1": "紧急", "2": "高", "3": "中", "4": "低" };

function distributionLabel(group: string, name: string): string {
  if (group === "按类型") return kindLabels[name] ?? name;
  if (group === "按优先级") return priorityLabels[name] ?? name;
  if (group === "按状态") return name;
  if (!name || name === "none" || name === "null") return "无";
  return name.startsWith("S") ? name : `S${name}`;
}

function renderNum(value: number) {
  return h("span", { class: value === 0 ? "num-cell num-zero" : "num-cell" }, String(value));
}

const totalCompletedCount = computed(() => throughput.value.reduce((acc, row) => acc + row.completedCount, 0));
const totalCompletedPoints = computed(() => throughput.value.reduce((acc, row) => acc + row.completedPoints, 0));
const avgVelocityCount = computed(() =>
  velocity.value.length ? Math.round(velocity.value.reduce((acc, row) => acc + row.completedCount, 0) / velocity.value.length) : 0,
);

const CHART_COLORS = ["#39C5BB", "#2D8CF0", "#F59E0B", "#EF4444", "#8B5CF6", "#10B981", "#64748B"];

const velocityOptionBuilder = computed<(palette: ChartThemePalette) => EChartsCoreOption>(() => {
  const rows = [...velocity.value].sort((a, b) => {
    const na = names.value[a.sprintId] ?? a.sprintId;
    const nb = names.value[b.sprintId] ?? b.sprintId;
    return na.localeCompare(nb, "zh-CN", { numeric: true });
  });
  const usePoints = metric.value === "points";
  const unit = usePoints ? "点" : "条";
  const sprintNames = rows.map((r) => names.value[r.sprintId] ?? r.sprintId);
  const committed = rows.map((r) => (usePoints ? r.committedPoints : r.committedCount));
  const completed = rows.map((r) => (usePoints ? r.completedPoints : r.completedCount));
  return (palette) => ({
    backgroundColor: "transparent",
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      textStyle: { color: palette.text, fontSize: 12 },
    },
    legend: { top: 0, right: 0, textStyle: { color: palette.muted, fontSize: 12 } },
    grid: { left: 46, right: 16, top: 34, bottom: 32 },
    xAxis: {
      type: "category",
      data: sprintNames,
      axisLine: { lineStyle: { color: palette.grid } },
      axisLabel: {
        color: palette.muted,
        fontSize: 11,
        interval: 0,
        width: 96,
        overflow: "truncate",
      },
    },
    yAxis: {
      type: "value",
      min: 0,
      minInterval: 1,
      splitLine: { lineStyle: { color: palette.grid } },
      axisLabel: { color: palette.muted, fontSize: 11, formatter: `{value} ${unit}` },
    },
    animationDuration: 200,
    series: [
      { name: `承诺（${unit}）`, type: "bar", barMaxWidth: 28, itemStyle: { color: palette.ideal }, data: committed },
      { name: `完成（${unit}）`, type: "bar", barMaxWidth: 28, itemStyle: { color: palette.primary }, data: completed },
    ],
  });
});

const throughputOptionBuilder = computed<(palette: ChartThemePalette) => EChartsCoreOption>(() => {
  const rows = throughput.value;
  const usePoints = metric.value === "points";
  const unit = usePoints ? "点" : "条";
  const weeks = rows.map((r) => r.week);
  const values = rows.map((r) => (usePoints ? r.completedPoints : r.completedCount));
  return (palette) => ({
    backgroundColor: "transparent",
    tooltip: {
      trigger: "axis",
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      textStyle: { color: palette.text, fontSize: 12 },
    },
    grid: { left: 46, right: 16, top: 24, bottom: 28 },
    xAxis: {
      type: "category",
      data: weeks,
      axisLine: { lineStyle: { color: palette.grid } },
      axisLabel: { color: palette.muted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      min: 0,
      minInterval: 1,
      splitLine: { lineStyle: { color: palette.grid } },
      axisLabel: { color: palette.muted, fontSize: 11, formatter: `{value} ${unit}` },
    },
    animationDuration: 200,
    series: [
      { name: `周吞吐（${unit}）`, type: "bar", barMaxWidth: 32, itemStyle: { color: palette.primary }, data: values },
    ],
  });
});

function buildPieOption(
  groupTitle: string,
  rows: Distribution[],
): (palette: ChartThemePalette) => EChartsCoreOption {
  const usePoints = metric.value === "points";
  const unit = usePoints ? "点" : "条";
  const seriesData = rows.map((r, idx) => ({
    name: distributionLabel(groupTitle, r.name),
    value: usePoints ? r.points : r.count,
    itemStyle: { color: CHART_COLORS[idx % CHART_COLORS.length] },
  }));
  return (palette) => ({
    backgroundColor: "transparent",
    tooltip: {
      trigger: "item",
      formatter: `{b}：{c} ${unit} ({d}%)`,
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      textStyle: { color: palette.text, fontSize: 12 },
    },
    legend: {
      bottom: 0,
      textStyle: { color: palette.muted, fontSize: 11 },
    },
    series: [
      {
        name: groupTitle,
        type: "pie",
        radius: ["42%", "68%"],
        center: ["50%", "44%"],
        avoidLabelOverlap: true,
        label: { show: false },
        data: seriesData,
      },
    ],
  });
}

const velocityColumns: DataTableColumns<Velocity> = [
  { title: "迭代", key: "sprintId", width: 180, ellipsis: { tooltip: true }, render: (r) => names.value[r.sprintId] ?? r.sprintId },
  { title: "承诺数量", key: "committedCount", width: 110, align: "right", render: (r) => renderNum(r.committedCount) },
  { title: "承诺点数", key: "committedPoints", width: 110, align: "right", render: (r) => renderNum(r.committedPoints) },
  { title: "完成数量", key: "completedCount", width: 110, align: "right", render: (r) => renderNum(r.completedCount) },
  { title: "完成点数", key: "completedPoints", width: 110, align: "right", render: (r) => renderNum(r.completedPoints) },
  { title: "结转数量", key: "carriedCount", width: 110, align: "right", render: (r) => renderNum(r.carriedCount) },
];

const throughputColumns: DataTableColumns<Throughput> = [
  { title: "周（起始日）", key: "week", width: 180 },
  { title: "完成数量", key: "completedCount", width: 130, align: "right", render: (r) => renderNum(r.completedCount) },
  { title: "完成点数", key: "completedPoints", width: 130, align: "right", render: (r) => renderNum(r.completedPoints) },
  { title: "未估点", key: "missingEstimate", width: 120, align: "right", render: (r) => renderNum(r.missingEstimate) },
];

const distributionGroups = computed(() => [
  {
    key: "kind",
    title: "按类型",
    rows: byKind.value,
    option: buildPieOption("按类型", byKind.value),
    columns: [
      { title: "类别", key: "name", width: 110, render: (r: Distribution) => distributionLabel("按类型", r.name) },
      { title: "数量", key: "count", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.count) },
      { title: "点数", key: "points", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.points) },
    ],
  },
  {
    key: "priority",
    title: "按优先级",
    rows: byPriority.value,
    option: buildPieOption("按优先级", byPriority.value),
    columns: [
      { title: "类别", key: "name", width: 110, render: (r: Distribution) => distributionLabel("按优先级", r.name) },
      { title: "数量", key: "count", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.count) },
      { title: "点数", key: "points", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.points) },
    ],
  },
  {
    key: "severity",
    title: "按严重度",
    rows: bySeverity.value,
    option: buildPieOption("按严重度", bySeverity.value),
    columns: [
      { title: "类别", key: "name", width: 110, render: (r: Distribution) => distributionLabel("按严重度", r.name) },
      { title: "数量", key: "count", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.count) },
      { title: "点数", key: "points", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.points) },
    ],
  },
  {
    key: "status",
    title: "按状态",
    rows: byStatus.value,
    option: buildPieOption("按状态", byStatus.value),
    columns: [
      { title: "状态", key: "name", width: 110, render: (r: Distribution) => distributionLabel("按状态", r.name) },
      { title: "数量", key: "count", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.count) },
      { title: "点数", key: "points", width: 80, align: "right" as const, render: (r: Distribution) => renderNum(r.points) },
    ],
  },
]);

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const [v, t, d, s] = await Promise.all([
      kbApi.reports.velocity(pid.value),
      kbApi.reports.throughput(pid.value, { from: "2020-01-01", to: "2099-12-31" }),
      kbApi.reports.distribution(pid.value),
      kbApi.sprints.list(pid.value),
    ]);
    velocity.value = v.sprints;
    throughput.value = t.points;
    byKind.value = d.byKind;
    byPriority.value = d.byPriority;
    bySeverity.value = d.bySeverity;
    byStatus.value = d.byStatus ?? [];
    missing.value = d.missingEstimate;
    names.value = Object.fromEntries(s.sprints.map((x) => [x.id, x.name]));
  } catch (e) {
    error.value = e instanceof Error ? e.message : "读取报表失败";
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="项目报表" subtitle="交付度量 · ECharts 可视化图表与数据表双视图">
        <template #extra>
          <n-flex align="center" :size="10" wrap>
            <n-button-group size="small" data-testid="report-metric-toggle">
              <n-button :type="metric === 'count' ? 'primary' : 'default'" @click="metric = 'count'">按条目</n-button>
              <n-button data-testid="report-metric-points" :type="metric === 'points' ? 'primary' : 'default'" @click="metric = 'points'">按点数</n-button>
            </n-button-group>
            <n-button-group size="small" data-testid="report-view-mode">
              <n-button :type="viewMode === 'both' ? 'primary' : 'default'" @click="viewMode = 'both'">图+表</n-button>
              <n-button data-testid="report-mode-chart" :type="viewMode === 'chart' ? 'primary' : 'default'" @click="viewMode = 'chart'">仅图表</n-button>
              <n-button data-testid="report-mode-table" :type="viewMode === 'table' ? 'primary' : 'default'" @click="viewMode = 'table'">仅数据表</n-button>
            </n-button-group>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新项目报表" :loading="loading" @click="load">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载项目报表
            </n-tooltip>
          </n-flex>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="error" type="error" :title="error">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>
      <n-alert v-if="missing" type="warning" :title="`${missing} 条条目没有估点，点数口径按 0 计算`" data-testid="missing-estimate" />

      <n-skeleton v-if="loading && !velocity.length && !throughput.length && !byKind.length" text :repeat="6" />

      <template v-else>
        <n-grid cols="1 s:2 l:4" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="累计完成（按条目）">
                <template #default><n-number-animation :from="0" :to="totalCompletedCount" :duration="300" /> 条</template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">全周期已完成条目</n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="累计完成（按点数）">
                <template #default><n-number-animation :from="0" :to="totalCompletedPoints" :duration="300" /> 点</template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">已估点条目合计</n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="迭代均速（按条目）">
                <template #default><n-number-animation :from="0" :to="avgVelocityCount" :duration="300" /> 条/迭代</template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">统计 {{ velocity.length }} 个已完成迭代</n-text>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card class="kpi-card">
              <n-statistic label="未估点条目">
                <template #default><n-number-animation :from="0" :to="missing" :duration="300" /> 条</template>
              </n-statistic>
              <n-text depth="3" style="font-size: 12px">点数口径中记为 0</n-text>
            </n-card>
          </n-grid-item>
        </n-grid>

        <n-card title="迭代速度">
          <EmptyState v-if="!velocity.length" description="暂无已完成迭代" size="small" />
          <n-space v-else vertical :size="12">
            <EChartBox
              v-if="viewMode !== 'table'"
              :build-option="velocityOptionBuilder"
              :height="240"
              test-id="chart-velocity"
              aria-label="迭代速度柱状图"
            />
            <n-data-table
              v-if="viewMode !== 'chart'"
              data-testid="report-velocity"
              :loading="loading"
              :columns="velocityColumns"
              :data="velocity"
              :row-key="(r: Velocity) => r.sprintId"
              :scroll-x="730"
            />
          </n-space>
        </n-card>

        <n-card title="每周吞吐">
          <EmptyState v-if="!throughput.length" description="暂无已完成条目" size="small" />
          <n-space v-else vertical :size="12">
            <EChartBox
              v-if="viewMode !== 'table'"
              :build-option="throughputOptionBuilder"
              :height="230"
              test-id="chart-throughput"
              aria-label="每周吞吐柱状图"
            />
            <n-data-table
              v-if="viewMode !== 'chart'"
              data-testid="report-throughput"
              :loading="loading"
              :columns="throughputColumns"
              :data="throughput"
              :pagination="throughput.length > 12 ? { pageSize: 12 } : false"
              :row-key="(r: Throughput) => r.week"
              :scroll-x="560"
            />
          </n-space>
        </n-card>

        <n-grid cols="1 m:2" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item v-for="group in distributionGroups" :key="group.title">
            <n-card :title="group.title" style="height: 100%">
              <EmptyState v-if="!group.rows.length" description="暂无分布数据" size="small" />
              <n-space v-else vertical :size="10">
                <EChartBox
                  v-if="viewMode !== 'table'"
                  :build-option="group.option"
                  :height="220"
                  :test-id="`chart-dist-${group.key}`"
                  :aria-label="`${group.title}分布图`"
                />
                <n-data-table
                  v-if="viewMode !== 'chart'"
                  :loading="loading"
                  :columns="group.columns"
                  :data="group.rows"
                  :row-key="(r: Distribution) => r.name"
                  :scroll-x="270"
                />
              </n-space>
            </n-card>
          </n-grid-item>
        </n-grid>
      </template>
    </n-space>
  </KbPageShell>
</template>
