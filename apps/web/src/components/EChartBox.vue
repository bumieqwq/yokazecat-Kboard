<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as echarts from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";

echarts.use([
  LineChart,
  BarChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

export interface ChartThemePalette {
  dark: boolean;
  text: string;
  muted: string;
  grid: string;
  tooltipBg: string;
  tooltipBorder: string;
  primary: string;
  ideal: string;
}

const props = defineProps<{
  buildOption: (palette: ChartThemePalette) => EChartsCoreOption;
  height?: number | undefined;
  ariaLabel?: string | undefined;
  testId?: string | undefined;
}>();

const container = ref<HTMLElement | null>(null);
let instance: echarts.ECharts | null = null;
let resizeObserver: ResizeObserver | null = null;
let themeObserver: MutationObserver | null = null;

function readPalette(): ChartThemePalette {
  const dark = document.documentElement.dataset.theme === "dark";
  return dark
    ? {
        dark: true,
        text: "#E6EAF0",
        muted: "#9AA4B2",
        grid: "rgba(255, 255, 255, 0.1)",
        tooltipBg: "#1F242D",
        tooltipBorder: "rgba(255, 255, 255, 0.14)",
        primary: "#39C5BB",
        ideal: "#64748B",
      }
    : {
        dark: false,
        text: "#1F2937",
        muted: "#5C667A",
        grid: "rgba(15, 23, 42, 0.08)",
        tooltipBg: "#FFFFFF",
        tooltipBorder: "#E5E9F0",
        primary: "#39C5BB",
        ideal: "#94A3B8",
      };
}

function renderChart(): void {
  if (!container.value) return;
  if (!instance) {
    instance = echarts.init(container.value, undefined, { renderer: "canvas" });
  }
  instance.setOption(props.buildOption(readPalette()), true);
}

onMounted(() => {
  renderChart();
  if (container.value && typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      instance?.resize();
    });
    resizeObserver.observe(container.value);
  }
  themeObserver = new MutationObserver(() => {
    renderChart();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
});

watch(
  () => props.buildOption,
  () => {
    renderChart();
  },
);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  themeObserver?.disconnect();
  instance?.dispose();
  instance = null;
});
</script>

<template>
  <div
    ref="container"
    class="echart-box"
    :style="{ height: `${height ?? 260}px` }"
    :data-testid="testId"
    role="img"
    :aria-label="ariaLabel ?? '统计图表'"
  />
</template>
