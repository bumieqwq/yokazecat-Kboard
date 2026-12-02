import { createReadStream } from "node:fs";
import { constants } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, lstat, readFile, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { DomainError, type ProjectManifest } from "@kboard/shared";
import type { WorkspacePaths } from "../infra/workspace.js";
import { sha256File } from "../infra/hash.js";
import type { RegistryRepo } from "./registry-repo.js";

const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/;
const BACKUP_PATTERN = /^[a-z0-9-]{1,64}-\d{8}-\d{6}-[a-f0-9]{8}\.kbkp\.zip$/;

export interface StoredBackup {
  projectId?: string;
  name: string;
  path: string;
  size: number;
  manifest: Record<string, unknown> | null;
  archiveSha256: string | null;
  verified: boolean;
  modifiedAt: string;
}

/** 项目备份文件的路径边界、快照和目录操作。 */
export class BackupStore {
  public constructor(
    private readonly paths: WorkspacePaths,
    private readonly registry: RegistryRepo,
  ) {}

  public async projectDirectory(
    projectId: string,
  ): Promise<{ path: string; slug: string }> {
    const record = this.registry.get(projectId);
    if (!record || record.state === "missing")
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
    const match = /^projects\/([a-z0-9-]{1,64})$/.exec(record.path);
    const slug = match?.[1];
    if (!slug || !SLUG_PATTERN.test(slug))
      throw new DomainError("PROJECT_NOT_FOUND", "项目路径无效", {
        field: "path",
      });
    const projectPath = resolve(this.paths.root, record.path);
    if (!projectPath.startsWith(`${this.paths.projectsRoot}${sep}`))
      throw new DomainError("BACKUP_INVALID", "项目路径越界", {
        field: "path",
      });
    let details;
    try {
      details = await lstat(projectPath);
    } catch {
      throw new DomainError("PROJECT_NOT_FOUND", "项目目录不存在", {
        field: "path",
      });
    }
    if (!details.isDirectory() || details.isSymbolicLink())
      throw new DomainError("BACKUP_INVALID", "项目目录无效", {
        field: "path",
      });
    return { path: projectPath, slug };
  }

  public async createSnapshot(
    projectId: string,
    destination: string,
  ): Promise<void> {
    const project = await this.projectDirectory(projectId);
    const target = resolve(destination);
    const workingPrefix = join(project.path, "backups", ".working-");
    if (
      !target.startsWith(workingPrefix) ||
      target.includes("\0") ||
      /[\u0000-\u001f\u007f]/.test(target)
    )
      throw new DomainError("BACKUP_INVALID", "快照路径无效", {
        field: "path",
      });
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

  public async prepareWorkDirectory(
    projectId: string,
  ): Promise<{ projectPath: string; directory: string; slug: string }> {
    const project = await this.projectDirectory(projectId);
    const backupDirectory = await this.backupDirectory(project.path);
    const directory = join(backupDirectory, `.working-${randomUUID()}`);
    await mkdir(directory, { recursive: true });
    return { projectPath: project.path, directory, slug: project.slug };
  }

  public async list(projectId: string): Promise<StoredBackup[]> {
    const project = await this.projectDirectory(projectId);
    const directory = await this.backupDirectory(project.path);
    const entries = await readdir(directory, { withFileTypes: true });
    const results: StoredBackup[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !BACKUP_PATTERN.test(entry.name)) continue;
      const path = join(directory, entry.name);
      const details = await lstat(path);
      let manifest: Record<string, unknown> | null = null;
      let archiveSha256: string | null = null;
      try {
        const sidecar = await this.readSidecar(`${path}.manifest.json`);
        manifest = sidecar?.manifest ?? null;
        archiveSha256 = sidecar?.archiveSha256 ?? null;
      } catch (error: unknown) {
        if (!isMissing(error) && !(error instanceof SyntaxError)) throw error;
      }
      results.push({
        name: entry.name,
        path,
        size: details.size,
        manifest,
        archiveSha256,
        verified: manifest !== null && archiveSha256 !== null,
        modifiedAt: details.mtime.toISOString(),
      });
    }
    return results.sort((left, right) =>
      right.modifiedAt.localeCompare(left.modifiedAt),
    );
  }

  public async readSidecar(
    filename: string,
  ): Promise<{ manifest: Record<string, unknown>; archiveSha256: string } | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(filename, "utf8"));
      return isSidecar(parsed) ? parsed : null;
    } catch (error: unknown) {
      if (isMissing(error) || error instanceof SyntaxError) return null;
      throw error;
    }
  }

  public async resolveBackup(projectId: string, name: string): Promise<string> {
    const project = await this.projectDirectory(projectId);
    if (!BACKUP_PATTERN.test(name)) throw notFound();
    const backupDirectory = await this.backupDirectory(project.path);
    const path = resolve(backupDirectory, name);
    if (!path.startsWith(`${backupDirectory}${sep}`)) throw notFound();
    try {
      const details = await lstat(path);
      if (!details.isFile() || details.isSymbolicLink()) throw notFound();
    } catch {
      throw notFound();
    }
    return path;
  }

  public async remove(projectId: string, name: string): Promise<void> {
    const path = await this.resolveBackup(projectId, name);
    await rm(path, { force: true });
    await rm(`${path}.manifest.json`, { force: true });
  }

  public async writeManifestSidecar(
    projectId: string,
    name: string,
    manifest: object,
  ): Promise<void> {
    const path = await this.resolveBackup(projectId, name);
    const archiveSha256 = await sha256File(path);
    await writeFile(
      `${path}.manifest.json`,
      `${JSON.stringify({ manifest, archiveSha256 }, null, 2)}\n`,
      { flag: "wx" },
    );
  }

  public async commitBackup(
    projectId: string,
    temporary: string,
    name: string,
  ): Promise<string> {
    const project = await this.projectDirectory(projectId);
    if (!BACKUP_PATTERN.test(name))
      throw new DomainError("BACKUP_INVALID", "备份名称无效", {
        field: "name",
      });
    const target = join(await this.backupDirectory(project.path), name);
    await rename(temporary, target);
    return target;
  }

  public async attachmentFiles(
    projectId: string,
  ): Promise<Array<{ name: string; filename: string }>> {
    const project = await this.projectDirectory(projectId);
    const root = join(project.path, "attachments");
    const results: Array<{ name: string; filename: string }> = [];
    try {
      const details = await lstat(root);
      if (!details.isDirectory() || details.isSymbolicLink()) return results;
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      )
        return results;
      throw error;
    }
    await collectFiles(root, root, results);
    return results;
  }

  public async copyBackupsTo(
    projectId: string,
    destination: string,
  ): Promise<void> {
    const project = await this.projectDirectory(projectId);
    const target = resolve(destination);
    if (
      !target.startsWith(`${this.paths.projectsRoot}${sep}`) ||
      target === project.path
    )
      throw new DomainError("BACKUP_INVALID", "恢复暂存路径无效", {
        field: "path",
      });
    const sourceDirectory = await this.backupDirectory(project.path);
    const targetDirectory = join(target, "backups");
    await mkdir(targetDirectory, { recursive: false });
    const entries = await readdir(sourceDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !BACKUP_PATTERN.test(entry.name)) continue;
      const source = join(sourceDirectory, entry.name);
      const details = await lstat(source);
      if (details.isFile() && !details.isSymbolicLink())
        await copyFile(
          source,
          join(targetDirectory, entry.name),
          constants.COPYFILE_EXCL,
        );
      const sidecar = `${source}.manifest.json`;
      try {
        await copyFile(
          sidecar,
          join(targetDirectory, `${entry.name}.manifest.json`),
          constants.COPYFILE_EXCL,
        );
      } catch (error: unknown) {
        if (!isMissing(error)) throw error;
      }
    }
  }

  private async backupDirectory(projectPath: string): Promise<string> {
    const directory = join(projectPath, "backups");
    try {
      const details = await lstat(directory);
      if (!details.isDirectory() || details.isSymbolicLink())
        throw new DomainError("BACKUP_INVALID", "备份目录无效", {
          field: "backups",
        });
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      )
        await mkdir(directory, { recursive: false });
      else throw error;
    }
    return directory;
  }

  public async readManifest(directory: string): Promise<ProjectManifest> {
    const file = resolve(directory, "project.json");
    if (!file.startsWith(`${resolve(directory)}${sep}`))
      throw new DomainError("BACKUP_INVALID", "清单路径无效", {
        field: "project.json",
      });
    const chunks: Buffer[] = [];
    for await (const chunk of createReadStream(file))
      chunks.push(chunk as Buffer);
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!isProjectManifest(parsed))
      throw new DomainError("BACKUP_INVALID", "项目清单无效", {
        field: "project.json",
      });
    return parsed;
  }
}

async function collectFiles(
  root: string,
  current: string,
  results: Array<{ name: string; filename: string }>,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(current, { withFileTypes: true });
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return;
    throw error;
  }
  for (const entry of entries) {
    const filename = join(current, entry.name);
    if (entry.isDirectory()) await collectFiles(root, filename, results);
    else if (entry.isFile() && (await lstat(filename)).isFile())
      results.push({
        name: `attachments/${filename.slice(root.length + 1).replace(/\\/g, "/")}`,
        filename,
      });
  }
}

function isProjectManifest(value: unknown): value is ProjectManifest {
  if (typeof value !== "object" || value === null) return false;
  const manifest = value as Record<string, unknown>;
  const git = manifest.git;
  return (
    typeof manifest.id === "string" &&
    typeof manifest.name === "string" &&
    typeof manifest.slug === "string" &&
    typeof manifest.icon === "string" &&
    typeof manifest.color === "string" &&
    Number.isInteger(manifest.schemaVersion) &&
    typeof manifest.createdAt === "string" &&
    (manifest.keyPrefix === undefined ||
      (typeof manifest.keyPrefix === "string" &&
        /^[A-Z]{1,6}$/.test(manifest.keyPrefix))) &&
    typeof git === "object" &&
    git !== null &&
    "enabled" in git &&
    typeof git.enabled === "boolean" &&
    "repoPath" in git &&
    (git.repoPath === null || typeof git.repoPath === "string") &&
    (manifest.restoredFrom === undefined ||
      (typeof manifest.restoredFrom === "object" && manifest.restoredFrom !== null &&
        "projectId" in manifest.restoredFrom && typeof manifest.restoredFrom.projectId === "string" &&
        "backupName" in manifest.restoredFrom && typeof manifest.restoredFrom.backupName === "string" &&
        "at" in manifest.restoredFrom && typeof manifest.restoredFrom.at === "string"))
  );
}

function notFound(): DomainError {
  return new DomainError("BACKUP_NOT_FOUND", "备份不存在", { field: "name" });
}

function isSidecar(value: unknown): value is {
  manifest: Record<string, unknown>;
  archiveSha256: string;
} {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.manifest === "object" &&
    record.manifest !== null &&
    !Array.isArray(record.manifest) &&
    typeof record.archiveSha256 === "string" &&
    /^[a-f0-9]{64}$/.test(record.archiveSha256)
  );
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
