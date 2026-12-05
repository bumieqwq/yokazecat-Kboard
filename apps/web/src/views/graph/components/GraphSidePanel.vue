<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    show: boolean;
    title?: string;
    width?: number;
  }>(),
  {
    title: "",
    width: 340,
  },
);

const emit = defineEmits<{
  (event: "close"): void;
}>();

const panelStyle = computed(() => ({
  width: `min(${props.width}px, 100%)`,
}));
</script>

<template>
  <aside
    :class="['kb-graph-side-panel', { 'kb-graph-side-panel-open': show }]"
    :style="panelStyle"
    :aria-hidden="!show"
    data-testid="graph-side-panel"
    @pointerdown.stop
    @wheel.stop
  >
    <n-card
      v-if="show"
      class="kb-graph-side-card"
      :bordered="false"
      size="small"
      closable
      :title="$slots.header ? undefined : title"
      :content-style="{ flex: '1', minHeight: '0', padding: '0', display: 'flex', flexDirection: 'column' }"
      @close="emit('close')"
    >
      <template v-if="$slots.header" #header>
        <slot name="header" />
      </template>

      <template v-if="$slots['header-extra']" #header-extra>
        <slot name="header-extra" />
      </template>

      <n-scrollbar class="kb-graph-side-scroll">
        <div class="kb-graph-side-body">
          <slot />
        </div>
      </n-scrollbar>

      <template v-if="$slots.footer" #footer>
        <slot name="footer" />
      </template>
    </n-card>
  </aside>
</template>
