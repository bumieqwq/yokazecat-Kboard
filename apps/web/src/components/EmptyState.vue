<script setup lang="ts">
import KbIcon from "./KbIcon.vue";

withDefaults(defineProps<{
  description: string;
  detail?: string | undefined;
  actionLabel?: string | undefined;
  actionType?: "default" | "primary";
  size?: "small" | "medium";
  icon?: `${string}:${string}`;
}>(), { actionType: "default", size: "medium", icon: "iconoven:inbox" });

const emit = defineEmits<{ (event: "action"): void }>();
</script>

<template>
  <n-empty data-testid="empty-state" :description="description" :size="size">
    <template #icon><KbIcon :name="icon" :size="size === 'small' ? 24 : 32" /></template>
    <template v-if="detail || actionLabel" #extra>
      <n-flex vertical align="center" :size="8">
        <n-text v-if="detail" depth="3">{{ detail }}</n-text>
        <n-button v-if="actionLabel" size="small" :type="actionType" @click="emit('action')">{{ actionLabel }}</n-button>
      </n-flex>
    </template>
  </n-empty>
</template>
