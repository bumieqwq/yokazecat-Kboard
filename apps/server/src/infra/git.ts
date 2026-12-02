import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DomainError } from "@kboard/shared";

const execGit = promisify(execFile);
const TIMEOUT_MS = 10_000;
export interface GitCommit { sha: string; title: string; author: string; committedAt: string; }
export interface GitBranch { name: string; sha: string; }

export async function readGitLog(repoPath: string, range?: string): Promise<GitCommit[]> {
  const args = ["-C", repoPath, "log", "--max-count=200", "--format=%H%x1f%s%x1f%an%x1f%cI", ...(range ? [range] : [])];
  try {
    const result = await execGit("git", args, { shell: false, timeout: TIMEOUT_MS, maxBuffer: 2_000_000, windowsHide: true });
    return result.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
      const [sha = "", title = "", author = "", committedAt = ""] = line.split("\x1f");
      return { sha, title, author, committedAt };
    });
  } catch (error: unknown) {
    if (isEmptyRepository(error)) return [];
    if (isGitPathError(error)) throw new DomainError("GIT_REPO_INVALID", "Git 仓库路径无效", { field: "repoPath" });
    throw new DomainError("GIT_COMMAND_FAILED", "读取 Git 提交失败", { field: "repoPath" });
  }
}

export async function readGitBranches(repoPath: string): Promise<GitBranch[]> {
  try {
    const result = await execGit("git", ["-C", repoPath, "for-each-ref", "--format=%(refname:short)%09%(objectname)", "refs/heads"], { shell: false, timeout: TIMEOUT_MS, maxBuffer: 100_000, windowsHide: true });
    return result.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
      const [name = "", sha = ""] = line.split("\t");
      return { name, sha };
    });
  } catch (error: unknown) {
    if (isGitPathError(error)) throw new DomainError("GIT_REPO_INVALID", "Git 仓库路径无效", { field: "repoPath" });
    throw new DomainError("GIT_COMMAND_FAILED", "读取 Git 分支失败", { field: "repoPath" });
  }
}

function isEmptyRepository(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("stderr" in error)) return false;
  return typeof error.stderr === "string" && error.stderr.includes("does not have any commits yet");
}

function isGitPathError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("stderr" in error)) return false;
  const stderr = error.stderr;
    return typeof stderr === "string" && (stderr.includes("not a git repository") || stderr.includes("does not exist") || stderr.includes("cannot change to"));
}
