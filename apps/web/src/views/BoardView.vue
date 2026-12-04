<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import type { Item, Project } from "../api/types";
import { useBoard } from "../composables/useBoard";
import { useRealtime } from "../composables/useRealtime";
import { useTopbar } from "../composables/useTopbar";
import { kbApi } from "../api";
import BoardColumn from "../components/BoardColumn.vue";
import CreateItemDialog from "../components/CreateItemDialog.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import EmptyState from "../components/EmptyState.vue";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const topbar = useTopbar();

const projectId = computed(() => String(route.params.pid));
const board = useBoard(projectId.value);
const project = ref<Project | null>(null);
const drawer = ref(false);
const selected = ref<Item | null>(null);
const createDialog = ref(false);
const createSubmitting = ref(false);
const createError = ref("");
const createStatus = ref("");
const online = useRealtime(projectId.value, board.load);

interface SprintOption { id: string; name: string; }
const sprints = ref<SprintOption[]>([]);
const sprintFilter = ref<string | null>(null);

const visibleColumns = computed(() =>
  board.columns.value.map((column) => {
    const items = sprintFilter.value
      ? column.items.filter((item) => item.sprintId === sprintFilter.value)
      : column.items;
    return { ...column, items, count: sprintFilter.value ? items.length : column.count };
  }),
);
const visibleCount = computed(() => visibleColumns.value.reduce((sum, col) => sum + col.count, 0));
const subtitleText = computed(() =>
  sprintFilter.value
    ? `显示 ${visibleCount.value} / ${board.itemCount.value} 个未归档条目`
    : `${board.itemCount.value} 个未归档条目`,
);

watch(
  () => online.connected.value,
  (connected) => topbar.setRealtime({ active: true, connected }),
  { immediate: true },
);

onMounted(async () => {
  await Promise.all([
    board.load(),
    kbApi.projects.get(projectId.value).then((result) => { project.value = result.project; }).catch(() => undefined),
    kbApi.sprints.list(projectId.value).then((result) => { sprints.value = result.sprints; }).catch(() => undefined),
  ]);
});

watch(
  () => route.query.item,
  async (key) => {
    if (typeof key === "string") {
      try {
        selected.value = (await kbApi.items.get(projectId.value, key)).item;
        drawer.value = true;
      } catch {
        drawer.value = false;
      }
    } else {
      drawer.value = false;
    }
  },
  { immediate: true },
);

function onDrawerShowChange(value: boolean): void {
  drawer.value = value;
  if (!value && route.query.item) {
    const { item: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
  }
}

function openCreate(statusId: string): void {
  createError.value = "";
  createStatus.value = statusId || board.columns.value[0]?.id || "";
  createDialog.value = true;
}

async function createItem(input: {
  title: string;
  kind: Item["kind"];
  priority: Item["priority"];
  statusId: string;
  body: string;
  fields: Record<string, unknown>;
}): Promise<void> {
  if (createSubmitting.value) return;
  createSubmitting.value = true;
  createError.value = "";
  try {
    await board.createItem(input);
    createDialog.value = false;
    message.success("条目已创建");
  } catch (cause: unknown) {
    createError.value = cause instanceof Error ? cause.message : "创建条目失败，请重试";
    message.error(createError.value);
  } finally {
    createSubmitting.value = false;
  }
}

async function move(itemKey: string, targetId: string, beforeKey?: string): Promise<void> {
  const item = board.columns.value.flatMap((column) => column.items).find((entry) => entry.key === itemKey);
  if (!item) return;
  try {
    await board.move(item, targetId, beforeKey);
    message.success("条目已移动");
  } catch {
    message.error("移动失败，已恢复原位置");
    await board.load();
  }
}

function createShortcut(): void { openCreate(board.columns.value[0]?.id ?? ""); }
function refreshShortcut(): void { void board.load(); }
function escapeShortcut(): void {
  if (drawer.value) onDrawerShowChange(false);
  if (createDialog.value && !createSubmitting.value) createDialog.value = false;
}

window.addEventListener("kb:shortcut:create", createShortcut);
window.addEventListener("kb:shortcut:refresh", refreshShortcut);
window.addEventListener("kb:shortcut:escape", escapeShortcut);
onBeforeUnmount(() => {
  topbar.clearRealtime();
  window.removeEventListener("kb:shortcut:create", createShortcut);
  window.removeEventListener("kb:shortcut:refresh", refreshShortcut);
  window.removeEventListener("kb:shortcut:escape", escapeShortcut);
});
</script>

<template>
  <n-layout-content class="board-page">
    <n-page-header class="board-page-header" :title="project?.name ?? '条目'" :subtitle="subtitleText">
      <template #extra>
        <n-flex :size="10" align="center" wrap>
          <n-button-group>
            <n-button data-testid="view-toggle-board" type="primary">看板</n-button>
            <n-button data-testid="view-toggle-list" @click="router.push(`/projects/${projectId}/list`)">列表</n-button>
          </n-button-group>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新看板" :loading="board.loading.value" @click="board.load()">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载看板条目
          </n-tooltip>
          <n-button data-testid="new-item-button" aria-label="新建条目" type="primary" @click="openCreate(board.columns.value[0]?.id ?? '')">
            <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建条目
          </n-button>
        </n-flex>
      </template>
    </n-page-header>

    <div v-if="sprints.length" class="board-controls">
      <n-flex align="center" :size="10">
        <n-select
          v-model:value="sprintFilter"
          :consistent-menu-width="false"
          clearable
          size="small"
          placeholder="全部迭代"
          :options="sprints.map((s) => ({ label: s.name, value: s.id }))"
          style="width: 220px"
          data-testid="board-sprint-filter"
        />
        <n-button v-if="sprintFilter" size="small" quaternary @click="sprintFilter = null">清除筛选</n-button>
      </n-flex>
    </div>

    <n-alert v-if="board.error.value" type="error" :title="board.error.value" class="board-alert">
      <n-button size="small" @click="board.load()">重试</n-button>
    </n-alert>

    <n-scrollbar v-if="board.loading.value && !board.columns.value.length" class="board-scrollbar" :x-scrollable="true" :y-scrollable="false" content-style="height: 100%" data-testid="board-scroll">
      <div class="board-grid">
        <n-card v-for="index in 4" :key="index" size="small"><n-skeleton text :repeat="5" /></n-card>
      </div>
    </n-scrollbar>
    <EmptyState v-else-if="!board.columns.value.length && !board.error.value" description="无法读取看板状态" action-label="重试" @action="board.load()" />
    <n-scrollbar v-else-if="board.columns.value.length" class="board-scrollbar" :x-scrollable="true" :y-scrollable="false" content-style="height: 100%" data-testid="board-scroll">
      <div class="board-grid">
        <BoardColumn
          v-for="column in visibleColumns"
          :key="column.id"
          :column="column"
          :filtered="Boolean(sprintFilter)"
          @create="openCreate"
          @open="selected = $event; drawer = true"
          @drop="move"
        />
      </div>
    </n-scrollbar>

    <CreateItemDialog
      v-model:show="createDialog"
      :project-id="projectId"
      :submitting="createSubmitting"
      :error="createError"
      :status-id="createStatus"
      :status-name="board.columns.value.find((column) => column.id === createStatus)?.name ?? ''"
      @submit="createItem"
    />
    <ItemDrawer :show="drawer" :project-id="projectId" :item="selected" @update:show="onDrawerShowChange" @changed="board.load()" />
  </n-layout-content>
</template>
