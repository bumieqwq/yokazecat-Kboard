import type { TreeSelectOption } from "naive-ui";
import type { ProjectModule } from "../api/types";

export interface ModuleTreeNode extends TreeSelectOption {
  key: string;
  label: string;
  module: ProjectModule;
  children?: ModuleTreeNode[];
}

/** 将扁平模块列表构建为多级树形选项（供 `<n-tree>` 与 `<n-tree-select>` 复用）。 */
export function buildModuleTreeOptions(
  modules: readonly ProjectModule[],
  excludeSubtreeOfId?: string | null,
): ModuleTreeNode[] {
  const excluded = excludeSubtreeOfId ? collectSubtreeIds(modules, excludeSubtreeOfId) : new Set<string>();
  const byParent = new Map<string | null, ProjectModule[]>();

  for (const mod of modules) {
    if (excluded.has(mod.id)) continue;
    const parentKey = mod.parentId && !excluded.has(mod.parentId) ? mod.parentId : null;
    const bucket = byParent.get(parentKey);
    if (bucket) bucket.push(mod);
    else byParent.set(parentKey, [mod]);
  }

  const build = (parentId: string | null, visited = new Set<string>()): ModuleTreeNode[] => {
    const list = byParent.get(parentId) ?? [];
    const nodes: ModuleTreeNode[] = [];
    for (const mod of list) {
      if (visited.has(mod.id)) continue;
      visited.add(mod.id);
      const children = build(mod.id, visited);
      visited.delete(mod.id);
      nodes.push({
        key: mod.id,
        label: mod.name,
        module: mod,
        ...(children.length > 0 ? { children } : {}),
      });
    }
    return nodes;
  };

  return build(null);
}

/** 收集指定模块及其全部子孙模块 ID（用于筛选与防环排除）。 */
export function collectSubtreeIds(
  modules: readonly ProjectModule[],
  rootId: string,
): Set<string> {
  const result = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const mod of modules) {
      if (mod.parentId && result.has(mod.parentId) && !result.has(mod.id)) {
        result.add(mod.id);
        grew = true;
      }
    }
  }
  return result;
}

/** 将模块列表展平为带层级缩进前缀的 `<n-select>` 选项（供行内编辑单元格使用）。 */
export function flattenModuleSelectOptions(
  modules: readonly ProjectModule[],
): Array<{ label: string; value: string }> {
  const tree = buildModuleTreeOptions(modules);
  const out: Array<{ label: string; value: string }> = [];
  const walk = (nodes: readonly ModuleTreeNode[], depth: number): void => {
    for (const node of nodes) {
      const prefix = depth > 0 ? `${"— ".repeat(depth)}` : "";
      out.push({ label: `${prefix}${node.label}`, value: node.key });
      if (node.children?.length) walk(node.children, depth + 1);
    }
  };
  walk(tree, 0);
  return out;
}
