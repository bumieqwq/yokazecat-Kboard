<template>
  <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme="isDark ? darkTheme : null" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-dialog-provider><RouterView /></n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { darkTheme, dateZhCN, zhCN } from "naive-ui";
import { useTheme } from "./composables/useTheme";
import { useShortcuts } from "./composables/useShortcuts";

const route = useRoute();
const { isDark } = useTheme();
const themeOverrides = computed(() => isDark.value ? {
  common: {
    placeholderColor: "#a0a7b8",
    textColor3: "#a0a7b8",
    textColor2: "#c9ceda",
    borderColor: "#4a5060",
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
