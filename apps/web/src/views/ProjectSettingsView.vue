<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api";
import type { CustomField, FieldType, ItemKind, ItemTemplate } from "../api/types";
import EmptyState from "../components/EmptyState.vue";

interface RuleCondition { field: string; op: string; value: string; }
type ActionType = "set_priority" | "set_severity" | "set_field" | "add_label" | "comment";
interface RuleActionForm { type: ActionType; field: string; value: string; }
interface AutomationRule { id: string; name: string; enabled: boolean; trigger: string; condition: { all: Array<{ field: string; op: string; value: unknown }> }; actions: Array<{ type: ActionType; priority?: number; severity?: number; field?: string; value?: unknown; label?: string; body?: string }>; position: number; }
const route = useRoute(); const router = useRouter(); const message = useMessage();
const pid = computed(() => String(route.params.pid));
const activeTab = ref<"fields" | "automation">("fields");
const fields = ref<CustomField[]>([]); const rules = ref<AutomationRule[]>([]); const templates = ref<ItemTemplate[]>([]); const loading = ref(false); const loadError = ref("");
const fieldModal = ref(false); const editField = ref<CustomField | null>(null); const fieldKey = ref(""); const fieldName = ref(""); const fieldType = ref<FieldType>("text"); const fieldOptions = ref<string[]>([]); const fieldRequired = ref(false); const fieldSaving = ref(false);
const ruleModal = ref(false); const ruleName = ref(""); const ruleTrigger = ref("item.status_changed"); const ruleConditions = ref<RuleCondition[]>([]); const ruleActions = ref<RuleActionForm[]>([{ type: "add_label", field: "", value: "" }]); const ruleSaving = ref(false);
const templateName = ref(""); const templateTitle = ref(""); const templateBody = ref(""); const templateKind = ref<ItemKind>("task"); const templateFields = ref<Record<string, unknown>>({}); const templateSaving = ref(false);
const typeOptions = [{ label: "文本", value: "text" }, { label: "数字", value: "number" }, { label: "单选", value: "select" }, { label: "日期", value: "date" }];
const triggerOptions = [{ label: "条目创建时", value: "item.created" }, { label: "状态变更时", value: "item.status_changed" }, { label: "字段变更时", value: "item.field_changed" }];
const conditionFields = computed(() => [{ label: "类型", value: "kind" }, { label: "优先级", value: "priority" }, { label: "严重度", value: "severity" }, { label: "状态", value: "statusId" }, ...fields.value.map(field => ({ label: field.name, value: `custom.${field.key}` }))]);
const conditionOps = [{ label: "等于", value: "eq" }, { label: "不等于", value: "neq" }, { label: "大于", value: "gt" }, { label: "大于等于", value: "gte" }, { label: "小于", value: "lt" }, { label: "小于等于", value: "lte" }, { label: "包含", value: "in" }];
const actionOptions = [{ label: "设置优先级", value: "set_priority" }, { label: "设置严重度", value: "set_severity" }, { label: "设置字段", value: "set_field" }, { label: "添加标签", value: "add_label" }, { label: "添加评论", value: "comment" }];

async function load(): Promise<void> {
  loading.value = true; loadError.value = "";
  try {
    const [fieldData, ruleData, templateData] = await Promise.all([
      api.get<{ fields: CustomField[] }>(`/api/v1/projects/${pid.value}/fields`),
      api.get<{ rules: AutomationRule[] }>(`/api/v1/projects/${pid.value}/automation`),
      api.get<{ templates: ItemTemplate[] }>(`/api/v1/projects/${pid.value}/templates`),
    ]);
    fields.value = fieldData.fields; rules.value = ruleData.rules; templates.value = templateData.templates;
  } catch (cause: unknown) { loadError.value = cause instanceof Error ? cause.message : "读取项目设置失败"; }
  finally { loading.value = false; }
}
onMounted(() => { void load(); });
watch(pid, () => { void load(); });
function openFieldCreate(): void { editField.value = null; fieldKey.value = ""; fieldName.value = ""; fieldType.value = "text"; fieldOptions.value = []; fieldRequired.value = false; fieldModal.value = true; }
function openFieldEdit(field: CustomField): void { editField.value = field; fieldKey.value = field.key; fieldName.value = field.name; fieldType.value = field.type; fieldOptions.value = [...field.options]; fieldRequired.value = field.required; fieldModal.value = true; }
async function saveField(): Promise<void> {
  const options = fieldType.value === "select" ? fieldOptions.value.map(value => value.trim()).filter(Boolean) : [];
  if (!fieldName.value.trim() || (!editField.value && !/^[a-z][a-z0-9_]{0,31}$/.test(fieldKey.value))) { message.error("请填写名称和有效字段 key"); return; }
  if (fieldType.value === "select" && (!options.length || options.length > 50)) { message.error("单选字段需要 1–50 个选项"); return; }
  fieldSaving.value = true;
  try {
    if (editField.value) await api.patch(`/api/v1/projects/${pid.value}/fields/${editField.value.id}`, { name: fieldName.value.trim(), type: fieldType.value, options, required: fieldRequired.value });
    else await api.post(`/api/v1/projects/${pid.value}/fields`, { key: fieldKey.value, name: fieldName.value.trim(), type: fieldType.value, options, required: fieldRequired.value, position: fields.value.length });
    fieldModal.value = false; message.success(editField.value ? "字段已更新" : "字段已创建"); await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "保存字段失败"); }
  finally { fieldSaving.value = false; }
}
async function deleteField(field: CustomField): Promise<void> {
  try { await api.delete(`/api/v1/projects/${pid.value}/fields/${field.id}`); message.success("字段已删除"); await load(); } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "删除字段失败"); }
}
async function moveField(field: CustomField, delta: number): Promise<void> {
  const ordered = [...fields.value].sort((a, b) => a.position - b.position); const index = ordered.findIndex(item => item.id === field.id); const target = index + delta;
  if (index < 0 || target < 0 || target >= ordered.length) return;
  const currentField = ordered[index]; const targetField = ordered[target];
  if (!currentField || !targetField) return;
  ordered[index] = targetField; ordered[target] = currentField;
  try { await Promise.all(ordered.map((item, position) => api.patch(`/api/v1/projects/${pid.value}/fields/${item.id}`, { position }))); await load(); }
  catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "调整字段顺序失败"); }
}
function openRuleCreate(): void { ruleName.value = ""; ruleTrigger.value = "item.status_changed"; ruleConditions.value = []; ruleActions.value = [{ type: "add_label", field: "", value: "" }]; ruleModal.value = true; }
function addCondition(): void { ruleConditions.value.push({ field: "priority", op: "eq", value: "" }); }
function addAction(): void { if (ruleActions.value.length < 3) ruleActions.value.push({ type: "add_label", field: "", value: "" }); }
function serializeAction(action: RuleActionForm): AutomationRule["actions"][number] {
  if (action.type === "set_priority") return { type: action.type, priority: Number(action.value) };
  if (action.type === "set_severity") return { type: action.type, severity: Number(action.value) };
  if (action.type === "set_field") { const field = fields.value.find(entry => entry.key === action.field); const value = field?.type === "number" ? Number(action.value) : action.value; return { type: action.type, field: action.field, value }; }
  if (action.type === "add_label") return { type: action.type, label: action.value };
  return { type: action.type, body: action.value };
}
async function createRule(): Promise<void> {
  if (!ruleName.value.trim() || ruleActions.value.some(action => !action.value.trim() || (action.type === "set_field" && !action.field))) { message.error("请补全规则名称和动作内容"); return; }
  ruleSaving.value = true;
  try {
    const condition = { all: ruleConditions.value.filter(item => item.field && item.value.trim()).map(item => {
      const numeric = ["priority", "severity", "estimatePts"].includes(item.field) || (item.field.startsWith("custom.") && fields.value.find(field => field.key === item.field.slice(7))?.type === "number");
      const parts = item.value.split(",").map(value => value.trim()).filter(Boolean);
      const value = item.op === "in" ? parts.map(part => numeric ? Number(part) : part) : numeric ? Number(item.value) : item.value;
      return { field: item.field, op: item.op, value };
    }) };
    await api.post(`/api/v1/projects/${pid.value}/automation`, { name: ruleName.value.trim(), trigger: ruleTrigger.value, condition, actions: ruleActions.value.map(serializeAction), enabled: true, position: rules.value.length });
    ruleModal.value = false; message.success("自动化规则已创建"); await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "创建自动化规则失败"); }
  finally { ruleSaving.value = false; }
}
async function toggleRule(rule: AutomationRule, enabled: boolean): Promise<void> {
  try { await api.patch(`/api/v1/projects/${pid.value}/automation/${rule.id}`, { enabled }); rule.enabled = enabled; message.success(enabled ? "规则已启用" : "规则已停用"); }
  catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "更新规则状态失败"); }
}
function actionSummary(action: AutomationRule["actions"][number]): string {
  if (action.type === "set_priority") return `优先级 → ${action.priority}`;
  if (action.type === "set_severity") return `严重度 → S${action.severity}`;
  if (action.type === "set_field") return `字段 ${action.field} → ${String(action.value ?? "")}`;
  if (action.type === "add_label") return `添加标签「${action.label ?? ""}」`;
  return "添加评论";
}
async function deleteRule(rule: AutomationRule): Promise<void> {
  try { await api.delete(`/api/v1/projects/${pid.value}/automation/${rule.id}`); message.success("规则已删除"); await load(); } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "删除规则失败"); }
}
async function createTemplate(): Promise<void> {
  if (!templateName.value.trim() || !templateTitle.value.trim()) { message.error("请填写模板名称和默认标题"); return; }
  templateSaving.value = true;
  try {
    const fieldValues = Object.fromEntries(Object.entries(templateFields.value).filter(([, value]) => value !== null && value !== ""));
    await api.post(`/api/v1/projects/${pid.value}/templates`, { name: templateName.value.trim(), titlePattern: templateTitle.value.trim(), body: templateBody.value, kind: templateKind.value, fieldValues });
    templateName.value = ""; templateTitle.value = ""; templateBody.value = ""; templateFields.value = {}; message.success("条目模板已创建"); await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "创建条目模板失败"); }
  finally { templateSaving.value = false; }
}
async function deleteTemplate(template: ItemTemplate): Promise<void> {
  try { await api.delete(`/api/v1/projects/${pid.value}/templates/${template.id}`); message.success("模板已删除"); await load(); } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "删除模板失败"); }
}
function dateOnly(timestamp: number): string { const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
</script>

<template>
  <n-layout-content content-style="padding: 24px; max-width: 1328px; margin: 0 auto"><n-space vertical :size="16">
      <n-page-header subtitle="项目配置 · 管理自定义字段、自动化和条目模板"><template #title><n-h1>项目设置</n-h1></template><template #extra><n-flex align="center" :size="12" wrap><n-button secondary @click="router.push(`/projects/${pid}/board`)">返回看板</n-button><n-button secondary :loading="loading" @click="load">刷新</n-button></n-flex></template></n-page-header>
      <n-alert v-if="loadError" type="error" :title="loadError" closable />
      <n-tabs v-model:value="activeTab" type="line" class="settings-tabs">
        <n-tab-pane name="fields"><template #tab><span data-testid="settings-fields-tab">自定义字段</span></template></n-tab-pane>
        <n-tab-pane name="automation"><template #tab><span data-testid="settings-automation-tab">自动化</span></template></n-tab-pane>
      </n-tabs>
      <n-card v-if="activeTab === 'fields'" class="settings-section-card">
        <template #header><n-h3>自定义字段</n-h3></template><template #header-extra><n-button data-testid="field-create-button" type="primary" @click="openFieldCreate">新建字段</n-button></template><n-text depth="3">字段 key 创建后固定，字段值在条目详情中编辑。</n-text>
        <EmptyState v-if="!fields.length" description="还没有自定义字段" />
        <n-space v-for="field in fields" :key="field.id" vertical :size="8" :data-testid="`field-row-${field.key}`">
          <n-flex align="center" :size="8" wrap><strong>{{ field.name }}</strong><code>{{ field.key }}</code><n-tag size="small">{{ ({ text: "文本", number: "数字", select: "单选", date: "日期" } as Record<string, string>)[field.type] }}</n-tag><n-tag v-if="field.required" size="small" type="warning">必填</n-tag><n-text depth="3">排序 {{ field.position }}</n-text><n-text v-if="field.type === 'select'" depth="3">{{ field.options.join(" / ") }}</n-text></n-flex>
          <n-space :size="8" align="center" :wrap="true"><n-button size="small" quaternary :disabled="fields[0]?.id === field.id" aria-label="上移" @click="moveField(field, -1)">上移</n-button><n-button size="small" quaternary :disabled="fields[fields.length - 1]?.id === field.id" aria-label="下移" @click="moveField(field, 1)">下移</n-button><n-button size="small" @click="openFieldEdit(field)">编辑</n-button><n-popconfirm positive-text="删除字段" negative-text="取消" @positive-click="deleteField(field)"><template #trigger><n-button size="small" quaternary type="error" :data-testid="`field-delete-${field.key}`">删除</n-button></template>删除“{{ field.name }}”会同时清除所有条目中的字段值。</n-popconfirm></n-space>
        </n-space>
      </n-card>
      <n-card v-if="activeTab === 'fields'" class="settings-section-card">
        <template #header><n-h3>条目模板</n-h3></template><n-text depth="3">新建条目时可选择模板，预填标题、描述和字段。</n-text>
        <n-space vertical :size="12" class="template-create-grid"><n-input data-testid="template-name-input" v-model:value="templateName" placeholder="模板名称"/><n-input data-testid="template-title-input" v-model:value="templateTitle" placeholder="默认标题"/><n-select v-model:value="templateKind" :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]"/><n-input v-model:value="templateBody" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="默认描述"/><template v-for="field in fields" :key="field.key"><n-input v-if="field.type === 'text'" :data-testid="`template-field-${field.key}`" :value="typeof templateFields[field.key] === 'string' ? templateFields[field.key] as string : ''" :placeholder="`${field.name} 默认值`" @update:value="templateFields[field.key] = $event"/><n-input-number v-else-if="field.type === 'number'" :value="typeof templateFields[field.key] === 'number' ? templateFields[field.key] as number : null" :placeholder="`${field.name} 默认值`" @update:value="templateFields[field.key] = $event"/><n-select v-else-if="field.type === 'select'" :value="typeof templateFields[field.key] === 'string' ? templateFields[field.key] as string : null" clearable :placeholder="`${field.name} 默认值`" :options="field.options.map(option => ({ label: option, value: option }))" @update:value="templateFields[field.key] = $event"/><n-date-picker v-else type="date" clearable :placeholder="`${field.name} 默认值`" :value="typeof templateFields[field.key] === 'string' && templateFields[field.key] ? new Date(`${templateFields[field.key]}T00:00:00`).getTime() : null" @update:value="templateFields[field.key] = $event ? dateOnly($event) : null"/></template><n-button data-testid="template-create-button" type="primary" :loading="templateSaving" @click="createTemplate">创建条目模板</n-button></n-space>
        <EmptyState v-if="!templates.length" description="还没有条目模板" />
        <n-flex v-for="template in templates" :key="template.id" align="center" :size="12" wrap><strong>{{ template.name }}</strong><span>{{ template.titlePattern }}</span><n-tag size="small">{{ template.kind }}</n-tag><n-popconfirm positive-text="删除模板" negative-text="取消" @positive-click="deleteTemplate(template)"><template #trigger><n-button size="small" quaternary type="error">删除模板</n-button></template>确定删除“{{ template.name }}”？</n-popconfirm></n-flex>
      </n-card>
      <n-card v-else class="settings-section-card">
        <template #header><n-h3>自动化规则</n-h3></template><template #header-extra><n-button data-testid="automation-create-button" type="primary" @click="openRuleCreate">新建规则</n-button></template><n-text depth="3">每条规则最多执行三个动作；动作仅在触发时执行一轮。</n-text>
        <EmptyState v-if="!rules.length" description="还没有自动化规则" />
        <n-space v-for="rule in rules" :key="rule.id" vertical :size="8" :data-testid="`automation-row-${rule.id}`">
          <n-flex align="center" :size="8" wrap><strong>{{ rule.name }}</strong><n-tag size="small">{{ triggerOptions.find(option => option.value === rule.trigger)?.label ?? rule.trigger }}</n-tag><n-text depth="3">{{ rule.actions.map(actionSummary).join("；") || "无动作" }}</n-text></n-flex>
          <n-space :size="8" align="center" :wrap="true"><n-switch :data-testid="`automation-toggle-${rule.id}`" :value="rule.enabled" @update:value="toggleRule(rule, $event)"/><n-popconfirm positive-text="删除规则" negative-text="取消" @positive-click="deleteRule(rule)"><template #trigger><n-button size="small" quaternary type="error">删除</n-button></template>确定删除“{{ rule.name }}”？</n-popconfirm></n-space>
        </n-space>
      </n-card>
    <n-modal :show="fieldModal" preset="card" :title="editField ? '编辑字段' : '新建字段'" class="settings-modal" @update:show="fieldModal = $event">
      <n-form-item label="字段名称" required><n-input data-testid="field-name-input" v-model:value="fieldName" placeholder="例如：需求来源"/></n-form-item>
      <n-form-item v-if="!editField" label="字段 key" required><n-input data-testid="field-key-input" v-model:value="fieldKey" placeholder="例如：source"/></n-form-item><n-text v-else depth="3">字段 key：<code>{{ editField.key }}</code>（不可修改）</n-text>
      <n-form-item label="类型"><n-select v-model:value="fieldType" :disabled="Boolean(editField)" :options="typeOptions"/></n-form-item>
      <n-form-item v-if="fieldType === 'select'" label="选项" required><n-dynamic-input data-testid="field-options-input" v-model:value="fieldOptions" :on-create="() => ''" /></n-form-item>
      <n-checkbox v-model:checked="fieldRequired">必填标记</n-checkbox>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="fieldModal = false">取消</n-button><n-button data-testid="field-save-button" type="primary" :loading="fieldSaving" @click="saveField">保存字段</n-button></n-space>
    </n-modal>
    <n-modal :show="ruleModal" preset="card" title="新建自动化规则" class="settings-modal rule-modal" @update:show="ruleModal = $event">
      <n-form-item label="规则名称" required><n-input data-testid="automation-name-input" v-model:value="ruleName" placeholder="例如：状态变更后加标签"/></n-form-item>
      <n-form-item label="触发条件"><n-select v-model:value="ruleTrigger" :options="triggerOptions"/></n-form-item>
      <div class="rule-builder"><div class="builder-heading"><strong>条件</strong><n-button size="small" @click="addCondition">添加条件</n-button></div><div v-for="(condition, index) in ruleConditions" :key="index" class="builder-row"><n-select v-model:value="condition.field" :options="conditionFields" placeholder="字段"/><n-select v-model:value="condition.op" :options="conditionOps"/><n-input v-model:value="condition.value" placeholder="匹配值"/><n-button quaternary type="error" @click="ruleConditions.splice(index, 1)">移除</n-button></div></div>
      <div class="rule-builder"><div class="builder-heading"><strong>动作（最多 3 个）</strong><n-button size="small" :disabled="ruleActions.length >= 3" @click="addAction">添加动作</n-button></div><div v-for="(action, index) in ruleActions" :key="index" class="builder-row"><n-select v-model:value="action.type" :options="actionOptions"/><n-select v-if="action.type === 'set_field'" v-model:value="action.field" placeholder="选择字段" :options="fields.map(field => ({ label: field.name, value: field.key }))"/><n-select v-if="action.type === 'set_priority'" v-model:value="action.value" :options="[{label:'紧急',value:'1'},{label:'高',value:'2'},{label:'中',value:'3'},{label:'低',value:'4'},{label:'无',value:'0'}]"/><n-select v-else-if="action.type === 'set_severity'" v-model:value="action.value" :options="[1,2,3,4].map(value => ({ label: `S${value}`, value: String(value) }))"/><n-input v-else-if="action.type === 'set_field'" v-model:value="action.value" placeholder="字段值"/><n-input v-else v-model:value="action.value" :placeholder="action.type === 'add_label' ? '标签名称' : '评论内容'"/><n-button v-if="ruleActions.length > 1" quaternary type="error" @click="ruleActions.splice(index, 1)">移除</n-button></div></div>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="ruleModal = false">取消</n-button><n-button data-testid="automation-save-button" type="primary" :loading="ruleSaving" @click="createRule">创建规则</n-button></n-space>
    </n-modal>
  </n-space></n-layout-content>
</template>
