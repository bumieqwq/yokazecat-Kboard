<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import type { Item } from "../api/types";
import { useBoard } from "../composables/useBoard";
import { useRealtime } from "../composables/useRealtime";
import BoardColumn from "../components/BoardColumn.vue";
import CreateItemDialog from "../components/CreateItemDialog.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import { api } from "../api";
import type { Project } from "../api/types";
import CommandPalette from "../components/CommandPalette.vue";
import EmptyState from "../components/EmptyState.vue";
const route = useRoute(); const router = useRouter(); const message = useMessage();
const projectId = computed(() => String(route.params.pid)); const board = useBoard(projectId.value);
const project = ref<Project | null>(null); const drawer = ref(false); const selected = ref<Item | null>(null); const createDialog = ref(false); const createSubmitting = ref(false); const createStatus = ref(""); const online = useRealtime(projectId.value, board.load);
interface SprintOption { id: string; name: string; }
const sprints = ref<SprintOption[]>([]); const sprintFilter = ref("");
const visibleColumns = computed(() => board.columns.value.map((column) => {
  const items = sprintFilter.value ? column.items.filter((item) => item.sprintId === sprintFilter.value) : column.items;
  return { ...column, items, count: sprintFilter.value ? items.length : column.count };
}));
onMounted(async () => { await Promise.all([board.load(), api.get<{ project: Project }>(`/api/v1/projects/${projectId.value}`).then((result) => { project.value = result.project; }).catch(() => undefined), api.get<{ sprints: SprintOption[] }>(`/api/v1/projects/${projectId.value}/sprints`).then((result) => { sprints.value = result.sprints; }).catch(() => undefined)]); });
watch(() => route.query.item, async (key) => { if (typeof key === "string") { try { selected.value = (await api.get<{ item: Item }>(`/api/v1/projects/${projectId.value}/items/${key}`)).item; drawer.value = true; } catch { drawer.value = false; } } else drawer.value = false; }, { immediate: true });
function openCreate(statusId: string): void { createStatus.value = statusId; createDialog.value = true; }
async function createItem(input: { title: string; kind: Item["kind"]; priority: Item["priority"]; statusId: string; body: string; fields: Record<string, unknown> }): Promise<void> { if (createSubmitting.value) return; createSubmitting.value = true; try { await board.createItem(input); createDialog.value = false; message.success("条目已创建"); } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "创建条目失败，请重试"); } finally { createSubmitting.value = false; } }
async function move(itemKey: string, targetId: string, beforeKey?: string): Promise<void> { const item = board.columns.value.flatMap((column) => column.items).find((entry) => entry.key === itemKey); if (!item) return; try { await board.move(item, targetId, beforeKey); message.success("条目已移动"); } catch (cause: unknown) { message.error(cause instanceof Error ? cause.message : "移动失败，已恢复原位置"); await board.load(); } }
function createShortcut(): void { openCreate(board.columns.value[0]?.id ?? ""); }
function escapeShortcut(): void { drawer.value = false; createDialog.value = false; }
window.addEventListener("kb:shortcut:create", createShortcut); window.addEventListener("kb:shortcut:escape", escapeShortcut);
onBeforeUnmount(() => { window.removeEventListener("kb:shortcut:create", createShortcut); window.removeEventListener("kb:shortcut:escape", escapeShortcut); });
</script>

<template>
  <n-layout-content class="board-page">
    <n-page-header class="board-page-header" :title="project?.name ?? '条目'" :subtitle="`${board.itemCount.value} 个未归档条目`">
      <template #extra>
        <n-space :size="12" align="center" :wrap="true">
          <span data-testid="realtime-status" class="connection" :class="online.connected.value ? 'online' : 'offline'"><i></i>{{ online.connected.value ? '实时连接' : '正在重连' }}</span>
          <n-button-group><n-button data-testid="view-toggle-board" type="primary">看板</n-button><n-button data-testid="view-toggle-list" @click="router.push(`/projects/${projectId}/list`)">列表</n-button></n-button-group>
          <n-tooltip><template #trigger><n-button secondary aria-label="刷新看板" @click="board.load()" :loading="board.loading.value"><template #icon><KbIcon name="iconoven:refresh" /></template>刷新</n-button></template>重新加载看板条目</n-tooltip>
          <n-button data-testid="new-item-button" aria-label="新建条目" type="primary" @click="openCreate(board.columns.value[0]?.id ?? '')"><template #icon><KbIcon name="iconoven:plus" /></template>新建条目</n-button>
        </n-space>
      </template>
    </n-page-header>
    <div class="board-controls"><n-select v-if="sprints.length" v-model:value="sprintFilter" clearable placeholder="全部迭代" :options="sprints.map(s => ({label:s.name,value:s.id}))" style="max-width:220px" data-testid="board-sprint-filter"/></div>
    <n-alert v-if="board.error.value" type="error" :title="board.error.value"><template #default><n-button size="small" @click="board.load()">重试</n-button></template></n-alert>
    <n-scrollbar v-if="board.loading.value && !board.columns.value.length" class="board-scrollbar" :x-scrollable="true" :y-scrollable="false" content-style="height: 100%" data-testid="board-scroll">
      <div class="board-grid">
        <n-card v-for="index in 4" :key="index" size="small"><n-skeleton text :repeat="5" /></n-card>
      </div>
    </n-scrollbar>
    <EmptyState v-else-if="!board.columns.value.length" description="无法读取看板状态" action-label="重试" @action="board.load()" />
    <n-scrollbar v-else class="board-scrollbar" :x-scrollable="true" :y-scrollable="false" content-style="height: 100%" data-testid="board-scroll">
      <div class="board-grid">
        <BoardColumn v-for="column in visibleColumns" :key="column.id" :column="column" @create="openCreate" @open="selected = $event; drawer = true" @drop="move" />
      </div>
    </n-scrollbar>
    <CreateItemDialog v-model:show="createDialog" :project-id="projectId" :submitting="createSubmitting" :status-id="createStatus" :status-name="board.columns.value.find(column => column.id === createStatus)?.name ?? ''" @submit="createItem" />
    <ItemDrawer v-model:show="drawer" :project-id="projectId" :item="selected" @changed="board.load()" />
    <CommandPalette :project-id="projectId" @refresh="board.load()" @create="openCreate(board.columns.value[0]?.id ?? '')" />
  </n-layout-content>
</template>
