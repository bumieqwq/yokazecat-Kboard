<script setup lang="ts">
import { computed, h, ref, watch, type FunctionalComponent } from "vue";
import { NCountdown, NDrawer, NDrawerContent, useMessage } from "naive-ui";
import type { BoardColumn, CustomField, Item } from "../api/types";
import { KboardError } from "../api/client";
import { useItem } from "../composables/useItem";
import { kbApi } from "../api";
import { webModules } from "../modules";
import ItemAttachments from "./ItemAttachments.vue";
import ItemRelationsSection from "./ItemRelationsSection.vue";
import ItemSubissuesSection from "./ItemSubissuesSection.vue";
import MarkdownEditor from "./MarkdownEditor.vue";
import MarkdownPreview from "./MarkdownPreview.vue";
import { buildItemAiContextMarkdown } from "../utils/aiContext";
import type { RecurringFrequency } from "../api/types";

const attachmentsEnabled = computed(() => webModules.isEnabled("mod.attachments"));
const slaEnabled = computed(() => webModules.isEnabled("mod.sla"));
const gitEnabled = computed(() => webModules.isEnabled("mod.git"));
const recurringEnabled = computed(() => webModules.isEnabled("mod.recurring"));

const props = withDefaults(
  defineProps<{ show: boolean; projectId: string; item: Item | null; embedded?: boolean }>(),
  { embedded: false },
);
const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "changed"): void;
  (event: "navigate", key: string): void;
  (event: "navigateCrossProject", projectId: string, key: string): void;
}>();

const DrawerShell: FunctionalComponent<{ show: boolean; embedded: boolean; hasItem: boolean }> = (
  shellProps,
  { slots },
) => {
  if (shellProps.embedded) {
    if (!shellProps.show || !shellProps.hasItem) return null;
    return h("div", { class: "kb-item-embedded", "data-testid": "item-drawer" }, [
      slots.header ? h("div", { class: "kb-item-embedded-header" }, slots.header()) : null,
      h("div", { class: "kb-item-embedded-body" }, slots.default?.()),
    ]);
  }
  return h(
    NDrawer,
    {
      "data-testid": "item-drawer",
      show: shellProps.show,
      width: "min(540px, 100vw)",
      placement: "right",
      "onUpdate:show": (value: boolean) => emit("update:show", value),
      onKeydown: (event: KeyboardEvent) => {
        if (event.key === "Escape") emit("update:show", false);
      },
    },
    {
      default: () =>
        shellProps.hasItem
          ? h(NDrawerContent, { closable: true }, { header: slots.header, default: slots.default })
          : null,
    },
  );
};
DrawerShell.props = ["show", "embedded", "hasItem"];

const data = useItem(props.projectId);
const message = useMessage();
const titleEdit = ref("");
const bodyEdit = ref("");
const commentText = ref("");
const commentSubmitting = ref(false);
const commentUploading = ref(false);
const checklistText = ref("");
const labelNames = ref<string[]>([]);
const saving = ref(false);
const formError = ref("");
const customFields = ref<CustomField[]>([]);
const fieldValues = ref<Record<string, unknown>>({});
const candidateItems = ref<Array<{ key: string; title: string }>>([]);
const parentUpdating = ref(false);
const recurringModal = ref(false);
const recurringFrequency = ref<RecurringFrequency>("weekly");
const recurringInterval = ref(1);
const recurringTitle = ref("");
const recurringSaving = ref(false);
const statusOptions = ref<Array<{ label: string; value: string }>>([
  { label: "待排期", value: "backlog" },
  { label: "待开始", value: "unstarted" },
  { label: "进行中", value: "started" },
  { label: "已完成", value: "completed" },
]);

const progress = computed(() =>
  data.detail.value?.checklistProgress.total
    ? Math.round((data.detail.value.checklistProgress.done / data.detail.value.checklistProgress.total) * 100)
    : 0,
);
const countdownFinished = ref(false);
const resolveDue = computed(() => data.detail.value?.sla.resolveDue ?? null);
const remainingMs = computed(() => {
  props.show;
  props.item?.key;
  return resolveDue.value ? Math.max(0, Date.parse(resolveDue.value) - Date.now()) : 0;
});
const showOverdue = computed(
  () =>
    Boolean(resolveDue.value) &&
    (countdownFinished.value || data.detail.value?.sla.resolveState === "breached" || remainingMs.value <= 0),
);
const slaProgressStatus = computed<"success" | "warning" | "error" | "default">(() => {
  const state = data.detail.value?.sla.state;
  if (state === "breached" || showOverdue.value) return "error";
  if (state === "at_risk") return "warning";
  if (state === "on_track" || state === "met") return "success";
  return "default";
});
const slaProgressPercent = computed(() => {
  const detail = data.detail.value;
  if (!detail?.sla.resolveDue) return 0;
  if (showOverdue.value || detail.sla.state === "breached") return 100;
  const start = Date.parse(detail.createdAt);
  const due = Date.parse(detail.sla.resolveDue);
  if (!Number.isFinite(start) || !Number.isFinite(due) || due <= start) return 0;
  return Math.min(100, Math.max(2, Math.round(((Date.now() - start) / (due - start)) * 100)));
});

function syncFormFromDetail(): void {
  titleEdit.value = data.detail.value?.title ?? "";
  bodyEdit.value = data.detail.value?.body ?? "";
  labelNames.value = (data.detail.value?.labels ?? []).map((label) => label.name);
  fieldValues.value = Object.fromEntries(
    (data.detail.value?.fields ?? []).map((field) => [
      field.key,
      field.value === null ? null : field.type === "number" ? Number(field.value) : field.value,
    ]),
  );
}

watch(
  () => [props.show, props.item?.key] as const,
  async ([show, key]) => {
    countdownFinished.value = false;
    formError.value = "";
    if (!show || !key) return;
    await Promise.all([
      data.load(key),
      kbApi.fields
        .list(props.projectId)
        .then((result) => { customFields.value = result.fields; })
        .catch(() => { customFields.value = []; }),
      kbApi.board
        .get(props.projectId)
        .then((result) => {
          if (result.columns.length) {
            statusOptions.value = result.columns.map((column) => ({ label: column.name, value: column.id }));
          }
        })
        .catch(() => undefined),
      kbApi.items
        .search(props.projectId, { limit: 100 })
        .then((result) => {
          candidateItems.value = result.items.map((entry) => ({ key: entry.key, title: entry.title }));
        })
        .catch(() => { candidateItems.value = []; }),
    ]);
    if (data.error.value) message.error(data.error.value);
    syncFormFromDetail();
  },
  { immediate: true },
);

const parentSelectOptions = computed(() => {
  const selfKey = data.detail.value?.key;
  const childKeys = new Set((data.detail.value?.children ?? []).map((child) => child.key));
  return candidateItems.value
    .filter((entry) => entry.key !== selfKey && !childKeys.has(entry.key))
    .map((entry) => ({ label: `${entry.key} · ${entry.title}`, value: entry.key }));
});

async function refreshDetailSilent(): Promise<void> {
  if (!data.detail.value) return;
  await Promise.all([
    data.load(data.detail.value.key, { silent: true }),
    kbApi.items
      .search(props.projectId, { limit: 100 })
      .then((result) => {
        candidateItems.value = result.items.map((entry) => ({ key: entry.key, title: entry.title }));
      })
      .catch(() => undefined),
  ]);
  syncFormFromDetail();
  emit("changed");
}

async function changeParent(parentKey: string | null): Promise<void> {
  if (!data.detail.value || parentUpdating.value) return;
  if ((data.detail.value.parent?.key ?? null) === parentKey) return;
  parentUpdating.value = true;
  formError.value = "";
  try {
    await kbApi.items.setParent(props.projectId, data.detail.value.key, parentKey);
    await refreshDetailSilent();
    message.success(parentKey ? `已关联父条目 ${parentKey}` : "已解除父条目关联");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "设置父条目失败";
  } finally {
    parentUpdating.value = false;
  }
}

function navigateTo(key: string): void {
  if (!key || key === data.detail.value?.key) return;
  emit("navigate", key);
}

async function handleCommentPaste(event: ClipboardEvent): Promise<void> {
  if (!attachmentsEnabled.value || !data.detail.value) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  const imageItem = Array.from(items).find((entry) => entry.type.startsWith("image/"));
  if (!imageItem) return;
  const file = imageItem.getAsFile();
  if (!file) return;
  event.preventDefault();
  commentUploading.value = true;
  try {
    const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
    const filename = file.name && file.name !== "image.png" ? file.name : `comment-${Date.now()}.${ext}`;
    const form = new FormData();
    form.append("file", file, filename);
    const uploaded = await kbApi.attachments.upload(props.projectId, data.detail.value.key, form);
    const url = kbApi.attachments.contentUrl(props.projectId, uploaded.attachment.id);
    const sep = commentText.value && !commentText.value.endsWith("\n") ? "\n" : "";
    commentText.value = `${commentText.value}${sep}![${uploaded.attachment.name}](${url})\n`;
    message.success("评论粘贴图片已自动上传");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "粘贴上传图片失败");
  } finally {
    commentUploading.value = false;
  }
}

async function save(changes: Record<string, unknown>): Promise<void> {
  saving.value = true;
  formError.value = "";
  try {
    await data.save(changes);
    emit("changed");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "保存失败，请重试";
    if (cause instanceof KboardError && cause.code === "ITEM_VERSION_CONFLICT" && data.detail.value) {
      await data.load(data.detail.value.key, { silent: true });
      syncFormFromDetail();
    }
  } finally {
    saving.value = false;
  }
}

async function saveTitle(): Promise<void> {
  const trimmed = titleEdit.value.trim();
  if (!trimmed) {
    titleEdit.value = data.detail.value?.title ?? "";
    return;
  }
  if (trimmed === data.detail.value?.title) return;
  titleEdit.value = trimmed;
  await save({ title: trimmed });
}

async function saveBody(): Promise<void> {
  if (bodyEdit.value === (data.detail.value?.body ?? "")) return;
  await save({ body: bodyEdit.value });
  if (data.detail.value) {
    await data.load(data.detail.value.key, { silent: true });
    syncFormFromDetail();
  }
}

async function saveField(field: CustomField, value: unknown): Promise<void> {
  fieldValues.value[field.key] = value;
  await save({ fields: { [field.key]: value } });
}

function dateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function submitComment(): Promise<void> {
  if (!commentText.value.trim() || commentSubmitting.value) return;
  commentSubmitting.value = true;
  try {
    await data.comment(commentText.value);
    commentText.value = "";
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "评论提交失败";
  } finally {
    commentSubmitting.value = false;
  }
}

async function saveLabels(value: string[]): Promise<void> {
  const next = [...new Set(value.map((label) => label.trim()).filter(Boolean))].slice(0, 10);
  const currentLabels = data.detail.value?.labels ?? [];
  const removed = currentLabels.filter((label) => !next.includes(label.name));
  const added = next.filter((name) => !currentLabels.some((label) => label.name === name));
  labelNames.value = next;
  try {
    for (const label of removed) await data.toggleLabel(label.id, true);
    for (const name of added) await data.addLabel(name);
    emit("changed");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "标签保存失败";
    labelNames.value = (data.detail.value?.labels ?? []).map((label) => label.name);
  }
}

async function createChecklist(): Promise<void> {
  if (!checklistText.value.trim()) return;
  try {
    await data.addChecklist(checklistText.value.trim());
    checklistText.value = "";
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "清单添加失败";
  }
}

async function toggleChecklistItem(entry: { id: string; content: string; done: boolean; position: number }): Promise<void> {
  try {
    await data.toggleChecklist(entry);
    emit("changed");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "更新清单项失败";
  }
}

async function changeStatus(statusId: string): Promise<void> {
  if (!data.detail.value || statusId === data.detail.value.statusId) return;
  try {
    await kbApi.items.move(props.projectId, data.detail.value.key, { statusId });
    await data.load(data.detail.value.key, { silent: true });
    emit("changed");
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "状态更新失败";
  }
}

async function copyAiContext(): Promise<void> {
  const detail = data.detail.value;
  if (!detail) return;
  const statusName =
    statusOptions.value.find((s) => s.value === detail.statusId)?.label ?? detail.statusId;
  const markdown = buildItemAiContextMarkdown({
    detail,
    statusName,
    checklist: data.checklist.value,
    comments: data.comments.value,
    commits: data.commits.value,
  });
  try {
    await navigator.clipboard.writeText(markdown);
    message.success(`已复制 ${detail.key} 的 AI 上下文（Markdown）`);
  } catch {
    message.warning("浏览器未允许写入剪贴板，请检查权限后重试");
  }
}

function openSetRecurring(): void {
  const detail = data.detail.value;
  if (!detail) return;
  recurringFrequency.value = "weekly";
  recurringInterval.value = 1;
  recurringTitle.value = `${detail.title} {{date}}`;
  recurringModal.value = true;
}

async function saveItemRecurring(): Promise<void> {
  const detail = data.detail.value;
  if (!detail || !recurringTitle.value.trim() || recurringSaving.value) return;
  recurringSaving.value = true;
  try {
    await kbApi.recurring.create(props.projectId, {
      name: `${detail.title} 周期规则`,
      frequency: recurringFrequency.value,
      intervalValue: Math.max(1, recurringInterval.value || 1),
      sourceItemKey: detail.key,
      titleTemplate: recurringTitle.value.trim(),
      kind: detail.kind,
      statusId: detail.statusId,
      priority: detail.priority,
      body: detail.body,
      checklist: data.checklist.value.map((entry) => entry.content),
    });
    recurringModal.value = false;
    await refreshDetailSilent();
    message.success("已为该条目创建周期性任务规则");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建周期规则失败");
  } finally {
    recurringSaving.value = false;
  }
}
</script>

<template>
  <DrawerShell :show="show" :embedded="embedded" :has-item="Boolean(item)">
    <template #header>
      <div v-if="item" class="drawer-heading">
        <span class="drawer-key">{{ item.key }}</span>
        <n-input
          v-model:value="titleEdit"
          size="small"
          style="flex: 1; min-width: 0"
          @blur="saveTitle"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <n-tag v-if="saving" size="small" :bordered="false" type="info">保存中</n-tag>
      </div>
    </template>

    <template v-if="item">

      <n-alert
        v-if="formError || data.error.value"
        type="error"
        :title="formError || data.error.value || '读取失败'"
        closable
        style="margin-bottom: 12px"
        @close="formError = ''; data.error.value = null"
      >
        <n-button v-if="data.error.value" size="small" @click="data.load(item.key)">重试读取详情</n-button>
      </n-alert>

      <n-skeleton v-if="data.loading.value" text :repeat="6" />

      <n-space v-else-if="data.detail.value" vertical :size="12">
        <n-flex align="center" justify="space-between" :size="8" wrap class="drawer-action-strip">
          <n-flex align="center" :size="6" wrap>
            <n-tag
              v-if="data.detail.value.modifiedByAgent"
              size="small"
              :bordered="false"
              type="info"
              data-testid="drawer-agent-badge"
            >
              <template #icon><KbIcon name="iconoven:robot" :size="13" /></template>
              Agent 已修改（{{ data.detail.value.lastAgentActor ?? "MCP" }}）
            </n-tag>
            <n-tag
              v-if="data.detail.value.recurringRuleId"
              size="small"
              :bordered="false"
              type="success"
              data-testid="drawer-recurring-badge"
            >
              <template #icon><KbIcon name="iconoven:repeat" :size="13" /></template>
              周期任务
            </n-tag>
          </n-flex>
          <n-flex align="center" :size="6">
            <n-button
              v-if="recurringEnabled"
              size="tiny"
              secondary
              data-testid="drawer-set-recurring-button"
              aria-label="设为周期任务"
              @click="openSetRecurring"
            >
              <template #icon><KbIcon name="iconoven:repeat" :size="14" /></template>
              设为周期
            </n-button>
            <n-button
              size="tiny"
              secondary
              data-testid="copy-ai-context-button"
              aria-label="复制 AI 上下文"
              @click="copyAiContext"
            >
              <template #icon><KbIcon name="iconoven:copy" :size="14" /></template>
              复制 AI 上下文
            </n-button>
          </n-flex>
        </n-flex>

        <n-descriptions bordered label-placement="left" :label-width="92" :column="1" size="small">
          <n-descriptions-item label="状态">
            <n-select :consistent-menu-width="false" :value="data.detail.value.statusId" :options="statusOptions" @update:value="changeStatus" />
          </n-descriptions-item>
          <n-descriptions-item label="类型">
            <n-select
              :value="data.detail.value.kind"
              :options="[{label:'任务',value:'task'},{label:'缺陷',value:'bug'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]"
              disabled
            />
          </n-descriptions-item>
          <n-descriptions-item label="优先级">
            <n-select
              :value="data.detail.value.priority"
              :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]"
              @update:value="save({ priority: $event })"
            />
          </n-descriptions-item>
          <n-descriptions-item label="严重度">
            <n-select
              :value="data.detail.value.severity"
              clearable
              placeholder="不设置"
              :options="[1,2,3,4].map((value) => ({ label: `S${value}`, value }))"
              @update:value="save({ severity: $event ?? null })"
            />
          </n-descriptions-item>
          <n-descriptions-item label="截止日期">
            <n-date-picker
              style="width: 100%"
              :value="data.detail.value.dueDate ? new Date(`${data.detail.value.dueDate}T00:00:00`).getTime() : null"
              type="date"
              clearable
              placeholder="选择日期"
              @update:value="save({ dueDate: $event ? dateOnly($event) : null })"
            />
          </n-descriptions-item>
          <n-descriptions-item v-if="data.detail.value.sprint" label="所属迭代">
            <n-tag size="small" :bordered="false">{{ data.detail.value.sprint.name }}</n-tag>
          </n-descriptions-item>
          <n-descriptions-item v-if="data.detail.value.release" label="所属版本">
            <n-tag size="small" :bordered="false">{{ data.detail.value.release.name }}</n-tag>
          </n-descriptions-item>
          <n-descriptions-item
            v-for="field in customFields"
            :key="field.id"
            :label="`${field.name}${field.required ? ' *' : ''}`"
          >
            <n-input
              v-if="field.type === 'text'"
              :data-testid="`item-field-${field.key}`"
              :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : ''"
              @update:value="fieldValues[field.key] = $event"
              @blur="saveField(field, fieldValues[field.key] ?? null)"
            />
            <n-input-number
              v-else-if="field.type === 'number'"
              style="width: 100%"
              :data-testid="`item-field-${field.key}`"
              :value="typeof fieldValues[field.key] === 'number' ? fieldValues[field.key] as number : null"
              clearable
              @update:value="saveField(field, $event)"
            />
            <n-select
              v-else-if="field.type === 'select'"
              :consistent-menu-width="false"
              :data-testid="`item-field-${field.key}`"
              :value="typeof fieldValues[field.key] === 'string' ? fieldValues[field.key] as string : null"
              clearable
              :options="field.options.map((option) => ({ label: option, value: option }))"
              @update:value="saveField(field, $event)"
            />
            <n-date-picker
              v-else
              style="width: 100%"
              type="date"
              clearable
              :data-testid="`item-field-${field.key}`"
              :value="typeof fieldValues[field.key] === 'string' && fieldValues[field.key] ? new Date(`${fieldValues[field.key]}T00:00:00`).getTime() : null"
              @update:value="saveField(field, $event ? dateOnly($event) : null)"
            />
          </n-descriptions-item>
        </n-descriptions>

        <n-card size="small" title="描述">
          <template #header-extra>
            <n-button
              v-if="bodyEdit !== (data.detail.value.body ?? '')"
              size="tiny"
              type="primary"
              data-testid="save-body-button"
              :loading="saving"
              @click="saveBody"
            >
              保存描述
            </n-button>
          </template>
          <MarkdownEditor
            v-model="bodyEdit"
            :project-id="projectId"
            :item-key="item.key"
            :candidate-items="candidateItems"
            test-id="item-body-editor"
            placeholder="支持 Markdown、代码块、表格、粘贴图片自动上传、输入 # 引用条目"
            @blur="saveBody"
            @submit="saveBody"
            @navigate="navigateTo"
          />
        </n-card>

        <ItemSubissuesSection
          :project-id="projectId"
          :parent-key="data.detail.value.key"
          :parent="data.detail.value.parent ?? null"
          :parent-options="parentSelectOptions"
          :parent-updating="parentUpdating"
          :children="data.detail.value.children ?? []"
          :subtask-progress="data.detail.value.subtaskProgress ?? { total: 0, done: 0 }"
          :candidate-items="candidateItems"
          @navigate="navigateTo"
          @changed="refreshDetailSilent"
          @change-parent="changeParent"
        />

        <ItemRelationsSection
          :project-id="projectId"
          :item-key="data.detail.value.key"
          @navigate="navigateTo"
          @navigate-cross-project="(pid, key) => emit('navigateCrossProject', pid, key)"
          @changed="() => { refreshDetailSilent(); emit('changed'); }"
        />

        <n-card
          v-if="(data.detail.value.references?.outgoing.length ?? 0) > 0 || (data.detail.value.references?.incoming.length ?? 0) > 0"
          size="small"
          data-testid="item-references-section"
        >
          <template #header>
            <n-flex align="center" :size="6">
              <KbIcon name="iconoven:link" :size="16" />
              <span>引用关系</span>
            </n-flex>
          </template>
          <n-space vertical :size="8">
            <div v-if="data.detail.value.references?.outgoing.length">
              <n-text depth="3" style="font-size: 12px; display: block; margin-bottom: 4px">引用了</n-text>
              <n-flex :size="6" wrap>
                <n-button
                  v-for="refEntry in data.detail.value.references.outgoing"
                  :key="`out-${refEntry.id}`"
                  size="tiny"
                  secondary
                  :data-testid="`ref-out-${refEntry.key}`"
                  @click="navigateTo(refEntry.key)"
                >
                  #{{ refEntry.key }} · {{ refEntry.title }}
                </n-button>
              </n-flex>
            </div>
            <div v-if="data.detail.value.references?.incoming.length">
              <n-text depth="3" style="font-size: 12px; display: block; margin-bottom: 4px">被引用</n-text>
              <n-flex :size="6" wrap>
                <n-button
                  v-for="refEntry in data.detail.value.references.incoming"
                  :key="`in-${refEntry.id}`"
                  size="tiny"
                  type="primary"
                  secondary
                  :data-testid="`ref-in-${refEntry.key}`"
                  @click="navigateTo(refEntry.key)"
                >
                  #{{ refEntry.key }} · {{ refEntry.title }}
                </n-button>
              </n-flex>
            </div>
          </n-space>
        </n-card>

        <n-card size="small" title="标签">
          <n-dynamic-tags data-testid="label-input" v-model:value="labelNames" :max="10" @update:value="saveLabels" />
        </n-card>

        <ItemAttachments v-if="attachmentsEnabled" :project-id="projectId" :item-key="item.key" />

        <n-card size="small">
          <template #header>
            <n-flex align="center" :size="8">
              <span>验收清单</span>
              <n-tag size="small" round :bordered="false">
                {{ data.detail.value.checklistProgress.done }}/{{ data.detail.value.checklistProgress.total }}
              </n-tag>
            </n-flex>
          </template>
          <n-progress type="line" :percentage="progress" style="margin-bottom: 10px" />
          <n-flex v-if="data.checklist.value.length" vertical :size="8">
            <n-checkbox
              v-for="entry in data.checklist.value"
              :key="entry.id"
              :checked="entry.done"
              @update:checked="toggleChecklistItem(entry)"
            >
              {{ entry.content }}
            </n-checkbox>
          </n-flex>
          <div class="inline-add">
            <n-input
              v-model:value="checklistText"
              size="small"
              placeholder="添加清单项"
              @keydown.enter.prevent="createChecklist"
            />
            <n-button size="small" secondary :disabled="!checklistText.trim()" @click="createChecklist">添加</n-button>
          </div>
        </n-card>

        <n-card size="small" title="评论">
          <n-space vertical :size="10">
            <n-text v-if="data.comments.value.length === 0" depth="3">还没有评论，添加第一条评论</n-text>
            <n-list v-else :show-divider="true">
              <n-list-item v-for="comment in data.comments.value" :key="comment.id" class="comment">
                <div class="comment-body">
                  <MarkdownPreview :content="comment.body" @navigate="navigateTo" />
                </div>
                <time class="comment-time">{{ formatDate(comment.createdAt) }}</time>
              </n-list-item>
            </n-list>
            <n-input
              data-testid="comment-input"
              v-model:value="commentText"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 5 }"
              placeholder="写评论（支持 Markdown、粘贴传图、#KEY 引用），Enter 提交，Shift+Enter 换行"
              @paste="handleCommentPaste"
              @keydown.enter.exact.prevent="submitComment"
            />
            <n-flex justify="space-between" align="center">
              <n-tag v-if="commentUploading" size="tiny" type="info" :bordered="false">上传评论图片中...</n-tag>
              <span v-else />
              <n-button
                type="primary"
                size="small"
                :loading="commentSubmitting"
                :disabled="!commentText.trim()"
                @click="submitComment"
              >
                提交评论
              </n-button>
            </n-flex>
          </n-space>
        </n-card>

        <n-card v-if="slaEnabled" size="small" title="服务等级" data-testid="item-sla-section">
          <n-text v-if="!data.detail.value.sla.state" depth="3">此条目没有 SLA 记录</n-text>
          <n-space v-else vertical :size="8">
            <n-flex align="center" :size="8">
              <n-tag v-if="data.detail.value.sla.severity !== null" size="small" :bordered="false">
                S{{ data.detail.value.sla.severity }}
              </n-tag>
              <n-tag size="small" round :bordered="false" :type="slaProgressStatus">
                {{ slaText(data.detail.value.sla.state) }}
              </n-tag>
            </n-flex>
            <n-progress
              type="line"
              :percentage="slaProgressPercent"
              :status="slaProgressStatus"
              :show-indicator="false"
            />
            <n-flex align="center" justify="space-between" :size="12" class="sla-deadline">
              <n-text depth="3" style="font-size: 12px">
                解决截止 {{ data.detail.value.sla.resolveDue ? formatDate(data.detail.value.sla.resolveDue) : "未设置" }}
              </n-text>
              <n-text v-if="showOverdue" data-testid="sla-countdown" type="error" strong>已超期</n-text>
              <n-text v-else-if="resolveDue" data-testid="sla-countdown" strong>
                剩余 <n-countdown :duration="remainingMs" :active="show" :on-finish="() => (countdownFinished = true)" />
              </n-text>
            </n-flex>
          </n-space>
        </n-card>

        <n-card size="small" title="活动记录">
          <n-text v-if="data.activities.value.length === 0" depth="3">暂无活动记录</n-text>
          <n-timeline v-else>
            <n-timeline-item
              v-for="activity in data.activities.value"
              :key="activity.id"
              :type="activity.actorType === 'agent' ? 'info' : 'default'"
              :time="formatDate(activity.createdAt)"
            >
              <template #header>
                <n-flex align="center" :size="6" wrap>
                  <span>{{ activityText(activity.verb) }}</span>
                  <n-tag v-if="activity.actorType === 'agent'" size="tiny" :bordered="false" type="info">
                    <template #icon><KbIcon name="iconoven:robot" :size="11" /></template>
                    {{ activity.actorId || "Agent" }}
                  </n-tag>
                </n-flex>
              </template>
            </n-timeline-item>
          </n-timeline>
        </n-card>

        <n-card
          v-if="data.detail.value.githubLinks && data.detail.value.githubLinks.length > 0"
          size="small"
          data-testid="item-github-links-section"
        >
          <template #header>
            <n-flex align="center" :size="6">
              <KbIcon name="iconoven:git-branch" :size="16" />
              <span>GitHub 关联</span>
            </n-flex>
          </template>
          <n-space vertical :size="6">
            <n-flex
              v-for="link in data.detail.value.githubLinks"
              :key="link.id"
              align="center"
              justify="space-between"
              :size="8"
              wrap
            >
              <n-flex align="center" :size="6">
                <n-tag size="tiny" :bordered="false" type="info">
                  {{ link.githubKind === "pr" ? "PR" : "Issue" }} #{{ link.githubNumber }}
                </n-tag>
                <n-tag
                  size="tiny"
                  :bordered="false"
                  :type="link.githubState === 'merged' ? 'info' : link.githubState === 'closed' ? 'success' : 'warning'"
                >
                  {{ link.githubState === "merged" ? "已合并" : link.githubState === "closed" ? "已关闭" : "进行中" }}
                </n-tag>
                <n-ellipsis :line-clamp="1" style="max-width: 240px">{{ link.githubTitle }}</n-ellipsis>
              </n-flex>
              <a :href="link.githubUrl" target="_blank" rel="noopener noreferrer" class="github-ext-link">
                查看 GitHub
              </a>
            </n-flex>
          </n-space>
        </n-card>

        <n-card v-if="gitEnabled" size="small" title="关联提交">
          <n-text v-if="data.commits.value.length === 0" depth="3">没有关联提交</n-text>
          <div v-else>
            <div v-for="commit in data.commits.value" :key="commit.sha" class="commit-row">
              <n-flex align="center" :size="8" :wrap="false">
                <code class="inline-code">{{ commit.sha.slice(0, 7) }}</code>
                <n-ellipsis :line-clamp="1">{{ commit.title }}</n-ellipsis>
              </n-flex>
              <n-text depth="3" style="font-size: 12px">{{ commit.author }} · {{ formatDate(commit.committedAt) }}</n-text>
            </div>
          </div>
        </n-card>
      </n-space>
    </template>
  </DrawerShell>

  <n-modal
    :show="recurringModal"
    preset="card"
    title="设为周期性任务"
    class="settings-modal"
    :mask-closable="!recurringSaving"
    @update:show="recurringModal = $event"
  >
    <n-form label-placement="top" @submit.prevent="saveItemRecurring">
      <n-form-item label="重复频率">
        <n-select
          v-model:value="recurringFrequency"
          :options="[
            { label: '每天', value: 'daily' },
            { label: '每周', value: 'weekly' },
            { label: '每月', value: 'monthly' },
            { label: '完成后生成下一期', value: 'after_complete' },
          ]"
        />
      </n-form-item>
      <n-form-item v-if="recurringFrequency !== 'after_complete'" label="间隔步长">
        <n-input-number v-model:value="recurringInterval" :min="1" :max="365" style="width: 100%" />
      </n-form-item>
      <n-form-item label="标题模板（支持 {{date}} / {{week}}）" required>
        <n-input v-model:value="recurringTitle" placeholder="例如：周度巡检 {{date}}" />
      </n-form-item>
      <n-space justify="end" :size="10">
        <n-button :disabled="recurringSaving" @click="recurringModal = false">取消</n-button>
        <n-button type="primary" :loading="recurringSaving" @click="saveItemRecurring">保存周期规则</n-button>
      </n-space>
    </n-form>
  </n-modal>
</template>

<script lang="ts">
function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}
function slaText(state: string): string {
  return ({ breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" } as Record<string, string>)[state] ?? state;
}
function activityText(verb: string): string {
  return (
    ({
      "item.created": "创建了条目",
      "item.updated": "更新了条目",
      "item.moved": "移动了条目",
      "item.archived": "归档了条目",
      "item.parent_changed": "更新了父子关系",
      "comment.created": "添加了评论",
      "label.attached": "添加了标签",
      "label.detached": "移除了标签",
      "checklist.added": "添加了清单项",
      "checklist.toggled": "更新了清单项",
      "attachment.created": "上传了附件",
      "attachment.deleted": "删除了附件",
      "recurring.triggered": "周期任务自动生成",
      "automation.ran": "自动化规则执行",
      "agent.rolled_back": "回滚了 Agent 变更",
    } as Record<string, string>)[verb] ?? "更新了内容"
  );
}
</script>
