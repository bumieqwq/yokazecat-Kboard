<script setup lang="ts">
import { useRouter } from "vue-router";

const router = useRouter();
</script>

<template>
  <div class="kb-page-fluid is-fill" style="align-items: center; justify-content: center;">
    <n-result status="404" title="页面不存在" description="检查地址，或回到主页">
      <template #icon>
        <n-icon :size="48"><KbIcon name="iconoven:warning-triangle" /></n-icon>
      </template>
      <template #footer>
        <n-flex justify="center" :size="10">
          <n-button secondary @click="router.back()">返回上一页</n-button>
          <n-button type="primary" @click="router.push('/')">返回主页</n-button>
        </n-flex>
      </template>
    </n-result>
  </div>
</template>
