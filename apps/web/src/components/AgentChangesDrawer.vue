<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { AgentChange, AgentChangeSnapshotState } from "../api/types";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{
  show: boolean;
  projectId?: string | undefined;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "rolled-back", change: AgentChange): void;
  (event: "open-item", projectId: string, itemKey: string): void;
}>();

const message = useMessage();
const loading = ref(false);
const errorText = ref("");
const changes = ref<AgentChange[]>([]);
const rollingBackId = ref("");
const scopeMode = ref<"project" | "all">(props.projectId ? "project" : "all");

watch(
  () => props.projectId,
  (next) => {
    scopeMode.value = next ? "project" : "all";
  },
);

const activeCount = computed(() => changes.value.filter((c) => !c.rolledBackAt).length);
const rolledBackCount = computed(() => changes.value.filter((c) => Boolean(c.rolledBackAt)).length);

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = "";
  try {
    const query =
      scopeMode.value === "project" && props.projectId
        ? { projectId: props.projectId, limit: 60 }
        : { limit: 60 };
    const result = await kbApi.mcp.listChanges(query);
    changes.value = result.changes;
  } catch (cause: unknown) {
    errorText.value = cause instanceof Error ? cause.message : "读取 Agent 变更记录失败";
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.show, scopeMode.value, props.projectId] as const,
  ([visible]) => {
    if (visible) void load();
  },
);

async function rollback(change: AgentChange): Promise<void> {
  if (rollingBackId.value) return;
  rollingBackId.value = change.id;
  try {
    await kbApi.mcp.rollbackChange(change.id, change.projectId);
    message.success(`已回滚 ${change.itemKey} 的 Agent 变更`);
    await load();
    emit("rolled-back", change);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "回滚失败");
  } finally {
    rollingBackId.value = "";
  }
}

const verbLabels: Record<string, string> = {
  "item.created": "创建条目",
  "item.updated": "修改条目",
  "item.moved": "移动状态",
  "item.parent_changed": "调整父子关系",
  "item.archived": "归档条目",
};

const priorityLabels: Record<number, string> = {
  0: "无",
  1: "紧急",
  2: "高",
  3: "中",
  4: "低",
};

const statusLabels: Record<string, string> = {
  backlog: "待排期",
  unstarted: "待开始",
  started: "进行中",
  completed: "已完成",
  canceled: "已取消",
};

interface DiffEntry {
  field: string;
  before: string;
  after: string;
}

function formatFieldVal(key: keyof AgentChangeSnapshotState, value: unknown): string {
  if (value === null || value === undefined || value === "") return "（空）";
  if (key === "priority" && typeof value === "number") return priorityLabels[value] ?? String(value);
  if (key === "severity" && typeof value === "number") return `S${value}`;
  if (key === "statusId" && typeof value === "string") return statusLabels[value] ?? value;
  if (key === "archivedAt") return "已归档";
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function diffRows(change: AgentChange): DiffEntry[] {
  if (change.verb === "item.created") {
    return [
      {
        field: "新建标题",
        before: "（无）",
        after: change.after?.title ?? change.itemTitle,
      },
      {
        field: "初始状态",
        before: "（无）",
        after: formatFieldVal("statusId", change.after?.statusId),
      },
    ];
  }
  const fields: Array<[keyof AgentChangeSnapshotState, string]> = [
    ["title", "标题"],
    ["statusId", "状态"],
    ["priority", "优先级"],
    ["severity", "严重度"],
    ["dueDate", "截止日期"],
    ["body", "描述"],
    ["sprintId", "迭代"],
    ["releaseId", "版本"],
    ["parentId", "父条目"],
    ["archivedAt", "归档状态"],
  ];
  const entries: DiffEntry[] = [];
  for (const [key, label] of fields) {
    const beforeVal = change.before?.[key] ?? null;
    const afterVal = change.after?.[key] ?? null;
    if (beforeVal !== afterVal) {
      entries.push({
        field: label,
        before: formatFieldVal(key, beforeVal),
        after: formatFieldVal(key, afterVal),
      });
    }
  }
  return entries;
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}
</script>

<template>
  <n-drawer
    data-testid="agent-changes-drawer"
    :show="show"
    width="min(600px, 100vw)"
    placement="right"
    @update:show="emit('update:show', $event)"
  >
    <n-drawer-content closable :native-scrollbar="false">
      <template #header>
        <n-flex align="center" justify="space-between" :size="10" style="width: 100%">
          <n-flex align="center" :size="8">
            <KbIcon name="iconoven:robot" :size="18" />
            <span>Agent 变更审阅</span>
          </n-flex>
          <n-flex align="center" :size="8">
            <n-button-group v-if="projectId" size="tiny">
              <n-button
                :type="scopeMode === 'project' ? 'primary' : 'default'"
                @click="scopeMode = 'project'"
              >
                当前项目
              </n-button>
              <n-button
                :type="scopeMode === 'all' ? 'primary' : 'default'"
                @click="scopeMode = 'all'"
              >
                全部项目
              </n-button>
            </n-button-group>
            <n-button
              size="tiny"
              secondary
              aria-label="刷新 Agent 变更"
              :loading="loading"
              @click="load"
            >
              <template #icon><KbIcon name="iconoven:refresh" :size="14" /></template>
              刷新
            </n-button>
          </n-flex>
        </n-flex>
      </template>

      <n-space vertical :size="12">
        <n-flex align="center" :size="12" wrap>
          <n-tag size="small" :bordered="false" type="info">待审阅 {{ activeCount }} 条</n-tag>
          <n-tag size="small" :bordered="false">已回滚 {{ rolledBackCount }} 条</n-tag>
          <n-text depth="3" style="font-size: 12px">
            展示通过 MCP 写入的条目变更前后对比，可一键回滚到修改前状态。
          </n-text>
        </n-flex>

        <n-alert v-if="errorText" type="error" :title="errorText">
          <n-button size="small" @click="load">重试</n-button>
        </n-alert>

        <n-skeleton v-if="loading && !changes.length" text :repeat="5" />
        <EmptyState
          v-else-if="!changes.length && !errorText"
          description="暂无 Agent 变更记录"
          detail="当 MCP Agent 创建、编辑或移动条目时，变更记录会自动出现在这里供审阅与回滚。"
          size="small"
        />

        <n-space v-else vertical :size="10">
          <n-card
            v-for="change in changes"
            :key="change.id"
            size="small"
            :data-testid="`agent-change-card-${change.id}`"
          >
            <template #header>
              <n-flex align="center" :size="8" wrap>
                <n-tag size="small" :bordered="false" type="info">
                  <template #icon><KbIcon name="iconoven:robot" :size="12" /></template>
                  {{ change.actorId }}
                </n-tag>
                <n-tag size="small" :bordered="false">
                  {{ verbLabels[change.verb] ?? change.verb }}
                </n-tag>
                <n-button
                  text
                  type="primary"
                  size="small"
                  @click="emit('open-item', change.projectId, change.itemKey)"
                >
                  {{ change.itemKey }}
                </n-button>
                <n-text depth="3" style="font-size: 12px">
                  {{ change.projectName }} · {{ formatTime(change.createdAt) }}
                </n-text>
              </n-flex>
            </template>
            <template #header-extra>
              <n-tag v-if="change.rolledBackAt" size="small" :bordered="false" type="warning">
                已回滚
              </n-tag>
              <n-popconfirm
                v-else
                positive-text="确认回滚"
                negative-text="取消"
                @positive-click="rollback(change)"
              >
                <template #trigger>
                  <n-button
                    size="tiny"
                    secondary
                    type="warning"
                    :loading="rollingBackId === change.id"
                    :data-testid="`agent-rollback-${change.id}`"
                    aria-label="回滚此变更"
                  >
                    <template #icon><KbIcon name="iconoven:undo" :size="14" /></template>
                    回滚此变更
                  </n-button>
                </template>
                确定将 {{ change.itemKey }} 回滚到此次 Agent 修改前的状态？
              </n-popconfirm>
            </template>

            <n-space vertical :size="6">
              <n-text strong style="font-size: 13px">{{ change.itemTitle }}</n-text>
              <n-descriptions bordered label-placement="left" :column="1" size="small" :label-style="{ width: '80px', whiteSpace: 'nowrap' }">
                <n-descriptions-item
                  v-for="(entry, idx) in diffRows(change)"
                  :key="idx"
                  :label="entry.field"
                >
                  <n-flex align="center" :size="6" wrap>
                    <n-text delete depth="3" style="font-size: 12px">{{ entry.before }}</n-text>
                    <KbIcon name="iconoven:chevron-right" :size="16" />
                    <n-text strong style="font-size: 12px">{{ entry.after }}</n-text>
                  </n-flex>
                </n-descriptions-item>
              </n-descriptions>
            </n-space>
          </n-card>
        </n-space>
      </n-space>
    </n-drawer-content>
  </n-drawer>
</template>
