import { readdir, readFile, mkdir, rename, rm, lstat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { DomainError, type ProjectManifest } from "@kboard/shared";
import { openDatabase } from "../infra/database.js";
import { writeFileAtomic } from "../infra/fs-atomic.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import { runMigrations } from "./migrations.js";
import type { RegistryRepo } from "./registry-repo.js";

const PROJECT_MIGRATION = fileURLToPath(
  new URL("./migrations/001_project.sql", import.meta.url),
);
const PROJECT_MIGRATION_V2 = fileURLToPath(
  new URL("./migrations/002_project.sql", import.meta.url),
);
const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/;

export interface ProjectInput {
  name: string;
  slug: string;
  icon: string;
  color: string;
  git: { enabled: boolean; repoPath: string | null };
  keyPrefix?: string | undefined;
  templateProjectId?: string | undefined;
}

export interface ProjectScanEntry {
  slug: string;
  manifest: ProjectManifest;
  path: string;
}

export interface ProjectScanResult {
  projects: ProjectScanEntry[];
  failures: Array<{ path: string; reason: string }>;
}

export class ProjectStore {
  public constructor(private readonly paths: WorkspacePaths) {}

  /** 在临时目录内创建完整项目，再整体 rename 到位，避免留下半成品。 */
  public async create(
    id: string,
    input: ProjectInput,
    createdAt: string,
  ): Promise<ProjectManifest> {
    const directory = this.projectDirectory(input.slug);
    const temporary = `${directory}.${id}.tmp`;
    await mkdir(temporary, { recursive: false });
    try {
      await mkdir(join(temporary, "attachments"));
      const manifest: ProjectManifest = {
        id,
        ...input,
        createdAt,
        schemaVersion: 1,
      };
      await writeFileAtomic(
        join(temporary, "project.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
      const database = openDatabase(join(temporary, "project.db"));
      try {
        runMigrations(database, [
          { version: 1, sql: readFileSync(PROJECT_MIGRATION, "utf8") },
          { version: 2, sql: readFileSync(PROJECT_MIGRATION_V2, "utf8") },
        ]);
        const insert = database.prepare(
          "INSERT INTO meta(key,value) VALUES(?,?)",
        );
        insert.run("project_id", id);
        insert.run("schema_version", "2");
        insert.run("created_at", createdAt);
      } finally {
        database.close();
      }
      await rename(temporary, directory);
      return manifest;
    } catch (error: unknown) {
      await rm(temporary, { recursive: true, force: true });
      throw error;
    }
  }

  public async read(slug: string): Promise<ProjectManifest> {
    const filename = join(this.projectDirectory(slug), "project.json");
    let content: string;
    try {
      content = await readFile(filename, "utf8");
    } catch {
      throw new DomainError("VALIDATION_FAILED", "项目清单 project.json 无法读取", {
        field: "project.json",
      });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new DomainError("VALIDATION_FAILED", "项目清单不是合法 JSON", {
        field: "project.json",
      });
    }
    if (!isManifest(parsed)) {
      throw new DomainError("VALIDATION_FAILED", "项目清单字段不完整或类型错误", {
        field: "project.json",
      });
    }
    return normalizeLegacyIcon(parsed);
  }

  public async exists(slug: string): Promise<boolean> {
    try {
      await lstat(this.projectDirectory(slug));
      return true;
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return false;
      }
      throw error;
    }
  }

  public async writeByPath(
    relativePath: string,
    manifest: ProjectManifest,
  ): Promise<void> {
    const absolutePath = this.resolveInsideProjects(relativePath);
    await writeFileAtomic(
      join(absolutePath, "project.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
  }

  /** 安全删除项目目录及同级恢复备份目录（先原子重命名再递归清理，避免半删）。 */
  public async removeByPath(relativePath: string): Promise<void> {
    const absolutePath = this.resolveInsideProjects(relativePath);
    const slug = relativePath.split(/[\\/]/).at(-1) ?? "";
    if (!SLUG_PATTERN.test(slug)) {
      throw new DomainError("VALIDATION_FAILED", "项目 slug 格式无效", { field: "slug" });
    }
    try {
      const details = await lstat(absolutePath);
      if (details.isSymbolicLink() || !details.isDirectory()) {
        throw new DomainError("VALIDATION_FAILED", "项目目录无效", { field: "path" });
      }
      const staging = join(this.paths.projectsRoot, `.deleting-${slug}-${randomUUID()}`);
      await rename(absolutePath, staging);
      await rm(staging, { recursive: true, force: true });
    } catch (error: unknown) {
      if (
        !(
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        )
      ) {
        throw error;
      }
    }
    try {
      const entries = await readdir(this.paths.projectsRoot, { withFileTypes: true });
      const preRestorePrefix = `${slug}.pre-restore-`;
      await Promise.all(
        entries
          .filter((entry) => entry.isDirectory() && entry.name.startsWith(preRestorePrefix))
          .map((entry) =>
            rm(join(this.paths.projectsRoot, entry.name), { recursive: true, force: true }),
          ),
      );
    } catch {
      // 忽略清理历史 pre-restore 目录时的非致命错误
    }
  }

  public async openByPath(
    relativePath: string,
  ): Promise<{ manifest: ProjectManifest; absolutePath: string }> {
    const absolutePath = this.resolveInsideProjects(relativePath);
    const slug = relativePath.split(/[\\/]/).at(-1) ?? "";
    return { manifest: await this.read(slug), absolutePath };
  }

  public openByPathSync(relativePath: string): { manifest: ProjectManifest; absolutePath: string } {
    const absolutePath = this.resolveInsideProjects(relativePath);
    const slug = relativePath.split(/[\\/]/).at(-1) ?? "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(absolutePath, "project.json"), "utf8"));
    } catch {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
    }
    if (!isManifest(parsed)) {
      throw new DomainError("VALIDATION_FAILED", "项目清单字段不完整或类型错误", { field: "project.json" });
    }
    if (parsed.slug !== slug) {
      throw new DomainError("VALIDATION_FAILED", "项目清单 slug 与路径不一致", { field: "slug" });
    }
    return { manifest: normalizeLegacyIcon(parsed), absolutePath };
  }

  public async createWorkspaceFiles(): Promise<void> {
    await mkdir(this.paths.projectsRoot, { recursive: true });
    const file = join(this.paths.root, "workspace.json");
    try {
      await readFile(file);
    } catch {
      await writeFileAtomic(
        file,
        `${JSON.stringify({ name: "Workspace", createdAt: new Date().toISOString() }, null, 2)}\n`,
      );
    }
  }

  /**
   * 扫描 projects 目录，返回可用的项目与失败原因。
   * 单个项目损坏只记入 failures，不中断整体扫描。
   */
  public async scan(registry: RegistryRepo): Promise<ProjectScanResult> {
    const directories = await readdir(this.paths.projectsRoot, {
      withFileTypes: true,
    });
    const projects: ProjectScanEntry[] = [];
    const failures: ProjectScanResult["failures"] = [];

    for (const entry of directories) {
      if (!entry.isDirectory() || !SLUG_PATTERN.test(entry.name)) {
        continue;
      }
      const relativePath = `projects/${entry.name}`;
      try {
        const manifest = await this.read(entry.name);
        const registered = registry.getByPath(relativePath);
        if (registered && registered.id !== manifest.id) {
          throw new DomainError(
            "VALIDATION_FAILED",
            "该路径已被另一个项目占用",
            { field: "path" },
          );
        }
        await this.verifyProjectDatabase(entry.name, manifest.id);
        projects.push({ slug: entry.name, manifest, path: relativePath });
      } catch (error: unknown) {
        failures.push({
          path: relativePath,
          reason: error instanceof Error ? error.message : "读取项目失败",
        });
      }
    }

    return { projects, failures };
  }

  /** 校验项目库存在且 meta.project_id 与清单一致，防止拷贝后 id 错位。 */
  private async verifyProjectDatabase(
    slug: string,
    manifestId: string,
  ): Promise<void> {
    const filename = join(this.projectDirectory(slug), "project.db");
    let database: Database.Database;
    try {
      database = new Database(filename, {
        readonly: true,
        fileMustExist: true,
      });
    } catch {
      throw new DomainError("VALIDATION_FAILED", "项目库 project.db 缺失或无法打开", {
        field: "project.db",
      });
    }
    try {
      const row = database
        .prepare("SELECT value FROM meta WHERE key = 'project_id'")
        .get() as { value?: unknown } | undefined;
      if (row?.value !== manifestId) {
        throw new DomainError(
          "VALIDATION_FAILED",
          "项目库 meta.project_id 与 project.json 不一致",
          { field: "project.db", suggestion: "确认文件夹是否被错误拷贝" },
        );
      }
    } finally {
      database.close();
    }
  }

  private resolveInsideProjects(relativePath: string): string {
    const absolutePath = resolve(this.paths.root, relativePath);
    if (!absolutePath.startsWith(`${this.paths.projectsRoot}${sep}`)) {
      throw new DomainError("VALIDATION_FAILED", "项目路径越界", {
        field: "path",
      });
    }
    return absolutePath;
  }

  private projectDirectory(slug: string): string {
    if (!SLUG_PATTERN.test(slug)) {
      throw new DomainError("VALIDATION_FAILED", "项目 slug 格式无效", {
        field: "slug",
      });
    }
    return this.resolveInsideProjects(`projects/${slug}`);
  }
}

function isManifest(value: unknown): value is ProjectManifest {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const manifest = value as Record<string, unknown>;
  const git = manifest.git;
  return (
    typeof manifest.id === "string" &&
    typeof manifest.name === "string" &&
    typeof manifest.slug === "string" &&
    typeof manifest.createdAt === "string" &&
    Number.isInteger(manifest.schemaVersion) &&
    typeof manifest.icon === "string" &&
    typeof manifest.color === "string" &&
    (manifest.keyPrefix === undefined || (typeof manifest.keyPrefix === "string" && /^[A-Z]{1,6}$/.test(manifest.keyPrefix))) &&
    typeof git === "object" &&
    git !== null &&
    "enabled" in git &&
    typeof git.enabled === "boolean" &&
    "repoPath" in git &&
    (git.repoPath === null || typeof git.repoPath === "string") &&
    (manifest.restoredFrom === undefined ||
      (typeof manifest.restoredFrom === "object" &&
        manifest.restoredFrom !== null &&
        "projectId" in manifest.restoredFrom &&
        typeof manifest.restoredFrom.projectId === "string" &&
        "backupName" in manifest.restoredFrom &&
        typeof manifest.restoredFrom.backupName === "string" &&
        "at" in manifest.restoredFrom &&
        typeof manifest.restoredFrom.at === "string"))
  );
}

function normalizeLegacyIcon(manifest: ProjectManifest): ProjectManifest {
  return manifest.icon.startsWith("ic:")
    ? { ...manifest, icon: "iconoven:folder-open" }
    : manifest;
}
