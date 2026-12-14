<script setup lang="ts">
import { computed, h, onMounted, ref } from "vue";
import { NButton, NFlex, NTag, useDialog, useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { kbApi } from "../api";
import type { TrashedItem } from "../api/types";
import EmptyState from "../components/EmptyState.vue";
import { useTablePagination } from "../composables/useTablePagination";

const route = useRoute();
const router = useRouter();
const dialog = useDialog();
const message = useMessage();

const pid = computed(() => String(route.params.pid));
const items = ref<TrashedItem[]>([]);
const keyword = ref("");
const tablePagination = useTablePagination(15);
const loading = ref(false);
const error = ref("");
const busyKey = ref("");
const emptying = ref(false);

const kindLabels: Record<string, string> = {
  bug: "缺陷",
  task: "任务",
  feature: "功能",
  story: "用户故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};
const priorityLabels: Record<number, string> = { 0: "无", 1: "紧急", 2: "高", 3: "中", 4: "低" };

const filteredItems = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter(
    (entry) =>
      entry.key.toLowerCase().includes(q) ||
      entry.title.toLowerCase().includes(q) ||
      entry.statusName.toLowerCase().includes(q),
  );
});

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(value),
  );
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    items.value = (await kbApi.trash.list(pid.value)).items;
  } catch (cause: unknown) {
    error.value = cause instanceof Error ? cause.message : "读取回收站失败";
  } finally {
    loading.value = false;
  }
}

async function restoreItem(row: TrashedItem): Promise<void> {
  busyKey.value = `restore:${row.key}`;
  try {
    await kbApi.trash.restore(pid.value, row.key);
    message.success(`条目「${row.key}」已还原到看板`);
    await load();
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "还原失败");
  } finally {
    busyKey.value = "";
  }
}

function confirmPurge(row: TrashedItem): void {
  dialog.error({
    title: "彻底删除条目",
    content: `确定永久删除「${row.key} ${row.title}」吗？该操作不可撤销，关联评论、清单与附件也将一并清除。`,
    positiveText: "彻底删除",
    negativeText: "取消",
    onPositiveClick: async () => {
      busyKey.value = `purge:${row.key}`;
      try {
        await kbApi.trash.purge(pid.value, row.key);
        message.success(`条目「${row.key}」已彻底删除`);
        await load();
      } catch (cause: unknown) {
        message.error(cause instanceof Error ? cause.message : "彻底删除失败");
      } finally {
        busyKey.value = "";
      }
    },
  });
}

function confirmEmpty(): void {
  dialog.error({
    title: "清空回收站",
    content: `确定永久清除回收站内的全部 ${items.value.length} 个条目吗？此操作不可恢复。`,
    positiveText: "清空回收站",
    negativeText: "取消",
    onPositiveClick: async () => {
      emptying.value = true;
      try {
        const res = await kbApi.trash.empty(pid.value);
        message.success(`已彻底清理 ${res.deletedCount} 个条目`);
        await load();
      } catch (cause: unknown) {
        message.error(cause instanceof Error ? cause.message : "清空回收站失败");
      } finally {
        emptying.value = false;
      }
    },
  });
}

const columns: DataTableColumns<TrashedItem> = [
  { title: "编号", key: "key", width: 108 },
  {
    title: "类型",
    key: "kind",
    width: 96,
    render: (row) => h(NTag, { size: "small", bordered: false }, { default: () => kindLabels[row.kind] ?? row.kind }),
  },
  { title: "标题", key: "title", minWidth: 220, ellipsis: { tooltip: true } },
  { title: "原状态", key: "statusName", width: 120 },
  {
    title: "优先级",
    key: "priority",
    width: 88,
    render: (row) => priorityLabels[row.priority] ?? "无",
  },
  {
    title: "归档时间",
    key: "archivedAt",
    width: 168,
    render: (row) => formatTime(row.archivedAt),
  },
  {
    title: "操作",
    key: "actions",
    width: 170,
    fixed: "right",
    render: (row) =>
      h(NFlex, { size: 8, wrap: false }, {
        default: () => [
          h(
            NButton,
            {
              size: "small",
              type: "primary",
              secondary: true,
              loading: busyKey.value === `restore:${row.key}`,
              disabled: Boolean(busyKey.value),
              "data-testid": `trash-restore-${row.key}`,
              onClick: () => void restoreItem(row),
            },
            { default: () => "还原" },
          ),
          h(
            NButton,
            {
              size: "small",
              type: "error",
              quaternary: true,
              loading: busyKey.value === `purge:${row.key}`,
              disabled: Boolean(busyKey.value),
              "data-testid": `trash-purge-${row.key}`,
              onClick: () => confirmPurge(row),
            },
            { default: () => "彻底删除" },
          ),
        ],
      }),
  },
];

onMounted(() => {
  void load();
});
</script>

<template>
  <KbPageShell>
    <template #header>
      <n-page-header title="回收站" :subtitle="`${items.length} 个已归档条目 · 可还原回原状态或彻底清理`">
        <template #extra>
          <n-flex align="center" :size="10">
            <n-button secondary aria-label="刷新回收站" :loading="loading" @click="load">
              <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>
              刷新
            </n-button>
            <n-button
              type="error"
              secondary
              aria-label="清空回收站"
              data-testid="trash-empty-button"
              :disabled="!items.length || emptying"
              :loading="emptying"
              @click="confirmEmpty"
            >
              <template #icon><KbIcon name="iconoven:trash" :size="16" /></template>
              清空回收站
            </n-button>
          </n-flex>
        </template>
      </n-page-header>
    </template>

    <n-space vertical :size="16">
      <n-alert v-if="error" type="error" :title="error">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-card v-if="items.length > 0" size="small">
        <n-flex align="center" justify="space-between" :size="12" wrap style="margin-bottom: 12px">
          <n-input
            v-model:value="keyword"
            clearable
            size="small"
            placeholder="搜索回收站编号、标题或原状态"
            style="width: 280px"
            data-testid="trash-search-input"
          />
          <n-button v-if="keyword" size="small" quaternary @click="keyword = ''">清除筛选</n-button>
        </n-flex>

        <EmptyState
          v-if="!filteredItems.length"
          description="没有符合条件的条目"
          action-label="清除筛选"
          @action="keyword = ''"
        />
        <n-data-table
          v-else
          data-testid="trash-table"
          :loading="loading"
          :pagination="tablePagination"
          :columns="columns"
          :data="filteredItems"
          :row-key="(row: TrashedItem) => row.key"
          :scroll-x="880"
          :scrollbar-props="{ trigger: 'none' }"
        />
      </n-card>

      <n-skeleton v-else-if="loading" text :repeat="5" />
      <EmptyState
        v-else-if="!error"
        description="回收站为空，归档后的条目会暂存在这里"
        action-label="返回看板"
        @action="router.push(`/projects/${pid}/roadmaps`)"
      />
    </n-space>
  </KbPageShell>
</template>
