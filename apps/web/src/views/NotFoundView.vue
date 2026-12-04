<script setup lang="ts">
import { useRouter } from "vue-router";

const router = useRouter();
</script>

<template>
  <n-flex align="center" justify="center" style="min-height: 70vh; padding: 24px">
    <n-result status="404" title="页面不存在" description="检查地址，或回到主页">
      <template #icon>
        <n-icon size="48"><KbIcon name="iconoven:warning-triangle" size="24" /></n-icon>
      </template>
      <template #footer>
        <n-button type="primary" @click="router.push('/')">返回主页</n-button>
      </template>
    </n-result>
  </n-flex>
</template>
