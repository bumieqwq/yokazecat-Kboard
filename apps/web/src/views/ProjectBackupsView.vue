<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NButton, NDropdown, NTag, useDialog, useMessage } from "naive-ui";
import type { DataTableColumns, DropdownOption } from "naive-ui";
import { useRoute } from "vue-router";
import { kbApi } from "../api";
import type { BackupEntry, Project, RestorePreview } from "../api/types";
import { triggerUrlDownload } from "../utils/fileDownload";
import EmptyState from "../components/EmptyState.vue";
import { useTablePagination } from "../composables/useTablePagination";

const route = useRoute();
const pid = computed(() => String(route.params.pid));
const message = useMessage();
const dialog = useDialog();
const project = ref<Project | null>(null);
const backups = ref<BackupEntry[]>([]);
const loading = ref(false);
const loadError = ref("");
const busyName = ref("");
const includeAttachments = ref(true);
const backupPagination = useTablePagination(15);
const preview = ref<RestorePreview | null>(null);
const restoreName = ref("");
const confirmation = ref("");
const restoreOpen = ref(false);
const restoreCompleted = ref(false);
const result = ref("");

const countKeys = ["items", "comments", "labels", "checklistItems", "activities", "attachments"] as const;
const countLabels: Record<string, string> = {
  items: "条目",
  comments: "评论",
  labels: "标签",
  checklistItems: "清单项",
  activities: "活动记录",
  attachments: "附件",
};
const counts = computed(() =>
  countKeys.map((key) => {
    const backup = preview.value?.backup[key] ?? 0;
    const current = preview.value?.current[key] ?? 0;
    return { key, label: countLabels[key], backup, current, delta: backup - current };
  }),
);

const backupColumns: DataTableColumns<BackupEntry> = [
  {
    title: "名称",
    key: "name",
    width: 240,
    ellipsis: { tooltip: true },
    render: (row) => h("code", { class: "inline-code" }, row.name),
  },
  { title: "大小", key: "size", width: 100, align: "right", render: (row) => sizeLabel(row.size) },
  { title: "创建时间", key: "exportedAt", width: 168, render: (row) => timeLabel(row.exportedAt) },
  { title: "清单计数", key: "counts", width: 340, ellipsis: { tooltip: true }, render: (row) => countSummary(row.counts) },
  {
    title: "校验状态",
    key: "verified",
    width: 100,
    render: (row) =>
      h(NTag, { size: "small", bordered: false, type: row.verified ? "success" : "warning" }, { default: () => (row.verified ? "可校验" : "未验证") }),
  },
  {
    title: "操作",
    key: "actions",
    width: 100,
    fixed: "right",
    render: (row) => {
      const options: DropdownOption[] = [
        { label: "下载到本地", key: "download", props: { "data-testid": `backup-download-${row.name}` } as Record<string, unknown> },
        { label: "校验", key: "verify", props: { "data-testid": `backup-verify-${row.name}` } as Record<string, unknown> },
        { label: "恢复", key: "restore", props: { "data-testid": `backup-restore-${row.name}` } as Record<string, unknown> },
        { label: "删除", key: "delete", props: { "data-testid": `backup-delete-${row.name}` } as Record<string, unknown> },
      ];
      return h(
        NDropdown,
        {
          trigger: "click",
          options,
          disabled: Boolean(busyName.value),
          onSelect: (key: string) => {
            if (key === "download") {
              triggerUrlDownload(kbApi.backups.downloadUrl(pid.value, row.name), row.name);
            }
            if (key === "verify") void verify(row);
            if (key === "restore") void previewRestore(row);
            if (key === "delete") {
              dialog.warning({
                title: "删除备份",
                content: `确定删除备份“${row.name}”吗？`,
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
      );
    },
  },
];

const restoreColumns: DataTableColumns<(typeof counts.value)[number]> = [
  { title: "数据", key: "label", width: 160 },
  { title: "备份", key: "backup", width: 96, align: "right", render: (row) => h("span", { class: "num-cell" }, String(row.backup)) },
  { title: "当前", key: "current", width: 96, align: "right", render: (row) => h("span", { class: "num-cell" }, String(row.current)) },
  {
    title: "变化",
    key: "delta",
    width: 96,
    align: "right",
    render: (row) =>
      row.delta === 0
        ? h("span", { class: "num-cell num-zero" }, "0")
        : h(NTag, { size: "small", bordered: false, type: row.delta < 0 ? "error" : "success" }, { default: () => (row.delta > 0 ? `+${row.delta}` : String(row.delta)) }),
  },
];

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [projectResponse, backupResponse] = await Promise.all([
      kbApi.projects.get(pid.value),
      kbApi.backups.list(pid.value),
    ]);
    project.value = projectResponse.project;
    backups.value = backupResponse.backups;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取备份失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

async function exportBackup(): Promise<void> {
  busyName.value = "export";
  try {
    await kbApi.backups.export(pid.value, includeAttachments.value);
    message.success("备份已创建");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建备份失败");
  } finally {
    busyName.value = "";
  }
}

async function verify(backup: BackupEntry): Promise<void> {
  busyName.value = backup.name;
  try {
    await kbApi.backups.verify(pid.value, backup.name);
    backup.verified = true;
    message.success(`备份“${backup.name}”校验通过`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "备份校验失败");
  } finally {
    busyName.value = "";
  }
}

async function deleteBackup(backup: BackupEntry): Promise<void> {
  busyName.value = backup.name;
  try {
    await kbApi.backups.delete(pid.value, backup.name);
    backups.value = backups.value.filter((entry) => entry.name !== backup.name);
    message.success(`备份“${backup.name}”已删除`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除备份失败");
  } finally {
    busyName.value = "";
  }
}

async function previewRestore(backup: BackupEntry): Promise<void> {
  if (!project.value) {
    message.warning("项目信息尚未加载完成，请稍后重试");
    return;
  }
  busyName.value = backup.name;
  try {
    preview.value = await kbApi.backups.previewRestore(pid.value, backup.name);
    restoreName.value = backup.name;
    confirmation.value = "";
    restoreCompleted.value = false;
    result.value = "";
    restoreOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "恢复预演失败");
  } finally {
    busyName.value = "";
  }
}

async function executeRestore(): Promise<void> {
  if (!preview.value || restoreCompleted.value || confirmation.value !== project.value?.name) return;
  busyName.value = restoreName.value;
  try {
    const restored = await kbApi.backups.restore(pid.value, {
      name: restoreName.value,
      token: preview.value.token,
    });
    restoreCompleted.value = true;
    result.value = `恢复完成。原目录已保留：${restored.previousDirectory}`;
    message.success("项目恢复完成");
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "恢复失败");
  } finally {
    busyName.value = "";
  }
}

function closeRestore(): void {
  if (busyName.value && busyName.value === restoreName.value) return;
  restoreOpen.value = false;
  preview.value = null;
  confirmation.value = "";
  restoreCompleted.value = false;
}

function countSummary(value: Record<string, number> | null): string {
  return value ? countKeys.map((key) => `${countLabels[key]} ${value[key] ?? 0}`).join(" · ") : "清单不可用";
}
function sizeLabel(size: number): string {
  return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(2)} MB`;
}
function timeLabel(value: string | null): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "未知";
}
onMounted(() => { void load(); });
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="备份与恢复" :subtitle="`项目维护 · ${project?.name ?? '项目'} 的备份记录和恢复工具`">
        <template #extra>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新备份列表" :loading="loading" @click="load">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载备份列表
          </n-tooltip>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="loadError" type="error" :title="loadError">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-alert type="warning" title="恢复会覆盖当前数据，旧目录保留">
        执行恢复前请确认备份内容和计数对比。恢复后，原项目目录会保留为 <code class="inline-code">.pre-restore-&lt;时间戳&gt;</code>。
      </n-alert>

      <n-card size="small">
        <n-flex align="center" justify="space-between" :size="16" wrap>
          <div class="card-header-stack">
            <span class="card-header-title">立即创建备份</span>
            <n-text depth="3" class="card-header-sub">生成含清单校验的本地项目归档（ZIP 快照 + 可选附件）。</n-text>
          </div>
          <n-flex align="center" :size="14">
            <n-checkbox v-model:checked="includeAttachments">包含附件</n-checkbox>
            <n-button data-testid="backup-export-button" type="primary" :loading="busyName === 'export'" @click="exportBackup">
              立即备份
            </n-button>
          </n-flex>
        </n-flex>
      </n-card>

      <n-card class="backup-list-panel">
        <template #header>
          <div class="card-header-stack">
            <span class="card-header-title">备份记录</span>
            <n-text depth="3" class="card-header-sub">备份清单包含项目数据计数与校验状态。</n-text>
          </div>
        </template>
        <n-skeleton v-if="loading && !backups.length" text :repeat="3" />
        <EmptyState
          v-else-if="!backups.length && !loadError"
          description="还没有项目备份"
          detail="创建备份后，可在这里校验或预演恢复。"
          size="small"
        />
        <n-data-table
          v-else-if="backups.length"
          :loading="loading"
          :pagination="backupPagination"
          :columns="backupColumns"
          :data="backups"
          :row-key="(row: BackupEntry) => row.name"
          :row-props="(row: BackupEntry) => ({ 'data-testid': `backup-row-${row.name}` })"
          :scroll-x="960"
          :scrollbar-props="{ trigger: 'none' }"
        />
      </n-card>

      <n-modal :show="restoreOpen" preset="card" title="恢复预演与确认" class="restore-dialog" :mask-closable="false" @update:show="!$event && closeRestore()">
        <n-space v-if="preview" vertical :size="14">
          <n-alert type="error" title="恢复会覆盖当前数据，旧目录保留">
            确认恢复“<span class="restore-backup-name">{{ restoreName }}</span>”吗？请先核对下面的备份与当前计数差异。
          </n-alert>

          <n-data-table
            data-testid="restore-preview-counts"
            :columns="restoreColumns"
            :data="counts"
            :row-key="(row: (typeof counts)[number]) => row.key"
            :scroll-x="448"
          />

          <n-alert v-if="preview.warnings.length" type="warning" title="恢复注意事项">
            <div v-for="warning in preview.warnings" :key="warning">{{ warning }}</div>
          </n-alert>

          <n-alert v-if="result" type="success" :title="result" class="restore-result" role="status" />

          <template v-if="!restoreCompleted">
            <n-text>输入项目名称 <strong>{{ project?.name }}</strong> 以确认执行：</n-text>
            <n-input
              data-testid="restore-confirm-input"
              v-model:value="confirmation"
              :placeholder="project?.name"
              :disabled="busyName === restoreName"
              autocomplete="off"
            />
          </template>

          <n-space justify="end" :size="12">
            <n-button :disabled="busyName === restoreName" @click="closeRestore">{{ restoreCompleted ? "关闭" : "取消" }}</n-button>
            <n-button
              v-if="!restoreCompleted"
              data-testid="restore-execute-button"
              type="error"
              :disabled="confirmation !== project?.name"
              :loading="busyName === restoreName"
              @click="executeRestore"
            >
              执行恢复
            </n-button>
          </n-space>
        </n-space>
      </n-modal>
    </n-space>
  </KbPageShell>
</template>
