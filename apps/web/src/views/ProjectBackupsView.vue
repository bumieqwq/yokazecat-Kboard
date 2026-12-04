<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NButton, NDropdown, NSpace, NTag, useDialog, useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { useRoute } from "vue-router";
import { api } from "../api";
import type { Project } from "../api/types";
import EmptyState from "../components/EmptyState.vue";

interface BackupEntry { name: string; size: number; exportedAt: string | null; counts: Record<string, number> | null; verified: boolean; }
interface RestorePreview { token: string; backup: Record<string, number>; current: Record<string, number>; warnings: string[]; }
const route = useRoute();
const pid = computed(() => String(route.params.pid));
const message = useMessage();
const dialog = useDialog();
const project = ref<Project | null>(null);
const backups = ref<BackupEntry[]>([]);
const loading = ref(false);
const busyName = ref("");
const includeAttachments = ref(true);
const preview = ref<RestorePreview | null>(null);
const restoreName = ref("");
const confirmation = ref("");
const restoreOpen = ref(false);
const result = ref("");
const countKeys = ["items", "comments", "labels", "checklistItems", "activities", "attachments"] as const;
const countLabels: Record<string, string> = { items: "条目", comments: "评论", labels: "标签", checklistItems: "清单项", activities: "活动记录", attachments: "附件" };
const counts = computed(() => countKeys.map((key) => ({ key, label: countLabels[key], backup: preview.value?.backup[key] ?? 0, current: preview.value?.current[key] ?? 0 })));
const backupColumns: DataTableColumns<BackupEntry> = [
  { title: "名称", key: "name", width: 220, render: (row) => h("code", null, row.name) },
  { title: "大小", key: "size", width: 110, render: (row) => sizeLabel(row.size) },
  { title: "创建时间", key: "exportedAt", width: 190, render: (row) => timeLabel(row.exportedAt) },
  { title: "清单计数", key: "counts", width: 360, render: (row) => countSummary(row.counts) },
  { title: "校验状态", key: "verified", width: 120, render: (row) => h(NTag, { type: row.verified ? "success" : "warning" }, { default: () => row.verified ? "可校验" : "未验证" }) },
  { title: "操作", key: "actions", width: 110, fixed: "right", render: (row) => h(NDropdown, {
    trigger: "click",
    options: [
      { label: "校验", key: "verify", props: { "data-testid": `backup-verify-${row.name}` } as never },
      { label: "恢复", key: "restore", props: { "data-testid": `backup-restore-${row.name}` } as never },
      { label: "删除", key: "delete", props: { "data-testid": `backup-delete-${row.name}` } as never },
    ],
    onSelect: (key: string) => {
      if (key === "verify") void verify(row);
      if (key === "restore") void previewRestore(row);
      if (key === "delete") dialog.warning({ title: "删除备份", content: `确定删除备份“${row.name}”吗？`, positiveText: "删除备份", negativeText: "取消", onPositiveClick: () => deleteBackup(row) });
    },
  }, { default: () => h(NButton, { quaternary: true, size: "small", "aria-label": "更多操作" }, { default: () => "更多" }) }) },
];
const restoreColumns: DataTableColumns<(typeof counts.value)[number]> = [
  { title: "数据", key: "label", width: 180 },
  { title: "备份", key: "backup", width: 100 },
  { title: "当前", key: "current", width: 100 },
];

async function load(): Promise<void> {
  loading.value = true;
  try {
    const [projectResponse, backupResponse] = await Promise.all([
      api.get<{ project: Project }>(`/api/v1/projects/${pid.value}`),
      api.get<{ backups: BackupEntry[] }>(`/api/v1/projects/${pid.value}/backups`),
    ]);
    project.value = projectResponse.project;
    backups.value = backupResponse.backups;
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "读取备份失败"); }
  finally { loading.value = false; }
}

async function exportBackup(): Promise<void> {
  busyName.value = "export";
  try {
    await api.post(`/api/v1/projects/${pid.value}/backups`, { includeAttachments: includeAttachments.value });
    message.success("备份已创建");
    await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "创建备份失败"); }
  finally { busyName.value = ""; }
}

async function verify(backup: BackupEntry): Promise<void> {
  busyName.value = backup.name;
  try {
    await api.post(`/api/v1/projects/${pid.value}/backups/${encodeURIComponent(backup.name)}/verify`);
    backup.verified = true;
    message.success(`备份“${backup.name}”校验通过`);
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "备份校验失败"); }
  finally { busyName.value = ""; }
}

async function deleteBackup(backup: BackupEntry): Promise<void> {
  busyName.value = backup.name;
  try {
    await api.delete(`/api/v1/projects/${pid.value}/backups/${encodeURIComponent(backup.name)}`);
    backups.value = backups.value.filter((entry) => entry.name !== backup.name);
    message.success(`备份“${backup.name}”已删除`);
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "删除备份失败"); }
  finally { busyName.value = ""; }
}

async function previewRestore(backup: BackupEntry): Promise<void> {
  busyName.value = backup.name;
  try {
    preview.value = await api.post<RestorePreview>(`/api/v1/projects/${pid.value}/restore/preview`, { name: backup.name });
    restoreName.value = backup.name;
    confirmation.value = "";
    result.value = "";
    restoreOpen.value = true;
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "恢复预演失败"); }
  finally { busyName.value = ""; }
}

async function executeRestore(): Promise<void> {
  if (!preview.value || confirmation.value !== project.value?.name) return;
  busyName.value = restoreName.value;
  try {
    const restored = await api.post<{ restored: true; previousDirectory: string }>(`/api/v1/projects/${pid.value}/restore`, { name: restoreName.value, token: preview.value.token });
    result.value = `恢复完成。原目录已保留：${restored.previousDirectory}`;
    message.success("项目恢复完成");
    await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "恢复失败"); }
  finally { busyName.value = ""; }
}

function closeRestore(): void { restoreOpen.value = false; preview.value = null; confirmation.value = ""; }
function countSummary(value: Record<string, number> | null): string { return value ? countKeys.map((key) => `${countLabels[key]} ${value[key] ?? 0}`).join(" · ") : "清单不可用"; }
function sizeLabel(size: number): string { return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(2)} MB`; }
function timeLabel(value: string | null): string { return value ? new Date(value).toLocaleString("zh-CN") : "未知"; }
onMounted(() => { void load(); });
</script>

<template>
  <n-layout-content content-style="padding: 24px; max-width: 1328px; margin: 0 auto"><n-space vertical :size="16">
      <n-page-header :subtitle="`项目维护 · ${project?.name ?? '项目'} 的备份记录和恢复工具`"><template #title><n-h1>备份与恢复</n-h1></template><template #extra><n-space :size="12"><n-button secondary aria-label="刷新备份列表" :loading="loading" @click="load">刷新</n-button></n-space></template></n-page-header>
      <n-card class="backup-warning-card"><n-alert type="warning" title="恢复会覆盖当前数据，旧目录保留" class="backup-warning">执行恢复前请确认备份内容和计数对比。恢复后，原项目目录会保留为 `.pre-restore-<时间戳>`。</n-alert></n-card>
      <n-card class="backup-actions-card">
        <n-flex align="center" :size="18" wrap><n-space vertical :size="4"><strong>立即创建备份</strong><n-text depth="3">创建可下载和恢复的项目归档。</n-text></n-space>
        <n-checkbox v-model:checked="includeAttachments">包含附件</n-checkbox>
        <n-button data-testid="backup-export-button" type="primary" :loading="busyName === 'export'" @click="exportBackup">立即备份</n-button>
        </n-flex>
      </n-card>
      <n-card class="backup-list-panel">
        <template #header><n-h3>备份记录</n-h3></template><n-text depth="3">备份清单包含项目数据计数与校验状态。</n-text>
        <n-skeleton v-if="loading && !backups.length" text :repeat="3" />
        <EmptyState v-else-if="!backups.length" description="还没有项目备份" detail="创建备份后，可在这里校验或预演恢复。" />
        <n-data-table v-else :columns="backupColumns" :data="backups" :row-key="(row:BackupEntry)=>row.name" :row-props="(row:BackupEntry)=>({ 'data-testid':`backup-row-${row.name}` })" :scroll-x="1150" />
      </n-card>
    <n-modal :show="restoreOpen" preset="card" title="恢复预演与确认" class="restore-dialog" :mask-closable="false" @update:show="!$event && closeRestore()">
      <template v-if="preview">
        <n-alert type="error" title="恢复会覆盖当前数据，旧目录保留">确认恢复“<span class="restore-backup-name">{{ restoreName }}</span>”吗？请先核对下面的备份与当前计数。</n-alert>
        <n-data-table data-testid="restore-preview-counts" :columns="restoreColumns" :data="counts" :row-key="(row:(typeof counts)[number])=>row.key" :scroll-x="380" />
        <ul v-if="preview.warnings.length" class="restore-warnings"><li v-for="warning in preview.warnings" :key="warning">{{ warning }}</li></ul>
        <p>输入项目名称 <strong>{{ project?.name }}</strong> 以确认执行：</p>
        <n-input data-testid="restore-confirm-input" v-model:value="confirmation" :placeholder="project?.name" autocomplete="off" />
        <p v-if="result" class="restore-result" role="status">{{ result }}</p>
        <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="closeRestore">取消</n-button><n-button data-testid="restore-execute-button" type="error" :disabled="confirmation !== project?.name" :loading="busyName === restoreName" @click="executeRestore">执行恢复</n-button></n-space>
      </template>
    </n-modal>
  </n-space></n-layout-content>
</template>
