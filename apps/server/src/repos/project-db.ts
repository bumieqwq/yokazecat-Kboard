import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";
import { openDatabase } from "../infra/database.js";
import type { RegistryRepo } from "./registry-repo.js";
import type { ProjectStore } from "./project-store.js";
import { runMigrations, type Migration } from "./migrations.js";

export const MIGRATIONS = [
  { version: 1, filename: "001_project.sql" },
  { version: 2, filename: "002_project.sql" },
  { version: 3, filename: "003_project.sql" },
  { version: 4, filename: "004_sla.sql" },
  { version: 5, filename: "005_git.sql" },
  { version: 6, filename: "006_sprint_release.sql" },
  { version: 7, filename: "007_items_fts.sql" },
  { version: 8, filename: "008_saved_views.sql" },
  { version: 9, filename: "009_m5_reports.sql" },
  { version: 10, filename: "010_m7_fields_automation.sql" },
  { version: 11, filename: "011_project.sql" },
  { version: 12, filename: "012_sub_issues_refs.sql" },
  { version: 13, filename: "013_recurring_and_agent.sql" },
  { version: 14, filename: "014_github_sync.sql" },
  { version: 15, filename: "015_item_relations.sql" },
  { version: 16, filename: "016_modules.sql" },
  { version: 17, filename: "017_project_docs.sql" },
  { version: 18, filename: "018_roadmaps_and_start_date.sql" },
] as const;

export const CURRENT_SCHEMA_VERSION = MIGRATIONS.at(-1)!.version;
export const DEFAULT_MAX_POOL_SIZE = 0;
export const MAX_POOL_CAP = 8;

function resolveDefaultPoolSize(): number {
  const raw = Number(process.env.PROJECT_DB_POOL_SIZE ?? DEFAULT_MAX_POOL_SIZE);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_POOL_CAP, Math.floor(raw));
}

let cachedMigrations: readonly Migration[] | null = null;

function loadProjectMigrations(): readonly Migration[] {
  if (!cachedMigrations) {
    cachedMigrations = MIGRATIONS.map((entry) => ({
      version: entry.version,
      sql: readFileSync(
        fileURLToPath(new URL(`./migrations/${entry.filename}`, import.meta.url)),
        "utf8",
      ),
    }));
  }
  return cachedMigrations;
}

interface PoolEntry {
  database: Database.Database;
  keyPrefix: string;
  projectPath: string;
  inUse: number;
}

/** 按项目标识打开项目库，并在首次打开时完成所有前向迁移；内部维护有界 LRU 连接池。 */
export class ProjectDbRepo {
  private readonly busyProjects = new Set<string>();
  private readonly pool = new Map<string, PoolEntry>();
  private readonly maxPoolSize: number;

  public constructor(
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    maxPoolSize = resolveDefaultPoolSize(),
  ) {
    this.maxPoolSize = Math.max(0, Math.min(MAX_POOL_CAP, Math.floor(maxPoolSize)));
  }

  /** 返回独立连接（调用方负责关闭），供外部或测试直接持有句柄。 */
  public open(projectId: string): {
    database: Database.Database;
    keyPrefix: string;
  } {
    const { database, keyPrefix } = this.openRaw(projectId);
    return { database, keyPrefix };
  }

  /** 按策略获取项目库连接执行操作（maxPoolSize=0 时即用即关，避免 Windows 目录文件锁）。 */
  public withConnection<T>(
    projectId: string,
    work: (database: Database.Database, keyPrefix: string) => T,
  ): T {
    if (this.maxPoolSize === 0) {
      const opened = this.openRaw(projectId);
      try {
        return work(opened.database, opened.keyPrefix);
      } finally {
        opened.database.close();
      }
    }

    this.assertAvailable(projectId);
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      this.evict(projectId);
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
    }

    let entry = this.pool.get(projectId);
    if (entry && (!entry.database.open || entry.projectPath !== project.path)) {
      this.evict(projectId);
      entry = undefined;
    }

    if (entry) {
      this.pool.delete(projectId);
      this.pool.set(projectId, entry);
      if (Number(entry.database.pragma("user_version", { simple: true })) < CURRENT_SCHEMA_VERSION) {
        runMigrations(entry.database, loadProjectMigrations());
      }
      entry.inUse += 1;
    } else {
      const opened = this.openRaw(projectId);
      entry = {
        database: opened.database,
        keyPrefix: opened.keyPrefix,
        projectPath: opened.projectPath,
        inUse: 1,
      };
      this.pool.set(projectId, entry);
      this.trimPool();
    }

    try {
      return work(entry.database, entry.keyPrefix);
    } finally {
      entry.inUse -= 1;
      if (this.pool.size > this.maxPoolSize) {
        this.trimPool();
      }
    }
  }

  public transaction<T>(
    projectId: string,
    work: (database: Database.Database, keyPrefix: string) => T,
  ): T {
    return this.withConnection(projectId, (database, keyPrefix) =>
      database.transaction(() => work(database, keyPrefix)).immediate(),
    );
  }

  public lockForRestore(projectId: string): () => void {
    this.assertAvailable(projectId);
    this.evict(projectId);
    this.busyProjects.add(projectId);
    return () => this.busyProjects.delete(projectId);
  }

  public assertAvailable(projectId: string): void {
    if (this.busyProjects.has(projectId)) {
      throw new DomainError("PROJECT_BUSY", "项目正在恢复，请稍后重试", {
        field: "projectId",
      });
    }
  }

  public evict(projectId: string): void {
    const entry = this.pool.get(projectId);
    if (!entry) return;
    this.pool.delete(projectId);
    if (entry.database.open) {
      entry.database.close();
    }
  }

  public closeAll(): void {
    for (const entry of this.pool.values()) {
      if (entry.database.open) {
        entry.database.close();
      }
    }
    this.pool.clear();
  }

  public poolSize(): number {
    return this.pool.size;
  }

  private openRaw(projectId: string): {
    database: Database.Database;
    keyPrefix: string;
    projectPath: string;
  } {
    this.assertAvailable(projectId);
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
    }
    const opened = this.store.openByPathSync(project.path);
    const database = openDatabase(join(opened.absolutePath, "project.db"));
    try {
      const row = database
        .prepare("SELECT value FROM meta WHERE key='project_id'")
        .get() as { value?: unknown } | undefined;
      if (row?.value !== opened.manifest.id) {
        throw new DomainError("VALIDATION_FAILED", "项目库与项目清单不一致", {
          field: "project.db",
        });
      }
      runMigrations(database, loadProjectMigrations());
      return {
        database,
        keyPrefix: opened.manifest.keyPrefix ?? "KB",
        projectPath: project.path,
      };
    } catch (error: unknown) {
      database.close();
      throw error;
    }
  }

  private trimPool(): void {
    if (this.pool.size <= this.maxPoolSize) return;
    for (const [id, entry] of this.pool) {
      if (this.pool.size <= this.maxPoolSize) break;
      if (entry.inUse > 0) continue;
      this.pool.delete(id);
      if (entry.database.open) {
        entry.database.close();
      }
    }
  }
}
