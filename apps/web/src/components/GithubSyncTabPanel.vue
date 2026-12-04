<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { GithubConfig, GithubSyncLog } from "../api/types";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{ projectId: string }>();
const message = useMessage();

const loading = ref(false);
const saving = ref(false);
const syncing = ref(false);
const loadError = ref("");

const enabled = ref(false);
const owner = ref("");
const repo = ref("");
const apiBaseUrl = ref("https://api.github.com");
const tokenInput = ref("");
const hasToken = ref(false);
const tokenHint = ref("");
const lastSyncedAt = ref<string | null>(null);
const lastError = ref<string | null>(null);
const logs = ref<GithubSyncLog[]>([]);

function applyConfig(config: GithubConfig): void {
  enabled.value = config.enabled;
  owner.value = config.owner;
  repo.value = config.repo;
  apiBaseUrl.value = config.apiBaseUrl || "https://api.github.com";
  hasToken.value = config.hasToken;
  tokenHint.value = config.tokenHint;
  lastSyncedAt.value = config.lastSyncedAt;
  lastError.value = config.lastError;
  tokenInput.value = "";
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const res = await kbApi.github.getConfig(props.projectId);
    applyConfig(res.config);
    logs.value = res.logs;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取 GitHub 同步配置失败";
  } finally {
    loading.value = false;
  }
}

onMounted(() => { void load(); });
watch(() => props.projectId, () => { void load(); });

async function saveConfig(): Promise<void> {
  saving.value = true;
  try {
    const payload = {
      enabled: enabled.value,
      owner: owner.value.trim(),
      repo: repo.value.trim(),
      apiBaseUrl: apiBaseUrl.value.trim() || "https://api.github.com",
      ...(tokenInput.value.trim() ? { token: tokenInput.value.trim() } : {}),
    };
    const res = await kbApi.github.saveConfig(props.projectId, payload);
    applyConfig(res.config);
    message.success("GitHub 同步配置已保存");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存 GitHub 同步配置失败");
  } finally {
    saving.value = false;
  }
}

async function clearToken(): Promise<void> {
  saving.value = true;
  try {
    const res = await kbApi.github.saveConfig(props.projectId, { token: null });
    applyConfig(res.config);
    message.success("已清除保存的访问令牌");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "清除令牌失败");
  } finally {
    saving.value = false;
  }
}

async function triggerSync(): Promise<void> {
  if (syncing.value) return;
  syncing.value = true;
  try {
    const res = await kbApi.github.sync(props.projectId, "full");
    applyConfig(res.config);
    logs.value = res.logs;
    message.success(`同步完成：${res.result.message}`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "GitHub 同步失败");
    await load();
  } finally {
    syncing.value = false;
  }
}

function formatTime(iso: string | null): string {
  if (!iso) return "从未同步";
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}
</script>

<template>
  <n-space vertical :size="16" style="padding-top: 8px">
    <n-card>
      <template #header>
        <div class="card-header-stack">
          <span class="card-header-title">GitHub Issues / PR 轻量同步</span>
          <n-text depth="3" class="card-header-sub">
            可选外联插件：默认关闭保持 100% 纯离线零外联；PAT 加密存储，接口绝不回传明文。
          </n-text>
        </div>
      </template>
      <template #header-extra>
        <n-button
          data-testid="github-sync-button"
          aria-label="立即执行 GitHub 同步"
          type="primary"
          secondary
          :loading="syncing"
          :disabled="!enabled || !owner.trim() || !repo.trim()"
          @click="triggerSync"
        >
          <template #icon><KbIcon name="iconoven:git-branch" :size="16" /></template>
          立即同步
        </n-button>
      </template>

      <n-alert v-if="loadError" type="error" :title="loadError" style="margin-bottom: 12px">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-alert v-if="lastError" type="warning" :title="`最近一次同步异常：${lastError}`" style="margin-bottom: 12px" />

      <n-skeleton v-if="loading" text :repeat="4" />
      <n-form v-else label-placement="top" style="max-width: 760px" @submit.prevent="saveConfig">
        <n-form-item label="启用同步">
          <n-flex align="center" :size="12">
            <n-switch
              v-model:value="enabled"
              data-testid="github-enabled-switch"
              aria-label="启用 GitHub 同步"
            />
            <n-text depth="3" style="font-size: 12px">
              上次成功同步：{{ formatTime(lastSyncedAt) }}
            </n-text>
          </n-flex>
        </n-form-item>

        <n-grid cols="1 m:2" responsive="screen" :x-gap="12">
          <n-grid-item>
            <n-form-item label="仓库 Owner / 组织名">
              <n-input
                v-model:value="owner"
                data-testid="github-owner-input"
                placeholder="例如：octocat"
              />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="仓库名称 Repo">
              <n-input
                v-model:value="repo"
                data-testid="github-repo-input"
                placeholder="例如：kboard"
              />
            </n-form-item>
          </n-grid-item>
        </n-grid>

        <n-form-item label="API 基础地址（默认 GitHub 官方，支持企业版或本地 Mock）">
          <n-input
            v-model:value="apiBaseUrl"
            data-testid="github-api-base-input"
            placeholder="https://api.github.com"
          />
        </n-form-item>

        <n-form-item label="Personal Access Token（PAT，仅用于拉取私有仓库及回推状态）">
          <n-space vertical :size="6" style="width: 100%">
            <n-flex align="center" :size="8" wrap>
              <n-input
                v-model:value="tokenInput"
                data-testid="github-token-input"
                type="password"
                show-password-on="click"
                style="flex: 1; min-width: 220px"
                :placeholder="hasToken ? `已配置令牌（${tokenHint}），留空保持不变` : '输入 ghp_... 访问令牌'"
              />
              <n-button
                v-if="hasToken"
                size="small"
                quaternary
                type="error"
                :disabled="saving"
                @click="clearToken"
              >
                清除令牌
              </n-button>
            </n-flex>
            <n-tag v-if="hasToken" size="small" :bordered="false" type="success" data-testid="github-token-masked">
              已脱敏保存：{{ tokenHint }}
            </n-tag>
          </n-space>
        </n-form-item>

        <n-button
          data-testid="github-save-button"
          type="primary"
          :loading="saving"
          @click="saveConfig"
        >
          保存同步配置
        </n-button>
      </n-form>
    </n-card>

    <n-card>
      <template #header>
        <div class="card-header-stack">
          <span class="card-header-title">同步日志</span>
          <n-text depth="3" class="card-header-sub">记录最近 20 次手动或自动拉取与状态回推结果。</n-text>
        </div>
      </template>

      <EmptyState v-if="!logs.length" description="还没有同步记录" size="small" />
      <n-list v-else :show-divider="true" data-testid="github-sync-logs">
        <n-list-item v-for="log in logs" :key="log.id">
          <n-flex align="center" justify="space-between" :size="10" wrap>
            <n-flex align="center" :size="8" wrap>
              <n-tag size="small" :bordered="false" :type="log.status === 'ok' ? 'success' : 'error'">
                {{ log.status === "ok" ? "成功" : "失败" }}
              </n-tag>
              <n-tag size="small" :bordered="false">{{ log.direction }}</n-tag>
              <span>{{ log.message }}</span>
            </n-flex>
            <n-text depth="3" style="font-size: 12px">{{ formatTime(log.createdAt) }}</n-text>
          </n-flex>
        </n-list-item>
      </n-list>
    </n-card>
  </n-space>
</template>
