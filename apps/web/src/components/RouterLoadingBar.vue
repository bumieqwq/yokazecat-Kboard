<script setup lang="ts">
import { onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useLoadingBar } from "naive-ui";

const router = useRouter();
const loadingBar = useLoadingBar();
const removeBefore = router.beforeEach(() => {
  loadingBar.start();
});
const removeAfter = router.afterEach(() => {
  loadingBar.finish();
});
const removeError = router.onError(() => {
  loadingBar.error();
});
onUnmounted(() => {
  removeBefore();
  removeAfter();
  removeError();
});
</script>

<template><span style="display: none" /></template>
