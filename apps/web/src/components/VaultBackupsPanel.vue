<script setup lang="ts">
import { h, onMounted, ref } from "vue";
import { NButton, NDropdown, NTag, useDialog, useMessage, type DataTableColumns, type DropdownOption } from "naive-ui";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { VaultBackupEntry, VaultRestorePreview } from "../api/types";
import { useProjects } from "../composables/useProjects";
import { useTablePagination } from "../composables/useTablePagination";
import EmptyState from "./EmptyState.vue";

const router = useRouter();
const message = useMessage();
const dialog = useDialog();
const projectsData = useProjects();

const backups = ref<VaultBackupEntry[]>([]);
const loading = ref(false);
const loadError = ref("");
const busyKey = ref("");
const vaultPagination = useTablePagination(15);

const restoreOpen = ref(false);
const restoreEntry = ref<VaultBackupEntry | null>(null);
const preview = ref<VaultRestorePreview | null>(null);
const newName = ref("");
const newSlug = ref("");
const restoring = ref(false);

const columns: DataTableColumns<VaultBackupEntry> = [
  {
    title: "原项目",
    key: "projectName",
    width: 156,
    ellipsis: { tooltip: true },
    render: (row) => row.projectName ?? row.slug ?? row.projectId,
  },
  {
    title: "备份文件",
    key: "name",
    width: 210,
    ellipsis: { tooltip: true },
    render: (row) => h("code", { class: "inline-code" }, row.name),
  },
  { title: "大小", key: "size", width: 88, align: "right", render: (row) => formatSize(row.size) },
  { title: "创建时间", key: "exportedAt", width: 152, ellipsis: { tooltip: true }, render: (row) => formatTime(row.exportedAt) },
  {
    title: "数据计数",
    key: "counts",
    width: 200,
    ellipsis: { tooltip: true },
    render: (row) =>
      row.counts
        ? `条目 ${row.counts.items ?? 0} · 评论 ${row.counts.comments ?? 0} · 附件 ${row.counts.attachments ?? 0}`
        : "清单不可用",
  },
  {
    title: "状态",
    key: "verified",
    width: 90,
    render: (row) =>
      h(NTag, { size: "small", bordered: false, type: row.verified ? "success" : "warning" }, { default: () => (row.verified ? "可恢复" : "未验证") }),
  },
  {
    title: "操作",
    key: "actions",
    width: 96,
    fixed: "right",
    render: (row) => {
      const rowKey = `${row.projectId}/${row.name}`;
      const options: DropdownOption[] = [
        { label: "恢复为新项目", key: "restore" },
        { label: "删除", key: "delete" },
      ];
      return h(
        NDropdown,
        {
          trigger: "click",
          options,
          disabled: Boolean(busyKey.value),
          onSelect: (key: string) => {
            if (key === "restore") void openPreview(row);
            if (key === "delete") {
              dialog.warning({
                title: "删除保险库备份",
                content: `确定删除保险库备份「${row.name}」吗？删除后无法再由此快照恢复项目。`,
                positiveText: "删除备份",
                negativeText: "取消",
                onPositiveClick: () => removeEntry(row),
              });
            }
          },
        },
        {
          default: () =>
            h(
              NButton,
              {
                quaternary: true,
                size: "small",
                loading: busyKey.value === rowKey,
                disabled: Boolean(busyKey.value) && busyKey.value !== rowKey,
                "aria-label": "更多操作",
              },
              { default: () => "更多" },
            ),
        },
      );
    },
  },
];

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const response = await kbApi.vault.list();
    backups.value = response.backups;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取保险库备份失败";
  } finally {
    loading.value = false;
  }
}

async function openPreview(entry: VaultBackupEntry): Promise<void> {
  busyKey.value = `${entry.projectId}/${entry.name}`;
  try {
    const result = await kbApi.vault.previewRestore({
      projectId: entry.projectId,
      backupName: entry.name,
    });
    restoreEntry.value = entry;
    preview.value = result;
    newName.value = result.suggested.name;
    newSlug.value = result.suggested.slug;
    restoreOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保险库恢复预演失败");
  } finally {
    busyKey.value = "";
  }
}

async function executeRestore(): Promise<void> {
  if (!restoreEntry.value || !preview.value || !newName.value.trim() || !newSlug.value.trim()) return;
  restoring.value = true;
  try {
    const restored = await kbApi.vault.restore({
      projectId: restoreEntry.value.projectId,
      backupName: restoreEntry.value.name,
      token: preview.value.token,
      newName: newName.value.trim(),
      slug: newSlug.value.trim(),
    });
    restoreOpen.value = false;
    message.success("已从保险库恢复为新项目");
    await projectsData.load();
    await router.push(`/projects/${restored.projectId}/roadmaps`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "从保险库恢复失败");
  } finally {
    restoring.value = false;
  }
}

async function removeEntry(entry: VaultBackupEntry): Promise<void> {
  busyKey.value = `${entry.projectId}/${entry.name}`;
  try {
    await kbApi.vault.delete(entry.projectId, entry.name);
    backups.value = backups.value.filter(
      (item) => !(item.projectId === entry.projectId && item.name === entry.name),
    );
    message.success("保险库备份已删除");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除保险库备份失败");
  } finally {
    busyKey.value = "";
  }
}

function formatSize(size: number): string {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "未知";
}

defineExpose({ load });
onMounted(() => { void load(); });
</script>

<template>
  <n-space vertical :size="14" style="padding-top: 8px">
    <n-alert v-if="loadError" type="error" :title="loadError">
      <n-button size="small" @click="load">重试</n-button>
    </n-alert>

    <n-card>
      <template #header>
        <div class="card-header-stack">
          <span class="card-header-title">项目保险库</span>
          <n-text depth="3" class="card-header-sub">独立保存在工作区 _backups/ 目录下；当单个项目被误删或目录丢失时，可从此处恢复为新项目。</n-text>
        </div>
      </template>

      <n-skeleton v-if="loading && !backups.length" text :repeat="3" />
      <EmptyState
        v-else-if="!backups.length && !loadError"
        description="保险库暂无项目备份"
        detail="执行单项目备份或删除项目前勾选保险库留存时，快照会自动同步到这里。"
        size="small"
      />
      <n-data-table
        v-else-if="backups.length"
        :loading="loading"
        :pagination="vaultPagination"
        :columns="columns"
        :data="backups"
        :row-key="(row: VaultBackupEntry) => `${row.projectId}/${row.name}`"
        :scroll-x="940"
        :scrollbar-props="{ trigger: 'none' }"
      />
    </n-card>

    <n-modal
      :show="restoreOpen"
      preset="card"
      title="从保险库恢复为新项目"
      class="create-dialog"
      :mask-closable="!restoring"
      @update:show="!restoring && (restoreOpen = $event)"
    >
      <n-form v-if="preview" @submit.prevent="executeRestore">
        <n-alert type="info" title="恢复说明" style="margin-bottom: 12px">
          将把原项目「{{ preview.manifest.name }}」（条目 {{ preview.counts.items ?? 0 }}、附件 {{ preview.counts.attachments ?? 0 }}）恢复为一个全新的本地项目。
        </n-alert>
        <n-form-item label="新项目名称" required>
          <n-input v-model:value="newName" maxlength="100" />
        </n-form-item>
        <n-form-item label="新项目标识（slug）" required>
          <n-input v-model:value="newSlug" maxlength="64" />
        </n-form-item>
        <n-space justify="end" :size="12">
          <n-button :disabled="restoring" @click="restoreOpen = false">取消</n-button>
          <n-button type="primary" :loading="restoring" :disabled="!newName.trim() || !newSlug.trim()" @click="executeRestore">
            确认恢复项目
          </n-button>
        </n-space>
      </n-form>
    </n-modal>
  </n-space>
</template>
