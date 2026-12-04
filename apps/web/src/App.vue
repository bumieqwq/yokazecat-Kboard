<template>
  <n-config-provider
    :locale="zhCN"
    :date-locale="dateZhCN"
    :theme="isDark ? darkTheme : null"
    :theme-overrides="themeOverrides"
  >
    <n-global-style />
    <n-loading-bar-provider>
      <RouterLoadingBar />
      <n-message-provider :max="2">
        <n-dialog-provider>
          <n-layout has-sider class="app-layout">
            <n-layout-sider
              data-testid="app-sidebar"
              aria-label="应用侧栏"
              bordered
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
            <n-layout class="app-content">
              <AppTopbar />
              <div class="app-main" :class="{ 'is-board': isBoardRoute }">
                <RouterView :key="String(route.params.pid ?? route.path)" />
              </div>
              <CommandPalette :project-id="effectiveProjectId" :in-project-route="Boolean(routeProjectId)" />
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
import RouterLoadingBar from "./components/RouterLoadingBar.vue";

const route = useRoute();
const { isDark } = useTheme();
const projectsData = useProjects();
const sidebarCollapsed = ref(false);
const routeProjectId = computed(() => (typeof route.params.pid === "string" ? route.params.pid : ""));
const effectiveProjectId = computed(() => {
  if (routeProjectId.value) return routeProjectId.value;
  const saved = projectsData.selectedProjectId.value;
  return saved && projectsData.projects.value.some((project) => project.id === saved && project.state !== "missing")
    ? saved
    : "";
});
const isBoardRoute = computed(() => route.name === "board");

watch(
  routeProjectId,
  (pid) => {
    if (pid) projectsData.setSelectedProjectId(pid);
  },
  { immediate: true },
);

let compactMedia: MediaQueryList | null = null;
function onCompactChange(event: MediaQueryListEvent): void {
  sidebarCollapsed.value = event.matches;
}

onMounted(() => {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    compactMedia = window.matchMedia("(max-width: 1080px)");
    sidebarCollapsed.value = compactMedia.matches;
    compactMedia.addEventListener("change", onCompactChange);
  }
});
onUnmounted(() => {
  compactMedia?.removeEventListener("change", onCompactChange);
});

const themeOverrides = computed<GlobalThemeOverrides>(() => {
  const dark = isDark.value;
  return {
    common: {
      primaryColor: "#39C5BB",
      primaryColorHover: "#4FD4CA",
      primaryColorPressed: "#2BA9A0",
      primaryColorSuppl: "#39C5BB",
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
      textColorDisabledPrimary: dark ? "rgba(255, 255, 255, 0.55)" : "rgba(15, 41, 39, 0.55)",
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
          itemHeight: "36px",
          itemColorActive: "rgba(57, 197, 187, 0.16)",
          itemColorActiveHover: "rgba(57, 197, 187, 0.22)",
          itemTextColorActive: "#39C5BB",
          itemTextColorActiveHover: "#4FD4CA",
          itemIconColorActive: "#39C5BB",
          itemIconColorActiveHover: "#4FD4CA",
          dividerColor: "rgba(255, 255, 255, 0.12)",
        }
      : {
          itemHeight: "36px",
          itemColorActive: "rgba(57, 197, 187, 0.14)",
          itemColorActiveHover: "rgba(57, 197, 187, 0.2)",
          itemTextColorActive: "#115E59",
          itemTextColorActiveHover: "#115E59",
          itemIconColorActive: "#39C5BB",
          itemIconColorActiveHover: "#2BA9A0",
          dividerColor: "#D8DEE9",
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
  onCommand: () => window.dispatchEvent(new CustomEvent("kb:shortcut:command")),
  onSearch: () => window.dispatchEvent(new CustomEvent("kb:shortcut:search")),
  onEscape: () => window.dispatchEvent(new CustomEvent("kb:shortcut:escape")),
  canCreate: computed(() => route.name === "board" || route.name === "list"),
  canSearch: computed(() => route.name === "list"),
});
</script>
