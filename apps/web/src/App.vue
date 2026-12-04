<template>
  <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme="isDark ? darkTheme : null" :theme-overrides="themeOverrides">
    <n-global-style />
    <n-loading-bar-provider>
      <RouterLoadingBar />
      <n-message-provider>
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
            <RouterView :key="String(route.params.pid ?? route.path)" />
          </n-layout>
        </n-layout>
      </n-dialog-provider>
      </n-message-provider>
    </n-loading-bar-provider>
  </n-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import { darkTheme, dateZhCN, zhCN } from "naive-ui";
import { useTheme } from "./composables/useTheme";
import { useShortcuts } from "./composables/useShortcuts";
import AppSidebar from "./components/AppSidebar.vue";
import RouterLoadingBar from "./components/RouterLoadingBar.vue";

const route = useRoute();
const { isDark } = useTheme();
const sidebarCollapsed = ref(false);
function syncSidebarToViewport(): void {
  sidebarCollapsed.value = window.innerWidth <= 1080;
}
onMounted(() => {
  syncSidebarToViewport();
  window.addEventListener("resize", syncSidebarToViewport);
});
onUnmounted(() => window.removeEventListener("resize", syncSidebarToViewport));
const themeOverrides = computed(() => ({
  common: {
    primaryColor: "#39C5BB",
    primaryColorHover: "#4FD4CA",
    primaryColorPressed: "#2BA9A0",
    primaryColorSuppl: "#39C5BB",
  },
}));
useShortcuts({
  onCreate: () => window.dispatchEvent(new CustomEvent("kb:shortcut:create")),
  onCommand: () => window.dispatchEvent(new CustomEvent("kb:shortcut:command")),
  onSearch: () => window.dispatchEvent(new CustomEvent("kb:shortcut:search")),
  onEscape: () => window.dispatchEvent(new CustomEvent("kb:shortcut:escape")),
  canCreate: computed(() => route.name === "board" || route.name === "list"),
  canSearch: computed(() => route.name === "list"),
});
</script>
