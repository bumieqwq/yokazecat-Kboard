<script setup lang="ts">
import { computed } from "vue";
import type { DropdownOption } from "naive-ui";
import type { Item, Label, Priority } from "../api/types";
import SlaBadge from "./SlaBadge.vue";

export type CardQuickAction =
  | { type: "move"; statusId: string }
  | { type: "priority"; priority: Priority }
  | { type: "copy" }
  | { type: "archive" };

const props = defineProps<{
  item: Item;
  slaState?: string | null | undefined;
  statusOptions?: Array<{ id: string; name: string }> | undefined;
  selectMode?: boolean | undefined;
  selected?: boolean | undefined;
  archiveLabel?: string | undefined;
}>();
const emit = defineEmits<{
  (event: "open", item: Item): void;
  (event: "dragstart", item: Item, transfer: DataTransfer | null): void;
  (event: "quick-action", item: Item, action: CardQuickAction): void;
  (event: "toggle-select", item: Item): void;
}>();

function onCardClick(event: MouseEvent): void {
  if (props.selectMode || event.ctrlKey || event.metaKey) {
    event.preventDefault();
    emit("toggle-select", props.item);
    return;
  }
  emit("open", props.item);
}

const priorities = ["无优先级", "紧急", "高", "中", "低"];
const kindLabels: Record<string, string> = {
  bug: "缺陷",
  task: "任务",
  feature: "功能",
  story: "故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};

const priorityType = computed<"error" | "warning" | "info" | "default">(() => {
  if (props.item.priority === 1) return "error";
  if (props.item.priority === 2) return "warning";
  if (props.item.priority === 3) return "info";
  return "default";
});

const visibleLabels = computed<Label[]>(() => (props.item.labels ?? []).slice(0, 3));
const extraLabelCount = computed(() => Math.max(0, (props.item.labels?.length ?? 0) - 3));

const quickMenuOptions = computed<DropdownOption[]>(() => {
  const options: DropdownOption[] = [];
  if (props.statusOptions?.length) {
    options.push({
      label: "移动到列",
      key: "move-group",
      children: props.statusOptions
        .filter((s) => s.id !== props.item.statusId)
        .map((s) => ({ label: s.name, key: `move:${s.id}` })),
    });
  }
  options.push(
    {
      label: "设置优先级",
      key: "priority-group",
      children: ([1, 2, 3, 4, 0] as const).map((p) => ({
        label: priorities[p] ?? "无优先级",
        key: `priority:${p}`,
      })),
    },
    { label: "复制编号", key: "copy" },
    { type: "divider", key: "div-archive" },
    { label: props.archiveLabel || "归档到回收站", key: "archive" },
  );
  return options;
});

function handleMenuSelect(key: string): void {
  if (key.startsWith("move:")) {
    emit("quick-action", props.item, { type: "move", statusId: key.slice(5) });
    return;
  }
  if (key.startsWith("priority:")) {
    const val = Number(key.slice(9)) as Priority;
    emit("quick-action", props.item, { type: "priority", priority: val });
    return;
  }
  if (key === "copy") {
    emit("quick-action", props.item, { type: "copy" });
    return;
  }
  if (key === "archive") {
    emit("quick-action", props.item, { type: "archive" });
  }
}

function labelColor(color: string): { color: string; borderColor: string; textColor?: string } {
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return { color: `${clean}20`, borderColor: `${clean}66` };
  }
  return { color: "var(--kb-primary-soft)", borderColor: "var(--kb-border)" };
}
</script>

<template>
  <n-card
    :class="['item-card', `item-card--${item.kind}`, selected ? 'is-selected' : '']"
    size="small"
    :data-testid="`item-card-${item.key}`"
    tabindex="0"
    role="button"
    :aria-label="`${item.key} ${item.title}`"
    draggable="true"
    @click="onCardClick"
    @keydown.enter="selectMode ? emit('toggle-select', item) : emit('open', item)"
    @keydown.space.prevent="selectMode ? emit('toggle-select', item) : emit('open', item)"
    @dragstart="emit('dragstart', item, $event.dataTransfer)"
  >
    <n-flex vertical :size="6">
      <n-flex align="center" justify="space-between" :size="6" :wrap="false">
        <n-flex align="center" :size="6" :wrap="false">
          <n-checkbox
            v-if="selectMode"
            :checked="Boolean(selected)"
            :data-testid="`card-select-${item.key}`"
            @click.stop
            @update:checked="emit('toggle-select', item)"
          />
          <span class="item-key">{{ item.key }}</span>
        </n-flex>
        <n-flex align="center" :size="4" :wrap="false">
          <n-tag v-if="item.kind === 'bug' && item.severity" size="tiny" :bordered="false" :type="item.severity <= 2 ? 'error' : 'warning'">S{{ item.severity }}</n-tag>
          <n-text depth="3" style="font-size: 11px">{{ kindLabels[item.kind] ?? item.kind }}</n-text>
          <n-dropdown
            v-if="statusOptions !== undefined"
            trigger="click"
            :options="quickMenuOptions"
            placement="bottom-end"
            @select="handleMenuSelect"
          >
            <n-tooltip>
              <template #trigger>
                <n-button
                  quaternary
                  circle
                  size="tiny"
                  class="item-card-menu-btn"
                  :data-testid="`card-menu-${item.key}`"
                  aria-label="卡片快捷操作"
                  @click.stop
                  @keydown.stop
                >
                  <template #icon><KbIcon name="iconoven:more-horizontal" :size="16" /></template>
                </n-button>
              </template>
              快捷操作
            </n-tooltip>
          </n-dropdown>
        </n-flex>
      </n-flex>

      <n-ellipsis :line-clamp="2" tooltip>
        <n-text strong>{{ item.title }}</n-text>
      </n-ellipsis>

      <n-flex align="center" :size="6" wrap>
        <n-tag v-if="item.priority > 0" size="small" :bordered="false" :type="priorityType">{{ priorities[item.priority] }}</n-tag>
        <n-tooltip v-if="(item.blockedByCount ?? 0) > 0">
          <template #trigger>
            <n-tag
              size="small"
              :bordered="false"
              type="error"
              :data-testid="`card-blocked-${item.key}`"
            >
              <template #icon><KbIcon name="iconoven:warning-triangle" :size="12" /></template>
              被阻塞{{ (item.blockedByCount ?? 0) > 1 ? ` ×${item.blockedByCount}` : "" }}
            </n-tag>
          </template>
          存在 {{ item.blockedByCount }} 个尚未完成的前置阻塞条目
        </n-tooltip>
        <n-tooltip v-if="item.modifiedByAgent">
          <template #trigger>
            <n-tag
              size="small"
              :bordered="false"
              type="info"
              :data-testid="`card-agent-badge-${item.key}`"
            >
              <template #icon><KbIcon name="iconoven:robot" :size="12" /></template>
              Agent
            </n-tag>
          </template>
          最近由 Agent（{{ item.lastAgentActor ?? "MCP" }}）修改
        </n-tooltip>
        <n-tooltip v-if="item.recurringRuleId">
          <template #trigger>
            <span class="subtask-badge" :data-testid="`card-recurring-${item.key}`">
              <KbIcon name="iconoven:repeat" :size="13" />
            </span>
          </template>
          已关联周期性任务规则
        </n-tooltip>
        <SlaBadge :kind="item.kind" :state="slaState ?? null" />
        <n-tag
          v-for="label in visibleLabels"
          :key="label.id"
          size="small"
          round
          :color="labelColor(label.color)"
        >
          {{ label.name }}
        </n-tag>
        <n-tag v-if="extraLabelCount > 0" size="small" round :bordered="false">+{{ extraLabelCount }}</n-tag>
        <span
          v-if="item.subtaskProgress && item.subtaskProgress.total > 0"
          class="subtask-badge"
          :data-testid="`card-subtasks-${item.key}`"
        >
          <KbIcon name="iconoven:subtask" :size="14" />{{ item.subtaskProgress.done }}/{{ item.subtaskProgress.total }}
        </span>
        <span v-if="item.commentCount" class="comment-count">
          <KbIcon name="iconoven:chat" :size="14" />{{ item.commentCount }}
        </span>
      </n-flex>
    </n-flex>
  </n-card>
</template>
