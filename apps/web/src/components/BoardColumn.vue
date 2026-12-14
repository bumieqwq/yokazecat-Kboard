<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { BoardColumn as Column, Item } from "../api/types";
import ItemCard, { type CardQuickAction } from "./ItemCard.vue";
import EmptyState from "./EmptyState.vue";

let draggedKey = "";
const dragOver = ref(false);
const dragOverKey = ref<string | null>(null);
const inlineEditing = ref(false);
const inlineTitle = ref("");
const inlineSubmitting = ref(false);
const inlineInputRef = ref<{ focus: () => void } | null>(null);

const props = withDefaults(
  defineProps<{
    column: Column;
    filtered?: boolean;
    collapsed?: boolean;
    collapsible?: boolean;
    inlineCreateEnabled?: boolean;
    statusOptions?: Array<{ id: string; name: string }>;
    selectMode?: boolean;
    selectedKeys?: readonly string[];
    archiveLabel?: string;
  }>(),
  {
    filtered: false,
    collapsed: false,
    collapsible: false,
    inlineCreateEnabled: false,
    selectMode: false,
  },
);

const emit = defineEmits<{
  (event: "create", statusId: string): void;
  (event: "inline-create", columnId: string, title: string): void;
  (event: "toggle-collapse", columnId: string): void;
  (event: "open", item: Item): void;
  (event: "drop", itemKey: string, columnId: string, beforeKey?: string): void;
  (event: "quick-action", item: Item, action: CardQuickAction): void;
  (event: "toggle-select", item: Item): void;
}>();

const wipExceeded = computed(() =>
  props.column.wipLimit !== null && props.column.count > props.column.wipLimit,
);

function start(item: Item, transfer: DataTransfer | null): void {
  draggedKey = item.key;
  transfer?.setData("text/plain", item.key);
  if (transfer) transfer.effectAllowed = "move";
}

function onDragLeave(event: DragEvent): void {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (!current || !related || !current.contains(related)) {
    dragOver.value = false;
    dragOverKey.value = null;
  }
}

function onDragEnd(): void {
  dragOver.value = false;
  dragOverKey.value = null;
  draggedKey = "";
}

function drop(beforeKey?: string, transfer?: DataTransfer | null): void {
  const itemKey = transfer?.getData("text/plain") || draggedKey;
  if (itemKey) emit("drop", itemKey, props.column.id, beforeKey);
  draggedKey = "";
  dragOver.value = false;
  dragOverKey.value = null;
}

function openInline(): void {
  inlineEditing.value = true;
  void nextTick(() => inlineInputRef.value?.focus());
}

function submitInline(): void {
  const clean = inlineTitle.value.trim();
  if (!clean || inlineSubmitting.value) return;
  inlineSubmitting.value = true;
  emit("inline-create", props.column.id, clean);
  inlineTitle.value = "";
  window.setTimeout(() => {
    inlineSubmitting.value = false;
  }, 300);
}

function cancelInline(): void {
  inlineTitle.value = "";
  inlineEditing.value = false;
}

function computeSlaState(item: Item): string | null {
  if (item.kind !== "bug" || item.closedAt) return null;
  const due = item.slaResolveDue ?? item.slaResponseDue;
  if (!due) return null;
  const dueMs = Date.parse(due);
  const now = Date.now();
  if (!Number.isFinite(dueMs)) return null;
  if (now > dueMs) return "breached";
  const createdMs = Date.parse(item.createdAt);
  const span = Number.isFinite(createdMs) ? Math.max(1, dueMs - createdMs) : 0;
  if (span > 0 && dueMs - now <= span * 0.25) return "at_risk";
  return "on_track";
}
</script>

<template>
  <n-card
    v-if="collapsed"
    class="board-column is-collapsed"
    :class="{ 'drop-target': dragOver }"
    size="small"
    tabindex="0"
    role="button"
    :data-testid="`board-column-${column.id}`"
    :aria-label="`${column.name}（已折叠）`"
    @click="emit('toggle-collapse', column.id)"
    @keydown.enter.prevent="emit('toggle-collapse', column.id)"
    @keydown.space.prevent="emit('toggle-collapse', column.id)"
    @dragover.prevent="dragOver = true"
    @dragleave="onDragLeave"
    @dragend="onDragEnd"
    @drop.prevent="drop(undefined, $event.dataTransfer)"
  >
    <n-flex vertical align="center" :size="8">
      <n-badge dot :color="column.color || '#39C5BB'" />
      <n-tag size="small" round :bordered="false" :type="wipExceeded ? 'error' : 'default'">
        {{ column.count }}
      </n-tag>
      <span class="board-column-collapsed-title">{{ column.name }}</span>
    </n-flex>
  </n-card>

  <n-card
    v-else
    class="board-column"
    :class="{ 'drop-target': dragOver }"
    size="small"
    :data-testid="`board-column-${column.id}`"
    :aria-label="column.name"
    @dragover.prevent="dragOver = true"
    @dragleave="onDragLeave"
    @dragend="onDragEnd"
    @drop.prevent="drop(undefined, $event.dataTransfer)"
  >
    <template #header>
      <n-flex align="center" :size="8" :wrap="false">
        <n-badge dot :color="column.color || '#39C5BB'" />
        <n-ellipsis :line-clamp="1">{{ column.name }}</n-ellipsis>
        <n-tag size="small" round :bordered="false" :type="wipExceeded ? 'error' : 'default'">
          {{ column.wipLimit !== null ? `${column.count} / ${column.wipLimit}` : column.count }}
        </n-tag>
      </n-flex>
    </template>

    <template #header-extra>
      <n-flex align="center" :size="2" :wrap="false">
        <n-tooltip>
          <template #trigger>
            <n-button quaternary circle size="small" aria-label="新建条目" @click="emit('create', column.id)">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
            </n-button>
          </template>
          在此列新建条目
        </n-tooltip>
        <n-tooltip v-if="collapsible">
          <template #trigger>
            <n-button
              quaternary
              circle
              size="small"
              :data-testid="`column-collapse-${column.id}`"
              aria-label="折叠列"
              @click="emit('toggle-collapse', column.id)"
            >
              <template #icon><KbIcon name="iconoven:chevron-down" :size="16" /></template>
            </n-button>
          </template>
          折叠此列
        </n-tooltip>
      </n-flex>
    </template>

    <n-scrollbar class="board-column-scroll" content-style="min-height: 100%; display: flex; flex-direction: column;">
      <div class="column-list">
        <div
          v-for="item in column.items"
          :key="item.key"
          class="drop-slot"
          :class="{ 'is-over': dragOverKey === item.key }"
          @dragover.prevent.stop="dragOver = true; dragOverKey = item.key"
          @drop.prevent.stop="drop(item.key, $event.dataTransfer)"
        >
          <ItemCard
            :item="item"
            :sla-state="computeSlaState(item)"
            :status-options="statusOptions"
            :select-mode="selectMode"
            :selected="selectedKeys?.includes(item.key)"
            :archive-label="archiveLabel"
            @open="emit('open', $event)"
            @dragstart="start"
            @quick-action="(targetItem, action) => emit('quick-action', targetItem, action)"
            @toggle-select="emit('toggle-select', $event)"
          />
        </div>
        <EmptyState
          v-if="!column.items.length"
          :description="filtered ? '此列暂无符合条件的条目' : '暂无条目'"
          size="small"
        />
      </div>
    </n-scrollbar>

    <div v-if="inlineCreateEnabled" class="board-inline-create">
      <n-flex v-if="inlineEditing" vertical :size="6">
        <n-input
          ref="inlineInputRef"
          v-model:value="inlineTitle"
          size="small"
          placeholder="输入标题回车建卡，Esc 取消"
          :data-testid="`inline-create-input-${column.id}`"
          @keydown.enter.prevent="submitInline"
          @keydown.esc.prevent="cancelInline"
        />
        <n-flex justify="end" :size="6">
          <n-button size="tiny" quaternary @click="cancelInline">取消</n-button>
          <n-button
            size="tiny"
            type="primary"
            :loading="inlineSubmitting"
            :disabled="!inlineTitle.trim() || inlineSubmitting"
            :data-testid="`inline-create-submit-${column.id}`"
            @click="submitInline"
          >
            添加
          </n-button>
        </n-flex>
      </n-flex>
      <n-button
        v-else
        quaternary
        size="small"
        block
        aria-label="快速建卡"
        :data-testid="`inline-create-trigger-${column.id}`"
        @click="openInline"
      >
        <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
        快速建卡
      </n-button>
    </div>
  </n-card>
</template>
