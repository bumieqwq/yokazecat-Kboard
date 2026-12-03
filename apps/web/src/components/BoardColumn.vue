<script setup lang="ts">
import type { BoardColumn as Column, Item } from "../api/types";
import ItemCard from "./ItemCard.vue";
import EmptyState from "./EmptyState.vue";
let draggedKey = "";
const props = defineProps<{ column: Column }>();
const emit = defineEmits<{ (event: "create", statusId: string): void; (event: "open", item: Item): void; (event: "drop", itemKey: string, statusId: string, beforeKey?: string): void }>();
function start(item: Item, transfer: DataTransfer | null): void { draggedKey = item.key; transfer?.setData("text/plain", item.key); if (transfer) transfer.effectAllowed = "move"; }
function drop(beforeKey?: string, transfer?: DataTransfer | null): void {
  const itemKey = transfer?.getData("text/plain") || draggedKey;
  if (itemKey) emit("drop", itemKey, props.column.id, beforeKey);
  draggedKey = "";
}
</script>

<template>
  <section class="board-column" :data-testid="`board-column-${column.id}`" :aria-label="column.name" @dragover.prevent @drop.prevent="drop(undefined, $event.dataTransfer)">
    <header class="column-header"><span class="status-dot" :style="{ backgroundColor: column.color }"></span><h2>{{ column.name }}</h2><n-tag size="small" round>{{ column.count }}</n-tag>
      <n-tooltip><template #trigger><n-button quaternary circle size="small" aria-label="新建条目" @click="emit('create', column.id)"><template #icon><KbIcon name="ic:round-add" /></template></n-button></template>在此状态新建条目</n-tooltip>
    </header>
    <div class="column-list">
      <div v-for="item in column.items" :key="item.key" class="drop-slot" @dragover.prevent @drop.stop.prevent="drop(item.key, $event.dataTransfer)">
        <ItemCard :item="item" @open="emit('open', $event)" @dragstart="start" />
      </div>
      <EmptyState v-if="column.items.length === 0" description="此列还没有条目" action-label="新建条目" size="small" @action="emit('create', column.id)" />
    </div>
    <p v-if="column.wipLimit" class="wip-count">WIP 限制：{{ column.wipLimit }}</p>
  </section>
</template>
