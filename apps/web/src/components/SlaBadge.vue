<script setup lang="ts">
defineProps<{ kind: string; state: string | null }>();
const labels: Record<string, string> = { breached: "已超期", at_risk: "即将超期", on_track: "正常", met: "已达成" };
</script>

<template>
  <span v-if="kind === 'bug' && (state === 'breached' || state === 'at_risk')" class="sla-badge" :class="state">
    <KbIcon :name="state === 'breached' ? 'ic:round-warning' : 'ic:round-schedule'" size="16" /> {{ labels[state] }}
  </span>
</template>
