<script setup lang="ts">
import KbIcon from "./KbIcon.vue";

withDefaults(defineProps<{
  description: string;
  detail?: string;
  actionLabel?: string;
  actionType?: "default" | "primary";
  size?: "small" | "medium";
}>(), { actionType: "default", size: "medium" });

const emit = defineEmits<{ (event: "action"): void }>();
</script>

<template>
  <div class="empty-state" :class="`empty-state-${size}`" data-testid="empty-state">
    <KbIcon name="ic:outline-inbox" :size="size === 'small' ? 20 : 24" />
    <p class="empty-state-description">{{ description }}</p>
    <p v-if="detail" class="empty-state-detail">{{ detail }}</p>
    <n-button v-if="actionLabel" size="small" :type="actionType" @click="emit('action')">{{ actionLabel }}</n-button>
  </div>
</template>
