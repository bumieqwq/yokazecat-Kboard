<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMessage } from "naive-ui";
import { useRoute } from "vue-router";
import { api } from "../api";
import type { Project } from "../api/types";
import GlobalNav from "../components/GlobalNav.vue";
import EmptyState from "../components/EmptyState.vue";

interface BackupEntry { name: string; size: number; exportedAt: string | null; counts: Record<string, number> | null; verified: boolean; }
interface RestorePreview { token: string; backup: Record<string, number>; current: Record<string, number>; warnings: string[]; }
const route = useRoute();
const pid = computed(() => String(route.params.pid));
const message = useMessage();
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
  <main class="app-shell">
    <header class="topbar"><GlobalNav /><span class="crumb-separator">/</span><strong>项目备份</strong><span class="topbar-spacer" /><n-button secondary aria-label="刷新备份列表" :loading="loading" @click="load">刷新</n-button></header>
    <section class="settings-content">
      <div class="settings-heading"><div><p class="eyebrow">项目维护</p><h1>备份与恢复</h1><p>{{ project?.name ?? "项目" }} 的备份记录和恢复工具</p></div></div>
      <n-alert type="warning" title="恢复会覆盖当前数据，旧目录保留" class="backup-warning">执行恢复前请确认备份内容和计数对比。恢复后，原项目目录会保留为 `.pre-restore-<时间戳>`。</n-alert>
      <section class="settings-panel backup-actions">
        <div><strong>立即创建备份</strong><p class="muted">创建可下载和恢复的项目归档。</p></div>
        <n-checkbox v-model:checked="includeAttachments">包含附件</n-checkbox>
        <n-button data-testid="backup-export-button" type="primary" :loading="busyName === 'export'" @click="exportBackup">立即备份</n-button>
      </section>
      <section class="settings-panel backup-list-panel">
        <div class="settings-section-heading"><div><h2>备份记录</h2><p>备份清单包含项目数据计数与校验状态。</p></div></div>
        <n-skeleton v-if="loading && !backups.length" text :repeat="3" />
        <EmptyState v-else-if="!backups.length" description="还没有项目备份" detail="创建备份后，可在这里校验或预演恢复。" />
        <div v-else class="backup-table-wrap"><table class="backup-table"><thead><tr><th>名称</th><th>大小</th><th>创建时间</th><th>清单计数</th><th>校验状态</th><th>操作</th></tr></thead>
          <tbody><tr v-for="backup in backups" :key="backup.name" :data-testid="`backup-row-${backup.name}`"><td><code>{{ backup.name }}</code></td><td>{{ sizeLabel(backup.size) }}</td><td>{{ timeLabel(backup.exportedAt) }}</td><td>{{ countSummary(backup.counts) }}</td><td><n-tag :type="backup.verified ? 'success' : 'warning'">{{ backup.verified ? "可校验" : "未验证" }}</n-tag></td><td><div class="backup-row-actions"><n-button size="small" :data-testid="`backup-verify-${backup.name}`" :loading="busyName === backup.name" @click="verify(backup)">校验</n-button><n-button size="small" type="warning" :data-testid="`backup-restore-${backup.name}`" :loading="busyName === backup.name" @click="previewRestore(backup)">恢复</n-button></div></td></tr></tbody>
        </table></div>
      </section>
    </section>
    <n-modal :show="restoreOpen" preset="card" title="恢复预演与确认" class="restore-dialog" :mask-closable="false" @update:show="!$event && closeRestore()">
      <template v-if="preview">
        <n-alert type="error" title="恢复会覆盖当前数据，旧目录保留">确认恢复“<span class="restore-backup-name">{{ restoreName }}</span>”吗？请先核对下面的备份与当前计数。</n-alert>
        <div class="backup-table-wrap restore-counts"><table class="backup-table"><thead><tr><th>数据</th><th>备份</th><th>当前</th></tr></thead><tbody><tr v-for="count in counts" :key="count.key"><th>{{ count.label }}</th><td>{{ count.backup }}</td><td>{{ count.current }}</td></tr></tbody></table></div>
        <ul v-if="preview.warnings.length" class="restore-warnings"><li v-for="warning in preview.warnings" :key="warning">{{ warning }}</li></ul>
        <p>输入项目名称 <strong>{{ project?.name }}</strong> 以确认执行：</p>
        <n-input data-testid="restore-confirm-input" v-model:value="confirmation" :placeholder="project?.name" autocomplete="off" />
        <p v-if="result" class="restore-result" role="status">{{ result }}</p>
        <div class="dialog-actions"><n-button @click="closeRestore">取消</n-button><n-button data-testid="restore-execute-button" type="error" :disabled="confirmation !== project?.name" :loading="busyName === restoreName" @click="executeRestore">执行恢复</n-button></div>
      </template>
    </n-modal>
  </main>
</template>
