import { randomUUID } from "node:crypto";
import type { ProjectDbRepo } from "./project-db.js";
import type { GitBranch, GitCommit } from "../infra/git.js";

export class GitRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}
  public lastSha(projectId: string, repoPath: string): string | null {
    return this.projects.transaction(projectId, (db) => (db.prepare("SELECT last_sha AS sha FROM git_sync_state WHERE repo_path=?").get(repoPath) as { sha: string | null } | undefined)?.sha ?? null);
  }
  public syncedAt(projectId: string, repoPath: string): string | null {
    return this.projects.transaction(projectId, (db) => (db.prepare("SELECT synced_at AS syncedAt FROM git_sync_state WHERE repo_path=?").get(repoPath) as { syncedAt: string | null } | undefined)?.syncedAt ?? null);
  }
  public store(projectId: string, repoPath: string, commits: GitCommit[], branches: GitBranch[], keys: RegExp, now: string): { linked: number; skipped: number; lastSha: string | null } {
    return this.projects.transaction(projectId, (db) => {
      const itemRows = db.prepare("SELECT id,key FROM items WHERE archived_at IS NULL").all() as Array<{ id: string; key: string }>;
      const byKey = new Map(itemRows.map((item) => [item.key, item.id]));
      const insert = db.prepare("INSERT OR IGNORE INTO git_refs(id,item_id,sha,kind,title,author,committed_at,source) VALUES(?,?,?,'commit',?,?,?,'auto')");
      let linked = 0;
      let skipped = 0;
      for (const commit of commits) {
        const match = commit.title.match(keys)?.[1];
        const itemId = match ? byKey.get(match) : undefined;
        if (!itemId) { skipped += 1; continue; }
        linked += Number(insert.run(randomUUID(), itemId, commit.sha, commit.title, commit.author, commit.committedAt).changes > 0);
      }
      for (const branch of branches) {
        const match = branch.name.match(keys)?.[1];
        const itemId = match ? byKey.get(match) : undefined;
        const referenceId = `branch:${branch.name}`;
        if (itemId) {
          const exists = db.prepare("SELECT 1 FROM git_refs WHERE item_id=? AND sha=?").get(itemId, referenceId) !== undefined;
          db.prepare("INSERT INTO git_refs(id,item_id,sha,kind,title,committed_at,branch,source) VALUES(?,?,?,'branch',?,?,?, 'auto') ON CONFLICT(item_id,sha) DO UPDATE SET title=excluded.title,branch=excluded.branch,committed_at=excluded.committed_at").run(randomUUID(), itemId, referenceId, branch.name, now, branch.name);
          linked += Number(!exists);
        }
      }
      const lastSha = commits[0]?.sha ?? this.lastShaIn(db, repoPath);
      db.prepare("INSERT INTO git_sync_state(repo_path,last_sha,synced_at) VALUES(?,?,?) ON CONFLICT(repo_path) DO UPDATE SET last_sha=excluded.last_sha,synced_at=excluded.synced_at").run(repoPath, lastSha, now);
      return { linked, skipped, lastSha };
    });
  }
  public list(projectId: string, key: string): Array<{ sha: string; kind: string; title: string; author: string | null; committedAt: string; branch: string | null }> {
    return this.projects.transaction(projectId, (db) => db.prepare("SELECT g.sha,g.kind,g.title,g.author,g.committed_at AS committedAt,g.branch FROM git_refs g JOIN items i ON i.id=g.item_id WHERE i.key=? ORDER BY g.committed_at DESC").all(key) as Array<{ sha: string; kind: string; title: string; author: string | null; committedAt: string; branch: string | null }>);
  }
  private lastShaIn(db: import("better-sqlite3").Database, path: string): string | null {
    return (db.prepare("SELECT last_sha AS sha FROM git_sync_state WHERE repo_path=?").get(path) as { sha: string | null } | undefined)?.sha ?? null;
  }
}
