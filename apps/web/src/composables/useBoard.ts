import { computed, ref, toRaw } from "vue";
import { api } from "../api";
import type { BoardColumn, Item, ItemKind, Priority } from "../api/types";
import type { KboardError } from "../api/client";

export function useBoard(projectId: string) {
  const columns = ref<BoardColumn[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const itemCount = computed(() => columns.value.reduce((sum, column) => sum + column.count, 0));
  async function load(): Promise<void> {
    loading.value = true; error.value = null;
    try { columns.value = (await api.get<{ columns: BoardColumn[] }>(`/api/v1/projects/${projectId}/board`)).columns; }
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
    try { await api.post(`/api/v1/projects/${projectId}/items/${item.key}/move`, { statusId: targetId, beforeKey, afterKey }); }
    catch (cause: unknown) { columns.value = snapshot; throw cause as KboardError; }
  }
  async function createItem(input: { title: string; kind: ItemKind; priority: Priority; statusId: string; body?: string; fields?: Record<string, unknown> }): Promise<Item> {
    const result = await api.post<{ item: Item }>(`/api/v1/projects/${projectId}/items`, { title: input.title, kind: input.kind, priority: input.priority, statusId: input.statusId, body: input.body });
    if (input.fields && Object.keys(input.fields).length) await api.patch(`/api/v1/projects/${projectId}/items/${result.item.key}`, { version: result.item.version, fields: input.fields });
    await load(); return result.item;
  }
  return { columns, loading, error, itemCount, load, move, createItem };
}
