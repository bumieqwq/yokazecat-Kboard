<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { api } from "../api";
import type { CustomField, ItemKind, ItemTemplate, Priority } from "../api/types";
const props = defineProps<{ show: boolean; submitting: boolean; statusId: string; statusName: string; projectId: string }>();
const emit = defineEmits<{ (event: "update:show", value: boolean): void; (event: "submit", value: { title: string; kind: ItemKind; priority: Priority; statusId: string; body: string; fields: Record<string, unknown> }): void }>();
const title = ref(""); const kind = ref<ItemKind>("task"); const priority = ref<Priority>(3);
const body = ref(""); const templates = ref<ItemTemplate[]>([]); const fields = ref<CustomField[]>([]); const templateId = ref<string | null>(null); const fieldValues = ref<Record<string, unknown>>({});
const valid = computed(() => title.value.trim().length > 0);
watch(() => props.show, async (show) => { if (show) { title.value = ""; kind.value = "task"; priority.value = 3; body.value = ""; templateId.value = null; fieldValues.value = {}; const [templateResult, fieldResult] = await Promise.all([api.get<{ templates: ItemTemplate[] }>(`/api/v1/projects/${props.projectId}/templates`), api.get<{ fields: CustomField[] }>(`/api/v1/projects/${props.projectId}/fields`)]); templates.value = templateResult.templates; fields.value = fieldResult.fields; } });
function applyTemplate(id: string | null): void { templateId.value = id; const template = templates.value.find((entry) => entry.id === id); if (!template) { body.value = ""; fieldValues.value = {}; return; } title.value = template.titlePattern || template.name; kind.value = template.kind; body.value = template.body; fieldValues.value = { ...template.fieldValues }; }
function dateOnly(timestamp: number): string { const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function submit(): void { if (!valid.value || props.submitting) return; emit("submit", { title: title.value.trim(), kind: kind.value, priority: priority.value, statusId: props.statusId, body: body.value, fields: { ...fieldValues.value } }); }
defineExpose({ title, valid, submit });
</script>

<template>
  <n-modal :show="show" preset="card" title="新建条目" class="create-dialog" @update:show="emit('update:show', $event)">
    <n-form @submit.prevent="submit">
      <n-form-item label="标题" required><n-input data-testid="item-title-input" v-model:value="title" maxlength="200" placeholder="输入条目标题" @keydown.enter.prevent="submit" /></n-form-item>
      <n-form-item label="类型"><n-select v-model:value="kind" :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]" /></n-form-item>
      <n-form-item label="优先级"><n-select v-model:value="priority" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]" /></n-form-item>
      <n-form-item label="条目模板"><n-select data-testid="template-select" :value="templateId" clearable placeholder="不使用模板" :options="templates.map(template => ({ label: template.name, value: template.id }))" @update:value="applyTemplate" /></n-form-item>
      <n-form-item label="描述"><n-input v-model:value="body" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="添加描述" /></n-form-item>
      <n-space v-if="fields.length" vertical :size="12"><n-h3>自定义字段</n-h3><n-form-item v-for="field in fields" :key="field.id" :label="`${field.name}${field.required ? ' *' : ''}`">
        <n-input v-if="field.type === 'text'" :data-testid="`item-create-field-${field.key}`" :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : ''" @update:value="fieldValues[field.key] = $event" />
        <n-input-number v-else-if="field.type === 'number'" :value="typeof fieldValues[field.key] === 'number' ? fieldValues[field.key] as number : null" clearable @update:value="fieldValues[field.key] = $event" />
        <n-select v-else-if="field.type === 'select'" :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : null" clearable :options="field.options.map(option => ({ label: option, value: option }))" @update:value="fieldValues[field.key] = $event" />
        <n-date-picker v-else type="date" clearable :value="typeof fieldValues[field.key] === 'string' && fieldValues[field.key] ? new Date(`${fieldValues[field.key]}T00:00:00`).getTime() : null" @update:value="fieldValues[field.key] = $event ? dateOnly($event) : null" />
      </n-form-item></n-space>
      <n-text depth="3">将加入「{{ statusName }}」列</n-text>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="emit('update:show', false)">取消</n-button><n-button data-testid="item-submit-button" type="primary" :disabled="!valid" :loading="submitting" @click="submit">创建条目</n-button></n-space>
    </n-form>
  </n-modal>
</template>
