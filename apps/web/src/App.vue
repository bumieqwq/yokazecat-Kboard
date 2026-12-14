<template>
  <n-config-provider
    :locale="zhCN"
    :date-locale="dateZhCN"
    :hljs="plainHljs"
    :theme="isDark ? darkTheme : null"
    :theme-overrides="themeOverrides"
  >
    <n-global-style />
    <n-loading-bar-provider>
      <RouterLoadingBar />
      <n-message-provider :max="2">
        <n-dialog-provider>
          <n-layout :has-sider="!isMobile" class="app-layout">
            <n-layout-sider
              v-if="!isMobile"
              data-testid="app-sidebar"
              aria-label="应用侧栏"
              bordered
              :native-scrollbar="false"
              content-style="height: 100%"
              :width="240"
              :collapsed-width="64"
              show-trigger
              collapse-mode="width"
              :collapsed="sidebarCollapsed"
              @collapse="sidebarCollapsed = true"
              @expand="sidebarCollapsed = false"
            >
              <AppSidebar :collapsed="sidebarCollapsed" />
            </n-layout-sider>
            <n-drawer
              v-if="isMobile"
              v-model:show="mobileNavOpen"
              placement="left"
              width="min(264px, 84vw)"
              data-testid="mobile-nav-drawer"
            >
              <n-drawer-content :native-scrollbar="false" body-content-style="padding: 0; height: 100%">
                <AppSidebar :collapsed="false" />
              </n-drawer-content>
            </n-drawer>
            <n-layout class="app-content">
              <AppTopbar :is-mobile="isMobile" @open-mobile-nav="mobileNavOpen = true" />
              <div class="app-main" :class="{ 'is-graph': isGraphRoute }">
                <RouterView :key="String(route.params.pid ?? route.path)" />
              </div>
              <CommandPalette :project-id="effectiveProjectId" :in-project-route="Boolean(routeProjectId)" />
              <QuickCaptureModal :default-project-id="effectiveProjectId" />
              <NotificationCenterDrawer />
            </n-layout>
          </n-layout>
        </n-dialog-provider>
      </n-message-provider>
    </n-loading-bar-provider>
  </n-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { darkTheme, dateZhCN, zhCN, type GlobalThemeOverrides } from "naive-ui";
import { useTheme } from "./composables/useTheme";
import { useShortcuts } from "./composables/useShortcuts";
import { useProjects } from "./composables/useProjects";
import AppSidebar from "./components/AppSidebar.vue";
import AppTopbar from "./components/AppTopbar.vue";
import CommandPalette from "./components/CommandPalette.vue";
import QuickCaptureModal from "./components/QuickCaptureModal.vue";
import NotificationCenterDrawer from "./components/NotificationCenterDrawer.vue";
import RouterLoadingBar from "./components/RouterLoadingBar.vue";

const route = useRoute();
const { isDark } = useTheme();
const projectsData = useProjects();
const sidebarCollapsed = ref(false);
const isMobile = ref(false);
const mobileNavOpen = ref(false);
const routeProjectId = computed(() => (typeof route.params.pid === "string" ? route.params.pid : ""));
const effectiveProjectId = computed(() => {
  if (routeProjectId.value) return routeProjectId.value;
  const saved = projectsData.selectedProjectId.value;
  return saved && projectsData.projects.value.some((project) => project.id === saved && project.state !== "missing")
    ? saved
    : "";
});
const isGraphRoute = computed(() => route.name === "workspace-graph");

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const plainHljs = {
  highlight(code: string): { value: string } {
    return { value: escapeHtml(code) };
  },
  getLanguage(): undefined {
    return undefined;
  },
};

watch(
  routeProjectId,
  (pid) => {
    if (pid) projectsData.setSelectedProjectId(pid);
  },
  { immediate: true },
);

watch(
  () => route.fullPath,
  () => {
    mobileNavOpen.value = false;
  },
);

let compactMedia: MediaQueryList | null = null;
let mobileMedia: MediaQueryList | null = null;
function onCompactChange(event: MediaQueryListEvent): void {
  sidebarCollapsed.value = event.matches;
}
function onMobileChange(event: MediaQueryListEvent): void {
  isMobile.value = event.matches;
  if (!event.matches) mobileNavOpen.value = false;
}

onMounted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    compactMedia = window.matchMedia("(max-width: 1080px)");
    sidebarCollapsed.value = compactMedia.matches;
    compactMedia.addEventListener("change", onCompactChange);
    mobileMedia = window.matchMedia("(max-width: 767px)");
    isMobile.value = mobileMedia.matches;
    mobileMedia.addEventListener("change", onMobileChange);
  }
});
onUnmounted(() => {
  compactMedia?.removeEventListener("change", onCompactChange);
  mobileMedia?.removeEventListener("change", onMobileChange);
});

const themeOverrides = computed<GlobalThemeOverrides>(() => {
  const dark = isDark.value;
  return {
    common: {
      primaryColor: "#39C5BB",
      primaryColorHover: "#4FD4CA",
      primaryColorPressed: "#2BA9A0",
      primaryColorSuppl: "#39C5BB",
      scrollbarWidth: "6px",
      scrollbarHeight: "6px",
      scrollbarBorderRadius: "6px",
      scrollbarColor: dark ? "rgba(255, 255, 255, 0.24)" : "rgba(15, 23, 42, 0.22)",
      scrollbarColorHover: dark ? "rgba(255, 255, 255, 0.44)" : "rgba(15, 23, 42, 0.44)",
      ...(dark
        ? {
            bodyColor: "#0F1115",
            cardColor: "#181C23",
            modalColor: "#1B2028",
            popoverColor: "#1E232C",
            tableColor: "#181C23",
            tableHeaderColor: "#1E232C",
            borderColor: "rgba(255, 255, 255, 0.09)",
            dividerColor: "rgba(255, 255, 255, 0.08)",
            placeholderColor: "rgba(255, 255, 255, 0.45)",
            textColorDisabled: "rgba(255, 255, 255, 0.52)",
          }
        : {
            bodyColor: "#F5F7F9",
            cardColor: "#FFFFFF",
            tableColor: "#FFFFFF",
            tableHeaderColor: "#F8FAFC",
            borderColor: "#E5E9F0",
            dividerColor: "#E8ECF2",
          }),
    },
    Layout: dark
      ? {
          color: "#0F1115",
          siderColor: "#15181E",
          headerColor: "#15181E",
          siderBorderColor: "rgba(255, 255, 255, 0.08)",
          headerBorderColor: "rgba(255, 255, 255, 0.08)",
        }
      : {
          color: "#F5F7F9",
          siderColor: "#FFFFFF",
          headerColor: "#FFFFFF",
          siderBorderColor: "#E5E9F0",
          headerBorderColor: "#E5E9F0",
        },
    Button: {
      textColorPrimary: dark ? "#0A1F1E" : "#0F2927",
      textColorHoverPrimary: dark ? "#0A1F1E" : "#0F2927",
      textColorPressedPrimary: dark ? "#0A1F1E" : "#0F2927",
      textColorFocusPrimary: dark ? "#0A1F1E" : "#0F2927",
      textColorDisabledPrimary: dark ? "rgba(255, 255, 255, 0.78)" : "rgba(15, 41, 39, 0.68)",
      colorDisabledPrimary: dark ? "rgba(57, 197, 187, 0.24)" : "rgba(57, 197, 187, 0.35)",
      borderDisabledPrimary: dark ? "1px solid rgba(57, 197, 187, 0.35)" : "1px solid rgba(57, 197, 187, 0.45)",
      ...(dark
        ? {}
        : {
            textColorHover: "#115E59",
            textColorFocus: "#115E59",
            textColorPressed: "#115E59",
          }),
    },
    Empty: dark
      ? {
          textColor: "rgba(255, 255, 255, 0.68)",
          iconColor: "rgba(255, 255, 255, 0.45)",
        }
      : {},
    Menu: dark
      ? {
          itemHeight: "32px",
          itemColorActive: "rgba(57, 197, 187, 0.16)",
          itemColorActiveHover: "rgba(57, 197, 187, 0.22)",
          itemTextColorActive: "#39C5BB",
          itemTextColorActiveHover: "#4FD4CA",
          itemIconColorActive: "#39C5BB",
          itemIconColorActiveHover: "#4FD4CA",
          dividerColor: "rgba(255, 255, 255, 0.12)",
        }
      : {
          itemHeight: "32px",
          itemColorActive: "rgba(57, 197, 187, 0.14)",
          itemColorActiveHover: "rgba(57, 197, 187, 0.2)",
          itemTextColorActive: "#115E59",
          itemTextColorActiveHover: "#115E59",
          itemIconColorActive: "#39C5BB",
          itemIconColorActiveHover: "#2BA9A0",
          dividerColor: "#D8DEE9",
        },
    Scrollbar: dark
      ? {
          width: "6px",
          height: "6px",
          borderRadius: "6px",
          color: "rgba(255, 255, 255, 0.24)",
          colorHover: "rgba(255, 255, 255, 0.44)",
          railColor: "transparent",
          railInsetVerticalRight: "2px 3px 2px auto",
          railInsetHorizontalBottom: "auto 2px 3px 2px",
        }
      : {
          width: "6px",
          height: "6px",
          borderRadius: "6px",
          color: "rgba(15, 23, 42, 0.22)",
          colorHover: "rgba(15, 23, 42, 0.44)",
          railColor: "transparent",
          railInsetVerticalRight: "2px 3px 2px auto",
          railInsetHorizontalBottom: "auto 2px 3px 2px",
        },
    Tabs: dark
      ? {}
      : {
          tabTextColorActiveLine: "#115E59",
          tabTextColorHoverLine: "#115E59",
          barColor: "#39C5BB",
        },
    PageHeader: {
      titleFontSize: "20px",
      titleFontWeight: "600",
    },
  };
});

useShortcuts({
  onCreate: () => window.dispatchEvent(new CustomEvent("kb:shortcut:create")),
  onQuickCapture: () => window.dispatchEvent(new CustomEvent("kb:shortcut:quick-capture")),
  onCommand: () => window.dispatchEvent(new CustomEvent("kb:shortcut:command")),
  onSearch: () => window.dispatchEvent(new CustomEvent("kb:shortcut:search")),
  onEscape: () => window.dispatchEvent(new CustomEvent("kb:shortcut:escape")),
  canCreate: computed(() => route.name === "project-roadmap-detail" || route.name === "list"),
  canSearch: computed(() => route.name === "list"),
});
</script>
