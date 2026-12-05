import { copyFile, lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { DomainError } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import type { BackupStore } from "./backup-store.js";
import type { StoredBackup } from "./backup-store.js";

const BACKUP_PATTERN = /^[a-z0-9-]{1,64}-\d{8}-\d{6}-[a-f0-9]{8}\.kbkp\.zip$/;
const PROJECT_ID_PATTERN = /^p_[0-9A-HJKMNP-TV-Z]{26}$/;

export class VaultStore {
  public constructor(
    private readonly paths: WorkspacePaths,
    private readonly backups: BackupStore,
  ) {}

  public async copyBackup(projectId: string, name: string): Promise<void> {
    const source = await this.backups.resolveBackup(projectId, name);
    const directory = await this.projectDirectory(projectId, true);
    if (!directory) throw notFound();
    const target = join(directory, name);
    const sourceSidecar = `${source}.manifest.json`;
    const targetSidecar = `${target}.manifest.json`;
    const temporary = join(directory, `${name}.tmp-${randomUUID()}`);
    const temporarySidecar = `${temporary}.manifest.json`;
    try {
      if (await exists(target)) {
        if (await sha256File(source) !== await sha256File(target)) throw invalidBackup();
        return;
      }
      await copyFile(source, temporary);
      await copyFile(sourceSidecar, temporarySidecar);
      if (await exists(target)) {
        if (await sha256File(source) !== await sha256File(target)) throw invalidBackup();
        return;
      }
      await rename(temporary, target);
      await rename(temporarySidecar, targetSidecar);
    } finally {
      await rm(temporary, { force: true });
      await rm(temporarySidecar, { force: true });
    }
  }

  public async list(projectId?: string): Promise<StoredBackup[]> {
    let ids: string[];
    if (projectId !== undefined) {
      validateProjectId(projectId);
      ids = [projectId];
    } else {
      try {
        ids = (await readdir(join(this.paths.root, "_backups"), { withFileTypes: true }))
          .filter((entry) => entry.isDirectory() && PROJECT_ID_PATTERN.test(entry.name))
          .map((entry) => entry.name);
      } catch (error: unknown) {
        if (!isMissing(error)) throw error;
        ids = [];
      }
    }
    const results: StoredBackup[] = [];
    for (const id of ids) {
      const directory = await this.projectDirectory(id, false);
      if (!directory) continue;
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !BACKUP_PATTERN.test(entry.name)) continue;
        const filename = join(directory, entry.name);
        const details = await lstat(filename);
        const sidecar = await this.backups.readSidecar(`${filename}.manifest.json`);
        results.push({ projectId: id, name: entry.name, path: filename, size: details.size,
          manifest: sidecar?.manifest ?? null, archiveSha256: sidecar?.archiveSha256 ?? null,
          verified: sidecar !== null, modifiedAt: details.mtime.toISOString() });
      }
    }
    return results.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt));
  }

  public async resolveBackup(projectId: string, name: string): Promise<string> {
    const directory = await this.projectDirectory(projectId, false);
    if (!directory || !BACKUP_PATTERN.test(name)) throw notFound();
    const filename = resolve(directory, name);
    if (!filename.startsWith(`${directory}${sep}`)) throw notFound();
    try {
      const details = await lstat(filename);
      if (!details.isFile() || details.isSymbolicLink()) throw notFound();
    } catch {
      throw notFound();
    }
    return filename;
  }

  public async expectedHash(projectId: string, name: string): Promise<string | undefined> {
    const filename = await this.resolveBackup(projectId, name);
    return (await this.backups.readSidecar(`${filename}.manifest.json`))?.archiveSha256;
  }

  public async remove(projectId: string, name: string): Promise<void> {
    const filename = await this.resolveBackup(projectId, name);
    await rm(filename, { force: true });
    await rm(`${filename}.manifest.json`, { force: true });
  }

  public async retain(projectId: string, keep: number): Promise<void> {
    const entries = await this.list(projectId);
    await Promise.all(entries.slice(keep).map((entry) => this.remove(projectId, entry.name)));
  }

  public async removeProject(projectId: string): Promise<boolean> {
    const directory = await this.projectDirectory(projectId, false);
    if (!directory) return false;
    await rm(directory, { recursive: true, force: true });
    return true;
  }

  private async projectDirectory(projectId: string, create: boolean): Promise<string | undefined> {
    validateProjectId(projectId);
    const root = join(this.paths.root, "_backups");
    const directory = resolve(root, projectId);
    if (!directory.startsWith(`${resolve(root)}${sep}`)) throw notFound();
    if (create) await mkdir(directory, { recursive: true });
    try {
      const details = await lstat(directory);
      if (!details.isDirectory() || details.isSymbolicLink()) throw notFound();
      return directory;
    } catch (error: unknown) {
      if (isMissing(error) && !create) return undefined;
      throw error;
    }
  }
}

function validateProjectId(projectId: string): void {
  if (!PROJECT_ID_PATTERN.test(projectId)) throw notFound();
}

function notFound(): DomainError {
  return new DomainError("VAULT_BACKUP_NOT_FOUND", "保险库备份不存在", { field: "name" });
}

function invalidBackup(): DomainError {
  return new DomainError("BACKUP_INVALID", "保险库已存在同名但内容不同的备份", { field: "name" });
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error: unknown) {
    if (isMissing(error)) return false;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
