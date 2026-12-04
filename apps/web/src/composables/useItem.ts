import { ref } from "vue";
import { kbApi } from "../api";
import type { Activity, ChecklistEntry, Comment, Commit, ItemDetail, Label } from "../api/types";

export function useItem(projectId: string) {
  const detail = ref<ItemDetail | null>(null);
  const comments = ref<Comment[]>([]);
  const checklist = ref<ChecklistEntry[]>([]);
  const activities = ref<Activity[]>([]);
  const labels = ref<Label[]>([]);
  const commits = ref<Commit[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function load(key: string, options: { silent?: boolean } = {}): Promise<void> {
    if (!options.silent) loading.value = true;
    error.value = null;
    try {
      const [item, commentRows, checklistRows, activityRows, labelRows, commitRows] = await Promise.all([
        kbApi.items.get(projectId, key),
        kbApi.collaboration.listComments(projectId, key),
        kbApi.collaboration.listChecklist(projectId, key),
        kbApi.items.activity(projectId, key, 50),
        kbApi.collaboration.listLabels(projectId),
        kbApi.git.commits(projectId, key).catch(() => ({ commits: [] as Commit[] })),
      ]);
      detail.value = item.item;
      comments.value = commentRows.comments;
      checklist.value = checklistRows.checklist;
      activities.value = activityRows.activities;
      labels.value = labelRows.labels;
      commits.value = commitRows.commits;
    } catch (cause: unknown) {
      error.value = cause instanceof Error ? cause.message : "读取条目详情失败";
    } finally {
      if (!options.silent) loading.value = false;
    }
  }

  async function save(changes: Record<string, unknown>): Promise<void> {
    if (!detail.value) return;
    const result = await kbApi.items.patch(projectId, detail.value.key, {
      ...changes,
      version: detail.value.version,
    });
    detail.value = { ...detail.value, ...result.item };
  }

  async function comment(body: string): Promise<void> {
    if (!detail.value) return;
    await kbApi.collaboration.addComment(projectId, detail.value.key, body);
    await load(detail.value.key, { silent: true });
  }

  async function toggleLabel(labelId: string, attached: boolean): Promise<void> {
    if (!detail.value) return;
    await kbApi.collaboration.toggleItemLabel(projectId, detail.value.key, {
      labelId,
      action: attached ? "detach" : "attach",
    });
    await load(detail.value.key, { silent: true });
  }

  async function addLabel(name: string): Promise<void> {
    const color = "#39C5BB";
    const created = await kbApi.collaboration.createLabel(projectId, { name, color });
    await toggleLabel(created.label.id, false);
  }

  async function addChecklist(content: string): Promise<void> {
    if (!detail.value) return;
    await kbApi.collaboration.addChecklist(projectId, detail.value.key, content);
    await load(detail.value.key, { silent: true });
  }

  async function toggleChecklist(entry: ChecklistEntry): Promise<void> {
    if (!detail.value) return;
    await kbApi.collaboration.patchChecklist(projectId, detail.value.key, entry.id, {
      done: !entry.done,
    });
    await load(detail.value.key, { silent: true });
  }

  return {
    detail,
    comments,
    checklist,
    activities,
    labels,
    commits,
    loading,
    error,
    load,
    save,
    comment,
    toggleLabel,
    addLabel,
    addChecklist,
    toggleChecklist,
  };
}
