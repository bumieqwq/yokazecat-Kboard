import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import type { BackupStore } from "./backup-store.js";

export const WORKSPACE_BACKUP_PATTERN =
  /^kboard-full-\d{8}-\d{6}-[a-f0-9]{8}\.kbwkp\.zip$/;

const PRE_RESTORE_LIMIT = 3;

export interface StoredWorkspaceBackup {
  name: string;
  path: string;
  size: number;
  manifest: Record<string, unknown> | null;
  archiveSha256: string | null;
  verified: boolean;
  modifiedAt: string;
}

/** 工作区全量备份的文件边界、热快照与恢复目录操作。 */
export class WorkspaceBackupStore {
  public constructor(
    private readonly paths: WorkspacePaths,
    private readonly registryDb: Database.Database,
    private readonly backupStore: BackupStore,
  ) {}

  public async prepareWorkDirectory(): Promise<string> {
    const root = await this.ensureRootDirectory();
    const directory = join(root, `.working-${randomUUID()}`);
    await mkdir(directory, { recursive: true });
    return directory;
  }

  public async createRegistrySnapshot(destination: string): Promise<void> {
    const target = this.assertInsideWorking(destination);
    const escapedPath = target.replace(/'/g, "''");
    this.registryDb.exec(`VACUUM INTO '${escapedPath}'`);
  }

  public async createProjectSnapshot(projectId: string, destination: string): Promise<void> {
    const target = this.assertInsideWorking(destination);
    const project = await this.backupStore.projectDirectory(projectId);
    const source = new Database(join(project.path, "project.db"), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      const escapedPath = target.replace(/'/g, "''");
      source.exec(`VACUUM INTO '${escapedPath}'`);
    } finally {
      source.close();
    }
  }

  public async readWorkspaceJson(nowIso: string): Promise<string> {
    const filename = join(this.paths.root, "workspace.json");
    try {
      const content = await readFile(filename, "utf8");
      JSON.parse(content);
      return content.endsWith("\n") ? content : `${content}\n`;
    } catch {
      return `${JSON.stringify({ name: "Workspace", createdAt: nowIso }, null, 2)}\n`;
    }
  }

  public async commitBackup(temporary: string, name: string): Promise<string> {
    if (!WORKSPACE_BACKUP_PATTERN.test(name)) {
      throw new DomainError("BACKUP_INVALID", "全量备份文件名无效", { field: "name" });
    }
    const root = await this.ensureRootDirectory();
    const target = join(root, name);
    await rename(temporary, target);
    return target;
  }

  public async writeManifestSidecar(name: string, manifest: object): Promise<void> {
    const { path } = await this.resolveBackup(name);
    const archiveSha256 = await sha256File(path);
    await writeFile(
      `${path}.manifest.json`,
      `${JSON.stringify({ manifest, archiveSha256 }, null, 2)}\n`,
      { flag: "wx" },
    );
  }

  public async list(): Promise<StoredWorkspaceBackup[]> {
    const root = await this.ensureRootDirectory();
    const entries = await readdir(root, { withFileTypes: true });
    const results: StoredWorkspaceBackup[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !WORKSPACE_BACKUP_PATTERN.test(entry.name)) continue;
      const path = join(root, entry.name);
      const details = await lstat(path);
      const sidecar = await this.backupStore.readSidecar(`${path}.manifest.json`);
      results.push({
        name: entry.name,
        path,
        size: details.size,
        manifest: sidecar?.manifest ?? null,
        archiveSha256: sidecar?.archiveSha256 ?? null,
        verified: sidecar !== null,
        modifiedAt: details.mtime.toISOString(),
      });
    }
    return results.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt));
  }

  public async resolveBackup(name: string): Promise<{ path: string; size: number }> {
    if (!WORKSPACE_BACKUP_PATTERN.test(name)) throw notFound();
    const root = await this.ensureRootDirectory();
    const path = resolve(root, name);
    if (!path.startsWith(`${resolve(root)}${sep}`)) throw notFound();
    try {
      const details = await lstat(path);
      if (!details.isFile() || details.isSymbolicLink()) throw notFound();
      return { path, size: details.size };
    } catch {
      throw notFound();
    }
  }

  public async remove(name: string): Promise<void> {
    const { path } = await this.resolveBackup(name);
    await rm(path, { force: true });
    await rm(`${path}.manifest.json`, { force: true });
  }

  public async expectedHash(name: string): Promise<string | undefined> {
    const { path } = await this.resolveBackup(name);
    return (await this.backupStore.readSidecar(`${path}.manifest.json`))?.archiveSha256;
  }

  public async prunePreviousProjects(): Promise<void> {
    const entries = await readdir(this.paths.root, { withFileTypes: true });
    const previous = entries
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(".projects.pre-restore-"))
      .sort((left, right) => right.name.localeCompare(left.name));
    await Promise.all(
      previous
        .slice(PRE_RESTORE_LIMIT)
        .map((entry) =>
          rm(join(this.paths.root, entry.name), { recursive: true, force: true }),
        ),
    );
  }

  /** 在单事务内从备份 registry.db 快照恢复项目注册表、设置与跨项目显式连线。 */
  public replaceRegistryTablesFromSnapshot(snapshotDbPath: string): void {
    const source = new Database(snapshotDbPath, { readonly: true, fileMustExist: true });
    try {
      const projects = source
        .prepare("SELECT id, path, name, state, created_at, last_opened_at FROM projects")
        .all() as Array<{
        id: string;
        path: string;
        name: string;
        state: string;
        created_at: string;
        last_opened_at: string | null;
      }>;
      const settings = source
        .prepare("SELECT key, value FROM settings")
        .all() as Array<{ key: string; value: string }>;

      const hasWorkspaceLinks = Boolean(
        source
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_links'")
          .get(),
      );
      const workspaceLinks = hasWorkspaceLinks
        ? (source
            .prepare(
              `SELECT id, source_type, source_project_id, source_item_key,
                      target_type, target_project_id, target_item_key,
                      kind, note, created_at
               FROM workspace_links`,
            )
            .all() as Array<{
            id: string;
            source_type: string;
            source_project_id: string;
            source_item_key: string;
            target_type: string;
            target_project_id: string;
            target_item_key: string;
            kind: string;
            note: string;
            created_at: string;
          }>)
        : [];

      this.registryDb.transaction(() => {
        this.registryDb.prepare("DELETE FROM workspace_links").run();
        this.registryDb.prepare("DELETE FROM projects").run();
        this.registryDb.prepare("DELETE FROM settings").run();

        const insertProject = this.registryDb.prepare(
          `INSERT INTO projects(id, path, name, state, created_at, last_opened_at)
           VALUES(@id, @path, @name, @state, @created_at, @last_opened_at)`,
        );
        for (const row of projects) {
          insertProject.run(row);
        }

        const insertSetting = this.registryDb.prepare(
          "INSERT INTO settings(key, value) VALUES(@key, @value)",
        );
        for (const row of settings) {
          insertSetting.run(row);
        }

        const insertLink = this.registryDb.prepare(
          `INSERT INTO workspace_links(
             id, source_type, source_project_id, source_item_key,
             target_type, target_project_id, target_item_key,
             kind, note, created_at
           ) VALUES(
             @id, @source_type, @source_project_id, @source_item_key,
             @target_type, @target_project_id, @target_item_key,
             @kind, @note, @created_at
           )`,
        );
        for (const row of workspaceLinks) {
          insertLink.run(row);
        }
      }).immediate();
    } finally {
      source.close();
    }
  }

  private assertInsideWorking(destination: string): string {
    const target = resolve(destination);
    const workingPrefix = join(resolve(this.paths.workspaceBackupsRoot), ".working-");
    if (
      !target.startsWith(workingPrefix) ||
      target.includes("\0") ||
      /[\u0000-\u001f\u007f]/.test(target)
    ) {
      throw new DomainError("BACKUP_INVALID", "全量备份快照路径无效", { field: "path" });
    }
    return target;
  }

  private async ensureRootDirectory(): Promise<string> {
    const root = this.paths.workspaceBackupsRoot;
    try {
      const details = await lstat(root);
      if (!details.isDirectory() || details.isSymbolicLink()) {
        throw new DomainError("BACKUP_INVALID", "全量备份目录无效", {
          field: "_workspace_backups",
        });
      }
    } catch (error: unknown) {
      if (isMissing(error)) {
        await mkdir(root, { recursive: true });
      } else {
        throw error;
      }
    }
    return root;
  }
}

function notFound(): DomainError {
  return new DomainError("BACKUP_NOT_FOUND", "全量备份不存在", { field: "name" });
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
