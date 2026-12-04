import { ref } from "vue";
import { api } from "../api";
import type { Activity, ChecklistEntry, Comment, Commit, ItemDetail, Label } from "../api/types";

export function useItem(projectId: string) {
  const detail = ref<ItemDetail | null>(null);
  const comments = ref<Comment[]>([]); const checklist = ref<ChecklistEntry[]>([]);
  const activities = ref<Activity[]>([]); const labels = ref<Label[]>([]); const commits = ref<Commit[]>([]);
  const loading = ref(false); const error = ref<string | null>(null);
  async function load(key: string): Promise<void> {
    loading.value = true; error.value = null;
    try {
      const base = `/api/v1/projects/${projectId}/items/${key}`;
      const [item, commentRows, checklistRows, activityRows, labelRows, commitRows] = await Promise.all([
        api.get<{ item: ItemDetail }>(base), api.get<{ comments: Comment[] }>(`${base}/comments`),
        api.get<{ checklist: ChecklistEntry[] }>(`${base}/checklist`), api.get<{ activities: Activity[] }>(`${base}/activity?limit=50`),
        api.get<{ labels: Label[] }>(`/api/v1/projects/${projectId}/labels`), api.get<{ commits: Commit[] }>(`${base}/commits`),
      ]);
      detail.value = item.item; comments.value = commentRows.comments; checklist.value = checklistRows.checklist;
      activities.value = activityRows.activities; labels.value = labelRows.labels; commits.value = commitRows.commits;
    } catch (cause: unknown) { error.value = cause instanceof Error ? cause.message : "读取条目详情失败"; }
    finally { loading.value = false; }
  }
  async function save(changes: Record<string, unknown>): Promise<void> {
    if (!detail.value) return;
    const result = await api.patch<{ item: ItemDetail }>(`/api/v1/projects/${projectId}/items/${detail.value.key}`, { ...changes, version: detail.value.version });
    detail.value = { ...detail.value, ...result.item };
  }
  async function comment(body: string): Promise<void> {
    if (!detail.value) return;
    await api.post(`/api/v1/projects/${projectId}/items/${detail.value.key}/comments`, { body });
    await load(detail.value.key);
  }
  async function toggleLabel(labelId: string, attached: boolean): Promise<void> {
    if (!detail.value) return;
    await api.post(`/api/v1/projects/${projectId}/items/${detail.value.key}/labels`, { labelId, action: attached ? "detach" : "attach" });
    await load(detail.value.key);
  }
  async function addLabel(name: string): Promise<void> {
    const color = "#39C5BB";
    const created = await api.post<{ label: Label }>(`/api/v1/projects/${projectId}/labels`, { name, color });
    await toggleLabel(created.label.id, false);
  }
  async function addChecklist(content: string): Promise<void> {
    if (!detail.value) return;
    await api.post(`/api/v1/projects/${projectId}/items/${detail.value.key}/checklist`, { content }); await load(detail.value.key);
  }
  async function toggleChecklist(entry: ChecklistEntry): Promise<void> {
    if (!detail.value) return;
    await api.patch(`/api/v1/projects/${projectId}/items/${detail.value.key}/checklist/${entry.id}`, { done: !entry.done }); await load(detail.value.key);
  }
  return { detail, comments, checklist, activities, labels, commits, loading, error, load, save, comment, toggleLabel, addLabel, addChecklist, toggleChecklist };
}
