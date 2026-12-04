<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import type { UploadCustomRequestOptions } from "naive-ui";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { Attachment } from "../api/types";
import KbIcon from "./KbIcon.vue";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{ projectId: string; itemKey: string }>();
const message = useMessage();
const attachments = ref<Attachment[]>([]);
const loading = ref(false);
const uploading = ref(false);
const loadError = ref("");
const deleting = ref<string | null>(null);
const maxSize = 10 * 1024 * 1024;
const attachmentPath = (id: string) => kbApi.attachments.contentUrl(props.projectId, id);

async function refresh(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const result = await kbApi.attachments.list(props.projectId, props.itemKey);
    attachments.value = result.attachments;
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "附件读取失败，请重试";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

function beforeUpload({ file }: { file: { file?: File | null } }): boolean {
  if (file.file && file.file.size > maxSize) {
    message.error("单个附件不能超过 10 MB，请选择较小的文件");
    return false;
  }
  return true;
}

async function upload({ file, onFinish, onError }: UploadCustomRequestOptions): Promise<void> {
  if (!file.file) { onError(); message.error("无法读取所选文件，请重新选择"); return; }
  uploading.value = true;
  const body = new FormData();
  body.append("file", file.file);
  try {
    await kbApi.attachments.upload(props.projectId, props.itemKey, body);
    await refresh();
    message.success("附件已上传");
    onFinish();
  } catch (error) {
    onError();
    message.error(error instanceof Error ? error.message : "附件上传失败，请重试");
  } finally {
    uploading.value = false;
  }
}

async function remove(attachment: Attachment): Promise<void> {
  deleting.value = attachment.id;
  try {
    await kbApi.attachments.delete(props.projectId, attachment.id);
    await refresh();
    message.success("附件已删除");
  } catch (error) {
    message.error(error instanceof Error ? error.message : "附件删除失败，请重试");
  } finally {
    deleting.value = null;
  }
}

function formatSize(size: number): string {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}
function formatDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

watch(
  () => [props.projectId, props.itemKey],
  () => {
    attachments.value = [];
    void refresh();
  },
);
onMounted(() => void refresh());
</script>

<template>
  <n-card size="small" title="附件">
    <template #header-extra>
      <n-flex align="center" :size="8" :wrap="false">
        <n-text depth="3" style="font-size: 12px; white-space: nowrap">单文件 ≤ 10 MB</n-text>
        <n-upload style="width: auto; display: inline-flex" data-testid="attachment-upload" :show-file-list="false" :custom-request="upload" :on-before-upload="beforeUpload">
          <n-button size="small" secondary :loading="uploading" :disabled="loading || uploading">上传附件</n-button>
        </n-upload>
      </n-flex>
    </template>

    <n-skeleton v-if="loading && attachments.length === 0" text :repeat="2" />
    <n-alert v-else-if="loadError" type="error" :title="loadError">
      <n-button size="tiny" @click="refresh">重试读取附件</n-button>
    </n-alert>
    <EmptyState v-else-if="attachments.length === 0" description="还没有附件" size="small" />
    <n-list v-else data-testid="attachment-list" class="attachment-list" :show-divider="true">
      <n-list-item v-for="attachment in attachments" :key="attachment.id" :data-testid="`attachment-row-${attachment.id}`">
        <n-flex align="center" :size="10" :wrap="false" style="width: 100%; min-width: 0">
          <n-image
            v-if="attachment.mime.startsWith('image/')"
            :src="attachmentPath(attachment.id)"
            :width="44"
            :height="44"
            object-fit="cover"
            :alt="attachment.name"
            :data-testid="`attachment-image-${attachment.id}`"
            style="flex: 0 0 44px; overflow: hidden"
          />
          <n-avatar v-else :size="44" style="flex: 0 0 44px">
            <KbIcon name="iconoven:file" :size="20" />
          </n-avatar>
          <n-flex vertical :size="2" style="flex: 1; min-width: 0">
            <n-ellipsis :line-clamp="1">{{ attachment.name }}</n-ellipsis>
            <n-text depth="3" style="font-size: 12px">{{ formatSize(attachment.size) }} · {{ formatDate(attachment.createdAt) }}</n-text>
          </n-flex>
          <n-flex :size="4" :wrap="false" style="flex: 0 0 auto">
            <n-button
              tag="a"
              :href="attachmentPath(attachment.id)"
              :download="attachment.name"
              size="small"
              quaternary
              aria-label="下载附件"
              :data-testid="`attachment-download-${attachment.id}`"
            >
              <template #icon><KbIcon name="iconoven:download" :size="16" /></template>下载
            </n-button>
            <n-popconfirm @positive-click="remove(attachment)">
              <template #trigger>
                <n-button
                  size="small"
                  quaternary
                  type="error"
                  aria-label="删除附件"
                  :loading="deleting === attachment.id"
                  :data-testid="`attachment-delete-${attachment.id}`"
                >
                  <template #icon><KbIcon name="iconoven:trash" :size="16" /></template>删除
                </n-button>
              </template>
              确认删除附件“{{ attachment.name }}”吗？
            </n-popconfirm>
          </n-flex>
        </n-flex>
      </n-list-item>
    </n-list>
  </n-card>
</template>
