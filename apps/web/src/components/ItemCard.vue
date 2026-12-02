<script setup lang="ts">
import type { Item } from "../api/types";
import SlaBadge from "./SlaBadge.vue";
const props = defineProps<{ item: Item; slaState?: string | null }>();
const emit = defineEmits<{ (event: "open", item: Item): void; (event: "dragstart", item: Item, transfer: DataTransfer | null): void }>();
const priorities = ["无优先级", "紧急", "高", "中", "低"];
</script>

<template>
  <div :data-testid="`item-card-${item.key}`" tabindex="0" role="button" :aria-label="`${item.key} ${item.title}`"
    draggable="true" @click="emit('open', item)" @keydown.enter="emit('open', item)"
    @dragstart="emit('dragstart', item, $event.dataTransfer)">
    <n-card class="item-card" size="small" :bordered="true">
      <div class="item-key">{{ item.key }} <span class="priority-dot" :class="`p${item.priority}`" :aria-label="priorities[item.priority]">{{ priorities[item.priority] }}</span></div>
      <div class="item-title">{{ item.title }}</div>
      <div class="item-meta"><n-tag v-for="label in item.labels ?? []" :key="label.id" size="small" round>{{ label.name }}</n-tag>
        <SlaBadge :kind="item.kind" :state="slaState ?? null" />
        <span v-if="item.commentCount" class="comment-count"><KbIcon name="ic:round-chat-bubble-outline" size="16" /> {{ item.commentCount }}</span>
      </div>
    </n-card>
  </div>
</template>
