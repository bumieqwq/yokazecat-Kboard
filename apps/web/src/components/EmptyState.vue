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
  <n-empty data-testid="empty-state" :description="description" :size="size">
      <template #icon><KbIcon name="iconoven:inbox" :size="size === 'small' ? 20 : 24" /></template>
      <template #extra>
        <n-flex vertical align="center" :size="8">
          <n-text v-if="detail" depth="3">{{ detail }}</n-text>
          <n-button v-if="actionLabel" size="small" :type="actionType" @click="emit('action')">{{ actionLabel }}</n-button>
        </n-flex>
      </template>
  </n-empty>
</template>
