<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { Item } from "../api/types";
import { webModules } from "../modules";
import KbIcon from "./KbIcon.vue";
import EmptyState from "./EmptyState.vue";

const props = withDefaults(defineProps<{ projectId: string; inProjectRoute?: boolean }>(), {
  inProjectRoute: true,
});
const router = useRouter();
const show = ref(false);
const query = ref("");
const results = ref<Item[]>([]);
const searching = ref(false);
const searchError = ref("");
const active = ref(0);
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

interface QuickAction {
  label: string;
  icon: `${string}:${string}`;
  run: () => void;
}

const quickActions = computed<QuickAction[]>(() => {
  const projectNavActions: QuickAction[] = props.projectId
    ? webModules.projectCommands.value
        .filter((cmd) => Boolean(cmd.suffix))
        .map((cmd) => ({
          label: cmd.label,
          icon: cmd.icon,
          run: () => void router.push(`/projects/${props.projectId}/${cmd.suffix}`),
        }))
    : [];

  if (props.projectId && props.inProjectRoute) {
    return [
      { label: "新建条目", icon: "iconoven:plus", run: () => window.dispatchEvent(new CustomEvent("kb:shortcut:create")) },
      { label: "刷新当前视图", icon: "iconoven:refresh", run: () => window.dispatchEvent(new CustomEvent("kb:shortcut:refresh")) },
      ...projectNavActions,
    ];
  }

  const workspaceActions: QuickAction[] = webModules.workspaceCommands.value
    .filter((cmd) => Boolean(cmd.path))
    .map((cmd) => ({
      label: cmd.label,
      icon: cmd.icon,
      run: () => void router.push(cmd.path!),
    }));

  return [...projectNavActions, ...workspaceActions];
});

const trimmedQuery = computed(() => query.value.trim());
const inSearchMode = computed(() => Boolean(props.projectId) && trimmedQuery.value.length >= 2);
const maxIndex = computed(() => {
  if (inSearchMode.value) return Math.max(0, results.value.length - 1);
  return Math.max(0, quickActions.value.length - 1);
});

watch(query, (value) => {
  if (timer) clearTimeout(timer);
  active.value = 0;
  searchError.value = "";
  const q = value.trim();
  if (!props.projectId || q.length < 2) {
    results.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  const currentSeq = ++seq;
  timer = setTimeout(async () => {
    try {
      const response = await kbApi.items.search(props.projectId, { q, limit: 20 });
      if (currentSeq !== seq) return;
      results.value = response.items;
    } catch (cause: unknown) {
      if (currentSeq !== seq) return;
      results.value = [];
      searchError.value = cause instanceof Error ? cause.message : "搜索失败，请重试";
    } finally {
      if (currentSeq === seq) searching.value = false;
    }
  }, 240);
});

function close(): void {
  if (timer) clearTimeout(timer);
  seq += 1;
  show.value = false;
  query.value = "";
  results.value = [];
  searching.value = false;
  searchError.value = "";
  active.value = 0;
}

function open(item: Item): void {
  const targetProjectId = props.projectId;
  const inProject = props.inProjectRoute && router.currentRoute.value.path.startsWith("/projects/");
  close();
  if (inProject) {
    void router.push({ query: { ...router.currentRoute.value.query, item: item.key } });
  } else if (targetProjectId) {
    void router.push({ path: `/projects/${targetProjectId}/board`, query: { item: item.key } });
  }
}

function runAction(index: number): void {
  const action = quickActions.value[index];
  close();
  action?.run();
}

function onCommand(): void {
  if (show.value) close();
  else show.value = true;
}

function onShortcutEscape(): void {
  if (show.value) close();
}

function onKey(event: KeyboardEvent): void {
  if (!show.value) return;
  if (event.key === "Escape") {
    close();
    event.preventDefault();
  } else if (event.key === "ArrowDown") {
    active.value = Math.min(active.value + 1, maxIndex.value);
    event.preventDefault();
  } else if (event.key === "ArrowUp") {
    active.value = Math.max(0, active.value - 1);
    event.preventDefault();
  } else if (event.key === "Enter") {
    if (inSearchMode.value) {
      const item = results.value[active.value];
      if (item) open(item);
    } else if (!trimmedQuery.value) {
      runAction(active.value);
    }
    event.preventDefault();
  }
}

onMounted(() => {
  window.addEventListener("keydown", onKey);
  window.addEventListener("kb:shortcut:command", onCommand);
  window.addEventListener("kb:shortcut:escape", onShortcutEscape);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("kb:shortcut:command", onCommand);
  window.removeEventListener("kb:shortcut:escape", onShortcutEscape);
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="命令面板"
    class="command-dialog"
    :mask-closable="true"
    @update:show="$event ? (show = true) : close()"
  >
    <n-input
      data-testid="command-input"
      v-model:value="query"
      autofocus
      clearable
      :placeholder="projectId ? '输入至少 2 个字符搜索项目条目，或选择下方快捷命令' : '选择下方工作区快捷跳转'"
    >
      <template #prefix><KbIcon name="iconoven:search" :size="16" /></template>
    </n-input>

    <div data-testid="command-palette" class="command-results">
      <template v-if="inSearchMode">
        <n-skeleton v-if="searching" text :repeat="3" />
        <n-alert v-else-if="searchError" type="error" :title="searchError" />
        <n-list v-else-if="results.length" hoverable clickable>
          <n-list-item
            v-for="(item, index) in results"
            :key="item.key"
            :data-testid="`command-item-${item.key}`"
            :class="{ active: active === index }"
            @mouseenter="active = index"
            @click="open(item)"
          >
            <n-flex align="center" :size="10" :wrap="false" style="width: 100%; min-width: 0">
              <span class="command-key">{{ item.key }}</span>
              <n-ellipsis :line-clamp="1" style="flex: 1; min-width: 0">{{ item.title }}</n-ellipsis>
            </n-flex>
          </n-list-item>
        </n-list>
        <EmptyState v-else description="没有匹配的条目" size="small" />
      </template>

      <n-text v-else-if="projectId && trimmedQuery.length === 1" depth="3" style="display: block; padding: 16px 8px">
        请至少输入 2 个字符开始搜索项目条目
      </n-text>

      <n-list v-else hoverable clickable>
        <n-list-item
          v-for="(action, index) in quickActions"
          :key="action.label"
          :class="{ active: active === index }"
          @mouseenter="active = index"
          @click="runAction(index)"
        >
          <n-flex align="center" :size="10">
            <KbIcon :name="action.icon" :size="16" />
            <span>{{ action.label }}</span>
          </n-flex>
        </n-list-item>
      </n-list>
    </div>

    <n-flex justify="space-between" align="center" class="command-footer">
      <span>↑↓ 选择 · Enter 确认 · Esc 关闭</span>
      <span v-if="inSearchMode && !searching">共 {{ results.length }} 条匹配</span>
    </n-flex>
  </n-modal>
</template>
