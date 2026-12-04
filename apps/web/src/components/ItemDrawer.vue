<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { NCountdown, useMessage } from "naive-ui";
import type { CustomField, Item } from "../api/types";
import { useItem } from "../composables/useItem";
import { api } from "../api";
import ItemAttachments from "./ItemAttachments.vue";
const props = defineProps<{ show: boolean; projectId: string; item: Item | null }>();
const emit = defineEmits<{ (event: "update:show", value: boolean): void; (event: "changed"): void }>();
const data = useItem(props.projectId); const message = useMessage(); const titleEdit = ref(""); const bodyEdit = ref(""); const commentText = ref(""); const checklistText = ref(""); const labelNames = ref<string[]>([]); const saving = ref(false); const formError = ref("");
const customFields = ref<CustomField[]>([]); const fieldValues = ref<Record<string, unknown>>({});
const progress = computed(() => data.detail.value?.checklistProgress.total ? Math.round(data.detail.value.checklistProgress.done / data.detail.value.checklistProgress.total * 100) : 0);
const countdownFinished = ref(false);
const resolveDue = computed(() => data.detail.value?.sla.resolveDue ?? null);
const remainingMs = computed(() => {
  props.show;
  props.item?.key;
  return resolveDue.value ? Math.max(0, Date.parse(resolveDue.value) - Date.now()) : 0;
});
const showOverdue = computed(() => Boolean(resolveDue.value) && (
  countdownFinished.value ||
  data.detail.value?.sla.resolveState === "breached" ||
  remainingMs.value <= 0
));
watch(() => [props.show, props.item?.key] as const, async ([show, key]) => {
  countdownFinished.value = false;
  if (show && key) {
    await Promise.all([data.load(key), api.get<{ fields: CustomField[] }>(`/api/v1/projects/${props.projectId}/fields`).then(result => { customFields.value = result.fields; })]);
    if (data.error.value) message.error(data.error.value);
    titleEdit.value = data.detail.value?.title ?? "";
    bodyEdit.value = data.detail.value?.body ?? "";
    labelNames.value = (data.detail.value?.labels ?? []).map(label => label.name);
    fieldValues.value = Object.fromEntries((data.detail.value?.fields ?? []).map(field => [field.key, field.value === null ? null : field.type === "number" ? Number(field.value) : field.value]));
  }
});
async function save(changes: Record<string, unknown>): Promise<void> { saving.value = true; formError.value = ""; try { await data.save(changes); emit("changed"); } catch (cause: unknown) { formError.value = cause instanceof Error ? cause.message : "保存失败，请重试"; if (cause instanceof Error && cause.message.includes("修改" ) && data.detail.value) await data.load(data.detail.value.key); } finally { saving.value = false; } }
async function saveField(field: CustomField, value: unknown): Promise<void> { fieldValues.value[field.key] = value; await save({ fields: { [field.key]: value } }); }
function dateOnly(timestamp: number): string { const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
async function submitComment(): Promise<void> { if (!commentText.value.trim()) return; try { await data.comment(commentText.value); commentText.value = ""; } catch (cause: unknown) { formError.value = cause instanceof Error ? cause.message : "评论提交失败"; } }
async function saveLabels(value: string[]): Promise<void> {
  const next = [...new Set(value.map(label => label.trim()).filter(Boolean))].slice(0, 10);
  const currentLabels = data.detail.value?.labels ?? [];
  const removed = currentLabels.filter(label => !next.includes(label.name));
  const added = next.filter(name => !currentLabels.some(label => label.name === name));
  labelNames.value = next;
  try {
    for (const label of removed) await data.toggleLabel(label.id, true);
    for (const name of added) await data.addLabel(name);
    emit("changed");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "标签保存失败";
    labelNames.value = (data.detail.value?.labels ?? []).map(label => label.name);
  }
}
async function createChecklist(): Promise<void> { if (!checklistText.value.trim()) return; try { await data.addChecklist(checklistText.value.trim()); checklistText.value = ""; } catch (cause: unknown) { formError.value = cause instanceof Error ? cause.message : "清单添加失败"; } }
async function changeStatus(statusId: string): Promise<void> { if (!data.detail.value || statusId === data.detail.value.statusId) return; try { await api.post(`/api/v1/projects/${props.projectId}/items/${data.detail.value.key}/move`, { statusId }); await data.load(data.detail.value.key); emit("changed"); } catch (cause: unknown) { formError.value = cause instanceof Error ? cause.message : "状态更新失败"; } }
</script>

<template>
  <n-drawer data-testid="item-drawer" :show="show" :width="480" placement="right" @update:show="emit('update:show', $event)" @keydown.esc="emit('update:show', false)">
    <n-drawer-content v-if="item" closable>
      <template #header><div class="drawer-heading"><span>{{ item.key }}</span><n-input v-model:value="titleEdit" size="small" @blur="save({ title: titleEdit })" @keydown.enter="($event.target as HTMLInputElement).blur()" /></div></template>
      <n-alert v-if="formError || data.error.value" type="error" :title="formError || data.error.value || '读取失败'" closable><n-button v-if="data.error.value" size="small" @click="data.load(item.key)">重试读取详情</n-button></n-alert>
      <n-skeleton v-if="data.loading.value" text :repeat="5" />
      <n-space v-else-if="data.detail.value" vertical :size="12">
        <div><n-descriptions bordered label-placement="left" :label-width="84" :column="1">
          <n-descriptions-item label="状态"><n-select :value="data.detail.value.statusId" :options="[{label:'待排期',value:'backlog'},{label:'待开始',value:'unstarted'},{label:'进行中',value:'started'},{label:'已完成',value:'completed'}]" @update:value="changeStatus" /></n-descriptions-item>
          <n-descriptions-item label="类型"><n-select :value="data.detail.value.kind" :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]" disabled /></n-descriptions-item>
          <n-descriptions-item label="优先级"><n-select :value="data.detail.value.priority" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]" @update:value="save({ priority: $event })" /></n-descriptions-item>
          <n-descriptions-item label="严重度"><n-select :value="data.detail.value.severity" clearable placeholder="不设置" :options="[1,2,3,4].map(value => ({label:`S${value}`,value}))" @update:value="save({ severity: $event ?? null })" /></n-descriptions-item>
          <n-descriptions-item label="截止日期"><n-date-picker :value="data.detail.value.dueDate ? new Date(data.detail.value.dueDate).getTime() : null" type="date" clearable placeholder="选择日期" @update:value="save({ dueDate: $event ? new Date($event).toISOString().slice(0,10) : null })" /></n-descriptions-item>
        </n-descriptions></div>
        <n-card v-if="customFields.length" size="small" class="custom-field-section"><template #header>自定义字段</template><n-descriptions bordered label-placement="left" :label-width="84" :column="1"><n-descriptions-item v-for="field in customFields" :key="field.id" :label="`${field.name}${field.required ? ' *' : ''}`">
          <n-input v-if="field.type === 'text'" :data-testid="`item-field-${field.key}`" :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : ''" @update:value="fieldValues[field.key] = $event" @blur="saveField(field, fieldValues[field.key] ?? null)" />
          <n-input-number v-else-if="field.type === 'number'" :data-testid="`item-field-${field.key}`" :value="typeof fieldValues[field.key] === 'number' ? fieldValues[field.key] as number : null" clearable @update:value="saveField(field, $event)" />
          <n-select v-else-if="field.type === 'select'" :data-testid="`item-field-${field.key}`" :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : null" clearable :options="field.options.map(option => ({ label: option, value: option }))" @update:value="saveField(field, $event)" />
          <n-date-picker v-else type="date" clearable :data-testid="`item-field-${field.key}`" :value="typeof fieldValues[field.key] === 'string' && fieldValues[field.key] ? new Date(`${fieldValues[field.key]}T00:00:00`).getTime() : null" @update:value="saveField(field, $event ? dateOnly($event) : null)" />
        </n-descriptions-item></n-descriptions></n-card>
        <n-divider />
        <n-card size="small"><template #header>描述</template><n-input v-model:value="bodyEdit" type="textarea" :autosize="{minRows:3,maxRows:8}" placeholder="添加描述" @blur="save({ body: bodyEdit })" /></n-card>
        <n-card size="small"><template #header>标签</template><n-dynamic-tags data-testid="label-input" v-model:value="labelNames" :max="10" @update:value="saveLabels" /></n-card>
        <ItemAttachments :project-id="projectId" :item-key="item.key" />
        <n-card size="small"><template #header>验收清单 <n-text depth="3">{{ data.detail.value.checklistProgress.done }}/{{ data.detail.value.checklistProgress.total }}</n-text></template><n-progress type="line" :percentage="progress" /><n-checkbox v-for="entry in data.checklist.value" :key="entry.id" :checked="entry.done" @update:checked="data.toggleChecklist(entry).then(() => emit('changed'))">{{ entry.content }}</n-checkbox><div class="inline-add"><n-input v-model:value="checklistText" size="small" placeholder="添加清单项" @keydown.enter.prevent="createChecklist" /><n-button size="small" @click="createChecklist">添加</n-button></div></n-card>
        <n-card size="small"><template #header>评论</template><n-text v-if="data.comments.value.length === 0" depth="3">还没有评论，添加第一条评论</n-text><n-list v-else class="comment-list"><n-list-item v-for="comment in data.comments.value" :key="comment.id" class="comment"><div><p>{{ comment.body }}</p><time>{{ formatDate(comment.createdAt) }}</time></div></n-list-item></n-list><n-input data-testid="comment-input" v-model:value="commentText" type="textarea" :autosize="{minRows:2,maxRows:5}" placeholder="写评论，Enter 提交，Shift+Enter 换行" @keydown.enter.exact.prevent="submitComment" /><n-button class="submit-comment" type="primary" size="small" :disabled="!commentText.trim()" @click="submitComment">提交评论</n-button></n-card>
        <n-card size="small" data-testid="item-sla-section"><template #header>服务等级</template><n-text v-if="!data.detail.value.sla.state" depth="3">此条目没有 SLA 记录</n-text><template v-else><p>S{{ data.detail.value.sla.severity }} · {{ slaText(data.detail.value.sla.state) }}</p><n-progress type="line" :percentage="slaPercent(data.detail.value.sla.resolveDue)" status="warning" /><n-flex align="center" justify="space-between" :size="12" class="sla-deadline"><n-text depth="3">解决截止 {{ data.detail.value.sla.resolveDue ? formatDate(data.detail.value.sla.resolveDue) : "未设置" }}</n-text><n-text v-if="showOverdue" data-testid="sla-countdown" type="error" strong>已超期</n-text><n-text v-else-if="resolveDue" data-testid="sla-countdown" strong>剩余 <n-countdown :duration="remainingMs" :active="show" :on-finish="() => countdownFinished = true" /></n-text></n-flex></template></n-card>
        <n-card size="small"><template #header>活动记录</template><n-timeline><n-timeline-item v-for="activity in data.activities.value" :key="activity.id" :title="activityText(activity.verb)" :time="formatDate(activity.createdAt)" /></n-timeline></n-card>
        <n-card size="small"><template #header>关联提交</template><n-text v-if="data.commits.value.length === 0" depth="3">没有关联提交</n-text><div v-for="commit in data.commits.value" :key="commit.sha" class="commit"><code>{{ commit.sha.slice(0,7) }}</code><span>{{ commit.title }}</span><small>{{ commit.author }} · {{ formatDate(commit.committedAt) }}</small></div></n-card>
        <n-button v-if="saving" text loading>正在保存</n-button>
      </n-space>
    </n-drawer-content>
  </n-drawer>
</template>

<script lang="ts">
function formatDate(value: string): string { return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function slaText(state: string): string { return ({ breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" } as Record<string, string>)[state] ?? state; }
function slaPercent(due: string | null): number { return due ? Math.min(100, Math.max(0, Math.round((Date.now() - Date.parse(due) + 3_600_000) / 3_600_000 * 100))) : 0; }
function activityText(verb: string): string { return ({ "item.created": "创建了条目", "item.updated": "更新了条目", "item.moved": "移动了条目", "comment.created": "添加了评论", "label.attached": "添加了标签", "label.detached": "移除了标签", "checklist.added": "添加了清单项", "checklist.toggled": "更新了清单项" } as Record<string, string>)[verb] ?? "更新了内容"; }
</script>
