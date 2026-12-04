<script setup lang="ts">
import { onUnmounted } from "vue";
import { useLoadingBar } from "naive-ui";
import { useRouter } from "vue-router";

const loadingBar = useLoadingBar();
const router = useRouter();
const removeBeforeEach = router.beforeEach(() => loadingBar.start());
const removeAfterEach = router.afterEach(() => loadingBar.finish());

onUnmounted(() => {
  removeBeforeEach();
  removeAfterEach();
});
</script>

<template><span hidden /></template>
