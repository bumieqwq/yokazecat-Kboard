<script setup lang="ts">
defineProps<{
  wide?: boolean;
}>();
</script>

<template>
  <div class="kb-page-shell" :class="{ 'is-wide': wide }">
    <div v-if="$slots.header" class="kb-page-shell-header">
      <div class="kb-page-shell-inner">
        <slot name="header" />
      </div>
    </div>
    <n-scrollbar class="kb-page-shell-scroll" content-class="kb-page-shell-scroll-content">
      <div class="kb-page-shell-body">
        <slot />
      </div>
    </n-scrollbar>
  </div>
</template>
