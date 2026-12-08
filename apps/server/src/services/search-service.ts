import type { SearchQuerySchema, WorkspaceSearchQuery } from "@kboard/shared";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { SearchItemRecord, SearchRepo } from "../repos/search-repo.js";

export interface WorkspaceSearchProjectRef {
  id: string;
  name: string;
  color?: string;
}

export interface WorkspaceSearchItem extends SearchItemRecord {
  projectId: string;
  projectName: string;
  projectColor: string;
}

export interface WorkspaceSearchResult {
  scope: "workspace";
  items: WorkspaceSearchItem[];
  searchedProjects: number;
  warnings: Array<{ projectId: string; projectName: string; reason: string }>;
}

export class SearchService {
  public constructor(
    private readonly searchRepo: SearchRepo,
    private readonly registry?: RegistryRepo,
    private readonly store?: ProjectStore,
  ) {}

  public searchActiveWorkspace(query: WorkspaceSearchQuery): WorkspaceSearchResult {
    const { projectId, ...filters } = query;
    const projects = (this.registry?.list("active") ?? [])
      .filter((project) => !projectId || project.id === projectId)
      .map((project) => {
        let color = "#39C5BB";
        if (this.store) {
          try {
            color = this.store.openByPathSync(project.path).manifest.color ?? "#39C5BB";
          } catch {
            /* fallback default color */
          }
        }
        return { id: project.id, name: project.name, color };
      });
    return this.searchWorkspace(projects, filters);
  }

  public search(projectId: string, filters: ReturnType<typeof SearchQuerySchema.parse>) {
    return this.searchRepo.search(projectId, {
      ...filters,
      includeArchived: filters.includeArchived === "true",
    });
  }

  public searchWorkspace(
    projects: readonly WorkspaceSearchProjectRef[],
    filters: ReturnType<typeof SearchQuerySchema.parse>,
  ): WorkspaceSearchResult {
    const limit = Math.max(1, Math.min(200, filters.limit));
    const perProjectFilters = { ...filters, limit };
    const collected: WorkspaceSearchItem[] = [];
    const warnings: WorkspaceSearchResult["warnings"] = [];

    for (const project of projects) {
      try {
        const rows = this.search(project.id, perProjectFilters);
        for (const row of rows) {
          collected.push({
            ...row,
            projectId: project.id,
            projectName: project.name,
            projectColor: project.color ?? "#39C5BB",
          });
        }
      } catch (error: unknown) {
        warnings.push({
          projectId: project.id,
          projectName: project.name,
          reason: error instanceof Error ? error.message : "读取项目搜索索引失败",
        });
      }
    }

    collected.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      scope: "workspace",
      items: collected.slice(0, limit),
      searchedProjects: projects.length,
      warnings,
    };
  }
}
