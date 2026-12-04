<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NButton, NCode, NDropdown, NTag, useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { api } from "../api";
import type { Project } from "../api/types";
import EmptyState from "../components/EmptyState.vue";

type Scope = "read" | "write" | "admin";
interface TokenEntry { id: string; name: string; scope: Scope; projects: "*" | string[]; createdAt: string; lastUsedAt: string | null; useCount: number; revokedAt: string | null; }
const message = useMessage();
const tokens = ref<TokenEntry[]>([]);
const projects = ref<Project[]>([]);
const loading = ref(false);
const createOpen = ref(false);
const tokenName = ref("");
const scope = ref<Scope>("read");
const projectScope = ref<"*" | "selected">("*");
const selectedProjects = ref<string[]>([]);
const creating = ref(false);
const createdSecret = ref("");
const createdName = ref("");
const revokeTarget = ref<TokenEntry | null>(null);
const projectOptions = computed(() => projects.value.filter((project) => project.state === "active").map((project) => ({ label: project.name, value: project.id })));
const stdioConfig = `{
  "mcpServers": {
    "kboard": {
      "command": "pnpm",
      "args": ["--filter", "@kboard/server", "exec", "tsx", "src/mcp/stdio.ts"],
      "env": { "MCP_TOKEN": "kb_…" }
    }
  }
}`;

async function load(): Promise<void> {
  loading.value = true;
  try {
    const [tokenResponse, projectResponse] = await Promise.all([
      api.get<{ tokens: TokenEntry[] }>("/api/v1/mcp/tokens"),
      api.get<{ projects: Project[] }>("/api/v1/projects"),
    ]);
    tokens.value = tokenResponse.tokens;
    projects.value = projectResponse.projects;
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "读取 MCP 令牌失败"); }
  finally { loading.value = false; }
}

async function createToken(): Promise<void> {
  if (!tokenName.value.trim() || creating.value || (projectScope.value === "selected" && !selectedProjects.value.length)) return;
  creating.value = true;
  try {
    const created = await api.post<{ token: string; name: string }>("/api/v1/mcp/tokens", { name: tokenName.value.trim(), scope: scope.value, projects: projectScope.value === "*" ? "*" : selectedProjects.value });
    createdSecret.value = created.token;
    createdName.value = created.name;
    createOpen.value = false;
    tokenName.value = "";
    await load();
  } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "创建令牌失败"); }
  finally { creating.value = false; }
}

async function copySecret(): Promise<void> {
  try { await navigator.clipboard.writeText(createdSecret.value); message.success("令牌已复制"); }
  catch { message.warning("浏览器未允许访问剪贴板，请手动复制令牌"); }
}

function closeSecret(): void { createdSecret.value = ""; createdName.value = ""; }
async function revokeToken(): Promise<void> {
  if (!revokeTarget.value) return;
  const target = revokeTarget.value;
  try { await api.delete(`/api/v1/mcp/tokens/${target.id}`); message.success(`令牌“${target.name}”已吊销`); revokeTarget.value = null; await load(); }
  catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "吊销令牌失败"); }
}
function projectNames(value: "*" | string[]): string { return value === "*" ? "全部项目" : value.map((id) => projects.value.find((project) => project.id === id)?.name ?? id).join("、") || "无项目"; }
function timeLabel(value: string | null): string { return value ? new Date(value).toLocaleString("zh-CN") : "从未"; }
const tokenColumns: DataTableColumns<TokenEntry> = [
  { title: "名称", key: "name", width: 170 },
  { title: "Scope", key: "scope", width: 100, render: (row) => h(NTag, { size: "small" }, { default: () => row.scope }) },
  { title: "项目范围", key: "projects", width: 180, render: (row) => projectNames(row.projects) },
  { title: "创建时间", key: "createdAt", width: 190, render: (row) => timeLabel(row.createdAt) },
  { title: "最后使用", key: "lastUsedAt", width: 190, render: (row) => timeLabel(row.lastUsedAt) },
  { title: "使用次数", key: "useCount", width: 100 },
  { title: "状态", key: "revokedAt", width: 120, render: (row) => h(NTag, { type: row.revokedAt ? "error" : "success" }, { default: () => row.revokedAt ? "已吊销" : "有效" }) },
  { title: "操作", key: "actions", width: 110, fixed: "right", render: (row) => row.revokedAt ? "—" : h(NDropdown, { trigger: "click", options: [{ label: "吊销", key: "revoke", props: { "data-testid": `token-revoke-${row.name}` } as never }], onSelect: () => { revokeTarget.value = row; } }, { default: () => h(NButton, { quaternary: true, size: "small", "aria-label": "更多操作", "data-testid": `token-more-${row.name}` } as never, { default: () => "更多" }) }) },
];
onMounted(() => { void load(); });
</script>

<template>
  <n-layout-content content-style="padding: 24px; max-width: 1328px; margin: 0 auto"><n-space vertical :size="16">
      <n-page-header title="MCP 令牌" subtitle="为 MCP 客户端创建访问凭据。令牌明文只在创建后显示一次。"><template #extra><n-space :size="12"><n-button secondary aria-label="刷新 MCP 令牌" :loading="loading" @click="load">刷新</n-button><n-button data-testid="token-create-button" type="primary" @click="createOpen = true">创建令牌</n-button></n-space></template></n-page-header>
      <n-space vertical size="large">
      <n-card>
        <template #header><div><n-h3>访问令牌</n-h3><n-text depth="3">吊销后，客户端不能再使用此令牌。</n-text></div></template>
        <n-skeleton v-if="loading && !tokens.length" text :repeat="3" />
        <EmptyState v-else-if="!tokens.length" description="还没有 MCP 令牌" detail="创建令牌后，可为客户端配置 stdio 或 HTTP 连接。" />
        <n-data-table v-else class="token-table" :columns="tokenColumns" :data="tokens" :row-key="(row:TokenEntry)=>row.id" :row-props="(row:TokenEntry)=>({ 'data-testid':`token-row-${row.name}` })" :scroll-x="1250" />
      </n-card>
      <n-card class="mcp-instructions">
        <template #header><div><n-h3>客户端配置</n-h3><n-text depth="3">将下面的占位值替换为刚创建并复制的令牌。</n-text></div></template>
        <n-h3>stdio（Claude Desktop）</n-h3><p>在客户端 MCP 配置的 server 环境变量中设置 <code>MCP_TOKEN</code>，并让命令运行本项目的 MCP stdio 入口：</p>
        <n-code :code="stdioConfig" language="json" word-wrap data-testid="mcp-config-code" />
        <n-h3>HTTP（Streamable HTTP）</n-h3><p>将 MCP endpoint 指向此服务的 <code>/mcp</code>，并在请求中携带 Bearer 令牌：</p>
        <pre><code>Authorization: Bearer kb_…</code></pre>
      </n-card>
      </n-space>
    <n-modal :show="createOpen" preset="card" title="创建 MCP 令牌" class="settings-modal" @update:show="createOpen = $event">
      <n-form-item label="名称"><n-input v-model:value="tokenName" placeholder="例如：Claude Desktop" /></n-form-item>
      <n-form-item label="Scope"><n-select v-model:value="scope" :options="[{label:'read（只读）',value:'read'},{label:'write（读写）',value:'write'},{label:'admin（管理）',value:'admin'}]" /></n-form-item>
      <n-form-item label="项目范围"><n-select v-model:value="projectScope" :options="[{label:'全部项目',value:'*'},{label:'指定项目',value:'selected'}]" /></n-form-item>
      <n-form-item v-if="projectScope === 'selected'" label="指定项目"><n-select v-model:value="selectedProjects" multiple :options="projectOptions" placeholder="选择一个或多个项目" /></n-form-item>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="createOpen = false">取消</n-button><n-button type="primary" :loading="creating" :disabled="!tokenName.trim() || (projectScope === 'selected' && !selectedProjects.length)" @click="createToken">创建</n-button></n-space>
    </n-modal>
    <n-modal :show="!!createdSecret" preset="card" title="请立即复制令牌" class="settings-modal token-secret-dialog" :mask-closable="false" @update:show="!$event && closeSecret()">
      <n-alert type="warning" title="令牌明文只显示一次">关闭此窗口后无法再次查看。请现在复制并安全保存。</n-alert>
      <p>{{ createdName }}</p><code data-testid="token-secret" class="token-secret">{{ createdSecret }}</code>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="closeSecret">已妥善保存，关闭</n-button><n-dropdown trigger="click" :options="[{ label: '复制令牌', key: 'copy', props: { 'data-testid': 'token-copy-button' } as never }]" @select="copySecret"><n-button type="primary" aria-label="更多操作">更多</n-button></n-dropdown></n-space>
    </n-modal>
    <n-modal :show="!!revokeTarget" preset="card" title="确认吊销令牌" class="settings-modal" @update:show="!$event && (revokeTarget = null)">
      <n-alert type="error" title="吊销后无法撤销">确定吊销“{{ revokeTarget?.name }}”？使用此令牌的 MCP 客户端将无法继续访问。</n-alert>
      <n-space justify="end" :size="12" style="margin-top: 16px"><n-button @click="revokeTarget = null">取消</n-button><n-button type="error" @click="revokeToken">确认吊销</n-button></n-space>
    </n-modal>
  </n-space></n-layout-content>
</template>
