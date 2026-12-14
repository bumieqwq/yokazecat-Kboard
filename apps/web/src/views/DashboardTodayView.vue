<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMessage } from "naive-ui";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { DashboardItem, DashboardToday, Project } from "../api/types";
import EmptyState from "../components/EmptyState.vue";
import { renderOptionWithTooltip } from "../utils/selectHelpers";

const router = useRouter();
const message = useMessage();

const loading = ref(false);
const error = ref("");
const data = ref<DashboardToday | null>(null);
const projects = ref<Project[]>([]);
const selectedProjectId = ref<string | null>(null);
const movingKey = ref("");

const priorityLabels: Record<number, string> = { 0: "无", 1: "紧急", 2: "高", 3: "中", 4: "低" };
const priorityType = (p: number): "error" | "warning" | "info" | "default" =>
  p === 1 ? "error" : p === 2 ? "warning" : p === 3 ? "info" : "default";

const projectOptions = computed(() =>
  projects.value.map((p) => ({ label: p.name, value: p.id })),
);

const selectedProjectLabel = computed(
  () => projectOptions.value.find((opt) => opt.value === selectedProjectId.value)?.label ?? "",
);

const totalFocused = computed(() => {
  if (!data.value) return 0;
  const s = data.value.summary;
  return s.overdueCount + s.dueTodayCount + s.dueWeekCount + s.inProgressCount + s.highPriorityCount;
});

const sections = computed<
  Array<{
    id: string;
    title: string;
    subtitle: string;
    tagType: "error" | "warning" | "info" | "default" | "success";
    items: DashboardItem[];
  }>
>(() => {
  if (!data.value) return [];
  return [
    {
      id: "overdue",
      title: "已超期",
      subtitle: "截止日期早于今日且未完成",
      tagType: "error",
      items: data.value.groups.overdue,
    },
    {
      id: "dueToday",
      title: "今日到期",
      subtitle: `截止于 ${data.value.date}`,
      tagType: "warning",
      items: data.value.groups.dueToday,
    },
    {
      id: "inProgress",
      title: "进行中",
      subtitle: "所有活跃项目当前处于进行中状态的条目",
      tagType: "info",
      items: data.value.groups.inProgress,
    },
    {
      id: "dueThisWeek",
      title: "本周到期",
      subtitle: "未来 6 天内到期的待办条目",
      tagType: "default",
      items: data.value.groups.dueThisWeek,
    },
    {
      id: "highPriority",
      title: "高优先级",
      subtitle: "紧急与高优先级的未关闭条目",
      tagType: "error",
      items: data.value.groups.highPriority,
    },
  ];
});

async function load(refresh = false): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const [todayRes, projRes] = await Promise.all([
      kbApi.dashboard.today({
        refresh,
        projectId: selectedProjectId.value,
      }),
      projects.value.length ? Promise.resolve({ projects: projects.value }) : kbApi.projects.list(),
    ]);
    data.value = todayRes;
    projects.value = projRes.projects.filter((p) => p.state === "active");
  } catch (cause: unknown) {
    error.value = cause instanceof Error ? cause.message : "读取今日聚焦工作台失败";
  } finally {
    loading.value = false;
  }
}

function openItem(item: DashboardItem): void {
  void router.push({ path: `/projects/${item.projectId}/list`, query: { item: item.key } });
}

function statusOptionsFor(projectId: string): Array<{ label: string; value: string }> {
  return (data.value?.projectStatuses[projectId] ?? []).map((s) => ({ label: s.name, value: s.id }));
}

async function quickMove(item: DashboardItem, nextStatusId: string): Promise<void> {
  if (nextStatusId === item.statusId) return;
  const keyTag = `${item.projectId}:${item.key}`;
  movingKey.value = keyTag;
  try {
    await kbApi.items.move(item.projectId, item.key, { statusId: nextStatusId });
    message.success(`已更新 ${item.key} 状态`);
    await load(true);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新状态失败");
  } finally {
    movingKey.value = "";
  }
}

onMounted(() => {
  void load(false);
});
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="今日聚焦" :subtitle="data ? `${data.date} · 聚合 ${data.summary.activeProjects} 个活跃项目` : '跨项目今日待办与高优聚焦工作台'">
        <template #extra>
          <n-flex align="center" :size="10" wrap>
            <n-select
              v-model:value="selectedProjectId"
              :consistent-menu-width="false"
              :render-option="renderOptionWithTooltip"
              :title="selectedProjectLabel"
              size="small"
              clearable
              placeholder="全部活跃项目"
              style="width: 208px"
              data-testid="dashboard-project-filter"
              :options="projectOptions"
              @update:value="load(true)"
            />
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新今日聚焦" data-testid="dashboard-refresh-button" :loading="loading" @click="load(true)">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新聚合全部活跃项目
            </n-tooltip>
          </n-flex>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="error" type="error" :title="error">
        <n-button size="small" @click="load(true)">重试</n-button>
      </n-alert>

      <n-alert
        v-if="data?.warnings.length"
        type="warning"
        :title="`部分项目读取异常（${data.warnings.length} 个）`"
      >
        {{ data.warnings.map((w) => `${w.projectName}：${w.reason}`).join("；") }}
      </n-alert>

      <n-skeleton v-if="loading && !data" text :repeat="6" />

      <template v-else-if="data">
        <n-grid cols="2 s:3 m:5" responsive="screen" :x-gap="14" :y-gap="14" data-testid="dashboard-kpis">
          <n-grid-item>
            <n-card size="small" class="kpi-card">
              <n-statistic label="已超期">
                <n-text :type="data.summary.overdueCount > 0 ? 'error' : 'default'" strong>
                  {{ data.summary.overdueCount }} 条
                </n-text>
              </n-statistic>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small" class="kpi-card">
              <n-statistic label="今日到期">
                <n-text :type="data.summary.dueTodayCount > 0 ? 'warning' : 'default'" strong>
                  {{ data.summary.dueTodayCount }} 条
                </n-text>
              </n-statistic>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small" class="kpi-card">
              <n-statistic label="本周到期">
                <n-text strong>{{ data.summary.dueWeekCount }} 条</n-text>
              </n-statistic>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small" class="kpi-card">
              <n-statistic label="进行中">
                <n-text type="info" strong>{{ data.summary.inProgressCount }} 条</n-text>
              </n-statistic>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small" class="kpi-card">
              <n-statistic label="高优先级">
                <n-text strong>{{ data.summary.highPriorityCount }} 条</n-text>
              </n-statistic>
            </n-card>
          </n-grid-item>
        </n-grid>

        <EmptyState
          v-if="totalFocused === 0"
          description="今日暂无待聚焦任务"
          detail="所有活跃项目中没有超期、近期到期、进行中或高优条目，可以前往项目列表规划新任务。"
          action-label="前往项目列表"
          action-type="primary"
          @action="router.push('/')"
        />

        <n-grid v-else cols="1 l:2" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item
            v-for="(section, idx) in sections"
            :key="section.id"
            :span="idx === sections.length - 1 && sections.length % 2 === 1 ? '1 l:2' : 1"
          >
            <n-card size="small" :data-testid="`dashboard-section-${section.id}`" style="height: 100%">
              <template #header>
                <n-flex align="center" :size="8">
                  <n-text strong>{{ section.title }}</n-text>
                  <n-tag size="small" round :bordered="false" :type="section.items.length ? section.tagType : 'default'">
                    {{ section.items.length }}
                  </n-tag>
                </n-flex>
              </template>
              <template #header-extra>
                <n-text depth="3" style="font-size: 12px">{{ section.subtitle }}</n-text>
              </template>

              <n-empty v-if="!section.items.length" size="small" description="当前分组暂无条目" style="padding: 16px 0" />
              <n-list v-else class="kb-dashboard-list" :show-divider="true" size="small">
                <n-list-item
                  v-for="item in section.items"
                  :key="`${section.id}-${item.projectId}-${item.key}`"
                  :data-testid="`dashboard-item-${section.id}-${item.key}`"
                >
                  <n-flex align="center" justify="space-between" :size="10" :wrap="false" style="width: 100%; min-width: 0">
                    <n-flex align="center" :size="8" :wrap="false" style="min-width: 0; flex: 1; overflow: hidden">
                      <n-badge dot :color="item.projectColor" />
                      <n-tag size="tiny" :bordered="false" style="flex-shrink: 0">{{ item.projectName }}</n-tag>
                      <n-button
                        text
                        size="small"
                        type="primary"
                        style="flex-shrink: 0"
                        :data-testid="`dashboard-open-${section.id}-${item.key}`"
                        @click="openItem(item)"
                      >
                        {{ item.key }}
                      </n-button>
                      <n-button
                        text
                        size="small"
                        class="kb-dashboard-title-btn"
                        @click="openItem(item)"
                      >
                        <n-ellipsis :line-clamp="1" tooltip>{{ item.title }}</n-ellipsis>
                      </n-button>
                    </n-flex>

                    <n-flex align="center" :size="6" :wrap="false" style="flex: 0 0 auto">
                      <n-tag
                        v-if="item.priority > 0"
                        size="tiny"
                        :bordered="false"
                        :type="priorityType(item.priority)"
                        style="width: 44px; justify-content: center"
                      >
                        {{ priorityLabels[item.priority] }}
                      </n-tag>
                      <span v-else style="width: 44px; display: inline-block" />
                      <n-text depth="3" style="font-size: 12px; font-variant-numeric: tabular-nums; width: 42px; text-align: right">
                        {{ item.dueDate ? item.dueDate.slice(5) : "—" }}
                      </n-text>
                      <n-select
                        size="tiny"
                        style="width: 102px"
                        aria-label="切换状态"
                        :consistent-menu-width="false"
                        :value="item.statusId"
                        :options="statusOptionsFor(item.projectId)"
                        :loading="movingKey === `${item.projectId}:${item.key}`"
                        :data-testid="`dashboard-status-${section.id}-${item.key}`"
                        @update:value="quickMove(item, $event)"
                      />
                    </n-flex>
                  </n-flex>
                </n-list-item>
              </n-list>
            </n-card>
          </n-grid-item>
        </n-grid>
      </template>
    </n-space>
  </KbPageShell>
</template>
