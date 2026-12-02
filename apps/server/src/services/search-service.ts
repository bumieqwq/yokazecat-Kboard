import type { SearchQuerySchema } from "@kboard/shared";
import type { SearchRepo } from "../repos/search-repo.js";

export class SearchService {
  public constructor(private readonly searchRepo: SearchRepo) {}
  public search(projectId: string, filters: ReturnType<typeof SearchQuerySchema.parse>) {
    return this.searchRepo.search(projectId, {
      ...filters,
      includeArchived: filters.includeArchived === "true",
    });
  }
}
