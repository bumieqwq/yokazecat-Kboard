<script setup lang="ts">
import { h, onMounted, ref } from "vue";
import { NButton, NDropdown, NTag, useDialog, useMessage, type DataTableColumns, type DropdownOption } from "naive-ui";
import { kbApi } from "../api";
import type { WorkspaceBackupEntry, WorkspaceRestorePreview } from "../api/types";
import { triggerUrlDownload } from "../utils/fileDownload";
import EmptyState from "../components/EmptyState.vue";
import { useTablePagination } from "../composables/useTablePagination";
import VaultBackupsPanel from "../components/VaultBackupsPanel.vue";
import WorkspaceRestoreModal from "../components/WorkspaceRestoreModal.vue";

const message = useMessage();
const dialog = useDialog();

const activeTab = ref<"workspace" | "vault">("workspace");
const backupPagination = useTablePagination(15);
const backups = ref<WorkspaceBackupEntry[]>([]);
const loading = ref(false);
const loadError = ref("");
const busyName = ref("");
const includeAttachments = ref(true);
const autoDownload = ref(true);

const restoreOpen = ref(false);
const restoreName = ref("");
const restorePreview = ref<WorkspaceRestorePreview | null>(null);
const vaultPanelRef = ref<InstanceType<typeof VaultBackupsPanel> | null>(null);

const columns: DataTableColumns<WorkspaceBackupEntry> = [
  {
    title: "名称",
    key: "name",
    width: 220,
    ellipsis: { tooltip: true },
    render: (row) => h("code", { class: "inline-code" }, row.name),
  },
  { title: "大小", key: "size", width: 88, align: "right", render: (row) => formatSize(row.size) },
  { title: "创建时间", key: "exportedAt", width: 152, ellipsis: { tooltip: true }, render: (row) => formatTime(row.exportedAt) },
  {
    title: "涵盖内容",
    key: "summary",
    width: 240,
    ellipsis: { tooltip: true },
    render: (row) => summaryLabel(row),
  },
  {
    title: "校验状态",
    key: "verified",
    width: 96,
    render: (row) =>
      h(
        NTag,
        { size: "small", bordered: false, type: row.verified ? "success" : "warning" },
        { default: () => (row.verified ? "可校验" : "未验证") },
      ),
  },
  {
    title: "操作",
    key: "actions",
    width: 148,
    fixed: "right",
    render: (row) => {
      const options: DropdownOption[] = [
        { label: "下载到本地", key: "download", props: { "data-testid": `ws-backup-download-${row.name}` } as Record<string, unknown> },
        { label: "完整性校验", key: "verify", props: { "data-testid": `ws-backup-verify-${row.name}` } as Record<string, unknown> },
        { label: "恢复工作区", key: "restore", props: { "data-testid": `ws-backup-restore-${row.name}` } as Record<string, unknown> },
        { label: "删除", key: "delete", props: { "data-testid": `ws-backup-delete-${row.name}` } as Record<string, unknown> },
      ];
      return h("div", { style: "display:flex;align-items:center;gap:6px" }, [
        h(
          NButton,
          {
            quaternary: true,
            size: "small",
            disabled: Boolean(busyName.value),
            "aria-label": "下载备份",
            onClick: () => downloadBackup(row.name),
          },
          { default: () => "下载" },
        ),
        h(
          NDropdown,
          {
            trigger: "click",
            options,
            disabled: Boolean(busyName.value),
            onSelect: (key: string) => {
              if (key === "download") downloadBackup(row.name);
              if (key === "verify") void verifyBackup(row);
              if (key === "restore") void previewRestore(row);
              if (key === "delete") {
                dialog.warning({
                  title: "删除全量备份",
                  content: `确定删除全量备份「${row.name}」吗？`,
                  positiveText: "删除备份",
                  negativeText: "取消",
                  onPositiveClick: () => deleteBackup(row),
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
                  loading: busyName.value === row.name,
                  disabled: Boolean(busyName.value) && busyName.value !== row.name,
                  "aria-label": "更多操作",
                },
                { default: () => "更多" },
              ),
          },
        ),
      ]);
    },
  },
];

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const response = await kbApi.workspaceBackups.list();
    backups.value = response.backups;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取全量备份列表失败";
  } finally {
    loading.value = false;
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([load(), vaultPanelRef.value?.load()]);
}

async function exportFullBackup(): Promise<void> {
  busyName.value = "export";
  try {
    const created = await kbApi.workspaceBackups.export(includeAttachments.value);
    if (autoDownload.value) {
      triggerUrlDownload(kbApi.workspaceBackups.downloadUrl(created.name), created.name);
    }
    const skippedNote =
      created.skippedProjects.length > 0
        ? `（跳过 ${created.skippedProjects.length} 个缺失目录项目）`
        : "";
    message.success(
      `全量备份已完成：${created.summary.projectCount} 个项目、${created.summary.totalItems} 个条目${skippedNote}`,
    );
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建全量备份失败");
  } finally {
    busyName.value = "";
  }
}

function downloadBackup(name: string): void {
  triggerUrlDownload(kbApi.workspaceBackups.downloadUrl(name), name);
}

async function verifyBackup(entry: WorkspaceBackupEntry): Promise<void> {
  busyName.value = entry.name;
  try {
    const verified = await kbApi.workspaceBackups.verify(entry.name);
    entry.verified = true;
    message.success(`全量备份校验通过：共 ${verified.projectCount} 个项目、${verified.summary.totalItems} 个条目`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "全量备份校验失败");
  } finally {
    busyName.value = "";
  }
}

async function previewRestore(entry: WorkspaceBackupEntry): Promise<void> {
  busyName.value = entry.name;
  try {
    restorePreview.value = await kbApi.workspaceBackups.previewRestore(entry.name);
    restoreName.value = entry.name;
    restoreOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "全量恢复预演失败");
  } finally {
    busyName.value = "";
  }
}

async function deleteBackup(entry: WorkspaceBackupEntry): Promise<void> {
  busyName.value = entry.name;
  try {
    await kbApi.workspaceBackups.delete(entry.name);
    backups.value = backups.value.filter((item) => item.name !== entry.name);
    message.success(`全量备份「${entry.name}」已删除`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除全量备份失败");
  } finally {
    busyName.value = "";
  }
}

function summaryLabel(entry: WorkspaceBackupEntry): string {
  if (!entry.summary) return "清单不可用";
  return `${entry.summary.projectCount} 个项目 · ${entry.summary.totalItems} 条目 · ${entry.summary.totalAttachments} 附件`;
}

function formatSize(size: number): string {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "未知";
}

onMounted(() => { void load(); });
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="全量备份与保险库" subtitle="工作区维护 · 一键打包全部项目、附件与全局关系数据">
        <template #extra>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新备份记录" :loading="loading" @click="refreshAll">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载全量备份与保险库列表
          </n-tooltip>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-card size="small">
        <n-flex align="center" justify="space-between" :size="16" wrap>
          <div class="card-header-stack">
            <span class="card-header-title">一键看板完整全部备份</span>
            <n-text depth="3" class="card-header-sub">
              打包所有进行中与已归档项目的数据库快照、清单、可选附件以及全局注册表与跨项目关系，附带逐文件 SHA-256 校验。
            </n-text>
          </div>
          <n-flex align="center" :size="14" wrap>
            <n-checkbox v-model:checked="includeAttachments">包含附件</n-checkbox>
            <n-checkbox v-model:checked="autoDownload">完成后立即下载</n-checkbox>
            <n-button
              data-testid="workspace-backup-export-button"
              type="primary"
              :loading="busyName === 'export'"
              @click="exportFullBackup"
            >
              <template #icon><KbIcon name="iconoven:database-backup" :size="16" /></template>
              一键完整备份
            </n-button>
          </n-flex>
        </n-flex>
      </n-card>

      <n-tabs v-model:value="activeTab" type="line">
        <n-tab-pane name="workspace">
          <template #tab><span data-testid="backups-tab-workspace">全量备份记录</span></template>
          <n-space vertical :size="14" style="padding-top: 8px">
            <n-alert v-if="loadError" type="error" :title="loadError">
              <n-button size="small" @click="load">重试</n-button>
            </n-alert>
            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">本地全量归档</span>
                  <n-text depth="3" class="card-header-sub">
                    保存在 <code class="inline-code">workspace/_workspace_backups/</code> 目录，可随时下载、校验或预演恢复。
                  </n-text>
                </div>
              </template>
              <n-skeleton v-if="loading && !backups.length" text :repeat="3" />
              <EmptyState
                v-else-if="!backups.length && !loadError"
                description="还没有全量备份记录"
                detail="点击上方「一键完整备份」，生成包含全部看板数据的完整归档。"
                size="small"
              />
              <n-data-table
                v-else-if="backups.length"
                :loading="loading"
                :pagination="backupPagination"
                :columns="columns"
                :data="backups"
                :row-key="(row: WorkspaceBackupEntry) => row.name"
                :row-props="(row: WorkspaceBackupEntry) => ({ 'data-testid': `ws-backup-row-${row.name}` })"
                :scroll-x="960"
                :scrollbar-props="{ trigger: 'none' }"
              />
            </n-card>
          </n-space>
        </n-tab-pane>

        <n-tab-pane name="vault">
          <template #tab><span data-testid="backups-tab-vault">项目保险库</span></template>
          <VaultBackupsPanel ref="vaultPanelRef" />
        </n-tab-pane>
      </n-tabs>

      <WorkspaceRestoreModal
        v-model:show="restoreOpen"
        :backup-name="restoreName"
        :preview="restorePreview"
        @restored="load"
      />
    </n-space>
  </KbPageShell>
</template>
