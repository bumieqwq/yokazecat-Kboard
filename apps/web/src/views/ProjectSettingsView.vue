<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { kbApi } from "../api";
import type { AutomationActionType as ActionType, AutomationRule, CustomField, FieldType, ItemKind, ItemTemplate, Project } from "../api/types";
import { webModules } from "../modules";
import DeleteProjectModal from "../components/DeleteProjectModal.vue";
import EmptyState from "../components/EmptyState.vue";
import GithubSyncTabPanel from "../components/GithubSyncTabPanel.vue";
import RecurringTabPanel from "../components/RecurringTabPanel.vue";

interface RuleCondition { field: string; op: string; value: string }
interface RuleActionForm { type: ActionType; field: string; value: string }

const route = useRoute();
const router = useRouter();
const message = useMessage();
const pid = computed(() => String(route.params.pid));
const recurringEnabled = computed(() => webModules.isEnabled("mod.recurring"));
const githubSyncEnabled = computed(() => webModules.isEnabled("mod.github-sync"));
const activeTab = ref<"fields" | "automation" | "recurring" | "github" | "danger">("fields");
const currentProject = ref<Project | null>(null);
const deleteProjectOpen = ref(false);
const fields = ref<CustomField[]>([]);
const rules = ref<AutomationRule[]>([]);
const templates = ref<ItemTemplate[]>([]);
const statuses = ref<Array<{ id: string; name: string }>>([]);
const loading = ref(false);
const loadError = ref("");
const runningScheduled = ref(false);

const fieldModal = ref(false);
const editField = ref<CustomField | null>(null);
const fieldKey = ref("");
const fieldName = ref("");
const fieldType = ref<FieldType>("text");
const fieldOptions = ref<string[]>([]);
const fieldRequired = ref(false);
const fieldSaving = ref(false);

const ruleModal = ref(false);
const ruleName = ref("");
const ruleTrigger = ref("item.status_changed");
const ruleWithinHours = ref(24);
const ruleStaleDays = ref(7);
const ruleConditions = ref<RuleCondition[]>([]);
const ruleActions = ref<RuleActionForm[]>([{ type: "add_label", field: "", value: "" }]);
const ruleSaving = ref(false);
const togglingRuleId = ref("");

const templateName = ref("");
const templateTitle = ref("");
const templateBody = ref("");
const templateKind = ref<ItemKind>("task");
const templateFields = ref<Record<string, unknown>>({});
const templateSaving = ref(false);

const kindLabels: Record<string, string> = { task: "任务", bug: "缺陷", feature: "功能", story: "用户故事", chore: "维护", spike: "调研", doc: "文档" };
const typeOptions = [{ label: "文本", value: "text" }, { label: "数字", value: "number" }, { label: "单选", value: "select" }, { label: "日期", value: "date" }];
const triggerOptions = [
  { label: "条目创建时", value: "item.created" },
  { label: "状态变更时", value: "item.status_changed" },
  { label: "字段变更时", value: "item.field_changed" },
  { label: "临近截止时", value: "schedule.due_soon" },
  { label: "长期停滞时", value: "schedule.stale" },
];
const statusOptions = computed(() =>
  statuses.value.length
    ? statuses.value.map((s) => ({ label: s.name, value: s.id }))
    : [
        { label: "待排期", value: "backlog" },
        { label: "待开始", value: "unstarted" },
        { label: "进行中", value: "started" },
        { label: "已完成", value: "completed" },
      ],
);
const conditionFields = computed(() => [
  { label: "类型", value: "kind" },
  { label: "优先级", value: "priority" },
  { label: "严重度", value: "severity" },
  { label: "状态", value: "statusId" },
  ...fields.value.map((field) => ({ label: field.name, value: `custom.${field.key}` })),
]);
const conditionOps = [
  { label: "等于", value: "eq" },
  { label: "不等于", value: "neq" },
  { label: "大于", value: "gt" },
  { label: "大于等于", value: "gte" },
  { label: "小于", value: "lt" },
  { label: "小于等于", value: "lte" },
  { label: "包含", value: "in" },
];
const actionOptions = [
  { label: "设置优先级", value: "set_priority" },
  { label: "设置严重度", value: "set_severity" },
  { label: "设置字段", value: "set_field" },
  { label: "添加标签", value: "add_label" },
  { label: "添加评论", value: "comment" },
  { label: "移动到状态", value: "move_status" },
  { label: "加入活跃迭代", value: "set_sprint_active" },
  { label: "套用检查清单", value: "apply_template_checklist" },
];

const sortedFields = computed(() => [...fields.value].sort((a, b) => a.position - b.position));

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [projectData, fieldData, ruleData, templateData, boardData] = await Promise.all([
      kbApi.projects.get(pid.value).catch(() => null),
      kbApi.fields.list(pid.value),
      kbApi.automation.list(pid.value),
      kbApi.templates.list(pid.value),
      kbApi.board.get(pid.value).catch(() => ({ columns: [] })),
    ]);
    currentProject.value = projectData?.project ?? null;
    fields.value = fieldData.fields;
    rules.value = ruleData.rules;
    templates.value = templateData.templates;
    statuses.value = boardData.columns.map((c) => ({ id: c.id, name: c.name }));
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取项目设置失败";
  } finally {
    loading.value = false;
  }
}

onMounted(() => { void load(); });
watch(pid, () => { void load(); });

function openFieldCreate(): void {
  editField.value = null;
  fieldKey.value = "";
  fieldName.value = "";
  fieldType.value = "text";
  fieldOptions.value = [];
  fieldRequired.value = false;
  fieldModal.value = true;
}
function openFieldEdit(field: CustomField): void {
  editField.value = field;
  fieldKey.value = field.key;
  fieldName.value = field.name;
  fieldType.value = field.type;
  fieldOptions.value = [...field.options];
  fieldRequired.value = field.required;
  fieldModal.value = true;
}

async function saveField(): Promise<void> {
  const options = fieldType.value === "select" ? [...new Set(fieldOptions.value.map((value) => value.trim()).filter(Boolean))] : [];
  if (!fieldName.value.trim() || (!editField.value && !/^[a-z][a-z0-9_]{0,31}$/.test(fieldKey.value))) {
    message.error("请填写名称和有效字段 key（小写字母开头，含数字或下划线）");
    return;
  }
  if (fieldType.value === "select" && (!options.length || options.length > 50)) {
    message.error("单选字段需要 1–50 个不重复选项");
    return;
  }
  fieldSaving.value = true;
  try {
    if (editField.value) {
      await kbApi.fields.patch(pid.value, editField.value.id, {
        name: fieldName.value.trim(),
        type: fieldType.value,
        options,
        required: fieldRequired.value,
      });
    } else {
      await kbApi.fields.create(pid.value, {
        key: fieldKey.value,
        name: fieldName.value.trim(),
        type: fieldType.value,
        options,
        required: fieldRequired.value,
        position: fields.value.length,
      });
    }
    fieldModal.value = false;
    message.success(editField.value ? "字段已更新" : "字段已创建");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存字段失败");
  } finally {
    fieldSaving.value = false;
  }
}

async function deleteField(field: CustomField): Promise<void> {
  try {
    await kbApi.fields.delete(pid.value, field.id);
    message.success("字段已删除");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除字段失败");
  }
}

async function moveField(field: CustomField, delta: number): Promise<void> {
  const ordered = [...sortedFields.value];
  const index = ordered.findIndex((item) => item.id === field.id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= ordered.length) return;
  const currentField = ordered[index];
  const targetField = ordered[target];
  if (!currentField || !targetField) return;
  ordered[index] = targetField;
  ordered[target] = currentField;
  try {
    await Promise.all(ordered.map((item, position) => kbApi.fields.patch(pid.value, item.id, { position })));
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "调整字段顺序失败");
  }
}

function openRuleCreate(): void {
  ruleName.value = "";
  ruleTrigger.value = "item.status_changed";
  ruleWithinHours.value = 24;
  ruleStaleDays.value = 7;
  ruleConditions.value = [];
  ruleActions.value = [{ type: "add_label", field: "", value: "" }];
  ruleModal.value = true;
}
function addCondition(): void { ruleConditions.value.push({ field: "priority", op: "eq", value: "" }); }
function addAction(): void { if (ruleActions.value.length < 3) ruleActions.value.push({ type: "add_label", field: "", value: "" }); }
function onActionTypeChange(action: RuleActionForm, nextType: ActionType): void {
  action.type = nextType;
  action.field = "";
  if (nextType === "set_priority") action.value = "2";
  else if (nextType === "set_severity") action.value = "2";
  else if (nextType === "move_status") action.value = statusOptions.value[0]?.value ?? "started";
  else if (nextType === "set_sprint_active") action.value = "active";
  else action.value = "";
}

function serializeAction(action: RuleActionForm): AutomationRule["actions"][number] {
  if (action.type === "set_priority") return { type: action.type, priority: Number(action.value) };
  if (action.type === "set_severity") return { type: action.type, severity: Number(action.value) };
  if (action.type === "set_field") {
    const field = fields.value.find((entry) => entry.key === action.field);
    const value = field?.type === "number" ? Number(action.value) : action.value;
    return { type: action.type, field: action.field, value };
  }
  if (action.type === "add_label") return { type: action.type, label: action.value };
  if (action.type === "move_status") return { type: action.type, statusId: action.value };
  if (action.type === "set_sprint_active") return { type: action.type };
  if (action.type === "apply_template_checklist") {
    const items = action.value
      .split(/[\n,，]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    return { type: action.type, items };
  }
  return { type: action.type, body: action.value };
}

async function createRule(): Promise<void> {
  const invalidAction = ruleActions.value.some((action) => {
    if (action.type === "set_sprint_active") return false;
    if (action.type === "set_field") return !action.field || !action.value.trim();
    return !action.value.trim();
  });
  if (!ruleName.value.trim() || invalidAction) {
    message.error("请补全规则名称和动作内容");
    return;
  }
  ruleSaving.value = true;
  try {
    const condition = {
      all: ruleConditions.value
        .filter((item) => item.field && item.value.trim())
        .map((item) => {
          const numeric =
            ["priority", "severity", "estimatePts"].includes(item.field) ||
            (item.field.startsWith("custom.") && fields.value.find((field) => field.key === item.field.slice(7))?.type === "number");
          const parts = item.value.split(",").map((value) => value.trim()).filter(Boolean);
          const value = item.op === "in" ? parts.map((part) => (numeric ? Number(part) : part)) : numeric ? Number(item.value) : item.value;
          return { field: item.field, op: item.op, value };
        }),
      ...(ruleTrigger.value === "schedule.due_soon" ? { withinHours: Math.max(1, ruleWithinHours.value || 24) } : {}),
      ...(ruleTrigger.value === "schedule.stale" ? { staleDays: Math.max(1, ruleStaleDays.value || 7) } : {}),
    };
    await kbApi.automation.create(pid.value, {
      name: ruleName.value.trim(),
      trigger: ruleTrigger.value,
      condition,
      actions: ruleActions.value.map(serializeAction),
      enabled: true,
      position: rules.value.length,
    });
    ruleModal.value = false;
    message.success("自动化规则已创建");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建自动化规则失败");
  } finally {
    ruleSaving.value = false;
  }
}

async function runScheduledRules(): Promise<void> {
  runningScheduled.value = true;
  try {
    const res = await kbApi.automation.runScheduled(pid.value);
    message.success(
      res.matched > 0
        ? `定时规则执行完成：命中 ${res.matched} 个条目，执行 ${res.actionsRun} 个动作`
        : "已检查全部定时规则，当前无新增命中条目",
    );
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "执行定时规则失败");
  } finally {
    runningScheduled.value = false;
  }
}

async function toggleRule(rule: AutomationRule, enabled: boolean): Promise<void> {
  togglingRuleId.value = rule.id;
  try {
    await kbApi.automation.patch(pid.value, rule.id, { enabled });
    rule.enabled = enabled;
    message.success(enabled ? "规则已启用" : "规则已停用");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新规则状态失败");
  } finally {
    togglingRuleId.value = "";
  }
}

function actionSummary(action: AutomationRule["actions"][number]): string {
  if (action.type === "set_priority") return `优先级 → ${action.priority}`;
  if (action.type === "set_severity") return `严重度 → S${action.severity}`;
  if (action.type === "set_field") return `字段 ${action.field} → ${String(action.value ?? "")}`;
  if (action.type === "add_label") return `添加标签「${action.label ?? ""}」`;
  if (action.type === "move_status") {
    const name = statusOptions.value.find((s) => s.value === action.statusId)?.label ?? action.statusId ?? "";
    return `移动至「${name}」`;
  }
  if (action.type === "set_sprint_active") return "加入活跃迭代";
  if (action.type === "apply_template_checklist") {
    return `套用检查清单（${action.items?.length ?? 0} 项）`;
  }
  return "添加评论";
}

function triggerSummary(rule: AutomationRule): string {
  const base = triggerOptions.find((option) => option.value === rule.trigger)?.label ?? rule.trigger;
  if (rule.trigger === "schedule.due_soon" && rule.condition.withinHours) {
    return `${base}（${rule.condition.withinHours}h 内）`;
  }
  if (rule.trigger === "schedule.stale" && rule.condition.staleDays) {
    return `${base}（超 ${rule.condition.staleDays} 天）`;
  }
  return base;
}

async function deleteRule(rule: AutomationRule): Promise<void> {
  try {
    await kbApi.automation.delete(pid.value, rule.id);
    message.success("规则已删除");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除规则失败");
  }
}

async function createTemplate(): Promise<void> {
  if (!templateName.value.trim() || !templateTitle.value.trim()) {
    message.error("请填写模板名称和默认标题");
    return;
  }
  templateSaving.value = true;
  try {
    const fieldValues = Object.fromEntries(Object.entries(templateFields.value).filter(([, value]) => value !== null && value !== ""));
    await kbApi.templates.create(pid.value, {
      name: templateName.value.trim(),
      titlePattern: templateTitle.value.trim(),
      body: templateBody.value,
      kind: templateKind.value,
      fieldValues,
    });
    templateName.value = "";
    templateTitle.value = "";
    templateBody.value = "";
    templateFields.value = {};
    message.success("条目模板已创建");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建条目模板失败");
  } finally {
    templateSaving.value = false;
  }
}

async function deleteTemplate(template: ItemTemplate): Promise<void> {
  try {
    await kbApi.templates.delete(pid.value, template.id);
    message.success("模板已删除");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除模板失败");
  }
}

function dateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function handleProjectDeleted(): Promise<void> {
  await router.push("/");
}
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="项目设置" subtitle="项目配置 · 管理自定义字段、自动化、周期任务、GitHub 同步和条目模板">
        <template #extra>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新项目设置" :loading="loading" @click="load">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载项目配置
          </n-tooltip>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="loadError" type="error" :title="loadError" closable>
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-tabs v-model:value="activeTab" type="line">
        <n-tab-pane name="fields">
          <template #tab><span data-testid="settings-fields-tab">自定义字段与模板</span></template>
          <n-space vertical :size="16" style="padding-top: 8px">
            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">自定义字段</span>
                  <n-text depth="3" class="card-header-sub">字段 key 创建后固定，字段值在条目详情中编辑。</n-text>
                </div>
              </template>
              <template #header-extra>
                <n-button data-testid="field-create-button" aria-label="新建字段" type="primary" @click="openFieldCreate">
                  <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建字段
                </n-button>
              </template>

              <n-skeleton v-if="loading && !fields.length" text :repeat="3" />
              <EmptyState v-else-if="!fields.length" description="还没有自定义字段" size="small" />
              <n-list v-else :show-divider="true">
                <n-list-item v-for="field in sortedFields" :key="field.id" :data-testid="`field-row-${field.key}`">
                  <n-flex align="center" justify="space-between" :size="12" wrap>
                    <n-flex align="center" :size="8" wrap>
                      <strong>{{ field.name }}</strong>
                      <code class="inline-code">{{ field.key }}</code>
                      <n-tag size="small" :bordered="false">{{ ({ text: "文本", number: "数字", select: "单选", date: "日期" } as Record<string, string>)[field.type] }}</n-tag>
                      <n-tag v-if="field.required" size="small" :bordered="false" type="warning">必填</n-tag>
                      <n-text depth="3" style="font-size: 12px">排序 {{ field.position }}</n-text>
                      <n-text v-if="field.type === 'select'" depth="3" style="font-size: 12px">{{ field.options.join(" / ") }}</n-text>
                    </n-flex>
                    <n-flex align="center" :size="6">
                      <n-button size="small" quaternary :disabled="sortedFields[0]?.id === field.id" aria-label="上移" @click="moveField(field, -1)">上移</n-button>
                      <n-button size="small" quaternary :disabled="sortedFields[sortedFields.length - 1]?.id === field.id" aria-label="下移" @click="moveField(field, 1)">下移</n-button>
                      <n-button size="small" secondary @click="openFieldEdit(field)">编辑</n-button>
                      <n-popconfirm positive-text="删除字段" negative-text="取消" @positive-click="deleteField(field)">
                        <template #trigger>
                          <n-button size="small" quaternary type="error" :data-testid="`field-delete-${field.key}`">删除</n-button>
                        </template>
                        删除“{{ field.name }}”会同时清除所有条目中的字段值。
                      </n-popconfirm>
                    </n-flex>
                  </n-flex>
                </n-list-item>
              </n-list>
            </n-card>

            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">条目模板</span>
                  <n-text depth="3" class="card-header-sub">新建条目时可选择模板，预填标题、描述和字段。</n-text>
                </div>
              </template>
              <n-space vertical :size="16">
                <n-form label-placement="top" style="max-width: 820px">
                  <n-grid cols="1 m:3" responsive="screen" :x-gap="12">
                    <n-grid-item>
                      <n-form-item label="模板名称" required>
                        <n-input data-testid="template-name-input" v-model:value="templateName" placeholder="例如：缺陷上报模板" />
                      </n-form-item>
                    </n-grid-item>
                    <n-grid-item>
                      <n-form-item label="默认标题" required>
                        <n-input data-testid="template-title-input" v-model:value="templateTitle" placeholder="例如：[缺陷] " />
                      </n-form-item>
                    </n-grid-item>
                    <n-grid-item>
                      <n-form-item label="条目类型">
                        <n-select v-model:value="templateKind" :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]" />
                      </n-form-item>
                    </n-grid-item>
                  </n-grid>
                  <n-form-item label="默认描述">
                    <n-input v-model:value="templateBody" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="填写默认正文结构，例如复现步骤、预期结果" />
                  </n-form-item>
                  <n-grid v-if="fields.length" cols="1 m:2" responsive="screen" :x-gap="12">
                    <n-grid-item v-for="field in sortedFields" :key="field.key">
                      <n-form-item :label="`${field.name} 默认值`">
                        <n-input v-if="field.type === 'text'" :data-testid="`template-field-${field.key}`" :value="typeof templateFields[field.key] === 'string' ? templateFields[field.key] as string : ''" :placeholder="`${field.name} 默认值`" @update:value="templateFields[field.key] = $event" />
                        <n-input-number v-else-if="field.type === 'number'" style="width: 100%" :value="typeof templateFields[field.key] === 'number' ? templateFields[field.key] as number : null" :placeholder="`${field.name} 默认值`" @update:value="templateFields[field.key] = $event" />
                        <n-select v-else-if="field.type === 'select'" :consistent-menu-width="false" :value="typeof templateFields[field.key] === 'string' ? templateFields[field.key] as string : null" clearable :placeholder="`${field.name} 默认值`" :options="field.options.map((option) => ({ label: option, value: option }))" @update:value="templateFields[field.key] = $event" />
                        <n-date-picker v-else style="width: 100%" type="date" clearable :placeholder="`${field.name} 默认值`" :value="typeof templateFields[field.key] === 'string' && templateFields[field.key] ? new Date(`${templateFields[field.key]}T00:00:00`).getTime() : null" @update:value="templateFields[field.key] = $event ? dateOnly($event) : null" />
                      </n-form-item>
                    </n-grid-item>
                  </n-grid>
                  <n-button data-testid="template-create-button" secondary type="primary" :loading="templateSaving" @click="createTemplate">
                    创建条目模板
                  </n-button>
                </n-form>

                <n-divider style="margin: 4px 0" />

                <EmptyState v-if="!templates.length" description="还没有条目模板" size="small" />
                <n-list v-else :show-divider="true">
                  <n-list-item v-for="template in templates" :key="template.id">
                    <n-flex align="center" justify="space-between" :size="12" wrap>
                      <n-flex align="center" :size="10" wrap>
                        <strong>{{ template.name }}</strong>
                        <n-text depth="3">{{ template.titlePattern }}</n-text>
                        <n-tag size="small" :bordered="false">{{ kindLabels[template.kind] ?? template.kind }}</n-tag>
                      </n-flex>
                      <n-popconfirm positive-text="删除模板" negative-text="取消" @positive-click="deleteTemplate(template)">
                        <template #trigger>
                          <n-button size="small" quaternary type="error">删除模板</n-button>
                        </template>
                        确定删除“{{ template.name }}”？
                      </n-popconfirm>
                    </n-flex>
                  </n-list-item>
                </n-list>
              </n-space>
            </n-card>
          </n-space>
        </n-tab-pane>

        <n-tab-pane name="automation">
          <template #tab><span data-testid="settings-automation-tab">自动化</span></template>
          <n-card style="margin-top: 8px">
            <template #header>
              <div class="card-header-stack">
                <span class="card-header-title">自动化规则</span>
                <n-text depth="3" class="card-header-sub">每条规则最多执行三个动作；动作仅在触发时执行一轮。</n-text>
              </div>
            </template>
            <template #header-extra>
              <n-flex align="center" :size="8">
                <n-button
                  data-testid="automation-run-scheduled-button"
                  aria-label="立即执行定时规则"
                  secondary
                  :loading="runningScheduled"
                  @click="runScheduledRules"
                >
                  <template #icon><KbIcon name="iconoven:play" :size="16" /></template>
                  执行定时规则
                </n-button>
                <n-button data-testid="automation-create-button" aria-label="新建规则" type="primary" @click="openRuleCreate">
                  <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建规则
                </n-button>
              </n-flex>
            </template>

            <n-skeleton v-if="loading && !rules.length" text :repeat="3" />
            <EmptyState v-else-if="!rules.length" description="还没有自动化规则" size="small" />
            <n-list v-else :show-divider="true">
              <n-list-item v-for="rule in rules" :key="rule.id" :data-testid="`automation-row-${rule.id}`">
                <n-flex align="center" justify="space-between" :size="12" wrap>
                  <n-flex align="center" :size="10" wrap>
                    <strong>{{ rule.name }}</strong>
                    <n-tag size="small" :bordered="false" :type="rule.trigger.startsWith('schedule.') ? 'warning' : 'default'">
                      {{ triggerSummary(rule) }}
                    </n-tag>
                    <n-text depth="3" style="font-size: 13px">{{ rule.actions.map(actionSummary).join("；") || "无动作" }}</n-text>
                  </n-flex>
                  <n-flex align="center" :size="10">
                    <n-switch
                      :data-testid="`automation-toggle-${rule.id}`"
                      :aria-label="`切换规则 ${rule.name}`"
                      :loading="togglingRuleId === rule.id"
                      :value="rule.enabled"
                      @update:value="toggleRule(rule, $event)"
                    />
                    <n-popconfirm positive-text="删除规则" negative-text="取消" @positive-click="deleteRule(rule)">
                      <template #trigger>
                        <n-button size="small" quaternary type="error">删除</n-button>
                      </template>
                      确定删除“{{ rule.name }}”？
                    </n-popconfirm>
                  </n-flex>
                </n-flex>
              </n-list-item>
            </n-list>
          </n-card>
        </n-tab-pane>

        <n-tab-pane v-if="recurringEnabled" name="recurring">
          <template #tab><span data-testid="settings-recurring-tab">周期任务</span></template>
          <RecurringTabPanel :project-id="pid" :statuses="statuses" />
        </n-tab-pane>

        <n-tab-pane v-if="githubSyncEnabled" name="github">
          <template #tab><span data-testid="settings-github-tab">GitHub 同步</span></template>
          <GithubSyncTabPanel :project-id="pid" />
        </n-tab-pane>

        <n-tab-pane name="danger">
          <template #tab><span data-testid="settings-danger-tab">项目维护与删除</span></template>
          <n-space vertical :size="16" style="padding-top: 8px">
            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">删除项目</span>
                  <n-text depth="3" class="card-header-sub">永久移除本地项目目录、SQLite 数据库与附件，并清理关联的跨项目连线。</n-text>
                </div>
              </template>
              <n-flex align="center" justify="space-between" :size="16" wrap>
                <n-space vertical :size="4">
                  <n-text strong>{{ currentProject?.name ?? "当前项目" }}</n-text>
                  <n-text depth="3" style="font-size: 13px">
                    删除前可选择向保险库留存一份完整快照，以便误删后在「全量备份 → 项目保险库」恢复。
                  </n-text>
                </n-space>
                <n-button
                  data-testid="settings-delete-project-button"
                  type="error"
                  secondary
                  :disabled="!currentProject"
                  @click="deleteProjectOpen = true"
                >
                  <template #icon><KbIcon name="iconoven:trash" :size="16" /></template>
                  删除此项目
                </n-button>
              </n-flex>
            </n-card>
          </n-space>
        </n-tab-pane>
      </n-tabs>

      <DeleteProjectModal
        v-model:show="deleteProjectOpen"
        :project="currentProject"
        @deleted="handleProjectDeleted"
      />

      <n-modal :show="fieldModal" preset="card" :title="editField ? '编辑字段' : '新建字段'" class="settings-modal" :mask-closable="!fieldSaving" @update:show="fieldModal = $event">
        <n-form @submit.prevent="saveField">
          <n-form-item label="字段名称" required>
            <n-input data-testid="field-name-input" v-model:value="fieldName" placeholder="例如：需求来源" />
          </n-form-item>
          <n-form-item v-if="!editField" label="字段 key（小写字母、数字与下划线）" required>
            <n-input data-testid="field-key-input" v-model:value="fieldKey" placeholder="例如：source" />
          </n-form-item>
          <n-form-item v-else label="字段 key">
            <n-text depth="3"><code class="inline-code">{{ editField.key }}</code>（不可修改）</n-text>
          </n-form-item>
          <n-form-item label="类型">
            <n-select v-model:value="fieldType" :disabled="Boolean(editField)" :options="typeOptions" />
          </n-form-item>
          <n-form-item v-if="fieldType === 'select'" label="选项（1–50 项）" required>
            <n-dynamic-input data-testid="field-options-input" v-model:value="fieldOptions" :max="50" placeholder="输入选项值" :on-create="() => ''" />
          </n-form-item>
          <n-checkbox v-model:checked="fieldRequired">必填标记</n-checkbox>
          <n-space justify="end" :size="12" style="margin-top: 16px">
            <n-button :disabled="fieldSaving" @click="fieldModal = false">取消</n-button>
            <n-button data-testid="field-save-button" type="primary" :loading="fieldSaving" @click="saveField">保存字段</n-button>
          </n-space>
        </n-form>
      </n-modal>

      <n-modal :show="ruleModal" preset="card" title="新建自动化规则" class="rule-modal" :mask-closable="!ruleSaving" @update:show="ruleModal = $event">
        <n-form @submit.prevent="createRule">
          <n-form-item label="规则名称" required>
            <n-input data-testid="automation-name-input" v-model:value="ruleName" placeholder="例如：状态变更后加标签" />
          </n-form-item>
          <n-form-item label="触发条件">
            <n-select v-model:value="ruleTrigger" :options="triggerOptions" />
          </n-form-item>
          <n-form-item v-if="ruleTrigger === 'schedule.due_soon'" label="提前提醒窗口（小时）">
            <n-input-number v-model:value="ruleWithinHours" :min="1" :max="720" style="width: 100%" />
          </n-form-item>
          <n-form-item v-else-if="ruleTrigger === 'schedule.stale'" label="无更新停滞天数">
            <n-input-number v-model:value="ruleStaleDays" :min="1" :max="365" style="width: 100%" />
          </n-form-item>

          <n-card size="small" embedded style="margin-bottom: 14px">
            <template #header>
              <n-text strong style="font-size: 13px">筛选条件（可选，全部满足时触发）</n-text>
            </template>
            <template #header-extra>
              <n-button size="small" secondary @click="addCondition">添加条件</n-button>
            </template>
            <n-space vertical :size="8">
              <n-text v-if="!ruleConditions.length" depth="3" style="font-size: 12px">未设置条件时，每次触发均会执行动作。</n-text>
              <div v-for="(condition, index) in ruleConditions" :key="index" class="builder-row">
                <n-select v-model:value="condition.field" :consistent-menu-width="false" size="small" :options="conditionFields" placeholder="字段" />
                <n-select v-model:value="condition.op" :consistent-menu-width="false" size="small" :options="conditionOps" />
                <n-input v-model:value="condition.value" size="small" placeholder="匹配值" />
                <n-button size="small" quaternary type="error" @click="ruleConditions.splice(index, 1)">移除</n-button>
              </div>
            </n-space>
          </n-card>

          <n-card size="small" embedded style="margin-bottom: 14px">
            <template #header>
              <n-text strong style="font-size: 13px">执行动作（最多 3 个）</n-text>
            </template>
            <template #header-extra>
              <n-button size="small" secondary :disabled="ruleActions.length >= 3" @click="addAction">添加动作</n-button>
            </template>
            <n-space vertical :size="8">
              <div v-for="(action, index) in ruleActions" :key="index" class="builder-row">
                <n-select :value="action.type" :consistent-menu-width="false" size="small" :options="actionOptions" @update:value="onActionTypeChange(action, $event)" />
                <n-select
                  v-if="action.type === 'set_field'"
                  v-model:value="action.field"
                  :consistent-menu-width="false"
                  size="small"
                  placeholder="选择字段"
                  :options="fields.map((field) => ({ label: field.name, value: field.key }))"
                />
                <n-select
                  v-if="action.type === 'set_priority'"
                  v-model:value="action.value"
                  :consistent-menu-width="false"
                  size="small"
                  placeholder="选择优先级"
                  :options="[{label:'紧急',value:'1'},{label:'高',value:'2'},{label:'中',value:'3'},{label:'低',value:'4'},{label:'无',value:'0'}]"
                />
                <n-select
                  v-else-if="action.type === 'set_severity'"
                  v-model:value="action.value"
                  :consistent-menu-width="false"
                  size="small"
                  placeholder="选择严重度"
                  :options="[1,2,3,4].map((value) => ({ label: `S${value}`, value: String(value) }))"
                />
                <n-select
                  v-else-if="action.type === 'move_status'"
                  v-model:value="action.value"
                  :consistent-menu-width="false"
                  size="small"
                  placeholder="选择目标状态"
                  :options="statusOptions"
                />
                <n-tag v-else-if="action.type === 'set_sprint_active'" size="small" :bordered="false" type="info">
                  自动加入当前活跃迭代
                </n-tag>
                <n-input
                  v-else-if="action.type === 'apply_template_checklist'"
                  v-model:value="action.value"
                  size="small"
                  placeholder="清单项（逗号分隔，如：自测通过，更新文档）"
                />
                <n-input v-else-if="action.type === 'set_field'" v-model:value="action.value" size="small" placeholder="字段值" />
                <n-input v-else v-model:value="action.value" size="small" :placeholder="action.type === 'add_label' ? '标签名称' : '评论内容'" />
                <n-button v-if="ruleActions.length > 1" size="small" quaternary type="error" @click="ruleActions.splice(index, 1)">移除</n-button>
              </div>
            </n-space>
          </n-card>

          <n-space justify="end" :size="12" style="margin-top: 8px">
            <n-button :disabled="ruleSaving" @click="ruleModal = false">取消</n-button>
            <n-button data-testid="automation-save-button" type="primary" :loading="ruleSaving" @click="createRule">创建规则</n-button>
          </n-space>
        </n-form>
      </n-modal>
    </n-space>
  </KbPageShell>
</template>
