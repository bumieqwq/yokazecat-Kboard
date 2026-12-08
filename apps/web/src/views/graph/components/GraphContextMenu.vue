<script setup lang="ts">
import { computed, h } from "vue";
import { NIcon, type DropdownOption } from "naive-ui";
import type { GraphNode } from "../../../api/types";
import KbIcon from "../../../components/KbIcon.vue";

export type GraphContextAction =
  | "focus"
  | "detail"
  | "manage-relations"
  | "highlight"
  | "toggle-isolate"
  | "toggle-expand"
  | "enter-project"
  | "toggle-pin"
  | "copy-key"
  | "open-board";

const props = defineProps<{
  show: boolean;
  x: number;
  y: number;
  node: GraphNode | null;
  scopeMode: "workspace" | "project";
  expanded: boolean;
  pinned: boolean;
  isolated: boolean;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "action", action: GraphContextAction, node: GraphNode): void;
}>();

function renderIcon(name: `${string}:${string}`) {
  return () => h(NIcon, null, { default: () => h(KbIcon, { name }) });
}

const options = computed<DropdownOption[]>(() => {
  const target = props.node;
  if (!target) return [];

  if (target.nodeType === "project") {
    const items: DropdownOption[] = [
      { label: "聚焦镜头", key: "focus", icon: renderIcon("iconoven:focus") },
      {
        label: "管理项目依赖 / 关联",
        key: "manage-relations",
        icon: renderIcon("iconoven:link"),
      },
      {
        label: props.isolated ? "退出子图隔离" : "仅看上下游子图",
        key: "toggle-isolate",
        icon: renderIcon("iconoven:constellation"),
      },
    ];
    if (props.scopeMode === "workspace") {
      items.push(
        {
          label: props.expanded ? "收起项目分支" : "展开全部分支",
          key: "toggle-expand",
          icon: renderIcon("iconoven:subtask"),
        },
        {
          label: "切入单项目星图",
          key: "enter-project",
          icon: renderIcon("iconoven:constellation"),
        },
      );
    }
    items.push(
      { type: "divider", key: "div-1" },
      {
        label: props.pinned ? "解除坐标固定" : "固定节点坐标",
        key: "toggle-pin",
        icon: renderIcon("iconoven:sliders"),
      },
      {
        label: `复制前缀 (${target.keyPrefix})`,
        key: "copy-key",
        icon: renderIcon("iconoven:copy"),
      },
      { label: "前往项目路线图", key: "open-board", icon: renderIcon("iconoven:roadmap") },
    );
    return items;
  }

  if (target.nodeType === "doc") {
    return [
      { label: "打开项目文档", key: "open-board", icon: renderIcon("iconoven:file") },
      { label: "高亮关联工作项", key: "highlight", icon: renderIcon("iconoven:link") },
      {
        label: props.isolated ? "退出子图隔离" : "仅看上下游子图",
        key: "toggle-isolate",
        icon: renderIcon("iconoven:constellation"),
      },
      { label: "聚焦镜头", key: "focus", icon: renderIcon("iconoven:focus") },
      { type: "divider", key: "div-doc" },
      {
        label: props.pinned ? "解除坐标固定" : "固定节点坐标",
        key: "toggle-pin",
        icon: renderIcon("iconoven:sliders"),
      },
    ];
  }

  return [
    { label: "查看 / 编辑详情", key: "detail", icon: renderIcon("iconoven:eye") },
    { label: "管理阻塞 / 关联连线", key: "manage-relations", icon: renderIcon("iconoven:link") },
    { label: "高亮上下游链路", key: "highlight", icon: renderIcon("iconoven:link") },
    {
      label: props.isolated ? "退出子图隔离" : "仅看上下游子图",
      key: "toggle-isolate",
      icon: renderIcon("iconoven:constellation"),
    },
    { label: "聚焦镜头", key: "focus", icon: renderIcon("iconoven:focus") },
    { type: "divider", key: "div-2" },
    {
      label: props.pinned ? "解除坐标固定" : "固定节点坐标",
      key: "toggle-pin",
      icon: renderIcon("iconoven:sliders"),
    },
    {
      label: `复制 Key (${target.key})`,
      key: "copy-key",
      icon: renderIcon("iconoven:copy"),
    },
    { label: "在列表中定位打开", key: "open-board", icon: renderIcon("iconoven:list") },
  ];
});

function handleSelect(key: string): void {
  emit("update:show", false);
  if (!props.node) return;
  emit("action", key as GraphContextAction, props.node);
}
</script>

<template>
  <n-dropdown
    placement="bottom-start"
    trigger="manual"
    :x="x"
    :y="y"
    :options="options"
    :show="show"
    @clickoutside="emit('update:show', false)"
    @select="handleSelect"
  />
</template>
