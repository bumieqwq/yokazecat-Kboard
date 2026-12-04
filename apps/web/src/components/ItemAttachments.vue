<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import type { UploadCustomRequestOptions } from "naive-ui";
import { useMessage } from "naive-ui";
import KbIcon from "./KbIcon.vue";
import EmptyState from "./EmptyState.vue";

interface Attachment { id: string; name: string; mime: string; size: number; createdAt: string }
const props = defineProps<{ projectId: string; itemKey: string }>();
const message = useMessage();
const attachments = ref<Attachment[]>([]);
const loading = ref(false);
const uploading = ref(false);
const loadError = ref("");
const deleting = ref<string | null>(null);
const maxSize = 10 * 1024 * 1024;
const itemPath = () => `/api/v1/projects/${props.projectId}/items/${encodeURIComponent(props.itemKey)}/attachments`;
const attachmentPath = (id: string) => `/api/v1/projects/${props.projectId}/attachments/${encodeURIComponent(id)}`;

async function refresh(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const response = await fetch(itemPath(), { credentials: "same-origin" });
    if (!response.ok) throw new Error(await responseReason(response));
    attachments.value = ((await response.json()) as { attachments: Attachment[] }).attachments;
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : "附件读取失败，请重试";
    message.error(loadError.value);
  } finally { loading.value = false; }
}

async function responseReason(response: Response): Promise<string> {
  try {
    const problem = await response.json() as { detail?: string; title?: string };
    return problem.detail ?? problem.title ?? `请求失败（${response.status}），请重试`;
  } catch { return `请求失败（${response.status}），请重试`; }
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
    const response = await fetch(itemPath(), { method: "POST", credentials: "same-origin", body });
    if (!response.ok) throw new Error(await responseReason(response));
    await refresh();
    message.success("附件已上传");
    onFinish();
  } catch (error) {
    onError();
    message.error(error instanceof Error ? error.message : "附件上传失败，请重试");
  } finally { uploading.value = false; }
}

async function remove(attachment: Attachment): Promise<void> {
  deleting.value = attachment.id;
  try {
    const response = await fetch(attachmentPath(attachment.id), { method: "DELETE", credentials: "same-origin" });
    if (!response.ok) throw new Error(await responseReason(response));
    await refresh();
    message.success("附件已删除");
  } catch (error) {
    message.error(error instanceof Error ? error.message : "附件删除失败，请重试");
  } finally { deleting.value = null; }
}

function formatSize(size: number): string {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}
function formatDate(value: string): string { return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }

watch(() => [props.projectId, props.itemKey], () => void refresh());
onMounted(() => void refresh());
</script>

<template>
  <n-card size="small" class="attachment-section">
    <template #header>附件</template>
    <n-upload data-testid="attachment-upload" :show-file-list="false" :custom-request="upload" :on-before-upload="beforeUpload">
      <n-button size="small" :loading="uploading" :disabled="loading || uploading">上传附件</n-button>
    </n-upload>
    <n-skeleton v-if="loading && attachments.length === 0" text :repeat="2" />
    <n-alert v-else-if="loadError" type="error" :title="loadError"><n-button size="tiny" @click="refresh">重试读取附件</n-button></n-alert>
    <EmptyState v-else-if="attachments.length === 0" description="还没有附件" size="small" />
    <n-list v-else data-testid="attachment-list" class="attachment-list" :show-divider="true">
      <n-list-item v-for="attachment in attachments" :key="attachment.id" :data-testid="`attachment-row-${attachment.id}`">
        <n-flex align="center" :size="10" class="attachment-row">
          <n-image v-if="attachment.mime.startsWith('image/')" :src="attachmentPath(attachment.id)" :width="56" :height="56" object-fit="cover" :alt="attachment.name" :data-testid="`attachment-image-${attachment.id}`" class="attachment-thumbnail" />
          <KbIcon v-else name="iconoven:file" :size="24" />
          <div class="attachment-info"><n-text class="attachment-name" :title="attachment.name">{{ attachment.name }}</n-text><n-text depth="3" class="attachment-meta">{{ formatSize(attachment.size) }} · {{ formatDate(attachment.createdAt) }}</n-text></div>
          <n-flex :size="6" class="attachment-actions">
            <n-button tag="a" :href="attachmentPath(attachment.id)" size="small" quaternary :data-testid="`attachment-download-${attachment.id}`"><KbIcon name="iconoven:download" :size="16" />下载</n-button>
            <n-popconfirm @positive-click="remove(attachment)">
              <template #trigger><n-button size="small" quaternary type="error" :loading="deleting === attachment.id" :data-testid="`attachment-delete-${attachment.id}`"><KbIcon name="iconoven:trash" :size="16" />删除</n-button></template>
              确认删除附件“{{ attachment.name }}”吗？
            </n-popconfirm>
          </n-flex>
        </n-flex>
      </n-list-item>
    </n-list>
  </n-card>
</template>

<style scoped>
.attachment-row { width: 100%; min-width: 0; }
.attachment-thumbnail { flex: 0 0 56px; overflow: hidden; }
.attachment-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.attachment-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-meta { font-size: 12px; }
.attachment-actions { flex: 0 0 auto; }
</style>
