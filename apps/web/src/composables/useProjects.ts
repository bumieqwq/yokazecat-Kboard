import { computed, ref } from "vue";
import { kbApi } from "../api";
import type { Project, ProjectDeleteInput, ProjectDeleteResult } from "../api/types";

const CURRENT_PROJECT_STORAGE_KEY = "kb.currentProjectId";

function readStoredProjectId(): string {
  try {
    return typeof window !== "undefined" ? (window.localStorage.getItem(CURRENT_PROJECT_STORAGE_KEY) ?? "") : "";
  } catch {
    return "";
  }
}

const projects = ref<Project[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);
const selectedProjectId = ref<string>(readStoredProjectId());

function setSelectedProjectId(id: string): void {
  const clean = id.trim();
  selectedProjectId.value = clean;
  try {
    if (typeof window === "undefined") return;
    if (clean) window.localStorage.setItem(CURRENT_PROJECT_STORAGE_KEY, clean);
    else window.localStorage.removeItem(CURRENT_PROJECT_STORAGE_KEY);
  } catch {
    /* Storage may be unavailable in private browsing contexts. */
  }
}

function clearSelectedProjectId(): void {
  setSelectedProjectId("");
}

export function useProjects() {
  const active = computed(() => projects.value.filter((project) => project.state !== "archived"));
  const archived = computed(() => projects.value.filter((project) => project.state === "archived"));

  async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const result = await kbApi.projects.list();
      projects.value = result.projects;
      if (selectedProjectId.value) {
        const current = result.projects.find((project) => project.id === selectedProjectId.value);
        if (!current || current.state === "missing") {
          clearSelectedProjectId();
        }
      }
    } catch (cause: unknown) {
      error.value = cause instanceof Error ? cause.message : "读取项目失败，请重试";
    } finally { loading.value = false; }
  }

  async function create(input: { name: string; slug: string; keyPrefix: string; color?: string; templateProjectId?: string }): Promise<Project> {
    const result = await kbApi.projects.create(input);
    return result.project;
  }

  async function remove(projectId: string, input: ProjectDeleteInput): Promise<ProjectDeleteResult> {
    const result = await kbApi.projects.delete(projectId, input);
    if (selectedProjectId.value === projectId) {
      clearSelectedProjectId();
    }
    try {
      const raw = window.localStorage.getItem("kboard-project-colors");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (projectId in parsed) {
          delete parsed[projectId];
          window.localStorage.setItem("kboard-project-colors", JSON.stringify(parsed));
        }
      }
    } catch {
      /* ignore */
    }
    projects.value = projects.value.filter((project) => project.id !== projectId);
    return result;
  }

  return {
    projects,
    active,
    archived,
    loading,
    error,
    selectedProjectId,
    setSelectedProjectId,
    clearSelectedProjectId,
    load,
    create,
    remove,
  };
}
