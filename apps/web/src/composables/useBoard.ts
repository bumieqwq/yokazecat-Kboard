import { computed, ref, toRaw } from "vue";
import { kbApi } from "../api";
import type { BoardColumn, Item, ItemKind, Priority } from "../api/types";
import type { KboardError } from "../api/client";

export function useBoard(projectId: string) {
  const columns = ref<BoardColumn[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const itemCount = computed(() => columns.value.reduce((sum, column) => sum + column.count, 0));
  async function load(): Promise<void> {
    loading.value = true; error.value = null;
    try { columns.value = (await kbApi.board.get(projectId)).columns; }
    catch (cause: unknown) { error.value = cause instanceof Error ? cause.message : "读取看板失败"; }
    finally { loading.value = false; }
  }
  async function move(item: Item, targetId: string, beforeKey?: string, afterKey?: string): Promise<void> {
    const snapshot = structuredClone(toRaw(columns.value));
    const source = columns.value.find((column) => column.items.some((entry) => entry.key === item.key));
    const target = columns.value.find((column) => column.id === targetId);
    if (!source || !target) return;
    source.items = source.items.filter((entry) => entry.key !== item.key); source.count = Math.max(0, source.count - 1);
    const moved = { ...item, statusId: targetId };
    const anchor = beforeKey ? target.items.findIndex((entry) => entry.key === beforeKey) : -1;
    if (anchor < 0) target.items.push(moved); else target.items.splice(anchor, 0, moved);
    target.count += 1;
    try { await kbApi.items.move(projectId, item.key, { statusId: targetId, beforeKey, afterKey }); }
    catch (cause: unknown) { columns.value = snapshot; throw cause as KboardError; }
  }
  async function createItem(input: { title: string; kind: ItemKind; priority: Priority; statusId: string; body?: string; moduleId?: string | null; fields?: Record<string, unknown> }): Promise<Item> {
    const result = await kbApi.items.create(projectId, {
      title: input.title,
      kind: input.kind,
      priority: input.priority,
      statusId: input.statusId,
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.moduleId !== undefined ? { moduleId: input.moduleId } : {}),
    });
    if (input.fields && Object.keys(input.fields).length) await kbApi.items.patch(projectId, result.item.key, { version: result.item.version, fields: input.fields });
    await load(); return result.item;
  }
  return { columns, loading, error, itemCount, load, move, createItem };
}
