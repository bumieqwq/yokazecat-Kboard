<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { GraphEdge, GraphNode, ItemKind } from "../../../api/types";
import { resolveNodeColor, type GraphColorBy } from "../graphEngine";
import KbIcon from "../../../components/KbIcon.vue";

export interface GraphHoverState {
  kind: "node" | "edge";
  x: number;
  y: number;
  node?: GraphNode;
  edge?: GraphEdge;
  pinned?: boolean;
}

const props = defineProps<{
  hover: GraphHoverState | null;
  suppressed: boolean;
  stageWidth: number;
  stageHeight: number;
  rightInset: number;
  isDark: boolean;
  colorBy: GraphColorBy;
  blockedNodeIds: ReadonlySet<string>;
  nodeById: ReadonlyMap<string, GraphNode>;
}>();

const KIND_LABELS: Readonly<Record<ItemKind, string>> = {
  feature: "功能",
  bug: "缺陷",
  story: "故事",
  task: "任务",
  spike: "调研",
  doc: "文档",
  chore: "杂项",
};

const PRIORITY_LABELS: Readonly<Record<number, string>> = {
  0: "无优先级",
  1: "P1 紧急",
  2: "P2 高",
  3: "P3 中",
  4: "P4 低",
};

const visible = computed(() => Boolean(props.hover && !props.suppressed));
const cardRef = ref<HTMLDivElement | null>(null);
const measuredW = ref(320);
const measuredH = ref(148);

function syncMeasuredSize(): void {
  const el = cardRef.value;
  if (!el) return;
  if (el.offsetWidth > 0) measuredW.value = el.offsetWidth;
  if (el.offsetHeight > 0) measuredH.value = el.offsetHeight;
}

watch(
  [visible, () => props.hover?.kind, () => props.hover?.node?.id, () => props.hover?.edge?.id],
  () => {
    if (!visible.value) return;
    void nextTick(syncMeasuredSize);
  },
  { flush: "post" },
);

const accentColor = computed(() => {
  const h = props.hover;
  if (!h) return "#39c5bb";
  if (h.kind === "node" && h.node) {
    if (h.node.nodeType === "item" && props.blockedNodeIds.has(h.node.id) && !h.node.archived) {
      return props.isDark ? "#fb7185" : "#e11d48";
    }
    return resolveNodeColor(h.node, props.colorBy, props.isDark);
  }
  if (h.kind === "edge" && h.edge) {
    switch (h.edge.kind) {
      case "blocks":
        return props.isDark ? "#fb7185" : "#e11d48";
      case "relates_to":
        return props.isDark ? "#38bdf8" : "#0284c7";
      case "duplicates":
        return props.isDark ? "#f472b6" : "#db2777";
      case "project_depends":
      case "project_related":
        return props.isDark ? "#c084fc" : "#7c3aed";
      case "reference":
        return props.isDark ? "#f5b841" : "#d97706";
      case "doc_link":
        return props.isDark ? "#c084fc" : "#9333ea";
      case "parent_child":
      default:
        return props.isDark ? "#39c5bb" : "#0d9488";
    }
  }
  return "#39c5bb";
});

const isBlockedItem = computed(() => {
  const node = props.hover?.node;
  return Boolean(node && node.nodeType === "item" && props.blockedNodeIds.has(node.id) && !node.archived);
});

const projectProgressPct = computed(() => {
  const node = props.hover?.node;
  if (!node || node.nodeType !== "project" || node.itemCount <= 0) return 0;
  return Math.min(100, Math.round((node.completedCount / node.itemCount) * 100));
});

const edgeEndpoints = computed(() => {
  const edge = props.hover?.edge;
  if (!edge) return null;
  const src = props.nodeById.get(edge.source);
  const tgt = props.nodeById.get(edge.target);
  const format = (n: GraphNode | undefined, fallback: string) => {
    if (!n) return fallback;
    if (n.nodeType === "project") return `${n.name} (${n.keyPrefix})`;
    if (n.nodeType === "doc") return `[文档] ${n.title}`;
    return `${n.key} ${n.title}`;
  };
  return {
    source: format(src, edge.source),
    target: format(tgt, edge.target),
  };
});

const cardStyle = computed(() => {
  const h = props.hover;
  if (!h) return {};
  const estW = Math.min(measuredW.value, Math.max(240, props.stageWidth - 24));
  const estH = Math.min(measuredH.value, Math.max(120, props.stageHeight - 24));
  const maxRight = Math.max(estW + 24, props.stageWidth - Math.max(0, props.rightInset) - 12);
  const maxBottom = Math.max(estH + 24, props.stageHeight - 12);

  let left = h.x + 16;
  if (left + estW > maxRight) {
    left = h.x - estW - 16;
  }
  left = Math.max(12, Math.min(maxRight - estW, left));

  let top = h.y + 18;
  if (top + estH > maxBottom) {
    top = h.y - estH - 14;
  }
  top = Math.max(12, Math.min(maxBottom - estH, top));

  return {
    transform: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`,
    "--kb-holo-accent": accentColor.value,
  };
});
</script>

<template>
  <div
    v-if="visible && hover"
    ref="cardRef"
    :class="['kb-holo-tooltip', isDark ? 'kb-holo-tooltip-dark' : 'kb-holo-tooltip-light']"
    :style="cardStyle"
    role="tooltip"
    data-testid="graph-holo-tooltip"
  >
    <span class="kb-holo-tooltip-bar" />

    <template v-if="hover.kind === 'node' && hover.node?.nodeType === 'project'">
      <div class="kb-holo-tooltip-head">
        <span class="kb-holo-tooltip-dot" />
        <span class="kb-holo-tooltip-key">{{ hover.node.keyPrefix }}</span>
        <span class="kb-holo-tooltip-status">
          {{ hover.node.archived ? "已归档" : "活跃项目" }}
        </span>
      </div>
      <div class="kb-holo-tooltip-title">{{ hover.node.name }}</div>
      <div class="kb-holo-tooltip-progress">
        <n-progress
          type="line"
          :percentage="projectProgressPct"
          :height="4"
          :color="accentColor"
          :show-indicator="false"
          style="flex: 1"
        />
        <span class="kb-holo-tooltip-progress-pct">{{ projectProgressPct }}%</span>
      </div>
      <div class="kb-holo-tooltip-meta">
        <span>共 {{ hover.node.itemCount }} 条</span>
        <span>进行/待办 {{ hover.node.openCount }}</span>
        <span>已完成 {{ hover.node.completedCount }}</span>
        <span v-if="hover.pinned" class="kb-holo-tooltip-pinned">坐标已固定</span>
      </div>
    </template>

    <template v-else-if="hover.kind === 'node' && hover.node?.nodeType === 'item'">
      <div class="kb-holo-tooltip-head">
        <span class="kb-holo-tooltip-dot" />
        <span class="kb-holo-tooltip-key">{{ hover.node.key }}</span>
        <span class="kb-holo-tooltip-status">
          {{ hover.node.statusName }}{{ hover.node.archived ? " · 已归档" : "" }}
        </span>
      </div>
      <div class="kb-holo-tooltip-title">{{ hover.node.title }}</div>
      <div class="kb-holo-tooltip-meta">
        <span>{{ hover.node.projectName }}</span>
        <span v-if="hover.node.moduleName">模块：{{ hover.node.moduleName }}</span>
        <span>{{ KIND_LABELS[hover.node.kind] }}</span>
        <span>{{ PRIORITY_LABELS[hover.node.priority] ?? "常规" }}</span>
        <span v-if="hover.node.startDate || hover.node.dueDate">
          排期：{{ hover.node.startDate ?? "—" }} 至 {{ hover.node.dueDate ?? "—" }}
        </span>
        <span v-if="hover.node.linkedDocCount">文档 {{ hover.node.linkedDocCount }}</span>
        <span v-if="hover.pinned" class="kb-holo-tooltip-pinned">坐标已固定</span>
      </div>
      <n-tag v-if="isBlockedItem" type="error" size="small" :bordered="false" class="kb-holo-tooltip-alert">
        当前存在未完成的前置阻塞
      </n-tag>
    </template>

    <template v-else-if="hover.kind === 'node' && hover.node?.nodeType === 'doc'">
      <div class="kb-holo-tooltip-head">
        <span class="kb-holo-tooltip-dot" />
        <span class="kb-holo-tooltip-key">{{ hover.node.category.toUpperCase() }}</span>
        <span class="kb-holo-tooltip-status">
          项目文档{{ hover.node.pinned ? " · 置顶" : "" }}{{ hover.node.archived ? " · 已归档" : "" }}
        </span>
      </div>
      <div class="kb-holo-tooltip-title">{{ hover.node.title }}</div>
      <div class="kb-holo-tooltip-meta">
        <span>{{ hover.node.projectName }}</span>
        <span v-if="hover.node.moduleName">模块：{{ hover.node.moduleName }}</span>
        <span>关联条目 {{ hover.node.linkedItemCount }}</span>
        <span v-if="hover.pinned" class="kb-holo-tooltip-pinned">坐标已固定</span>
      </div>
    </template>

    <template v-else-if="hover.kind === 'edge' && hover.edge">
      <div class="kb-holo-tooltip-head">
        <span class="kb-holo-tooltip-dot" />
        <span class="kb-holo-tooltip-key">{{ hover.edge.label }}</span>
        <span class="kb-holo-tooltip-status">
          {{ hover.edge.explicit ? "手动连线" : "自动推导" }}{{ hover.edge.archived ? " · 含归档" : "" }}
        </span>
      </div>
      <div v-if="edgeEndpoints" class="kb-holo-tooltip-edge-flow">
        <span class="kb-holo-tooltip-edge-node">{{ edgeEndpoints.source }}</span>
        <KbIcon name="iconoven:chevron-down" :size="16" class="kb-holo-tooltip-edge-arrow" aria-hidden="true" />
        <span class="kb-holo-tooltip-edge-node">{{ edgeEndpoints.target }}</span>
      </div>
      <div v-if="hover.edge.note" class="kb-holo-tooltip-note">
        备注：{{ hover.edge.note }}
      </div>
    </template>
  </div>
</template>
