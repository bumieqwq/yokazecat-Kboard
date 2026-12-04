<script setup lang="ts">
import type { BoardColumn as Column, Item } from "../api/types";
import ItemCard from "./ItemCard.vue";
import EmptyState from "./EmptyState.vue";
import { ref } from "vue";
let draggedKey = "";
const dragOver = ref(false);
const props = defineProps<{ column: Column }>();
const emit = defineEmits<{ (event: "create", statusId: string): void; (event: "open", item: Item): void; (event: "drop", itemKey: string, statusId: string, beforeKey?: string): void }>();
function start(item: Item, transfer: DataTransfer | null): void { draggedKey = item.key; transfer?.setData("text/plain", item.key); if (transfer) transfer.effectAllowed = "move"; }
function drop(beforeKey?: string, transfer?: DataTransfer | null): void {
  const itemKey = transfer?.getData("text/plain") || draggedKey;
  if (itemKey) emit("drop", itemKey, props.column.id, beforeKey);
  draggedKey = "";
  dragOver.value = false;
}
</script>

<template>
  <n-card class="board-column" :class="{ 'drop-target': dragOver }" size="small" :data-testid="`board-column-${column.id}`" :aria-label="column.name" @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="drop(undefined, $event.dataTransfer)">
    <template #header><span>{{ column.name }}</span><n-tag size="small" round>{{ column.count }}</n-tag></template>
    <template #header-extra><n-tooltip><template #trigger><n-button quaternary circle size="small" aria-label="新建条目" @click="emit('create', column.id)"><template #icon><KbIcon name="iconoven:plus" /></template></n-button></template>在此状态新建条目</n-tooltip></template>
    <div class="column-list">
      <div v-for="item in column.items" :key="item.key" class="drop-slot" @dragover.prevent @drop.stop.prevent="drop(item.key, $event.dataTransfer)">
        <ItemCard :item="item" @open="emit('open', $event)" @dragstart="start" />
      </div>
      <EmptyState v-if="column.items.length === 0" description="此列还没有条目" action-label="新建条目" size="small" @action="emit('create', column.id)" />
    </div>
    <n-p v-if="column.wipLimit" depth="3">WIP 限制：{{ column.wipLimit }}</n-p>
  </n-card>
</template>
