<script setup lang="ts">
import type { Item } from "../api/types";
import SlaBadge from "./SlaBadge.vue";
const props = defineProps<{ item: Item; slaState?: string | null }>();
const emit = defineEmits<{ (event: "open", item: Item): void; (event: "dragstart", item: Item, transfer: DataTransfer | null): void }>();
const priorities = ["无优先级", "紧急", "高", "中", "低"];
</script>

<template>
  <n-card class="item-card" size="small" :data-testid="`item-card-${item.key}`" tabindex="0" role="button" :aria-label="`${item.key} ${item.title}`"
    draggable="true" @click="emit('open', item)" @keydown.enter="emit('open', item)"
    @dragstart="emit('dragstart', item, $event.dataTransfer)">
      <div class="item-key">{{ item.key }}</div>
      <n-ellipsis :line-clamp="1" tooltip><n-text strong>{{ item.title }}</n-text></n-ellipsis>
      <n-flex align="center" :size="8"><n-tag size="small" :type="item.priority === 1 ? 'error' : item.priority === 2 ? 'warning' : 'default'">{{ priorities[item.priority] }}</n-tag><n-tag v-for="label in item.labels ?? []" :key="label.id" size="small" round>{{ label.name }}</n-tag>
        <SlaBadge :kind="item.kind" :state="slaState ?? null" />
        <span v-if="item.commentCount" class="comment-count"><KbIcon name="iconoven:chat" size="16" /> {{ item.commentCount }}</span>
      </n-flex>
  </n-card>
</template>
