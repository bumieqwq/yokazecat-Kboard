<script setup lang="ts">
defineProps<{ kind: string; state: string | null }>();
const labels: Record<string, string> = { breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" };
</script>

<template>
  <n-tag
    v-if="kind === 'bug' && (state === 'breached' || state === 'at_risk')"
    size="small"
    round
    :bordered="false"
    :type="state === 'breached' ? 'error' : 'warning'"
  >
    <template #icon>
      <KbIcon :name="state === 'breached' ? 'iconoven:warning-triangle' : 'iconoven:clock'" :size="14" />
    </template>
    {{ labels[state] }}
  </n-tag>
</template>
