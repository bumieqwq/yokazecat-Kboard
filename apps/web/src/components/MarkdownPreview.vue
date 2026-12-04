<script setup lang="ts">
import { computed } from "vue";
import { renderMarkdown } from "../utils/markdown";

const props = defineProps<{
  content: string;
  interactive?: boolean | undefined;
  emptyText?: string | undefined;
}>();

const emit = defineEmits<{
  (event: "navigate", key: string): void;
  (event: "toggle-task", index: number): void;
}>();

const html = computed(() => renderMarkdown(props.content));

function onClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;

  const link = target.closest<HTMLAnchorElement>("a[data-item-key]");
  if (link) {
    event.preventDefault();
    const key = link.dataset.itemKey;
    if (key) emit("navigate", key);
    return;
  }

  if (target instanceof HTMLInputElement && target.classList.contains("md-task-checkbox")) {
    const index = Number(target.dataset.taskIndex);
    if (!props.interactive) {
      event.preventDefault();
      return;
    }
    if (Number.isInteger(index) && index >= 0) {
      emit("toggle-task", index);
    }
  }
}
</script>

<template>
  <div v-if="html" class="kb-md-preview" @click="onClick" v-html="html" />
  <n-text v-else depth="3" style="font-size: 13px">{{ emptyText ?? "暂无内容" }}</n-text>
</template>
