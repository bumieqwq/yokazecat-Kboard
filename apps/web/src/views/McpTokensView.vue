<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from "vue";
import { NButton, NCode, NDropdown, NTag, useMessage } from "naive-ui";
import type { DataTableColumns, DropdownOption } from "naive-ui";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { McpTokenEntry as TokenEntry, McpTokenScope as Scope, Project } from "../api/types";
import AgentChangesDrawer from "../components/AgentChangesDrawer.vue";
import EmptyState from "../components/EmptyState.vue";
import { useTablePagination } from "../composables/useTablePagination";
import McpAuditPanel from "../components/McpAuditPanel.vue";
import { renderOptionWithTooltip } from "../utils/selectHelpers";

const router = useRouter();
const message = useMessage();
const activeTab = ref<"tokens" | "audit">("tokens");
const tokenPagination = useTablePagination(15);
const agentReviewOpen = ref(false);
const reviewProjectId = ref<string | undefined>(undefined);
const auditPanelRef = ref<InstanceType<typeof McpAuditPanel> | null>(null);
const tokens = ref<TokenEntry[]>([]);
const projects = ref<Project[]>([]);
const loading = ref(false);
const loadError = ref("");
const createOpen = ref(false);
const tokenName = ref("");
const scope = ref<Scope>("read");
const projectScope = ref<"*" | "selected">("*");
const selectedProjects = ref<string[]>([]);
const creating = ref(false);
const revoking = ref(false);
const createdSecret = ref("");
const createdName = ref("");
const copiedSecret = ref(false);
const copiedSnippet = ref<"stdio" | "http" | null>(null);
const revokeTarget = ref<TokenEntry | null>(null);

const projectOptions = computed(() =>
  projects.value.filter((project) => project.state === "active").map((project) => ({ label: project.name, value: project.id })),
);
const stdioConfig = `{
  "mcpServers": {
    "kboard": {
      "command": "pnpm",
      "args": ["--filter", "@kboard/server", "exec", "tsx", "src/mcp/stdio.ts"],
      "env": { "MCP_TOKEN": "kb_…" }
    }
  }
}`;
const httpConfig = "Authorization: Bearer kb_…";

watch(createOpen, (open) => {
  if (!open) {
    tokenName.value = "";
    scope.value = "read";
    projectScope.value = "*";
    selectedProjects.value = [];
  }
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const [tokenResponse, projectResponse] = await Promise.all([
      kbApi.mcp.listTokens(),
      kbApi.projects.list(),
    ]);
    tokens.value = tokenResponse.tokens;
    projects.value = projectResponse.projects;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取 MCP 令牌失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

async function createToken(): Promise<void> {
  if (!tokenName.value.trim() || creating.value || (projectScope.value === "selected" && !selectedProjects.value.length)) return;
  creating.value = true;
  try {
    const created = await kbApi.mcp.createToken({
      name: tokenName.value.trim(),
      scope: scope.value,
      projects: projectScope.value === "*" ? "*" : selectedProjects.value,
    });
    createdSecret.value = created.token;
    createdName.value = created.name;
    copiedSecret.value = false;
    createOpen.value = false;
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建令牌失败");
  } finally {
    creating.value = false;
  }
}

async function copySecret(): Promise<void> {
  try {
    await navigator.clipboard.writeText(createdSecret.value);
    copiedSecret.value = true;
    message.success("令牌已复制");
  } catch {
    message.warning("浏览器未允许访问剪贴板，请手动复制令牌");
  }
}

async function copySnippet(kind: "stdio" | "http", text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    copiedSnippet.value = kind;
    message.success("配置已复制");
    setTimeout(() => { if (copiedSnippet.value === kind) copiedSnippet.value = null; }, 2000);
  } catch {
    message.warning("浏览器未允许访问剪贴板，请手动复制");
  }
}

function closeSecret(): void {
  createdSecret.value = "";
  createdName.value = "";
  copiedSecret.value = false;
}

async function revokeToken(): Promise<void> {
  if (!revokeTarget.value || revoking.value) return;
  revoking.value = true;
  const target = revokeTarget.value;
  try {
    await kbApi.mcp.revokeToken(target.id);
    message.success(`令牌“${target.name}”已吊销`);
    revokeTarget.value = null;
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "吊销令牌失败");
  } finally {
    revoking.value = false;
  }
}

function projectNames(value: "*" | string[]): string {
  return value === "*" ? "全部项目" : value.map((id) => projects.value.find((project) => project.id === id)?.name ?? id).join("、") || "无项目";
}
function timeLabel(value: string | null): string {
  return value ? new Date(value).toLocaleString("zh-CN") : "从未";
}

const tokenColumns: DataTableColumns<TokenEntry> = [
  { title: "名称", key: "name", width: 150, ellipsis: { tooltip: true } },
  {
    title: "Scope",
    key: "scope",
    width: 76,
    render: (row) =>
      h(NTag, { size: "small", bordered: false, type: row.scope === "admin" ? "warning" : row.scope === "write" ? "info" : "default" }, { default: () => row.scope }),
  },
  { title: "项目范围", key: "projects", width: 110, ellipsis: { tooltip: true }, render: (row) => projectNames(row.projects) },
  { title: "创建时间", key: "createdAt", width: 156, render: (row) => timeLabel(row.createdAt) },
  { title: "最后使用", key: "lastUsedAt", width: 136, render: (row) => timeLabel(row.lastUsedAt) },
  { title: "使用次数", key: "useCount", width: 88, align: "right" },
  {
    title: "状态",
    key: "revokedAt",
    width: 76,
    render: (row) =>
      h(NTag, { size: "small", bordered: false, type: row.revokedAt ? "error" : "success" }, { default: () => (row.revokedAt ? "已吊销" : "有效") }),
  },
  {
    title: "操作",
    key: "actions",
    width: 84,
    fixed: "right",
    render: (row) => {
      if (row.revokedAt) return "—";
      const options: DropdownOption[] = [
        { label: "吊销", key: "revoke", props: { "data-testid": `token-revoke-${row.name}` } as Record<string, unknown> },
      ];
      return h(
        NDropdown,
        { trigger: "click", options, onSelect: () => { revokeTarget.value = row; } },
        {
          default: () =>
            h(
              NButton,
              { quaternary: true, size: "small", "aria-label": "更多操作", "data-testid": `token-more-${row.name}` } as Record<string, unknown>,
              { default: () => "更多" },
            ),
        },
      );
    },
  },
];

function openAgentReview(projectId?: string): void {
  reviewProjectId.value = projectId;
  agentReviewOpen.value = true;
}

onMounted(() => { void load(); });
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="MCP 集成与审计" subtitle="管理 MCP 访问凭据、客户端接入配置与 Agent 工具调用审计流水。">
        <template #extra>
          <n-flex align="center" :size="10">
            <n-tooltip>
              <template #trigger>
                <n-button
                  secondary
                  :aria-label="activeTab === 'audit' ? '刷新审计流水' : '刷新 MCP 令牌'"
                  :loading="loading"
                  @click="activeTab === 'audit' ? auditPanelRef?.reload() : load()"
                >
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载当前页签数据
            </n-tooltip>
            <n-button
              secondary
              data-testid="mcp-agent-review-button"
              aria-label="打开 Agent 变更审阅"
              @click="openAgentReview()"
            >
              <template #icon><KbIcon name="iconoven:robot" :size="16" /></template>
              Agent 变更审阅
            </n-button>
            <n-button data-testid="token-create-button" aria-label="创建令牌" type="primary" @click="createOpen = true">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>创建令牌
            </n-button>
          </n-flex>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="loadError" type="error" :title="loadError">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-tabs v-model:value="activeTab" type="line" data-testid="mcp-page-tabs">
        <n-tab-pane name="tokens" tab="访问令牌与配置">
          <n-space vertical :size="16">
            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">访问令牌</span>
                  <n-text depth="3" class="card-header-sub">吊销后，客户端不能再使用此令牌。</n-text>
                </div>
              </template>
              <n-skeleton v-if="loading && !tokens.length" text :repeat="3" />
              <EmptyState
                v-else-if="!tokens.length && !loadError"
                description="还没有 MCP 令牌"
                detail="创建令牌后，可为客户端配置 stdio 或 HTTP 连接。"
                action-label="创建令牌"
                action-type="primary"
                @action="createOpen = true"
              />
              <n-data-table
                v-else-if="tokens.length"
                :columns="tokenColumns"
                :data="tokens"
                :loading="loading"
                :pagination="tokenPagination"
                :row-key="(row: TokenEntry) => row.id"
                :row-props="(row: TokenEntry) => ({ 'data-testid': `token-row-${row.name}` })"
                :scroll-x="880"
              />
            </n-card>

            <n-card>
              <template #header>
                <div class="card-header-stack">
                  <span class="card-header-title">客户端配置</span>
                  <n-text depth="3" class="card-header-sub">将下面的占位值替换为刚创建并复制的令牌。</n-text>
                </div>
              </template>
              <n-space vertical :size="16">
                <n-space vertical :size="8">
                  <n-flex align="center" justify="space-between">
                    <n-text strong>stdio（Claude Desktop）</n-text>
                    <n-button size="tiny" secondary aria-label="复制 stdio 配置" @click="copySnippet('stdio', stdioConfig)">
                      <template #icon><KbIcon :name="copiedSnippet === 'stdio' ? 'iconoven:check' : 'iconoven:copy'" :size="14" /></template>
                      {{ copiedSnippet === "stdio" ? "已复制" : "复制" }}
                    </n-button>
                  </n-flex>
                  <n-text depth="3">在客户端 MCP 配置的 server 环境变量中设置 <code class="inline-code">MCP_TOKEN</code>，并运行本项目的 MCP stdio 入口：</n-text>
                  <n-card size="small" embedded>
                    <n-scrollbar x-scrollable trigger="none">
                      <n-code :code="stdioConfig" word-wrap data-testid="mcp-config-code" />
                    </n-scrollbar>
                  </n-card>
                </n-space>

                <n-space vertical :size="8">
                  <n-flex align="center" justify="space-between">
                    <n-text strong>HTTP（Streamable HTTP）</n-text>
                    <n-button size="tiny" secondary aria-label="复制 HTTP 请求头" @click="copySnippet('http', httpConfig)">
                      <template #icon><KbIcon :name="copiedSnippet === 'http' ? 'iconoven:check' : 'iconoven:copy'" :size="16" /></template>
                      {{ copiedSnippet === "http" ? "已复制" : "复制" }}
                    </n-button>
                  </n-flex>
                  <n-text depth="3">将 MCP endpoint 指向此服务的 <n-text code>/mcp</n-text>，并在请求中携带 Bearer 令牌：</n-text>
                  <n-card size="small" embedded>
                    <n-scrollbar x-scrollable trigger="none">
                      <n-code :code="httpConfig" word-wrap />
                    </n-scrollbar>
                  </n-card>
                </n-space>
              </n-space>
            </n-card>
          </n-space>
        </n-tab-pane>

        <n-tab-pane name="audit" tab="调用审计" display-directive="if">
          <McpAuditPanel
            ref="auditPanelRef"
            :tokens="tokens"
            :projects="projects"
            @review-changes="openAgentReview"
          />
        </n-tab-pane>
      </n-tabs>

      <n-modal :show="createOpen" preset="card" title="创建 MCP 令牌" class="settings-modal" :mask-closable="!creating" @update:show="createOpen = $event">
        <n-form @submit.prevent="createToken">
          <n-form-item label="名称" required>
            <n-input v-model:value="tokenName" placeholder="例如：Claude Desktop" />
          </n-form-item>
          <n-form-item label="Scope">
            <n-select v-model:value="scope" :consistent-menu-width="false" :options="[{label:'read（只读）',value:'read'},{label:'write（读写）',value:'write'},{label:'admin（管理）',value:'admin'}]" />
          </n-form-item>
          <n-form-item label="项目范围">
            <n-select v-model:value="projectScope" :consistent-menu-width="false" :options="[{label:'全部项目',value:'*'},{label:'指定项目',value:'selected'}]" />
          </n-form-item>
          <n-form-item v-if="projectScope === 'selected'" label="指定项目" required>
            <n-select v-model:value="selectedProjects" :consistent-menu-width="false" :render-option="renderOptionWithTooltip" multiple :options="projectOptions" placeholder="选择一个或多个项目" />
          </n-form-item>
          <n-space justify="end" :size="12" style="margin-top: 12px">
            <n-button :disabled="creating" @click="createOpen = false">取消</n-button>
            <n-button type="primary" :loading="creating" :disabled="!tokenName.trim() || (projectScope === 'selected' && !selectedProjects.length)" @click="createToken">创建</n-button>
          </n-space>
        </n-form>
      </n-modal>

      <n-modal :show="!!createdSecret" preset="card" title="请立即复制令牌" class="token-secret-dialog" :mask-closable="false" @update:show="!$event && closeSecret()">
        <n-space vertical :size="12">
          <n-alert type="warning" title="令牌明文只显示一次">关闭此窗口后无法再次查看。请现在复制并安全保存。</n-alert>
          <n-text strong>{{ createdName }}</n-text>
          <n-card size="small" embedded>
            <n-code :code="createdSecret" word-wrap data-testid="token-secret" />
          </n-card>
          <n-space justify="end" :size="12">
            <n-button @click="closeSecret">已妥善保存，关闭</n-button>
            <n-button data-testid="token-copy-button" type="primary" aria-label="复制令牌" @click="copySecret">
              <template #icon><KbIcon :name="copiedSecret ? 'iconoven:check' : 'iconoven:copy'" :size="16" /></template>
              {{ copiedSecret ? "已复制令牌" : "复制令牌" }}
            </n-button>
          </n-space>
        </n-space>
      </n-modal>

      <n-modal :show="!!revokeTarget" preset="card" title="确认吊销令牌" class="settings-modal" :mask-closable="!revoking" @update:show="!$event && !revoking && (revokeTarget = null)">
        <n-space vertical :size="14">
          <n-alert type="error" title="吊销后无法撤销">确定吊销“{{ revokeTarget?.name }}”？使用此令牌的 MCP 客户端将无法继续访问。</n-alert>
          <n-space justify="end" :size="12">
            <n-button :disabled="revoking" @click="revokeTarget = null">取消</n-button>
            <n-button type="error" :loading="revoking" @click="revokeToken">确认吊销</n-button>
          </n-space>
        </n-space>
      </n-modal>

      <AgentChangesDrawer
        :show="agentReviewOpen"
        :project-id="reviewProjectId"
        @update:show="agentReviewOpen = $event"
        @open-item="(targetPid, key) => { agentReviewOpen = false; void router.push({ path: `/projects/${targetPid}/list`, query: { item: key } }); }"
      />
    </n-space>
  </KbPageShell>
</template>
