<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { ItemKind, Priority, RecurringFrequency, RecurringRule } from "../api/types";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{
  projectId: string;
  statuses: Array<{ id: string; name: string }>;
}>();

const message = useMessage();
const rules = ref<RecurringRule[]>([]);
const loading = ref(false);
const loadError = ref("");

const modalOpen = ref(false);
const editing = ref<RecurringRule | null>(null);
const saving = ref(false);
const runningId = ref("");
const togglingId = ref("");

const formName = ref("");
const formFrequency = ref<RecurringFrequency>("weekly");
const formInterval = ref(1);
const formDayOfWeek = ref<number | null>(1);
const formDayOfMonth = ref<number | null>(1);
const formTitleTemplate = ref("");
const formKind = ref<ItemKind>("task");
const formStatusId = ref("backlog");
const formPriority = ref<Priority>(0);
const formBody = ref("");
const formChecklist = ref<string[]>([]);

const frequencyOptions = [
  { label: "每天", value: "daily" },
  { label: "每周", value: "weekly" },
  { label: "每月", value: "monthly" },
  { label: "完成后生成下一期", value: "after_complete" },
];

const frequencyLabels: Record<RecurringFrequency, string> = {
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
  after_complete: "完成后触发",
};

const weekdayOptions = [
  { label: "周日", value: 0 },
  { label: "周一", value: 1 },
  { label: "周二", value: 2 },
  { label: "周三", value: 3 },
  { label: "周四", value: 4 },
  { label: "周五", value: 5 },
  { label: "周六", value: 6 },
];

const kindOptions = [
  { label: "任务", value: "task" },
  { label: "缺陷", value: "bug" },
  { label: "功能", value: "feature" },
  { label: "用户故事", value: "story" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];

const priorityOptions = [
  { label: "无", value: 0 },
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
];

const statusSelectOptions = computed(() =>
  props.statuses.length
    ? props.statuses.map((s) => ({ label: s.name, value: s.id }))
    : [
        { label: "待排期", value: "backlog" },
        { label: "待开始", value: "unstarted" },
        { label: "进行中", value: "started" },
        { label: "已完成", value: "completed" },
      ],
);

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const res = await kbApi.recurring.list(props.projectId);
    rules.value = res.rules;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取周期任务规则失败";
  } finally {
    loading.value = false;
  }
}

onMounted(() => { void load(); });
watch(() => props.projectId, () => { void load(); });

function openCreate(): void {
  editing.value = null;
  formName.value = "";
  formFrequency.value = "weekly";
  formInterval.value = 1;
  formDayOfWeek.value = 1;
  formDayOfMonth.value = 1;
  formTitleTemplate.value = "";
  formKind.value = "task";
  formStatusId.value = props.statuses[0]?.id ?? "backlog";
  formPriority.value = 0;
  formBody.value = "";
  formChecklist.value = [];
  modalOpen.value = true;
}

function openEdit(rule: RecurringRule): void {
  editing.value = rule;
  formName.value = rule.name;
  formFrequency.value = rule.frequency;
  formInterval.value = rule.intervalValue;
  formDayOfWeek.value = rule.dayOfWeek;
  formDayOfMonth.value = rule.dayOfMonth;
  formTitleTemplate.value = rule.titleTemplate;
  formKind.value = rule.kind;
  formStatusId.value = rule.statusId;
  formPriority.value = rule.priority;
  formBody.value = rule.body;
  formChecklist.value = [...rule.checklist];
  modalOpen.value = true;
}

async function saveRule(): Promise<void> {
  if (!formName.value.trim() || !formTitleTemplate.value.trim()) {
    message.error("请填写规则名称和标题模板");
    return;
  }
  saving.value = true;
  const checklist = formChecklist.value.map((item) => item.trim()).filter(Boolean);
  const payload = {
    name: formName.value.trim(),
    frequency: formFrequency.value,
    intervalValue: Math.max(1, formInterval.value || 1),
    dayOfWeek: formFrequency.value === "weekly" ? formDayOfWeek.value : null,
    dayOfMonth: formFrequency.value === "monthly" ? formDayOfMonth.value : null,
    titleTemplate: formTitleTemplate.value.trim(),
    kind: formKind.value,
    statusId: formStatusId.value,
    priority: formPriority.value,
    body: formBody.value,
    checklist,
  };
  try {
    if (editing.value) {
      await kbApi.recurring.patch(props.projectId, editing.value.id, payload);
      message.success("周期规则已更新");
    } else {
      await kbApi.recurring.create(props.projectId, payload);
      message.success("周期规则已创建");
    }
    modalOpen.value = false;
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存周期规则失败");
  } finally {
    saving.value = false;
  }
}

async function toggleEnabled(rule: RecurringRule, enabled: boolean): Promise<void> {
  togglingId.value = rule.id;
  try {
    await kbApi.recurring.patch(props.projectId, rule.id, { enabled });
    rule.enabled = enabled;
    message.success(enabled ? "周期规则已启用" : "周期规则已暂停");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新状态失败");
  } finally {
    togglingId.value = "";
  }
}

async function runNow(rule: RecurringRule): Promise<void> {
  runningId.value = rule.id;
  try {
    const res = await kbApi.recurring.runNow(props.projectId, rule.id);
    message.success(`已生成条目 ${res.item.key}：${res.item.title}`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "立即生成失败");
  } finally {
    runningId.value = "";
  }
}

async function removeRule(rule: RecurringRule): Promise<void> {
  try {
    await kbApi.recurring.delete(props.projectId, rule.id);
    message.success("周期规则已删除");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除周期规则失败");
  }
}

function scheduleSummary(rule: RecurringRule): string {
  if (rule.frequency === "after_complete") {
    return rule.sourceItemKey ? `完成 ${rule.sourceItemKey} 后自动生成` : "完成后自动生成";
  }
  const unit = rule.frequency === "daily" ? "天" : rule.frequency === "weekly" ? "周" : "月";
  const base = rule.intervalValue > 1 ? `每 ${rule.intervalValue} ${unit}` : frequencyLabels[rule.frequency];
  if (rule.frequency === "weekly" && rule.dayOfWeek !== null) {
    const dow = weekdayOptions.find((w) => w.value === rule.dayOfWeek)?.label ?? "";
    return `${base} ${dow}`;
  }
  if (rule.frequency === "monthly" && rule.dayOfMonth !== null) {
    return `${base} ${rule.dayOfMonth} 日`;
  }
  return base;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}
</script>

<template>
  <n-card style="margin-top: 8px">
    <template #header>
      <div class="card-header-stack">
        <span class="card-header-title">周期性任务规则</span>
        <n-text depth="3" class="card-header-sub">
          按天、周、月或「完成后」自动生成下一期条目并重置检查清单，标题支持 <code class="inline-code" v-pre>{{date}}</code> 与 <code class="inline-code" v-pre>{{week}}</code>。
        </n-text>
      </div>
    </template>
    <template #header-extra>
      <n-button
        data-testid="recurring-create-button"
        aria-label="新建周期规则"
        type="primary"
        @click="openCreate"
      >
        <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
        新建周期规则
      </n-button>
    </template>

    <n-alert v-if="loadError" type="error" :title="loadError" style="margin-bottom: 12px">
      <n-button size="small" @click="load">重试</n-button>
    </n-alert>

    <n-skeleton v-if="loading && !rules.length" text :repeat="3" />
    <EmptyState
      v-else-if="!rules.length"
      description="还没有周期性任务规则"
      detail="适合周报整理、例行巡检、版本回归等重复性工作。"
      action-label="新建周期规则"
      action-type="primary"
      size="small"
      @action="openCreate"
    />
    <n-list v-else :show-divider="true">
      <n-list-item v-for="rule in rules" :key="rule.id" :data-testid="`recurring-row-${rule.id}`">
        <n-flex align="center" justify="space-between" :size="12" wrap>
          <n-space vertical :size="4">
            <n-flex align="center" :size="8" wrap>
              <strong>{{ rule.name }}</strong>
              <n-tag size="small" :bordered="false" type="info">{{ scheduleSummary(rule) }}</n-tag>
              <n-tag v-if="rule.checklist.length" size="small" :bordered="false">
                清单 {{ rule.checklist.length }} 项
              </n-tag>
            </n-flex>
            <n-flex align="center" :size="12" wrap class="recurring-meta-row">
              <n-text depth="3" style="font-size: 12px">标题模板：{{ rule.titleTemplate }}</n-text>
              <n-text v-if="rule.nextRunAt" depth="3" style="font-size: 12px">
                下次触发：{{ formatTime(rule.nextRunAt) }}
              </n-text>
              <n-text v-if="rule.lastRunAt" depth="3" style="font-size: 12px">
                上次触发：{{ formatTime(rule.lastRunAt) }}
              </n-text>
            </n-flex>
          </n-space>

          <n-flex align="center" :size="8">
            <n-button
              size="small"
              secondary
              :loading="runningId === rule.id"
              :data-testid="`recurring-run-${rule.id}`"
              aria-label="立即生成一条周期条目"
              @click="runNow(rule)"
            >
              <template #icon><KbIcon name="iconoven:play" :size="14" /></template>
              立即生成
            </n-button>
            <n-button size="small" secondary @click="openEdit(rule)">编辑</n-button>
            <n-switch
              :data-testid="`recurring-toggle-${rule.id}`"
              :aria-label="`切换周期规则 ${rule.name}`"
              :loading="togglingId === rule.id"
              :value="rule.enabled"
              @update:value="toggleEnabled(rule, $event)"
            />
            <n-popconfirm positive-text="删除规则" negative-text="取消" @positive-click="removeRule(rule)">
              <template #trigger>
                <n-button size="small" quaternary type="error">删除</n-button>
              </template>
              确定删除周期规则“{{ rule.name }}”？已生成的历史条目不受影响。
            </n-popconfirm>
          </n-flex>
        </n-flex>
      </n-list-item>
    </n-list>

    <n-modal
      :show="modalOpen"
      preset="card"
      :title="editing ? '编辑周期任务规则' : '新建周期任务规则'"
      class="rule-modal"
      :mask-closable="!saving"
      @update:show="modalOpen = $event"
    >
      <n-form label-placement="top" @submit.prevent="saveRule">
        <n-grid cols="1 m:2" responsive="screen" :x-gap="12">
          <n-grid-item>
            <n-form-item label="规则名称" required>
              <n-input
                data-testid="recurring-name-input"
                v-model:value="formName"
                placeholder="例如：每周技术复盘"
              />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="重复频率" required>
              <n-select
                data-testid="recurring-frequency-select"
                v-model:value="formFrequency"
                :consistent-menu-width="false"
                :options="frequencyOptions"
              />
            </n-form-item>
          </n-grid-item>
        </n-grid>

        <n-grid v-if="formFrequency !== 'after_complete'" cols="1 m:2" responsive="screen" :x-gap="12">
          <n-grid-item>
            <n-form-item label="间隔步长">
              <n-input-number v-model:value="formInterval" :min="1" :max="365" style="width: 100%" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item v-if="formFrequency === 'weekly'">
            <n-form-item label="触发星期">
              <n-select v-model:value="formDayOfWeek" :consistent-menu-width="false" :options="weekdayOptions" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item v-else-if="formFrequency === 'monthly'">
            <n-form-item label="每月第几日（1–31）">
              <n-input-number v-model:value="formDayOfMonth" :min="1" :max="31" style="width: 100%" />
            </n-form-item>
          </n-grid-item>
        </n-grid>

        <n-form-item label="生成条目标题模板（支持 {{date}} / {{week}}）" required>
          <n-input
            data-testid="recurring-title-input"
            v-model:value="formTitleTemplate"
            placeholder="例如：周度巡检 {{week}}"
          />
        </n-form-item>

        <n-grid cols="1 m:3" responsive="screen" :x-gap="12">
          <n-grid-item>
            <n-form-item label="条目类型">
              <n-select v-model:value="formKind" :consistent-menu-width="false" :options="kindOptions" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="初始状态列">
              <n-select v-model:value="formStatusId" :consistent-menu-width="false" :options="statusSelectOptions" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="默认优先级">
              <n-select v-model:value="formPriority" :consistent-menu-width="false" :options="priorityOptions" />
            </n-form-item>
          </n-grid-item>
        </n-grid>

        <n-form-item label="默认描述">
          <n-input
            v-model:value="formBody"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            placeholder="每次生成新条目时预填的正文内容"
          />
        </n-form-item>

        <n-form-item label="重置检查清单（每次生成时全部重置为未完成）">
          <n-dynamic-input
            data-testid="recurring-checklist-input"
            v-model:value="formChecklist"
            placeholder="输入检查清单条目"
            :on-create="() => ''"
          />
        </n-form-item>

        <n-space justify="end" :size="12" style="margin-top: 8px">
          <n-button :disabled="saving" @click="modalOpen = false">取消</n-button>
          <n-button
            data-testid="recurring-save-button"
            type="primary"
            :loading="saving"
            @click="saveRule"
          >
            {{ editing ? "保存修改" : "创建周期规则" }}
          </n-button>
        </n-space>
      </n-form>
    </n-modal>
  </n-card>
</template>
