<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { ImportPreview, ItemKind } from "../api/types";

const props = defineProps<{
  show: boolean;
  projectId: string;
  statuses?: Array<{ id: string; name: string }> | undefined;
  sprintId?: string | null | undefined;
  releaseId?: string | null | undefined;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "imported", keys: string[]): void;
}>();

const message = useMessage();
const markdownText = ref("");
const defaultKind = ref<ItemKind>("task");
const defaultStatusId = ref("backlog");
const previewing = ref(false);
const importing = ref(false);
const preview = ref<ImportPreview | null>(null);
const errorText = ref("");

const kindOptions = [
  { label: "任务", value: "task" },
  { label: "缺陷", value: "bug" },
  { label: "功能", value: "feature" },
  { label: "用户故事", value: "story" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];

const kindLabels: Record<string, string> = {
  task: "任务",
  bug: "缺陷",
  feature: "功能",
  story: "故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};

const priorityLabels: Record<number, string> = {
  0: "无",
  1: "紧急",
  2: "高",
  3: "中",
  4: "低",
};

const statusOptions = computed(() =>
  props.statuses?.length
    ? props.statuses.map((s) => ({ label: s.name, value: s.id }))
    : [
        { label: "待排期", value: "backlog" },
        { label: "待开始", value: "unstarted" },
        { label: "进行中", value: "started" },
        { label: "已完成", value: "completed" },
      ],
);

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      errorText.value = "";
      preview.value = null;
      defaultStatusId.value = props.statuses?.[0]?.id ?? "backlog";
    }
  },
);

watch(markdownText, () => {
  preview.value = null;
  errorText.value = "";
});

async function runPreview(): Promise<void> {
  if (!markdownText.value.trim()) {
    errorText.value = "请先粘贴或输入 Markdown 任务清单";
    return;
  }
  previewing.value = true;
  errorText.value = "";
  try {
    preview.value = await kbApi.export.previewMarkdown(props.projectId, {
      markdown: markdownText.value,
      defaultKind: defaultKind.value,
      defaultStatusId: defaultStatusId.value,
      ...(props.sprintId !== undefined ? { sprintId: props.sprintId } : {}),
      ...(props.releaseId !== undefined ? { releaseId: props.releaseId } : {}),
    });
  } catch (cause: unknown) {
    preview.value = null;
    errorText.value = cause instanceof Error ? cause.message : "解析 Markdown 失败";
  } finally {
    previewing.value = false;
  }
}

async function confirmImport(): Promise<void> {
  if (!preview.value?.items.length || importing.value) return;
  importing.value = true;
  errorText.value = "";
  try {
    const result = await kbApi.export.importMarkdown(props.projectId, {
      markdown: markdownText.value,
      defaultKind: defaultKind.value,
      defaultStatusId: defaultStatusId.value,
      ...(props.sprintId !== undefined ? { sprintId: props.sprintId } : {}),
      ...(props.releaseId !== undefined ? { releaseId: props.releaseId } : {}),
    });
    const keys = result.createdKeys ?? [];
    message.success(`已成功导入 ${keys.length} 条条目`);
    markdownText.value = "";
    preview.value = null;
    emit("imported", keys);
    emit("update:show", false);
  } catch (cause: unknown) {
    errorText.value = cause instanceof Error ? cause.message : "导入失败";
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="从 Markdown 清单批量导入"
    class="rule-modal"
    data-testid="md-import-modal"
    :mask-closable="!importing"
    @update:show="emit('update:show', $event)"
  >
    <n-space vertical :size="12">
      <n-text depth="3" style="font-size: 12px">
        每行以 <code class="inline-code">- [ ]</code> 或 <code class="inline-code">-</code> 开头；可选标注
        <code class="inline-code">[bug]</code>/<code class="inline-code">[feature]</code>、
        <code class="inline-code">[P1]</code>–<code class="inline-code">[P4]</code> 与
        <code class="inline-code">#标签</code>，缩进内容自动归入条目描述。
      </n-text>

      <n-grid cols="1 s:2" responsive="screen" :x-gap="12">
        <n-grid-item>
          <n-form-item label="默认类型" :show-feedback="false">
            <n-select v-model:value="defaultKind" :consistent-menu-width="false" size="small" :options="kindOptions" />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="未完成条目默认列" :show-feedback="false">
            <n-select v-model:value="defaultStatusId" :consistent-menu-width="false" size="small" :options="statusOptions" />
          </n-form-item>
        </n-grid-item>
      </n-grid>

      <n-input
        v-model:value="markdownText"
        data-testid="md-import-textarea"
        type="textarea"
        :autosize="{ minRows: 5, maxRows: 10 }"
        placeholder="- [ ] [feature] [P2] 补齐导出 CSV 能力 #后端&#10;  包含 UTF-8 BOM 避免中文乱码&#10;- [x] [bug] [P1] 修复移动端顶栏溢出 #前端"
      />

      <n-alert v-if="errorText" type="error" :title="errorText" />

      <n-alert
        v-if="preview?.warnings.length"
        type="warning"
        :title="`解析提示（${preview.warnings.length} 条）`"
      >
        <div v-for="(warn, idx) in preview.warnings" :key="idx" style="font-size: 12px">{{ warn }}</div>
      </n-alert>

      <n-scrollbar v-if="preview?.items.length" data-testid="md-import-preview-list" style="max-height: 260px">
        <n-text strong style="font-size: 13px; display: block; margin-bottom: 6px">
          解析预览（将新建 {{ preview.items.length }} 条条目）
        </n-text>
        <n-list :show-divider="true" bordered size="small">
          <n-list-item v-for="(item, idx) in preview.items" :key="idx">
            <n-space vertical :size="4">
              <n-flex align="center" :size="6" wrap>
                <n-tag size="tiny" :bordered="false">{{ kindLabels[item.kind] ?? item.kind }}</n-tag>
                <n-tag v-if="item.priority > 0" size="tiny" :bordered="false" type="warning">
                  {{ priorityLabels[item.priority] }}
                </n-tag>
                <n-tag v-if="item.done" size="tiny" :bordered="false" type="success">已完成</n-tag>
                <strong>{{ item.title }}</strong>
                <n-tag v-for="label in item.labels" :key="label" size="tiny" round :bordered="false" type="info">
                  #{{ label }}
                </n-tag>
              </n-flex>
              <n-text v-if="item.body" depth="3" style="font-size: 12px">{{ item.body }}</n-text>
            </n-space>
          </n-list-item>
        </n-list>
      </n-scrollbar>

      <n-space justify="end" :size="10">
        <n-button :disabled="importing" @click="emit('update:show', false)">取消</n-button>
        <n-button
          secondary
          data-testid="md-import-preview-button"
          :loading="previewing"
          :disabled="!markdownText.trim() || importing"
          @click="runPreview"
        >
          解析预览
        </n-button>
        <n-button
          type="primary"
          data-testid="md-import-confirm-button"
          :loading="importing"
          :disabled="!preview?.items.length"
          @click="confirmImport"
        >
          {{ preview?.items.length ? `确认导入（${preview.items.length} 条）` : "确认导入" }}
        </n-button>
      </n-space>
    </n-space>
  </n-modal>
</template>
