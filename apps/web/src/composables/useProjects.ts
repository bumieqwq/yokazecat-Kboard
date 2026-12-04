import { computed, ref } from "vue";
import { api } from "../api";
import type { Project } from "../api/types";

export function useProjects() {
  const projects = ref<Project[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const active = computed(() => projects.value.filter((project) => project.state !== "archived"));
  const archived = computed(() => projects.value.filter((project) => project.state === "archived"));

  async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const result = await api.get<{ projects: Project[] }>('/api/v1/projects');
      projects.value = result.projects;
    } catch (cause: unknown) {
      error.value = cause instanceof Error ? cause.message : "读取项目失败，请重试";
    } finally { loading.value = false; }
  }

  async function create(input: { name: string; slug: string; keyPrefix: string; color?: string; templateProjectId?: string }): Promise<Project> {
    const result = await api.post<{ project: Project }>("/api/v1/projects", input);
    return result.project;
  }

  return { projects, active, archived, loading, error, load, create };
}
