<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { kbApi } from "../api";
import type { CustomField, ItemKind, ItemTemplate, Priority, ProjectModule } from "../api/types";
import { buildModuleTreeOptions } from "../utils/moduleTree";

const props = defineProps<{
  show: boolean;
  submitting: boolean;
  statusId: string;
  statusName: string;
  projectId: string;
  defaultModuleId?: string | null;
  error?: string;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "submit", value: { title: string; kind: ItemKind; priority: Priority; statusId: string; body: string; moduleId?: string | null; fields: Record<string, unknown> }): void;
}>();

const title = ref("");
const kind = ref<ItemKind>("task");
const priority = ref<Priority>(3);
const body = ref("");
const moduleId = ref<string | null>(null);
const modules = ref<ProjectModule[]>([]);
const moduleTreeOptions = computed(() => buildModuleTreeOptions(modules.value));
const templates = ref<ItemTemplate[]>([]);
const fields = ref<CustomField[]>([]);
const templateId = ref<string | null>(null);
const fieldValues = ref<Record<string, unknown>>({});
const metaLoading = ref(false);
const validationMessage = ref("");

const missingRequiredFields = computed(() =>
  fields.value.filter((field) => {
    if (!field.required) return false;
    const val = fieldValues.value[field.key];
    return val === undefined || val === null || (typeof val === "string" && val.trim().length === 0);
  }),
);
const valid = computed(() => title.value.trim().length > 0 && missingRequiredFields.value.length === 0);

watch(
  () => props.show,
  async (show) => {
    if (!show) return;
    title.value = "";
    kind.value = "task";
    priority.value = 3;
    body.value = "";
    moduleId.value = props.defaultModuleId && props.defaultModuleId !== "__unassigned__" ? props.defaultModuleId : null;
    templateId.value = null;
    fieldValues.value = {};
    validationMessage.value = "";
    metaLoading.value = true;
    try {
      const [templateResult, fieldResult, moduleResult] = await Promise.all([
        kbApi.templates.list(props.projectId).catch(() => ({ templates: [] as ItemTemplate[] })),
        kbApi.fields.list(props.projectId).catch(() => ({ fields: [] as CustomField[] })),
        kbApi.projectModules.list(props.projectId).catch(() => ({ modules: [] as ProjectModule[], totalCount: 0, unassignedCount: 0 })),
      ]);
      templates.value = templateResult.templates;
      fields.value = fieldResult.fields;
      modules.value = moduleResult.modules;
    } catch {
      templates.value = [];
      fields.value = [];
      modules.value = [];
    } finally {
      metaLoading.value = false;
    }
  },
);

function applyTemplate(id: string | null): void {
  templateId.value = id;
  const template = templates.value.find((entry) => entry.id === id);
  if (!template) {
    body.value = "";
    fieldValues.value = {};
    return;
  }
  title.value = template.titlePattern || template.name;
  kind.value = template.kind;
  body.value = template.body;
  fieldValues.value = { ...template.fieldValues };
}

function dateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function submit(): void {
  if (props.submitting) return;
  if (!title.value.trim()) {
    validationMessage.value = "请输入条目标题";
    return;
  }
  if (missingRequiredFields.value.length > 0) {
    validationMessage.value = `请填写必填字段：${missingRequiredFields.value.map((f) => f.name).join("、")}`;
    return;
  }
  validationMessage.value = "";
  emit("submit", {
    title: title.value.trim(),
    kind: kind.value,
    priority: priority.value,
    statusId: props.statusId,
    body: body.value,
    moduleId: moduleId.value,
    fields: { ...fieldValues.value },
  });
}

function requestClose(next: boolean): void {
  if (!next && props.submitting) return;
  emit("update:show", next);
}

defineExpose({ title, valid, submit });
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="新建条目"
    class="create-dialog"
    :mask-closable="!submitting"
    :close-on-esc="!submitting"
    @update:show="requestClose"
  >
    <n-form @submit.prevent="submit">
      <n-scrollbar style="max-height: 62vh" content-style="padding-right: 4px">
        <n-alert v-if="validationMessage || error" type="error" :title="validationMessage || error" style="margin-bottom: 12px" />
        <n-form-item label="标题" required>
          <n-input
            data-testid="item-title-input"
            v-model:value="title"
            maxlength="200"
            show-count
            placeholder="输入条目标题"
            @keydown.enter.prevent="submit"
          />
        </n-form-item>
        <n-grid :cols="2" :x-gap="12">
          <n-grid-item>
            <n-form-item label="类型">
              <n-select
                v-model:value="kind"
                :consistent-menu-width="false"
                :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]"
              />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="优先级">
              <n-select
                v-model:value="priority"
                :consistent-menu-width="false"
                :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]"
              />
            </n-form-item>
          </n-grid-item>
        </n-grid>
        <n-form-item v-if="modules.length > 0" label="所属模块">
          <n-tree-select
            v-model:value="moduleId"
            :options="moduleTreeOptions"
            clearable
            :consistent-menu-width="false"
            default-expand-all
            placeholder="未归类"
            data-testid="item-create-module-select"
          />
        </n-form-item>
        <n-form-item label="条目模板">
          <n-select
            data-testid="template-select"
            :consistent-menu-width="false"
            :value="templateId"
            :loading="metaLoading"
            clearable
            placeholder="不使用模板"
            :options="templates.map((template) => ({ label: template.name, value: template.id }))"
            @update:value="applyTemplate"
          />
        </n-form-item>
        <n-form-item label="描述">
          <n-input v-model:value="body" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="添加描述" />
        </n-form-item>
        <template v-if="fields.length">
          <n-divider style="margin: 8px 0 14px" />
          <n-text strong style="display: block; margin-bottom: 10px">自定义字段</n-text>
          <n-form-item v-for="field in fields" :key="field.id" :label="field.name" :required="field.required">
            <n-input
              v-if="field.type === 'text'"
              :data-testid="`item-create-field-${field.key}`"
              :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : ''"
              :placeholder="`请输入${field.name}`"
              @update:value="fieldValues[field.key] = $event"
            />
            <n-input-number
              v-else-if="field.type === 'number'"
              style="width: 100%"
              :value="typeof fieldValues[field.key] === 'number' ? fieldValues[field.key] as number : null"
              clearable
              :placeholder="`请输入${field.name}`"
              @update:value="fieldValues[field.key] = $event"
            />
            <n-select
              v-else-if="field.type === 'select'"
              :consistent-menu-width="false"
              :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : null"
              clearable
              :placeholder="`请选择${field.name}`"
              :options="field.options.map((option) => ({ label: option, value: option }))"
              @update:value="fieldValues[field.key] = $event"
            />
            <n-date-picker
              v-else
              type="date"
              clearable
              style="width: 100%"
              :placeholder="`请选择${field.name}`"
              :value="typeof fieldValues[field.key] === 'string' && fieldValues[field.key] ? new Date(`${fieldValues[field.key]}T00:00:00`).getTime() : null"
              @update:value="fieldValues[field.key] = $event ? dateOnly($event) : null"
            />
          </n-form-item>
        </template>
      </n-scrollbar>

      <n-flex align="center" justify="space-between" :size="12" style="margin-top: 16px">
        <n-text depth="3" style="font-size: 13px">将加入「{{ statusName || "默认" }}」列</n-text>
        <n-flex :size="10">
          <n-button :disabled="submitting" @click="requestClose(false)">取消</n-button>
          <n-button data-testid="item-submit-button" type="primary" :disabled="!valid" :loading="submitting" @click="submit">创建条目</n-button>
        </n-flex>
      </n-flex>
    </n-form>
  </n-modal>
</template>
