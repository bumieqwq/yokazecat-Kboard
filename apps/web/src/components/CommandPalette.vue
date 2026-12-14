<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { WorkspaceSearchItem } from "../api/types";
import { webModules } from "../modules";
import KbIcon from "./KbIcon.vue";
import EmptyState from "./EmptyState.vue";

const props = withDefaults(defineProps<{ projectId: string; inProjectRoute?: boolean }>(), {
  inProjectRoute: true,
});
const router = useRouter();
const show = ref(false);
const query = ref("");
const searchScope = ref<"workspace" | "project">("workspace");
const results = ref<WorkspaceSearchItem[]>([]);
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

const canFilterCurrentProject = computed(() => Boolean(props.projectId));

const quickActions = computed<QuickAction[]>(() => {
  const captureAction: QuickAction = {
    label: "全局快速捕获任务（Alt+N）",
    icon: "iconoven:plus",
    run: () => window.dispatchEvent(new CustomEvent("kb:shortcut:quick-capture")),
  };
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
      captureAction,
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

  return [captureAction, ...workspaceActions, ...projectNavActions];
});

const trimmedQuery = computed(() => query.value.trim());
const inSearchMode = computed(() => trimmedQuery.value.length >= 2);
const maxIndex = computed(() => {
  if (inSearchMode.value) return Math.max(0, results.value.length - 1);
  return Math.max(0, quickActions.value.length - 1);
});

function triggerSearch(): void {
  if (timer) clearTimeout(timer);
  active.value = 0;
  searchError.value = "";
  const q = query.value.trim();
  if (q.length < 2) {
    results.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  const currentSeq = ++seq;
  const scopedPid = searchScope.value === "project" && props.projectId ? props.projectId : undefined;
  timer = setTimeout(async () => {
    try {
      const response = await kbApi.search.workspace({
        q,
        ...(scopedPid ? { projectId: scopedPid } : {}),
        limit: 25,
      });
      if (currentSeq !== seq) return;
      results.value = response.items;
    } catch (cause: unknown) {
      if (currentSeq !== seq) return;
      results.value = [];
      searchError.value = cause instanceof Error ? cause.message : "搜索失败，请重试";
    } finally {
      if (currentSeq === seq) searching.value = false;
    }
  }, 220);
}

watch([query, searchScope], () => {
  triggerSearch();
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

function open(item: WorkspaceSearchItem): void {
  const targetProjectId = item.projectId;
  const sameProjectRoute =
    props.inProjectRoute &&
    props.projectId === targetProjectId &&
    router.currentRoute.value.name === "list";
  close();
  if (sameProjectRoute) {
    void router.push({ query: { ...router.currentRoute.value.query, item: item.key } });
  } else {
    void router.push({ path: `/projects/${targetProjectId}/list`, query: { item: item.key } });
  }
}

function runAction(index: number): void {
  const action = quickActions.value[index];
  close();
  action?.run();
}

function onCommand(): void {
  if (show.value) close();
  else {
    searchScope.value = "workspace";
    show.value = true;
  }
}

function onShortcutEscape(): void {
  if (show.value) close();
}

const resultsHostRef = ref<HTMLElement | null>(null);
watch(active, () => {
  void nextTick(() => {
    const el = resultsHostRef.value?.querySelector<HTMLElement>(".n-list-item.active");
    el?.scrollIntoView({ block: "nearest" });
  });
});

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
    title="全局搜索与命令面板"
    class="command-dialog"
    :mask-closable="true"
    @update:show="$event ? (show = true) : close()"
  >
    <n-space vertical :size="8">
      <n-flex v-if="canFilterCurrentProject" align="center" justify="space-between" class="kb-command-scope">
        <n-flex :size="6" align="center">
          <n-button
            size="tiny"
            :type="searchScope === 'workspace' ? 'primary' : 'default'"
            :secondary="searchScope !== 'workspace'"
            data-testid="command-scope-workspace"
            @click="searchScope = 'workspace'"
          >
            全部项目
          </n-button>
          <n-button
            size="tiny"
            :type="searchScope === 'project' ? 'primary' : 'default'"
            :secondary="searchScope !== 'project'"
            data-testid="command-scope-project"
            @click="searchScope = 'project'"
          >
            仅当前项目
          </n-button>
        </n-flex>
        <n-text depth="3" style="font-size: 11px">输入 2 个字符起跨项目实时检索</n-text>
      </n-flex>

      <n-input
        data-testid="command-input"
        v-model:value="query"
        autofocus
        clearable
        placeholder="搜索全部项目条目编号或标题，或选择下方快捷命令"
      >
        <template #prefix><KbIcon name="iconoven:search" :size="16" /></template>
      </n-input>
    </n-space>

    <div ref="resultsHostRef" data-testid="command-palette" style="margin-top: 12px">
      <n-scrollbar style="max-height: 400px">
        <template v-if="inSearchMode">
          <n-skeleton v-if="searching" text :repeat="3" />
          <n-alert v-else-if="searchError" type="error" :title="searchError" />
          <n-list v-else-if="results.length" hoverable clickable class="command-results">
            <n-list-item
              v-for="(item, index) in results"
              :key="`${item.projectId}-${item.key}`"
              :data-testid="`command-item-${item.key}`"
              :class="{ active: active === index }"
              @mouseenter="active = index"
              @click="open(item)"
            >
              <n-flex align="center" :size="8" :wrap="false" style="width: 100%; min-width: 0">
                <n-tag size="tiny" :bordered="false" style="flex-shrink: 0">
                  <n-flex align="center" :size="5" :wrap="false">
                    <n-badge dot :color="item.projectColor" />
                    <span>{{ item.projectName }}</span>
                  </n-flex>
                </n-tag>
                <span class="command-key">{{ item.key }}</span>
                <n-ellipsis :line-clamp="1" :tooltip="{ placement: 'right' }" style="flex: 1; min-width: 0">{{ item.title }}</n-ellipsis>
              </n-flex>
            </n-list-item>
          </n-list>
          <EmptyState v-else description="没有匹配的跨项目条目" action-label="清空搜索" size="small" @action="query = ''" />
        </template>

        <n-text v-else-if="trimmedQuery.length === 1" depth="3" style="display: block; padding: 16px 8px">
          请至少输入 2 个字符开始跨项目搜索条目
        </n-text>

        <n-list v-else hoverable clickable class="command-results">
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
      </n-scrollbar>
    </div>

    <template #footer>
      <n-flex justify="space-between" align="center" style="font-size: 12px">
        <n-text depth="3">上下键选择 · Enter 确认 · Esc 关闭</n-text>
        <n-text v-if="inSearchMode && !searching" depth="3">共 {{ results.length }} 条匹配</n-text>
      </n-flex>
    </template>
  </n-modal>
</template>
