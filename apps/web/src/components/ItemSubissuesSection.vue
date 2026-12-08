<script setup lang="ts">
import { computed, ref } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { ItemSummary, SubtaskProgress } from "../api/types";
import { renderOptionWithTooltip } from "../utils/selectHelpers";

const props = defineProps<{
  projectId: string;
  parentKey: string;
  parent: ItemSummary | null;
  parentOptions: Array<{ label: string; value: string }>;
  parentUpdating: boolean;
  children: ItemSummary[];
  subtaskProgress: SubtaskProgress;
  candidateItems: Array<{ key: string; title: string }>;
}>();

const emit = defineEmits<{
  (event: "navigate", key: string): void;
  (event: "changed"): void;
  (event: "change-parent", parentKey: string | null): void;
}>();

const message = useMessage();
const newTitle = ref("");
const creating = ref(false);
const attachKey = ref<string | null>(null);
const attaching = ref(false);
const detachingKey = ref<string | null>(null);

const percent = computed(() =>
  props.subtaskProgress.total > 0
    ? Math.round((props.subtaskProgress.done / props.subtaskProgress.total) * 100)
    : 0,
);

const attachOptions = computed(() => {
  const existingKeys = new Set([props.parentKey, ...props.children.map((c) => c.key)]);
  return props.candidateItems
    .filter((item) => !existingKeys.has(item.key))
    .map((item) => ({ label: `${item.key} · ${item.title}`, value: item.key }));
});

function statusTagType(category: string): "success" | "info" | "default" {
  if (category === "completed") return "success";
  if (category === "started") return "info";
  return "default";
}

async function createSubissue(): Promise<void> {
  const title = newTitle.value.trim();
  if (!title || creating.value) return;
  creating.value = true;
  try {
    const res = await kbApi.items.create(props.projectId, {
      title,
      kind: "task",
      parentKey: props.parentKey,
    });
    newTitle.value = "";
    message.success(`已创建子条目 ${res.item.key}`);
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建子条目失败");
  } finally {
    creating.value = false;
  }
}

async function attachExisting(): Promise<void> {
  if (!attachKey.value || attaching.value) return;
  attaching.value = true;
  try {
    await kbApi.items.setParent(props.projectId, attachKey.value, props.parentKey);
    message.success(`已挂载 ${attachKey.value} 为子条目`);
    attachKey.value = null;
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "挂载子条目失败");
  } finally {
    attaching.value = false;
  }
}

async function detachChild(childKey: string): Promise<void> {
  detachingKey.value = childKey;
  try {
    await kbApi.items.setParent(props.projectId, childKey, null);
    message.success(`已解除 ${childKey} 的父子关系`);
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "解除子条目失败");
  } finally {
    detachingKey.value = null;
  }
}
</script>

<template>
  <n-card size="small" data-testid="item-subissues-section">
    <template #header>
      <n-flex align="center" :size="8">
        <KbIcon name="iconoven:subtask" :size="16" />
        <span>子条目</span>
        <n-tag size="small" round :bordered="false" data-testid="subissues-progress-badge">
          {{ subtaskProgress.done }}/{{ subtaskProgress.total }}
        </n-tag>
      </n-flex>
    </template>

    <n-space vertical :size="10">
      <n-flex align="center" :size="8" :wrap="false">
        <n-text depth="3" style="font-size: 12px; flex: 0 0 auto">父条目</n-text>
        <n-button
          v-if="parent"
          size="tiny"
          type="primary"
          secondary
          :data-testid="`parent-jump-${parent.key}`"
          @click="emit('navigate', parent.key)"
        >
          {{ parent.key }}
        </n-button>
        <n-select
          style="flex: 1; min-width: 0"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          size="small"
          filterable
          clearable
          data-testid="item-parent-select"
          placeholder="不关联父条目"
          :loading="parentUpdating"
          :value="parent?.key ?? null"
          :options="parentOptions"
          @update:value="emit('change-parent', $event ?? null)"
        />
      </n-flex>

      <n-progress
        v-if="subtaskProgress.total > 0"
        type="line"
        :percentage="percent"
        :status="percent === 100 ? 'success' : 'default'"
      />

      <div v-if="children.length">
        <div v-for="child in children" :key="child.id" class="subtask-row" :data-testid="`subissue-row-${child.key}`">
          <n-flex align="center" :size="8" :wrap="false" style="min-width: 0; flex: 1">
            <n-button
              text
              size="small"
              type="primary"
              :data-testid="`subissue-jump-${child.key}`"
              @click="emit('navigate', child.key)"
            >
              {{ child.key }}
            </n-button>
            <n-tag size="tiny" :bordered="false" :type="statusTagType(child.statusCategory)">
              {{ child.statusName }}
            </n-tag>
            <n-ellipsis style="flex: 1; min-width: 0">{{ child.title }}</n-ellipsis>
          </n-flex>
          <n-button
            size="tiny"
            quaternary
            :loading="detachingKey === child.key"
            :data-testid="`subissue-detach-${child.key}`"
            @click="detachChild(child.key)"
          >
            移除
          </n-button>
        </div>
      </div>
      <n-text v-else depth="3" style="font-size: 13px">暂无子条目，可在下方快速拆分或挂载已有条目</n-text>

      <div class="inline-add">
        <n-input
          v-model:value="newTitle"
          size="small"
          data-testid="subissue-create-input"
          placeholder="输入子条目标题，按 Enter 快速拆分"
          @keydown.enter.prevent="createSubissue"
        />
        <n-button
          size="small"
          type="primary"
          secondary
          data-testid="subissue-create-button"
          :loading="creating"
          :disabled="!newTitle.trim()"
          @click="createSubissue"
        >
          拆分
        </n-button>
      </div>

      <div v-if="attachOptions.length" class="inline-add" style="margin-top: 2px">
        <n-select
          v-model:value="attachKey"
          :consistent-menu-width="false"
          :render-option="renderOptionWithTooltip"
          size="small"
          filterable
          clearable
          data-testid="subissue-attach-select"
          placeholder="挂载已有条目为子条目"
          :options="attachOptions"
        />
        <n-button
          size="small"
          secondary
          data-testid="subissue-attach-button"
          :loading="attaching"
          :disabled="!attachKey"
          @click="attachExisting"
        >
          挂载
        </n-button>
      </div>
    </n-space>
  </n-card>
</template>
