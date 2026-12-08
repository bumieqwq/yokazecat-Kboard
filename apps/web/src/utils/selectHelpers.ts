import { cloneVNode, type VNode, type VNodeChild } from "vue";
import type { SelectGroupOption, SelectOption } from "naive-ui";

/**
 * 为 Naive UI `<n-select>` 选项挂载原生 `title` 提示，
 * 确保即使长名称触达菜单最大宽度上限（440px）时，悬停仍可完整读取全称。
 */
export function renderOptionWithTooltip({
  node,
  option,
}: {
  node: VNode;
  option: SelectOption | SelectGroupOption;
}): VNodeChild {
  const label = typeof option.label === "string" ? option.label : "";
  return label ? cloneVNode(node, { title: label }) : node;
}
