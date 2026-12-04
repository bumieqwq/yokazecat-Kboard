<script setup lang="ts">
defineProps<{ kind: string; state: string | null }>();
const labels: Record<string, string> = { breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" };
</script>

<template>
  <n-tag v-if="kind === 'bug' && (state === 'breached' || state === 'at_risk')" size="small" :type="state === 'breached' ? 'error' : 'warning'">
    {{ labels[state] }}
  </n-tag>
</template>
