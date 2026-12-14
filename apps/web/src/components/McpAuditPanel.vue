<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NButton, NCode, NTag, NTooltip, useMessage, type DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type {
  McpAuditEntry,
  McpAuditSummary,
  McpTokenEntry,
  Project,
} from "../api/types";
import { renderOptionWithTooltip } from "../utils/selectHelpers";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{
  tokens: readonly McpTokenEntry[];
  projects: readonly Project[];
}>();

const emit = defineEmits<{
  (event: "review-changes", projectId?: string): void;
}>();

const MCP_TOOL_NAMES = [
  "kb_context",
  "kb_schema",
  "kb_project",
  "kb_item",
  "kb_search",
  "kb_comment",
  "kb_checklist",
  "kb_link",
  "kb_graph",
  "kb_dashboard",
  "kb_sprint",
  "kb_release",
  "kb_planning",
  "kb_taxonomy",
  "kb_view",
  "kb_recurring",
  "kb_trash",
  "kb_time",
  "kb_metrics",
  "kb_attachment",
  "kb_backup",
  "kb_git",
  "kb_activity",
  "kb_bulk",
] as const;

const WRITE_ACTIONS = new Set([
  "create",
  "update",
  "move",
  "archive",
  "delete",
  "upload",
  "restore",
  "purge",
  "empty",
  "run_now",
  "undo",
  "bulk_update",
  "set_labels",
  "set_sprint",
  "set_release",
  "set_parent",
  "add",
  "toggle",
  "remove",
]);

const message = useMessage();
const loading = ref(false);
const loadError = ref("");
const entries = ref<McpAuditEntry[]>([]);
const total = ref(0);
const summary = ref<McpAuditSummary>({
  totalCount: 0,
  successCount: 0,
  errorCount: 0,
  successRate: 100,
  avgDurationMs: 0,
  p95DurationMs: 0,
  topTools: [],
});

const filterTokenId = ref<string | null>(null);
const filterTool = ref<string | null>(null);
const filterStatus = ref<"all" | "ok" | "error">("all");
const filterProjectId = ref<string | null>(null);
const filterQuery = ref("");
const page = ref(1);
const pageSize = ref(15);
const inspectTarget = ref<McpAuditEntry | null>(null);

const tokenOptions = computed(() =>
  props.tokens.map((token) => ({
    label: token.revokedAt ? `${token.name}（已吊销）` : token.name,
    value: token.id,
  })),
);

const toolOptions = MCP_TOOL_NAMES.map((name) => ({ label: name, value: name }));

const statusOptions = [
  { label: "全部状态", value: "all" as const },
  { label: "仅成功", value: "ok" as const },
  { label: "仅失败", value: "error" as const },
];

const projectOptions = computed(() =>
  props.projects.map((project) => ({
    label: project.state === "archived" ? `${project.name}（已归档）` : project.name,
    value: project.id,
  })),
);

const formattedInspectParams = computed(() => {
  const raw = inspectTarget.value?.params;
  if (!raw) return "{}";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
});

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

function isWriteAudit(entry: McpAuditEntry): boolean {
  return entry.tool === "kb_bulk" || WRITE_ACTIONS.has(entry.action ?? "");
}

async function load(resetPage = false): Promise<void> {
  if (resetPage) page.value = 1;
  loading.value = true;
  loadError.value = "";
  try {
    const res = await kbApi.mcp.listAudit({
      ...(filterTokenId.value ? { tokenId: filterTokenId.value } : {}),
      ...(filterTool.value ? { tool: filterTool.value } : {}),
      status: filterStatus.value,
      ...(filterProjectId.value ? { projectId: filterProjectId.value } : {}),
      ...(filterQuery.value.trim() ? { q: filterQuery.value.trim() } : {}),
      limit: pageSize.value,
      offset: (page.value - 1) * pageSize.value,
    });
    entries.value = res.entries;
    total.value = res.total;
    summary.value = res.summary;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "读取 MCP 审计日志失败";
    message.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

function resetFilters(): void {
  filterTokenId.value = null;
  filterTool.value = null;
  filterStatus.value = "all";
  filterProjectId.value = null;
  filterQuery.value = "";
  void load(true);
}

async function copyParams(): Promise<void> {
  try {
    await navigator.clipboard.writeText(formattedInspectParams.value);
    message.success("脱敏参数已复制");
  } catch {
    message.warning("浏览器未允许访问剪贴板，请手动复制");
  }
}

const columns: DataTableColumns<McpAuditEntry> = [
  {
    title: "时间",
    key: "createdAt",
    width: 146,
    render: (row) => formatTime(row.createdAt),
  },
  {
    title: "令牌",
    key: "tokenName",
    width: 112,
    ellipsis: { tooltip: true },
    render: (row) => row.tokenName ?? (row.tokenId ? row.tokenId : "无令牌（只读）"),
  },
  {
    title: "工具",
    key: "tool",
    width: 112,
    render: (row) => h(NTag, { size: "small", bordered: false, type: "info" }, { default: () => row.tool }),
  },
  {
    title: "动作",
    key: "action",
    width: 92,
    ellipsis: { tooltip: true },
    render: (row) => row.action ?? "—",
  },
  {
    title: "项目",
    key: "projectName",
    width: 120,
    ellipsis: { tooltip: true },
    render: (row) => {
      const label = row.projectName ?? "工作区";
      return h(
        NTooltip,
        { placement: "top" },
        {
          trigger: () => h("span", { style: "display:inline-block;max-width:104px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom" }, label),
          default: () => (row.projectId ? `${label} (${row.projectId})` : label),
        },
      );
    },
  },
  {
    title: "目标",
    key: "target",
    width: 124,
    ellipsis: { tooltip: true },
    render: (row) => {
      const targetText = row.target;
      if (!targetText) return "—";
      return h(
        NTooltip,
        { placement: "top" },
        {
          trigger: () => h("span", { class: "num-cell", style: "display:inline-block;max-width:108px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom" }, targetText),
          default: () => targetText,
        },
      );
    },
  },
  {
    title: "结果",
    key: "ok",
    width: 128,
    render: (row) =>
      row.ok
        ? h(NTag, { size: "small", bordered: false, type: "success" }, { default: () => "成功" })
        : h(
            NTag,
            { size: "small", bordered: false, type: "error" },
            { default: () => row.errorCode ?? "失败" },
          ),
  },
  {
    title: "耗时",
    key: "durationMs",
    width: 74,
    align: "right",
    render: (row) => h("span", { class: "num-cell" }, `${row.durationMs} ms`),
  },
  {
    title: "操作",
    key: "actions",
    width: 124,
    fixed: "right",
    render: (row) =>
      h("div", { style: "display: inline-flex; gap: 6px; align-items: center" }, [
        h(
          NButton,
          {
            size: "tiny",
            quaternary: true,
            "data-testid": `audit-params-${row.id}`,
            onClick: () => {
              inspectTarget.value = row;
            },
          } as Record<string, unknown>,
          { default: () => "参数" },
        ),
        ...(row.ok && row.projectId && isWriteAudit(row)
          ? [
              h(
                NButton,
                {
                  size: "tiny",
                  secondary: true,
                  type: "warning",
                  onClick: () => emit("review-changes", row.projectId ?? undefined),
                },
                { default: () => "审阅回滚" },
              ),
            ]
          : []),
      ]),
  },
];

onMounted(() => {
  void load(true);
});

defineExpose({ reload: () => load(false) });
</script>

<template>
  <n-space vertical :size="16" data-testid="mcp-audit-panel">
    <n-grid cols="2 m:4" responsive="screen" :x-gap="12" :y-gap="12">
      <n-grid-item>
        <n-card size="small" class="kpi-card" data-testid="mcp-audit-kpi-total">
          <div class="card-header-stack">
            <n-text depth="3" style="font-size: 12px">总调用次数</n-text>
            <n-text strong class="num-cell" style="font-size: 22px; line-height: 1.3">{{ summary.totalCount }}</n-text>
          </div>
        </n-card>
      </n-grid-item>
      <n-grid-item>
        <n-card size="small" class="kpi-card" data-testid="mcp-audit-kpi-rate">
          <div class="card-header-stack">
            <n-text depth="3" style="font-size: 12px">调用成功率</n-text>
            <n-text strong class="num-cell" style="font-size: 22px; line-height: 1.3">{{ summary.successRate }}%</n-text>
          </div>
        </n-card>
      </n-grid-item>
      <n-grid-item>
        <n-card size="small" class="kpi-card" data-testid="mcp-audit-kpi-errors">
          <div class="card-header-stack">
            <n-text depth="3" style="font-size: 12px">失败调用数</n-text>
            <n-text
              strong
              class="num-cell"
              :type="summary.errorCount > 0 ? 'error' : undefined"
              style="font-size: 22px; line-height: 1.3"
            >
              {{ summary.errorCount }}
            </n-text>
          </div>
        </n-card>
      </n-grid-item>
      <n-grid-item>
        <n-card size="small" class="kpi-card" data-testid="mcp-audit-kpi-latency">
          <div class="card-header-stack">
            <n-text depth="3" style="font-size: 12px">平均 / P95 耗时</n-text>
            <n-text strong class="num-cell" style="font-size: 22px; line-height: 1.3">
              {{ summary.avgDurationMs }} / {{ summary.p95DurationMs }} ms
            </n-text>
          </div>
        </n-card>
      </n-grid-item>
    </n-grid>

    <n-card size="small">
      <n-space vertical :size="12">
        <n-flex align="center" justify="space-between" :size="8" wrap>
          <n-flex align="center" :size="8" wrap>
            <n-select
              v-model:value="filterTokenId"
              :consistent-menu-width="false"
              :render-option="renderOptionWithTooltip"
              size="small"
              clearable
              placeholder="全部令牌"
              style="width: 156px"
              data-testid="audit-filter-token"
              :options="tokenOptions"
              @update:value="load(true)"
            />
            <n-select
              v-model:value="filterTool"
              :consistent-menu-width="false"
              size="small"
              clearable
              filterable
              placeholder="全部工具"
              style="width: 156px"
              data-testid="audit-filter-tool"
              :options="toolOptions"
              @update:value="load(true)"
            />
            <n-select
              v-model:value="filterStatus"
              :consistent-menu-width="false"
              size="small"
              style="width: 112px"
              data-testid="audit-filter-status"
              :options="statusOptions"
              @update:value="load(true)"
            />
            <n-select
              v-model:value="filterProjectId"
              :consistent-menu-width="false"
              :render-option="renderOptionWithTooltip"
              size="small"
              clearable
              filterable
              placeholder="全部项目"
              style="width: 176px"
              data-testid="audit-filter-project"
              :options="projectOptions"
              @update:value="load(true)"
            />
            <n-input
              v-model:value="filterQuery"
              size="small"
              clearable
              placeholder="搜动作 / 目标 / 错误码"
              style="width: 196px"
              data-testid="audit-filter-query"
              @keydown.enter="load(true)"
              @clear="load(true)"
            />
            <n-button size="small" secondary @click="load(true)">查询</n-button>
            <n-button size="small" quaternary @click="resetFilters">重置</n-button>
          </n-flex>

          <n-button size="small" secondary :loading="loading" data-testid="audit-refresh-button" @click="load(false)">
            <template #icon><KbIcon name="iconoven:refresh" :size="14" /></template>
            刷新审计
          </n-button>
        </n-flex>

        <n-flex v-if="summary.topTools.length" align="center" :size="6" wrap>
          <n-text depth="3" style="font-size: 12px">高频工具：</n-text>
          <n-tag
            v-for="item in summary.topTools"
            :key="item.tool"
            size="small"
            :bordered="false"
            :type="filterTool === item.tool ? 'primary' : 'default'"
            style="cursor: pointer"
            @click="filterTool = filterTool === item.tool ? null : item.tool; load(true)"
          >
            {{ item.tool }} · {{ item.count }} 次{{ item.errorCount > 0 ? `（错 ${item.errorCount}）` : "" }}
          </n-tag>
        </n-flex>
      </n-space>
    </n-card>

    <n-alert v-if="loadError" type="error" :title="loadError">
      <n-button size="small" @click="load(false)">重试</n-button>
    </n-alert>

    <n-card>
      <template #header>
        <div class="card-header-stack">
          <span class="card-header-title">MCP 调用审计流水</span>
          <n-text depth="3" class="card-header-sub">
            共匹配 {{ total }} 条调用记录；敏感字段（token / secret / body / data）已由服务端自动脱敏。
          </n-text>
        </div>
      </template>

      <n-skeleton v-if="loading && !entries.length" text :repeat="4" />
      <EmptyState
        v-else-if="!entries.length && !loadError"
        description="暂无匹配的 MCP 调用记录"
        detail="当 Agent 通过 stdio 或 Streamable HTTP 调用工具后，审计流水会自动出现在此处。"
      />
      <n-space v-else-if="entries.length > 0" vertical :size="12">
        <n-data-table
          :columns="columns"
          :data="entries"
          :loading="loading"
          :row-key="(row: McpAuditEntry) => row.id"
          :row-props="(row: McpAuditEntry) => ({ 'data-testid': `audit-row-${row.tool}` })"
          :scroll-x="960"
          :scrollbar-props="{ trigger: 'none' }"
          size="small"
        />
        <n-flex v-if="total > 0" justify="end">
          <n-pagination
            :page="page"
            :page-size="pageSize"
            :page-sizes="[10, 15, 20, 50]"
            :item-count="total"
            show-size-picker
            size="small"
            @update:page="(next: number) => { page = next; load(false); }"
            @update:page-size="(size: number) => { pageSize = size; load(true); }"
          >
            <template #prefix="{ itemCount }">共 {{ itemCount ?? 0 }} 条</template>
          </n-pagination>
        </n-flex>
      </n-space>
    </n-card>

    <n-modal
      :show="Boolean(inspectTarget)"
      preset="card"
      title="调用参数摘要（已脱敏）"
      class="settings-modal"
      @update:show="!$event && (inspectTarget = null)"
    >
      <n-space v-if="inspectTarget" vertical :size="12" data-testid="audit-params-modal">
        <n-flex align="center" :size="8" wrap>
          <n-tag size="small" type="info" :bordered="false">{{ inspectTarget.tool }}</n-tag>
          <n-tag v-if="inspectTarget.action" size="small" :bordered="false">{{ inspectTarget.action }}</n-tag>
          <n-tag size="small" :bordered="false" :type="inspectTarget.ok ? 'success' : 'error'">
            {{ inspectTarget.ok ? "成功" : inspectTarget.errorCode ?? "失败" }}
          </n-tag>
          <n-text depth="3" style="font-size: 12px">{{ formatTime(inspectTarget.createdAt) }}</n-text>
        </n-flex>
        <n-card size="small" embedded>
          <n-scrollbar x-scrollable style="max-height: 360px">
            <n-code :code="formattedInspectParams" word-wrap />
          </n-scrollbar>
        </n-card>
        <n-flex justify="end" :size="8">
          <n-button size="small" secondary @click="copyParams">复制 JSON</n-button>
          <n-button size="small" type="primary" @click="inspectTarget = null">关闭</n-button>
        </n-flex>
      </n-space>
    </n-modal>
  </n-space>
</template>
