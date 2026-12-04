<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api";
import type { Item } from "../api/types";
import KbIcon from "./KbIcon.vue";
import EmptyState from "./EmptyState.vue";
const props = defineProps<{ projectId: string }>();
const emit = defineEmits<{ (event: "create"): void; (event: "refresh"): void }>();
const router = useRouter(); const show = ref(false); const query = ref(""); const results = ref<Item[]>([]); const active = ref(0); let timer: ReturnType<typeof setTimeout> | undefined;
watch(query, (value) => { if (timer) clearTimeout(timer); results.value = []; active.value = 0; if (value.trim().length < 2) return; timer = setTimeout(async () => { try { results.value = (await api.get<{items: Item[]}>(`/api/v1/projects/${props.projectId}/items/search?q=${encodeURIComponent(value.trim())}&limit=20`)).items; } catch { results.value = []; } }, 300); });
function close(): void { show.value = false; query.value = ""; }
function open(item: Item): void { close(); router.push({ query: { ...router.currentRoute.value.query, item: item.key } }); }
function onCommand(): void { show.value = !show.value; query.value = ""; }
function onShortcutEscape(): void { if (show.value) close(); }
function onKey(event: KeyboardEvent): void {
  if (!show.value) return;
  if (event.key === "Escape") { close(); event.preventDefault(); }
  else if (event.key === "ArrowDown") { active.value = Math.min(active.value + 1, Math.max(results.value.length - 1, 2)); event.preventDefault(); }
  else if (event.key === "ArrowUp") { active.value = Math.max(0, active.value - 1); event.preventDefault(); }
  else if (event.key === "Enter") { const item = results.value[active.value]; if (query.value.trim().length >= 2 && item) open(item); else if (!query.value.trim()) runAction(active.value); event.preventDefault(); }
}
function runAction(index: number): void { if (index === 0) emit("create"); else if (index === 1) emit("refresh"); else if (index === 2) router.push(`/projects/${props.projectId}/board`); close(); }
onMounted(() => { window.addEventListener("keydown", onKey); window.addEventListener("kb:shortcut:command", onCommand); window.addEventListener("kb:shortcut:escape", onShortcutEscape); }); onBeforeUnmount(() => { window.removeEventListener("keydown", onKey); window.removeEventListener("kb:shortcut:command", onCommand); window.removeEventListener("kb:shortcut:escape", onShortcutEscape); if (timer) clearTimeout(timer); });
</script>
<template><n-modal :show="show" preset="card" title="命令面板" class="command-dialog" :mask-closable="true" @update:show="show = $event"><n-input data-testid="command-input" v-model:value="query" autofocus placeholder="搜索条目或选择操作" /><div data-testid="command-palette" class="command-results">
  <template v-if="query.trim().length >= 2"><n-list v-if="results.length" hoverable clickable><n-list-item v-for="(item,index) in results" :key="item.key" :data-testid="`command-item-${item.key}`" :class="{active:active===index}" @mouseenter="active=index" @click="open(item)"><n-space :size="12"><n-text type="primary"><strong>{{ item.key }}</strong></n-text><span>{{ item.title }}</span></n-space></n-list-item></n-list><EmptyState v-else description="没有匹配的条目" size="small" /></template>
  <n-list v-else hoverable clickable><n-list-item v-for="(action,index) in ['新建条目','刷新','回看板']" :key="action" :class="{active:active===index}" @mouseenter="active=index" @click="runAction(index)"><n-space :size="8"><KbIcon :name="index===0?'iconoven:plus':index===1?'iconoven:refresh':'iconoven:kanban-board'" /><span>{{ action }}</span></n-space></n-list-item></n-list>
</div></n-modal></template>
