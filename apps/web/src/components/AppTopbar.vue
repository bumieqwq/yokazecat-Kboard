<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useProjects } from "../composables/useProjects";
import { useTheme } from "../composables/useTheme";
import { useTopbar } from "../composables/useTopbar";
import { useInboxSummary } from "../composables/useInboxSummary";
import { useNotifications } from "../composables/useNotifications";
import { IS_DEMO_MODE } from "../api";
import { webModules } from "../modules";

const props = defineProps<{ isMobile?: boolean }>();
const emit = defineEmits<{ (event: "open-mobile-nav"): void }>();

const route = useRoute();
const router = useRouter();
const projectsData = useProjects();
const { mode, cycle } = useTheme();
const { realtime } = useTopbar();
const inbox = useInboxSummary();
const notifications = useNotifications();

const projectId = computed(() => (typeof route.params.pid === "string" ? route.params.pid : ""));
const currentProject = computed(() =>
  projectsData.projects.value.find((project) => project.id === projectId.value) ?? null,
);

const inboxEnabled = computed(() => webModules.isEnabled("mod.inbox"));

interface Crumb {
  label: string;
  to?: string | undefined;
}

const breadcrumbs = computed<Crumb[]>(() => {
  const name = String(route.name ?? "");
  const meta = webModules.getRouteTitle(name);
  if (projectId.value && meta?.scope === "project") {
    const items: Crumb[] = [{ label: "项目列表", to: "/" }];
    if (currentProject.value?.name) {
      items.push({ label: currentProject.value.name, to: `/projects/${projectId.value}/roadmaps` });
    }
    items.push({ label: meta.title });
    return items;
  }
  return [
    { label: "工作区", to: name === "projects" ? undefined : "/" },
    { label: meta?.title ?? (name === "not-found" ? "404" : "概览") },
  ];
});

const themeLabel = computed(() =>
  mode.value === "system" ? "跟随系统" : mode.value === "dark" ? "深色" : "浅色",
);
const themeIcon = computed<`${string}:${string}`>(() =>
  mode.value === "system" ? "iconoven:contrast" : mode.value === "dark" ? "iconoven:moon" : "iconoven:sun",
);

function resetDemoData(): void {
  try {
    window.localStorage.removeItem("kb.demo.state.v1");
  } catch {
    // ignore
  }
  window.location.reload();
}

function openCommandPalette(): void {
  window.dispatchEvent(new CustomEvent("kb:shortcut:command"));
}

function openQuickCapture(): void {
  window.dispatchEvent(new CustomEvent("kb:shortcut:quick-capture"));
}

function openNotifications(): void {
  notifications.drawerOpen.value = true;
}
</script>

<template>
  <n-layout-header bordered class="app-topbar" data-testid="app-topbar">
    <n-flex align="center" justify="space-between" :size="12" :wrap="false" class="topbar-inner">
      <n-flex align="center" :size="10" :wrap="false" class="topbar-left">
        <n-button
          v-if="props.isMobile"
          quaternary
          size="small"
          data-testid="mobile-nav-trigger"
          aria-label="打开导航菜单"
          @click="emit('open-mobile-nav')"
        >
          <template #icon><KbIcon name="iconoven:menu" :size="20" /></template>
        </n-button>
        <n-text v-if="props.isMobile" strong class="topbar-mobile-title">
          {{ breadcrumbs[breadcrumbs.length - 1]?.label ?? "Kboard" }}
        </n-text>
        <n-breadcrumb v-else class="topbar-breadcrumb">
          <n-breadcrumb-item
            v-for="(crumb, index) in breadcrumbs"
            :key="`${crumb.label}-${index}`"
            :clickable="Boolean(crumb.to)"
            @click="crumb.to && router.push(crumb.to)"
          >
            {{ crumb.label }}
          </n-breadcrumb-item>
        </n-breadcrumb>
        <n-tag
          v-if="IS_DEMO_MODE && !props.isMobile"
          data-testid="demo-mode-badge"
          size="small"
          round
          :bordered="false"
          type="info"
        >
          在线演示 · 数据存于本地浏览器
        </n-tag>
        <n-popconfirm v-if="IS_DEMO_MODE" positive-text="确认重置" negative-text="取消" @positive-click="resetDemoData">
          <template #trigger>
            <n-button quaternary size="tiny" data-testid="demo-reset-button" aria-label="重置演示数据">
              重置示例
            </n-button>
          </template>
          确认恢复为初始示例数据？当前浏览器内的修改将被清空。
        </n-popconfirm>
        <n-tag
          v-if="realtime.active && !props.isMobile && !IS_DEMO_MODE"
          data-testid="realtime-status"
          size="small"
          round
          :bordered="false"
          :type="realtime.connected ? 'success' : 'warning'"
        >
          <n-flex align="center" :size="6" :wrap="false">
            <n-badge dot :type="realtime.connected ? 'success' : 'warning'" />
            <span>{{ realtime.connected ? "实时连接" : "正在重连" }}</span>
          </n-flex>
        </n-tag>
      </n-flex>

      <n-flex align="center" :size="8" :wrap="false" class="topbar-right">
        <n-tooltip>
          <template #trigger>
            <n-button
              secondary
              size="small"
              class="topbar-search-trigger"
              data-testid="topbar-command-trigger"
              aria-label="打开命令面板"
              @click="openCommandPalette"
            >
              <template #icon><KbIcon name="iconoven:search" :size="16" /></template>
              <n-flex v-if="!props.isMobile" align="center" :size="10" :wrap="false">
                <n-text depth="3">搜索条目或命令…</n-text>
                <n-tag size="tiny" :bordered="false">Ctrl K</n-tag>
              </n-flex>
            </n-button>
          </template>
          快速搜索或执行快捷命令（Ctrl+K）
        </n-tooltip>

        <n-tooltip>
          <template #trigger>
            <n-button
              secondary
              size="small"
              data-testid="topbar-quick-capture"
              aria-label="全局快速捕获任务"
              @click="openQuickCapture"
            >
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
              <span v-if="!props.isMobile">快速捕获</span>
            </n-button>
          </template>
          任意页面随手建卡（Alt+N）
        </n-tooltip>

        <n-tooltip v-if="notifications.enabled.value">
          <template #trigger>
            <n-badge
              :value="notifications.unreadCount.value"
              :max="99"
              :show="notifications.unreadCount.value > 0"
              type="error"
              :offset="[-2, 7]"
            >
              <n-button
                quaternary
                size="small"
                data-testid="topbar-notifications-button"
                aria-label="打开通知中心"
                @click="openNotifications"
              >
                <template #icon><KbIcon name="iconoven:bell" :size="18" /></template>
              </n-button>
            </n-badge>
          </template>
          通知中心{{ notifications.unreadCount.value > 0 ? `（${notifications.unreadCount.value} 条未读）` : "" }}
        </n-tooltip>

        <n-tooltip v-if="inboxEnabled">
          <template #trigger>
            <n-badge :value="inbox.count.value" :max="99" :show="inbox.count.value > 0" :type="inbox.badgeType.value" :offset="[-2, 7]">
              <n-button
                quaternary
                size="small"
                data-testid="topbar-inbox-button"
                aria-label="打开缺陷收件箱"
                @click="router.push('/inbox')"
              >
                <template #icon><KbIcon name="iconoven:inbox" :size="18" /></template>
              </n-button>
            </n-badge>
          </template>
          缺陷收件箱{{ inbox.count.value > 0 ? `（${inbox.count.value} 条未关闭）` : "" }}
        </n-tooltip>

        <n-tooltip>
          <template #trigger>
            <n-button
              quaternary
              size="small"
              data-testid="theme-toggle"
              aria-label="切换主题"
              @click="cycle"
            >
              <template #icon><KbIcon :name="themeIcon" :size="18" /></template>
              <span v-if="!props.isMobile">{{ themeLabel }}</span>
            </n-button>
          </template>
          当前主题：{{ themeLabel }}（点击切换）
        </n-tooltip>
      </n-flex>
    </n-flex>
  </n-layout-header>
</template>
