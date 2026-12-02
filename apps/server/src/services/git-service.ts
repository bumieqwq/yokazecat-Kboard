import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { DomainError, type ProjectRecord } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import { readGitBranches, readGitLog } from "../infra/git.js";
import type { GitRepo } from "../repos/git-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

const KEY_PATTERN = /\b([A-Z][A-Z0-9]{0,5}-\d+)\b/;
export class GitService {
  public constructor(private readonly registry: RegistryRepo, private readonly store: ProjectStore, private readonly repo: GitRepo, private readonly root: string, private readonly clock: Clock) {}
  public async sync(projectId: string) {
    const { manifest } = this.project(projectId);
    const configured = manifest.git.repoPath;
    if (!manifest.git.enabled || !configured) throw new DomainError("GIT_NOT_CONFIGURED", "项目未配置 Git 仓库", { field: "repoPath" });
    const repoPath = isAbsolute(configured) ? configured : resolve(this.root, configured);
    try { await stat(resolve(repoPath, ".git")); } catch { throw new DomainError("GIT_REPO_INVALID", "Git 仓库路径无效", { field: "repoPath" }); }
    const previous = this.repo.lastSha(projectId, repoPath);
    let commits;
    try {
      commits = await readGitLog(repoPath, previous ? `${previous}..HEAD` : undefined);
    } catch (error: unknown) {
      if (!(error instanceof DomainError) || error.code !== "GIT_COMMAND_FAILED" || !previous) throw error;
      commits = await readGitLog(repoPath);
    }
    const branches = await readGitBranches(repoPath);
    const stored = this.repo.store(projectId, repoPath, commits, branches, KEY_PATTERN, this.clock.now().toISOString());
    return { scanned: commits.length, linked: stored.linked, skipped: stored.skipped };
  }
  public commits(projectId: string, key: string) { return this.repo.list(projectId, key); }
  public async status(projectId: string) {
    const { manifest } = this.project(projectId);
    const configured = Boolean(manifest.git.enabled && manifest.git.repoPath);
    if (!configured || !manifest.git.repoPath) return { configured: false, available: false, lastSyncedAt: null };
    const repoPath = isAbsolute(manifest.git.repoPath) ? manifest.git.repoPath : resolve(this.root, manifest.git.repoPath);
    let available = false;
    try { await stat(resolve(repoPath, ".git")); available = true; } catch { available = false; }
    return { configured: true, available, lastSyncedAt: this.repo.syncedAt(projectId, repoPath) };
  }
  private project(projectId: string) {
    const project = this.registry.get(projectId);
    if (!project) throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
    return this.store.openByPathSync(project.path);
  }
}
