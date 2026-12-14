<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage, type DropdownOption } from "naive-ui";
import { kbApi } from "../api";
import { webModules } from "../modules";
import { toggleMarkdownTask } from "../utils/markdown";
import MarkdownPreview from "./MarkdownPreview.vue";

const props = defineProps<{
  modelValue: string;
  projectId: string;
  itemKey?: string | undefined;
  uploadImage?: ((file: File) => Promise<{ name: string; url: string }>) | undefined;
  placeholder?: string | undefined;
  minRows?: number | undefined;
  candidateItems?: Array<{ key: string; title: string }> | undefined;
  testId?: string | undefined;
  defaultMode?: "edit" | "preview" | "split" | undefined;
  fillHeight?: boolean | undefined;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: string): void;
  (event: "blur"): void;
  (event: "submit"): void;
  (event: "navigate", key: string): void;
}>();

const message = useMessage();
const mode = ref<"edit" | "preview" | "split">(props.defaultMode ?? "edit");
watch(
  () => props.defaultMode,
  (next) => {
    if (next) mode.value = next;
  },
);
const uploading = ref(false);
const attachmentsEnabled = computed(() => webModules.isEnabled("mod.attachments"));

const mentionQuery = computed(() => {
  const match = /(?:^|[\s(（])#([A-Za-z0-9-]*)$/.exec(props.modelValue);
  return match ? (match[1] ?? "").toUpperCase() : null;
});

const mentionMatches = computed(() => {
  if (mentionQuery.value === null) return [];
  const candidates = (props.candidateItems ?? []).filter((item) => item.key !== props.itemKey);
  const query = mentionQuery.value;
  return candidates
    .filter((item) => !query || item.key.toUpperCase().includes(query) || item.title.toUpperCase().includes(query))
    .slice(0, 6);
});

const refMenuOptions = computed<DropdownOption[]>(() =>
  (props.candidateItems ?? [])
    .filter((item) => item.key !== props.itemKey)
    .slice(0, 12)
    .map((item) => ({ label: `#${item.key} ${item.title}`, key: item.key })),
);

function updateValue(next: string): void {
  emit("update:modelValue", next);
}

function appendSnippet(snippet: string): void {
  const base = props.modelValue;
  const sep = base && !base.endsWith("\n") ? "\n" : "";
  updateValue(`${base}${sep}${snippet}`);
}

function insertReference(key: string): void {
  if (mentionQuery.value !== null) {
    const replaced = props.modelValue.replace(/#([A-Za-z0-9-]*)$/, `#${key} `);
    updateValue(replaced);
  } else {
    const sep = props.modelValue && !/\s$/.test(props.modelValue) ? " " : "";
    updateValue(`${props.modelValue}${sep}#${key} `);
  }
}

async function handlePaste(event: ClipboardEvent): Promise<void> {
  if (!props.uploadImage && (!attachmentsEnabled.value || !props.itemKey)) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  const imageItem = Array.from(items).find((entry) => entry.type.startsWith("image/"));
  if (!imageItem) return;
  const file = imageItem.getAsFile();
  if (!file) return;

  event.preventDefault();
  uploading.value = true;
  try {
    let name: string;
    let url: string;
    if (props.uploadImage) {
      const uploaded = await props.uploadImage(file);
      name = uploaded.name;
      url = uploaded.url;
    } else {
      const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
      const filename = file.name && file.name !== "image.png" ? file.name : `paste-${Date.now()}.${ext}`;
      const form = new FormData();
      form.append("file", file, filename);
      const uploaded = await kbApi.attachments.upload(props.projectId, props.itemKey!, form);
      name = uploaded.attachment.name;
      url = kbApi.attachments.contentUrl(props.projectId, uploaded.attachment.id);
    }
    const sep = props.modelValue && !props.modelValue.endsWith("\n") ? "\n" : "";
    updateValue(`${props.modelValue}${sep}![${name}](${url})\n`);
    message.success("粘贴图片已自动上传并插入");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "粘贴上传图片失败");
  } finally {
    uploading.value = false;
  }
}

function handleToggleTask(index: number): void {
  const next = toggleMarkdownTask(props.modelValue, index);
  if (next !== props.modelValue) {
    updateValue(next);
    emit("blur");
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    emit("submit");
  }
}
</script>

<template>
  <div :class="['kb-md-editor', fillHeight ? 'is-fill' : '']">
    <n-flex align="center" justify="space-between" :size="6" wrap class="kb-md-toolbar">
      <n-flex align="center" :size="4" wrap>
        <n-button size="tiny" quaternary @click="appendSnippet('**加粗文本**')">加粗</n-button>
        <n-button size="tiny" quaternary @click="appendSnippet('```ts\n// 代码片段\n```')">代码块</n-button>
        <n-button size="tiny" quaternary @click="appendSnippet('- [ ] 待办事项')">任务项</n-button>
        <n-button size="tiny" quaternary @click="appendSnippet('| 列1 | 列2 |\n| --- | --- |\n| 值1 | 值2 |')">表格</n-button>
        <n-dropdown v-if="refMenuOptions.length" trigger="click" :options="refMenuOptions" @select="insertReference">
          <n-button size="tiny" quaternary data-testid="md-insert-ref-button">引用 #KEY</n-button>
        </n-dropdown>
        <n-tag v-if="uploading" size="tiny" type="info" :bordered="false">上传图片中...</n-tag>
      </n-flex>

      <n-button-group size="tiny">
        <n-button :type="mode === 'edit' ? 'primary' : 'default'" data-testid="md-mode-edit" @click="mode = 'edit'">编辑</n-button>
        <n-button :type="mode === 'split' ? 'primary' : 'default'" data-testid="md-mode-split" @click="mode = 'split'">分栏</n-button>
        <n-button :type="mode === 'preview' ? 'primary' : 'default'" data-testid="md-mode-preview" @click="mode = 'preview'">预览</n-button>
      </n-button-group>
    </n-flex>

    <div :class="['kb-md-body', mode === 'split' ? 'kb-md-split' : '']">
      <div v-if="mode === 'edit' || mode === 'split'" class="kb-md-pane kb-md-edit-pane">
        <n-input
          :data-testid="testId"
          :value="modelValue"
          type="textarea"
          :class="{ 'kb-md-fill-textarea': fillHeight }"
          :autosize="fillHeight ? false : { minRows: minRows ?? 3 }"
          :placeholder="placeholder ?? '支持 Markdown、粘贴图片自动上传、输入 # 引用条目'"
          @update:value="updateValue"
          @blur="emit('blur')"
          @paste="handlePaste"
          @keydown="handleKeydown"
        />
        <n-flex v-if="mentionMatches.length" align="center" :size="4" wrap class="kb-md-mentions">
          <n-text depth="3" style="font-size: 11px">插入引用：</n-text>
          <n-button
            v-for="candidate in mentionMatches"
            :key="candidate.key"
            size="tiny"
            secondary
            @mousedown.prevent="insertReference(candidate.key)"
          >
            #{{ candidate.key }} {{ candidate.title.slice(0, 14) }}
          </n-button>
        </n-flex>
      </div>

      <n-card
        v-if="mode === 'preview' || mode === 'split'"
        size="small"
        :class="['kb-md-pane', 'kb-md-preview-box', fillHeight ? 'is-fill' : '']"
        :content-style="fillHeight ? 'padding: 10px 12px; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column;' : 'padding: 10px 12px'"
      >
        <n-scrollbar v-if="fillHeight" class="kb-md-preview-scroll">
          <MarkdownPreview
            :content="modelValue"
            :interactive="true"
            empty-text="暂无可预览内容"
            @navigate="emit('navigate', $event)"
            @toggle-task="handleToggleTask"
          />
        </n-scrollbar>
        <MarkdownPreview
          v-else
          :content="modelValue"
          :interactive="true"
          empty-text="暂无可预览内容"
          @navigate="emit('navigate', $event)"
          @toggle-task="handleToggleTask"
        />
      </n-card>
    </div>
  </div>
</template>
