<template>
  <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme="isDark ? darkTheme : null" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-dialog-provider>
        <n-layout has-sider class="app-layout">
          <n-layout-sider
            data-testid="app-sidebar"
            aria-label="应用侧栏"
            :width="208"
            :collapsed-width="64"
            show-trigger="bar"
            collapse-mode="width"
            :native-scrollbar="false"
            :collapsed="sidebarCollapsed"
            @update:collapsed="sidebarCollapsed = $event"
          >
            <AppSidebar :collapsed="sidebarCollapsed" />
          </n-layout-sider>
          <n-layout class="app-content">
            <main><RouterView /></main>
          </n-layout>
        </n-layout>
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import { darkTheme, dateZhCN, zhCN } from "naive-ui";
import { useTheme } from "./composables/useTheme";
import { useShortcuts } from "./composables/useShortcuts";
import AppSidebar from "./components/AppSidebar.vue";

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
const themeOverrides = computed(() => isDark.value ? {
  common: {
    placeholderColor: "#a0a7b8",
    textColor3: "#a0a7b8",
    textColor2: "#c9ceda",
    borderColor: "#4a5060",
  },
  Menu: {
    itemTextColor: "#c7cbd6",
    itemTextColorHover: "#eceef5",
    itemTextColorActive: "#70d0ad",
    itemIconColor: "#c7cbd6",
    itemIconColorHover: "#eceef5",
  },
} : undefined);
useShortcuts({
  onCreate: () => window.dispatchEvent(new CustomEvent("kb:shortcut:create")),
  onCommand: () => window.dispatchEvent(new CustomEvent("kb:shortcut:command")),
  onSearch: () => window.dispatchEvent(new CustomEvent("kb:shortcut:search")),
  onEscape: () => window.dispatchEvent(new CustomEvent("kb:shortcut:escape")),
  canCreate: computed(() => route.name === "board" || route.name === "list"),
  canSearch: computed(() => route.name === "list"),
});
</script>
