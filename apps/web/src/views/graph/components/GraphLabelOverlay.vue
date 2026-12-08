<script setup lang="ts">
import type { PlacedLabel } from "../labelLayout";

defineProps<{
  labels: readonly PlacedLabel[];
  width: number;
  height: number;
  isDark: boolean;
}>();

function polylinePoints(item: PlacedLabel): string {
  return `${item.startX.toFixed(1)},${item.startY.toFixed(1)} ${item.elbowX.toFixed(1)},${item.elbowY.toFixed(1)} ${item.endX.toFixed(1)},${item.endY.toFixed(1)}`;
}

function cardTransform(item: PlacedLabel): string {
  if (item.attachSide === "right") {
    return `translate3d(${Math.round(item.endX)}px, ${item.y}px, 0) translateX(-100%)`;
  }
  if (item.attachSide === "top" || item.attachSide === "bottom") {
    return `translate3d(${Math.round(item.x + item.width / 2)}px, ${item.y}px, 0) translateX(-50%)`;
  }
  return `translate3d(${item.x}px, ${item.y}px, 0)`;
}
</script>

<template>
  <div
    :class="['kb-graph-label-overlay', isDark ? 'kb-graph-label-overlay-dark' : 'kb-graph-label-overlay-light']"
    aria-hidden="true"
    data-testid="graph-label-overlay"
  >
    <svg
      v-if="width > 0 && height > 0 && labels.length > 0"
      class="kb-graph-leader-svg"
      :width="width"
      :height="height"
      :viewBox="`0 0 ${width} ${height}`"
    >
      <g
        v-for="item in labels"
        :key="`line-${item.id}`"
        :opacity="Math.min(0.95, item.opacity * (item.isHighlighted || item.isHovered || item.isFocused ? 0.92 : 0.62))"
      >
        <polyline
          :points="polylinePoints(item)"
          fill="none"
          :stroke="item.accentColor"
          :stroke-width="item.isHovered || item.isFocused ? 1.25 : 1"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle
          :cx="item.startX"
          :cy="item.startY"
          :r="item.isHovered || item.isFocused ? 2.6 : 2.0"
          :fill="item.accentColor"
        />
      </g>
    </svg>

    <div
      v-for="item in labels"
      :key="item.id"
      :class="[
        'kb-holo-label',
        item.variant === 'compact' ? 'kb-holo-label-compact' : 'kb-holo-label-full',
        {
          'kb-holo-label-active': item.isHighlighted || item.isFocused || item.isHovered,
          'kb-holo-label-blocked': item.isBlocked,
          'kb-holo-label-dimmed': item.isDimmed,
        },
      ]"
      :style="{
        transform: cardTransform(item),
        maxWidth: `${item.width}px`,
        height: `${item.height}px`,
        opacity: item.opacity,
        '--kb-holo-accent': item.accentColor,
      }"
      data-testid="graph-holo-label"
      :data-node-id="item.nodeId"
    >
      <span class="kb-holo-label-bar" />
      <span class="kb-holo-label-badge">{{ item.badgeText }}</span>
      <span v-if="item.titleText" class="kb-holo-label-title">{{ item.titleText }}</span>
      <span v-if="item.suffixText" class="kb-holo-label-suffix">{{ item.suffixText }}</span>
      <span v-if="item.isPinned" class="kb-holo-label-pin" title="坐标已固定" />
    </div>
  </div>
</template>
