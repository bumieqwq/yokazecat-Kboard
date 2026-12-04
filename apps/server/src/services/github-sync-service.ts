import {
  DomainError,
  type GithubConfigDto,
  type GithubItemLinkDto,
  type GithubSyncLogDto,
  type GithubSyncResultDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { GithubSyncRepo, SaveGithubConfigInput } from "../repos/github-sync-repo.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { ItemService } from "./item-service.js";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

interface GithubRemoteIssue {
  number: number;
  title: string;
  body?: string | null;
  state: "open" | "closed";
  html_url: string;
  updated_at?: string | null;
  labels?: Array<{ name?: string }>;
  pull_request?: { merged_at?: string | null; html_url?: string };
}

export class GithubSyncService {
  public constructor(
    private readonly repo: GithubSyncRepo,
    private readonly projects: ProjectDbRepo,
    private readonly items: ItemService,
    private readonly clock: Clock,
    private readonly bus: EventBus,
    private readonly fetcher: FetchFn = (input, init) => fetch(input, init),
  ) {}

  public getConfigAndLogs(projectId: string): {
    config: GithubConfigDto;
    logs: GithubSyncLogDto[];
  } {
    return {
      config: this.repo.getConfig(projectId),
      logs: this.repo.listLogs(projectId, 20),
    };
  }

  public saveConfig(projectId: string, input: SaveGithubConfigInput): GithubConfigDto {
    return this.repo.saveConfig(projectId, input, this.clock.now().toISOString());
  }

  public listLinks(projectId: string, itemKey?: string): GithubItemLinkDto[] {
    return this.repo.listLinks(projectId, itemKey);
  }

  public async sync(
    projectId: string,
    direction: "pull" | "push" | "full" = "full",
  ): Promise<{
    result: GithubSyncResultDto;
    config: GithubConfigDto;
    logs: GithubSyncLogDto[];
  }> {
    const { config, token } = this.repo.getConfigWithToken(projectId);
    if (!config.enabled || !config.owner || !config.repo) {
      throw new DomainError(
        "GITHUB_NOT_CONFIGURED",
        "尚未启用 GitHub 同步或未填写仓库 Owner / Repo",
        { field: "config" },
      );
    }

    const now = this.clock.now().toISOString();
    const baseUrl = config.apiBaseUrl.replace(/\/+$/, "");
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      "user-agent": "Kboard-Sync",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };

    let pulledCount = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let pushedCount = 0;

    try {
      // 1. Pull issues & PRs from GitHub
      if (direction === "pull" || direction === "full") {
        const url = `${baseUrl}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/issues?state=all&per_page=50`;
        const response = await this.fetcher(url, { method: "GET", headers });
        if (!response.ok) {
          throw new Error(`GitHub 拉取失败（HTTP ${response.status}）`);
        }
        const remoteList = (await response.json()) as unknown;
        if (!Array.isArray(remoteList)) {
          throw new Error("GitHub API 返回格式异常");
        }

        const statuses = this.projects.withConnection(projectId, (database) =>
          database
            .prepare("SELECT id, category FROM statuses ORDER BY position ASC")
            .all() as Array<{ id: string; category: string }>,
        );
        const openStatusId =
          statuses.find((s) => s.category === "backlog" || s.category === "unstarted")?.id ??
          statuses[0]?.id ??
          "backlog";
        const doneStatusId =
          statuses.find((s) => s.category === "completed")?.id ?? openStatusId;

        for (const raw of remoteList as GithubRemoteIssue[]) {
          if (typeof raw?.number !== "number" || typeof raw?.title !== "string") continue;
          pulledCount += 1;
          const isPr = Boolean(raw.pull_request);
          const githubKind: "issue" | "pr" = isPr ? "pr" : "issue";
          const githubState: "open" | "closed" | "merged" =
            isPr && raw.pull_request?.merged_at
              ? "merged"
              : raw.state === "closed"
                ? "closed"
                : "open";
          const githubUrl = raw.html_url || `https://github.com/${config.owner}/${config.repo}/issues/${raw.number}`;

          const existingLink = this.projects.withConnection(projectId, (database) =>
            this.repo.findLinkByNumber(database, raw.number),
          );

          if (!existingLink) {
            const hasBugLabel = (raw.labels ?? []).some(
              (l) => typeof l.name === "string" && l.name.toLowerCase().includes("bug"),
            );
            const created = this.items.create(projectId, {
              title: `[#${raw.number}] ${raw.title}`.slice(0, 200),
              kind: hasBugLabel ? "bug" : "task",
              statusId: githubState === "open" ? openStatusId : doneStatusId,
              body: raw.body ?? "",
            });
            this.projects.transaction(projectId, (database) => {
              this.repo.upsertLink(database, {
                itemId: created.id,
                githubNumber: raw.number,
                githubKind,
                githubState,
                githubUrl,
                githubTitle: raw.title,
                githubUpdatedAt: raw.updated_at ?? null,
                lastSyncedAt: now,
              });
            });
            createdCount += 1;
          } else {
            const changedRemote =
              existingLink.github_state !== githubState ||
              existingLink.github_title !== raw.title ||
              existingLink.github_updated_at !== (raw.updated_at ?? null);

            this.projects.transaction(projectId, (database) => {
              this.repo.upsertLink(database, {
                itemId: existingLink.item_id,
                githubNumber: raw.number,
                githubKind,
                githubState,
                githubUrl,
                githubTitle: raw.title,
                githubUpdatedAt: raw.updated_at ?? null,
                lastSyncedAt: now,
              });
            });

            if (changedRemote) {
              const linkedItem = this.projects.withConnection(projectId, (database) =>
                database
                  .prepare(
                    `SELECT i.key, i.version, s.category AS statusCategory
                     FROM items i JOIN statuses s ON s.id = i.status_id
                     WHERE i.id=? AND i.archived_at IS NULL`,
                  )
                  .get(existingLink.item_id) as
                  | { key: string; version: number; statusCategory: string }
                  | undefined,
              );
              if (linkedItem) {
                const desiredClosed = githubState === "closed" || githubState === "merged";
                if (desiredClosed && linkedItem.statusCategory !== "completed") {
                  this.items.move(projectId, linkedItem.key, { statusId: doneStatusId });
                } else if (!desiredClosed && linkedItem.statusCategory === "completed") {
                  this.items.move(projectId, linkedItem.key, { statusId: openStatusId });
                }
              }
              updatedCount += 1;
            }
          }
        }
      }

      // 2. Push local Kboard item completion status back to linked GitHub issues
      if ((direction === "push" || direction === "full") && token) {
        const pushCandidates = this.projects.withConnection(projectId, (database) =>
          database
            .prepare(
              `SELECT l.github_number, l.github_state, l.github_kind, l.github_url,
                      l.github_title, l.github_updated_at, l.item_id,
                      s.category AS status_category
               FROM github_item_links l
               JOIN items i ON i.id = l.item_id
               JOIN statuses s ON s.id = i.status_id
               WHERE l.github_kind='issue' AND i.archived_at IS NULL`,
            )
            .all() as Array<{
            github_number: number;
            github_state: "open" | "closed" | "merged";
            github_kind: "issue" | "pr";
            github_url: string;
            github_title: string;
            github_updated_at: string | null;
            item_id: string;
            status_category: string;
          }>,
        );

        for (const candidate of pushCandidates) {
          const desiredState: "open" | "closed" =
            candidate.status_category === "completed" ||
            candidate.status_category === "canceled"
              ? "closed"
              : "open";
          if (desiredState === candidate.github_state) continue;

          const patchUrl = `${baseUrl}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/issues/${candidate.github_number}`;
          const patchRes = await this.fetcher(patchUrl, {
            method: "PATCH",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify({ state: desiredState }),
          });
          if (!patchRes.ok) {
            throw new Error(`回推 Issue #${candidate.github_number} 状态失败（HTTP ${patchRes.status}）`);
          }
          this.projects.transaction(projectId, (database) => {
            this.repo.upsertLink(database, {
              itemId: candidate.item_id,
              githubNumber: candidate.github_number,
              githubKind: candidate.github_kind,
              githubState: desiredState,
              githubUrl: candidate.github_url,
              githubTitle: candidate.github_title,
              githubUpdatedAt: now,
              lastSyncedAt: now,
            });
          });
          pushedCount += 1;
        }
      }

      const summary = `拉取 ${pulledCount} 条（新建 ${createdCount} / 更新 ${updatedCount}），回推 ${pushedCount} 条`;
      this.repo.recordSyncOutcome(projectId, {
        direction,
        status: "ok",
        pulledCount,
        createdCount,
        updatedCount,
        pushedCount,
        message: summary,
        now,
      });

      if (createdCount > 0 || updatedCount > 0) {
        this.bus.publish({
          projectId,
          kind: "item.updated",
          entityId: projectId,
          data: { source: "github.sync", createdCount, updatedCount },
        });
      }

      return {
        result: {
          status: "ok",
          pulledCount,
          createdCount,
          updatedCount,
          pushedCount,
          message: summary,
          syncedAt: now,
        },
        ...this.getConfigAndLogs(projectId),
      };
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : "GitHub 同步请求失败";
      this.repo.recordSyncOutcome(projectId, {
        direction,
        status: "error",
        pulledCount,
        createdCount,
        updatedCount,
        pushedCount,
        message: detail,
        now,
      });
      throw new DomainError("GITHUB_API_FAILED", detail, { field: "github" });
    }
  }
}
