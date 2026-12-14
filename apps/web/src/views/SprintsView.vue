<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { useMessage, type DataTableColumns } from "naive-ui";
import { useRoute } from "vue-router";
import type { EChartsCoreOption } from "echarts/core";
import { kbApi } from "../api";
import type { BurndownDay as Day, ExportFormat, Sprint } from "../api/types";
import { webModules } from "../modules";
import { downloadExportFile } from "../utils/fileDownload";
import { useRealtime } from "../composables/useRealtime";
import { useTablePagination } from "../composables/useTablePagination";
import EmptyState from "../components/EmptyState.vue";
import EChartBox, { type ChartThemePalette } from "../components/EChartBox.vue";

const route = useRoute();
const message = useMessage();
const pid = computed(() => String(route.params.pid));
const sprints = ref<Sprint[]>([]);
const selected = ref<string | null>(null);
const days = ref<Day[]>([]);
const totals = ref<{ count: number; points: number; missingEstimate?: number } | null>(null);
const points = ref(false);
const burndownViewMode = ref<"chart" | "table">("chart");
const burndownPagination = useTablePagination(10, [10, 20, 50]);
const listLoading = ref(false);
const listError = ref("");
const burndownLoading = ref(false);
const burndownError = ref("");
const saving = ref(false);
const busyId = ref("");

const modal = ref(false);
const editing = ref("");
const name = ref("");
const startDate = ref<number | null>(null);
const endDate = ref<number | null>(null);
const goal = ref("");

const carrySprint = ref<Sprint | null>(null);
const carryTo = ref("");
const choices = computed(() => sprints.value.filter((s) => s.status === "planned" && s.id !== carrySprint.value?.id));

function toDateStr(ts: number | null): string | null {
  if (ts === null) return null;
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function fromDateStr(val: string | null | undefined): number | null {
  if (!val) return null;
  const ts = Date.parse(`${val.slice(0, 10)}T00:00:00`);
  return Number.isFinite(ts) ? ts : null;
}

const yTickSummary = computed(() => {
  const values = days.value.flatMap((d) =>
    points.value ? [d.remainingPoints, d.idealPoints] : [d.remainingCount, d.idealCount],
  );
  const rawMax = Math.max(1, ...values);
  const max = Math.max(2, rawMax % 2 === 0 ? rawMax : rawMax + 1);
  return [0, max / 2, max].map((v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)));
});

const burndownOptionBuilder = computed<(palette: ChartThemePalette) => EChartsCoreOption>(() => {
  const currentDays = days.value;
  const usePoints = points.value;
  const dates = currentDays.map((d) => d.date);
  const remaining = currentDays.map((d) => (usePoints ? d.remainingPoints : d.remainingCount));
  const ideal = currentDays.map((d) => (usePoints ? d.idealPoints : d.idealCount));
  const unit = usePoints ? "点" : "条";

  return (palette) => ({
    backgroundColor: "transparent",
    tooltip: {
      trigger: "axis",
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      textStyle: { color: palette.text, fontSize: 12 },
    },
    legend: {
      top: 0,
      right: 0,
      textStyle: { color: palette.muted, fontSize: 12 },
    },
    grid: { left: 44, right: 20, top: 34, bottom: 28 },
    xAxis: {
      type: "category",
      data: dates,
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
      {
        name: "理想剩余",
        type: "line",
        data: ideal,
        symbol: "none",
        lineStyle: { color: palette.ideal, width: 2, type: "dashed" },
        itemStyle: { color: palette.ideal },
      },
      {
        name: "实际剩余",
        type: "line",
        data: remaining,
        smooth: false,
        symbolSize: 6,
        lineStyle: { color: palette.primary, width: 3 },
        itemStyle: { color: palette.primary },
        areaStyle: { color: "rgba(57, 197, 187, 0.14)" },
      },
    ],
  });
});

const burndownTableColumns = computed<DataTableColumns<Day>>(() => [
  { title: "日期", key: "date", width: 130 },
  {
    title: points.value ? "实际剩余（点）" : "实际剩余（条）",
    key: "remaining",
    align: "right",
    render: (row) => h("span", { class: "num-cell" }, String(points.value ? row.remainingPoints : row.remainingCount)),
  },
  {
    title: points.value ? "理想剩余（点）" : "理想剩余（条）",
    key: "ideal",
    align: "right",
    render: (row) => {
      const val = points.value ? row.idealPoints : row.idealCount;
      return h("span", { class: "num-cell" }, String(Number(val.toFixed(1))));
    },
  },
]);

let hasAutoExpanded = false;

async function load(): Promise<void> {
  listLoading.value = true;
  listError.value = "";
  try {
    sprints.value = (await kbApi.sprints.list(pid.value)).sprints;
    if (!hasAutoExpanded && !selected.value && sprints.value.length > 0) {
      hasAutoExpanded = true;
      const target = sprints.value.find((s) => s.status === "active") ?? sprints.value[0];
      if (target) void expand(target.id);
    }
  } catch (e) {
    listError.value = e instanceof Error ? e.message : "读取迭代失败";
  } finally {
    listLoading.value = false;
  }
}

function openCreate(sprint?: Sprint): void {
  editing.value = sprint?.id ?? "";
  name.value = sprint?.name ?? "";
  startDate.value = fromDateStr(sprint?.startDate);
  endDate.value = fromDateStr(sprint?.endDate);
  goal.value = sprint?.goal ?? "";
  modal.value = true;
}

async function save(): Promise<void> {
  if (!name.value.trim()) {
    message.warning("请输入迭代名称");
    return;
  }
  if (startDate.value !== null && endDate.value !== null && endDate.value < startDate.value) {
    message.warning("结束日期不能早于开始日期");
    return;
  }
  saving.value = true;
  try {
    const payload = {
      name: name.value.trim(),
      startDate: toDateStr(startDate.value),
      endDate: toDateStr(endDate.value),
      goal: goal.value.trim() || null,
    };
    if (editing.value) await kbApi.sprints.patch(pid.value, editing.value, payload);
    else await kbApi.sprints.create(pid.value, payload);
    modal.value = false;
    message.success(editing.value ? "迭代已更新" : "迭代已创建");
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "保存迭代失败");
  } finally {
    saving.value = false;
  }
}

async function start(s: Sprint): Promise<void> {
  busyId.value = s.id;
  try {
    await kbApi.sprints.start(pid.value, s.id);
    message.success(`迭代“${s.name}”已开始`);
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "开始迭代失败");
  } finally {
    busyId.value = "";
  }
}

async function complete(): Promise<void> {
  const s = carrySprint.value;
  if (!s) return;
  busyId.value = s.id;
  try {
    await kbApi.sprints.complete(pid.value, s.id, carryTo.value || null);
    carrySprint.value = null;
    message.success(`迭代“${s.name}”已完成`);
    await load();
    if (selected.value === s.id) await fetchBurndown(s.id);
  } catch (e) {
    message.error(e instanceof Error ? e.message : "完成迭代失败");
  } finally {
    busyId.value = "";
  }
}

async function fetchBurndown(id: string): Promise<void> {
  burndownLoading.value = true;
  burndownError.value = "";
  try {
    const result = await kbApi.sprints.burndown(pid.value, id);
    days.value = result.days;
    totals.value = result.totals;
  } catch (e) {
    days.value = [];
    totals.value = null;
    burndownError.value = e instanceof Error ? e.message : "无法读取燃尽数据";
  } finally {
    burndownLoading.value = false;
  }
}

async function expand(id: string): Promise<void> {
  if (selected.value === id) {
    selected.value = null;
    days.value = [];
    totals.value = null;
    burndownError.value = "";
    return;
  }
  selected.value = id;
  days.value = [];
  totals.value = null;
  await fetchBurndown(id);
}

const exportEnabled = computed(() => webModules.isEnabled("mod.export"));
const sprintExportOptions = [
  { label: "导出 Markdown", key: "markdown" },
  { label: "导出 CSV", key: "csv" },
  { label: "导出 JSON", key: "json" },
];
async function exportSprint(sprint: Sprint, format: string): Promise<void> {
  try {
    const res = await kbApi.export.exportProject(pid.value, {
      format: format as ExportFormat,
      sprintId: sprint.id,
    });
    downloadExportFile(res);
    message.success(`已导出迭代「${sprint.name}」的 ${res.count} 条条目`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "导出迭代失败");
  }
}

onMounted(load);
useRealtime(pid.value, load);
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="迭代" subtitle="项目规划 · 管理迭代周期、目标与交付进度">
        <template #extra>
          <n-flex align="center" :size="10">
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新迭代列表" :loading="listLoading" @click="load">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载迭代列表
            </n-tooltip>
            <n-button data-testid="sprint-create-button" aria-label="新建迭代" type="primary" @click="openCreate()">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建迭代
            </n-button>
          </n-flex>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="listError" type="error" :title="listError">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-skeleton v-if="listLoading && !sprints.length" text :repeat="4" />
      <EmptyState
        v-else-if="!sprints.length && !listError"
        description="还没有迭代"
        detail="创建一个时间盒迭代，按周期跟踪交付与燃尽。"
        action-label="新建迭代"
        action-type="primary"
        @action="openCreate()"
      />

      <n-card v-for="s in sprints" :key="s.id" :data-testid="`sprint-row-${s.name}`">
        <n-flex align="center" justify="space-between" :size="12" wrap>
          <n-flex vertical :size="4" style="min-width: 0; flex: 1 1 360px">
            <n-flex align="center" :size="10" wrap>
              <n-button
                quaternary
                size="small"
                class="sprint-name"
                :aria-expanded="selected === s.id"
                @click="expand(s.id)"
              >
                <n-flex align="center" :size="6" :wrap="false" style="min-width: 0; max-width: 100%; overflow: hidden">
                  <KbIcon
                    name="iconoven:chevron-down"
                    :size="16"
                    class="sidebar-chevron"
                    :class="{ 'is-collapsed': selected !== s.id }"
                  />
                  <n-ellipsis :line-clamp="1" tooltip style="min-width: 0"><strong>{{ s.name }}</strong></n-ellipsis>
                </n-flex>
              </n-button>
              <n-tag size="small" :bordered="false" :type="s.status === 'active' ? 'success' : s.status === 'completed' ? 'info' : 'default'">
                {{ s.status === "active" ? "进行中" : s.status === "completed" ? "已完成" : "计划中" }}
              </n-tag>
              <n-text depth="3" style="font-size: 13px">
                {{ s.startDate?.slice(0, 10) ?? "未设开始" }} – {{ s.endDate?.slice(0, 10) ?? "未设结束" }}
              </n-text>
              <n-tag size="small" round :bordered="false">{{ s.itemCount }} 个成员 · {{ s.itemPoints ?? 0 }} 点</n-tag>
            </n-flex>
            <n-text v-if="s.goal" depth="3" style="font-size: 12px; padding-left: 10px">目标：{{ s.goal }}</n-text>
          </n-flex>

          <n-flex align="center" :size="8">
            <n-dropdown
              v-if="exportEnabled"
              trigger="click"
              :options="sprintExportOptions"
              @select="(fmt: string) => exportSprint(s, fmt)"
            >
              <n-button size="small" quaternary aria-label="导出迭代条目">
                <template #icon><KbIcon name="iconoven:download" :size="14" /></template>
                导出
              </n-button>
            </n-dropdown>
            <n-button size="small" quaternary @click="expand(s.id)">{{ selected === s.id ? "收起燃尽" : "查看燃尽" }}</n-button>
            <n-button size="small" secondary @click="openCreate(s)">编辑</n-button>
            <n-button v-if="s.status === 'planned'" size="small" type="primary" :loading="busyId === s.id" :data-testid="`sprint-start-${s.id}`" @click="start(s)">开始</n-button>
            <n-button
              v-if="s.status === 'active'"
              size="small"
              type="primary"
              :loading="busyId === s.id"
              :data-testid="`sprint-complete-${s.id}`"
              @click="carrySprint = s; carryTo = ''"
            >
              完成
            </n-button>
          </n-flex>
        </n-flex>

        <n-card v-if="selected === s.id" size="small" style="margin-top: 14px">
          <template #header>
            <n-flex align="center" :size="8" :wrap="false" class="sprint-chart-title">
              <n-text strong>燃尽图</n-text>
              <n-text depth="3">·</n-text>
              <n-ellipsis :line-clamp="1" tooltip>{{ s.name }}</n-ellipsis>
            </n-flex>
          </template>
          <template #header-extra>
            <n-flex align="center" :size="10" wrap>
              <n-button-group size="small">
                <n-button :type="burndownViewMode === 'chart' ? 'primary' : 'default'" @click="burndownViewMode = 'chart'">图表</n-button>
                <n-button data-testid="burndown-toggle-table" :type="burndownViewMode === 'table' ? 'primary' : 'default'" @click="burndownViewMode = 'table'">数据表</n-button>
              </n-button-group>
              <n-button-group size="small">
                <n-button :type="!points ? 'primary' : 'default'" @click="points = false">数量</n-button>
                <n-button data-testid="burndown-toggle-points" :type="points ? 'primary' : 'default'" @click="points = true">点数</n-button>
              </n-button-group>
            </n-flex>
          </template>

          <n-skeleton v-if="burndownLoading" text :repeat="4" />
          <div v-else-if="days.length && burndownViewMode === 'chart'" data-testid="burndown-chart">
            <EChartBox :build-option="burndownOptionBuilder" :height="250" aria-label="迭代燃尽折线图" />
            <span
              v-for="tick in yTickSummary"
              :key="`ytick-${tick}`"
              data-testid="burndown-y-tick"
              class="sr-only"
            >
              {{ tick }}
            </span>
          </div>
          <n-data-table
            v-else-if="days.length && burndownViewMode === 'table'"
            data-testid="burndown-data-table"
            size="small"
            :pagination="burndownPagination"
            :columns="burndownTableColumns"
            :data="days"
            :row-key="(row: Day) => row.date"
          />
          <EmptyState v-else :description="burndownError || '暂无燃尽数据；请检查迭代开始和结束日期'" size="small" />

          <div v-if="totals" class="approximation">
            <span>近似口径：按当前迭代成员与时间戳重建，中途移入移出会失真；新增条目会让剩余量上升</span>
            <n-tag size="small" :bordered="false">
              范围 {{ points ? totals.points : totals.count }}{{ points ? " 点" : " 条" }}
              <template v-if="totals.missingEstimate"> · {{ totals.missingEstimate }} 条未估点</template>
            </n-tag>
          </div>
        </n-card>
      </n-card>

      <n-modal v-model:show="modal" preset="card" :title="editing ? '编辑迭代' : '新建迭代'" class="create-dialog" :mask-closable="!saving">
        <n-form @submit.prevent="save">
          <n-form-item label="名称" required>
            <n-input v-model:value="name" data-testid="sprint-name-input" placeholder="例如：Sprint 12" />
          </n-form-item>
          <n-grid :cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="开始日期">
                <n-date-picker data-testid="sprint-start-date" v-model:value="startDate" type="date" clearable style="width: 100%" placeholder="选择开始日期" />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="结束日期">
                <n-date-picker data-testid="sprint-end-date" v-model:value="endDate" type="date" clearable style="width: 100%" placeholder="选择结束日期" />
              </n-form-item>
            </n-grid-item>
          </n-grid>
          <n-form-item label="目标">
            <n-input v-model:value="goal" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="本迭代核心交付目标" />
          </n-form-item>
          <n-space justify="end" :size="12" style="margin-top: 8px">
            <n-button :disabled="saving" @click="modal = false">取消</n-button>
            <n-button type="primary" :loading="saving" :disabled="!name.trim()" @click="save">保存</n-button>
          </n-space>
        </n-form>
      </n-modal>

      <n-modal :show="Boolean(carrySprint)" preset="card" title="完成迭代并结转未完成条目" class="create-dialog" :mask-closable="!busyId" @update:show="!$event && (carrySprint = null)">
        <n-form>
          <n-text depth="3" style="display: block; margin-bottom: 12px">
            即将完成迭代「{{ carrySprint?.name }}」，未关闭条目将自动结转至所选目标。
          </n-text>
          <n-form-item label="结转目标">
            <n-select
              data-testid="sprint-carry-select"
              :consistent-menu-width="false"
              v-model:value="carryTo"
              :options="[{ label: '待排期', value: '' }, ...choices.map((s) => ({ label: s.name, value: s.id }))]"
            />
          </n-form-item>
          <n-space justify="end" :size="12" style="margin-top: 8px">
            <n-button :disabled="Boolean(busyId)" @click="carrySprint = null">取消</n-button>
            <n-button type="primary" :loading="Boolean(busyId)" @click="complete">完成并结转</n-button>
          </n-space>
        </n-form>
      </n-modal>
    </n-space>
  </KbPageShell>
</template>
