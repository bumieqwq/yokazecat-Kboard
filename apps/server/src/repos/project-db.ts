import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";
import { openDatabase } from "../infra/database.js";
import type { RegistryRepo } from "./registry-repo.js";
import type { ProjectStore } from "./project-store.js";
import { runMigrations } from "./migrations.js";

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
] as const;

export const CURRENT_SCHEMA_VERSION = MIGRATIONS.at(-1)!.version;

/** 按项目标识打开项目库，并在首次打开时完成所有前向迁移。 */
export class ProjectDbRepo {
  private readonly busyProjects = new Set<string>();

  public constructor(
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
  ) {}

  public open(projectId: string): {
    database: Database.Database;
    keyPrefix: string;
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
      const migrations = MIGRATIONS.map((entry) => ({
        version: entry.version,
        sql: readFileSync(
          fileURLToPath(
            new URL(`./migrations/${entry.filename}`, import.meta.url),
          ),
          "utf8",
        ),
      }));
      runMigrations(database, migrations);
      return { database, keyPrefix: opened.manifest.keyPrefix ?? "KB" };
    } catch (error: unknown) {
      database.close();
      throw error;
    }
  }

  public transaction<T>(
    projectId: string,
    work: (database: Database.Database) => T,
  ): T {
    if (this.busyProjects.has(projectId)) {
      throw new DomainError("PROJECT_BUSY", "项目正在恢复，请稍后重试", {
        field: "projectId",
      });
    }
    const { database } = this.open(projectId);
    try {
      return database.transaction(() => work(database)).immediate();
    } finally {
      database.close();
    }
  }

  public lockForRestore(projectId: string): () => void {
    this.assertAvailable(projectId);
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
}
