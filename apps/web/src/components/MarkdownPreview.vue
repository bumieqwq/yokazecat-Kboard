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

interface PreviewSegment {
  kind: "html" | "scrollable";
  html: string;
}

const html = computed(() => renderMarkdown(props.content));

/**
 * Split rendered safe HTML so <pre> and <table> blocks sit inside Naive UI <n-scrollbar x-scrollable>,
 * avoiding native scrollbars and preventing narrow-column vertical letter wrapping.
 */
const segments = computed<PreviewSegment[]>(() => {
  const raw = html.value;
  if (!raw) return [];
  const blockRe = /(<pre\b[\s\S]*?<\/pre>|<table\b[\s\S]*?<\/table>)/gi;
  const out: PreviewSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: "html", html: raw.slice(lastIndex, match.index) });
    }
    out.push({ kind: "scrollable", html: match[0] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    out.push({ kind: "html", html: raw.slice(lastIndex) });
  }
  return out;
});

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
  <div v-if="segments.length" class="kb-md-preview" @click="onClick">
    <template v-for="(seg, idx) in segments" :key="idx">
      <n-scrollbar v-if="seg.kind === 'scrollable'" x-scrollable trigger="none" class="kb-md-scroll-block">
        <div v-html="seg.html" />
      </n-scrollbar>
      <div v-else v-html="seg.html" />
    </template>
  </div>
  <n-text v-else depth="3" style="font-size: 13px">{{ emptyText ?? "暂无内容" }}</n-text>
</template>
