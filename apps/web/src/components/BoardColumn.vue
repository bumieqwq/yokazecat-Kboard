<script setup lang="ts">
import { computed, ref } from "vue";
import type { BoardColumn as Column, Item } from "../api/types";
import ItemCard from "./ItemCard.vue";
import EmptyState from "./EmptyState.vue";

let draggedKey = "";
const dragOver = ref(false);
const dragOverKey = ref<string | null>(null);

const props = defineProps<{ column: Column; filtered?: boolean }>();
const emit = defineEmits<{
  (event: "create", statusId: string): void;
  (event: "open", item: Item): void;
  (event: "drop", itemKey: string, statusId: string, beforeKey?: string): void;
}>();

const wipExceeded = computed(() =>
  props.column.wipLimit !== null && props.column.count > props.column.wipLimit,
);

function start(item: Item, transfer: DataTransfer | null): void {
  draggedKey = item.key;
  transfer?.setData("text/plain", item.key);
  if (transfer) transfer.effectAllowed = "move";
}

function onDragLeave(event: DragEvent): void {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (!current || !related || !current.contains(related)) {
    dragOver.value = false;
    dragOverKey.value = null;
  }
}

function onDragEnd(): void {
  dragOver.value = false;
  dragOverKey.value = null;
  draggedKey = "";
}

function drop(beforeKey?: string, transfer?: DataTransfer | null): void {
  const itemKey = transfer?.getData("text/plain") || draggedKey;
  if (itemKey) emit("drop", itemKey, props.column.id, beforeKey);
  draggedKey = "";
  dragOver.value = false;
  dragOverKey.value = null;
}

function computeSlaState(item: Item): string | null {
  if (item.kind !== "bug" || item.closedAt) return null;
  const due = item.slaResolveDue ?? item.slaResponseDue;
  if (!due) return null;
  const dueMs = Date.parse(due);
  const now = Date.now();
  if (!Number.isFinite(dueMs)) return null;
  if (now > dueMs) return "breached";
  const createdMs = Date.parse(item.createdAt);
  const span = Number.isFinite(createdMs) ? Math.max(1, dueMs - createdMs) : 0;
  if (span > 0 && dueMs - now <= span * 0.25) return "at_risk";
  return "on_track";
}
</script>

<template>
  <n-card
    class="board-column"
    :class="{ 'drop-target': dragOver }"
    size="small"
    :data-testid="`board-column-${column.id}`"
    :aria-label="column.name"
    @dragover.prevent="dragOver = true"
    @dragleave="onDragLeave"
    @dragend="onDragEnd"
    @drop.prevent="drop(undefined, $event.dataTransfer)"
  >
    <template #header>
      <n-flex align="center" :size="8" :wrap="false">
        <span class="column-status-dot" :style="{ backgroundColor: column.color || '#39C5BB' }" />
        <n-ellipsis :line-clamp="1">{{ column.name }}</n-ellipsis>
        <n-tag size="small" round :bordered="false" :type="wipExceeded ? 'error' : 'default'">
          {{ column.wipLimit !== null ? `${column.count} / ${column.wipLimit}` : column.count }}
        </n-tag>
      </n-flex>
    </template>

    <template #header-extra>
      <n-tooltip>
        <template #trigger>
          <n-button quaternary circle size="small" aria-label="新建条目" @click="emit('create', column.id)">
            <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
          </n-button>
        </template>
        在此状态新建条目
      </n-tooltip>
    </template>

    <div class="column-list">
      <div
        v-for="item in column.items"
        :key="item.key"
        class="drop-slot"
        :class="{ 'is-over': dragOverKey === item.key }"
        @dragover.prevent="dragOverKey = item.key"
        @dragleave="dragOverKey === item.key && (dragOverKey = null)"
        @drop.stop.prevent="drop(item.key, $event.dataTransfer)"
      >
        <ItemCard :item="item" :sla-state="computeSlaState(item)" @open="emit('open', $event)" @dragstart="start" />
      </div>
      <EmptyState
        v-if="column.items.length === 0"
        :description="filtered ? '当前迭代此列暂无条目' : '此列还没有条目'"
        action-label="新建条目"
        size="small"
        @action="emit('create', column.id)"
      />
    </div>
  </n-card>
</template>
