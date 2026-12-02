import { randomUUID } from "node:crypto";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DomainError } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import { extractZip, validateEntryName } from "../infra/zip.js";
import type { BackupStore } from "../repos/backup-store.js";
import {
  inspectDatabase,
  isBackupManifest,
  type BackupManifest,
} from "./backup-format.js";

const PRE_RESTORE_LIMIT = 3;

export class BackupVerifier {
  public constructor(private readonly store: BackupStore) {}

  public async inspectArchive(
    archive: string,
    projectId: string,
    requireRegisteredProject = true,
  ): Promise<{ manifest: BackupManifest; archiveHash: string }> {
    const directory = join(tmpdir(), `kboard-verify-${randomUUID()}`);
    try {
      const names = await extractZip(archive, directory);
      const raw = await readFile(join(directory, "manifest.json"), "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!isBackupManifest(parsed))
        throw invalid("备份清单无效", "manifest.json");
      if (
        parsed.format !== "kboard-backup" ||
        parsed.formatVersion !== 1 ||
        parsed.project.id !== projectId
      )
        throw invalid("备份格式或项目标识不匹配", "manifest.json");
      await this.verifyProjectManifest(directory, parsed, projectId, requireRegisteredProject);
      await this.verifyFiles(directory, names, parsed);
      inspectDatabase(join(directory, "project.db"));
      return { manifest: parsed, archiveHash: await sha256File(archive) };
    } catch (error: unknown) {
      if (error instanceof DomainError) throw error;
      throw invalid("备份无法校验", "backup");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  public async prunePrevious(projectPath: string, slug: string): Promise<void> {
    const entries = await readdir(projectPath, { withFileTypes: true });
    const previous = entries
      .filter(
        (entry) =>
          entry.isDirectory() && entry.name.startsWith(`${slug}.pre-restore-`),
      )
      .sort((left, right) => right.name.localeCompare(left.name));
    await Promise.all(
      previous
        .slice(PRE_RESTORE_LIMIT)
        .map((entry) =>
          rm(join(projectPath, entry.name), { recursive: true, force: true }),
        ),
    );
  }

  public async lastAutomaticBackupAt(
    projectId: string,
  ): Promise<string | null> {
    const entries = await this.store.list(projectId);
    for (const entry of entries) {
      if (
        entry.verified &&
        entry.manifest?.exportedBy === "auto" &&
        typeof entry.manifest.exportedAt === "string"
      )
        return entry.manifest.exportedAt;
    }
    return null;
  }

  private async verifyProjectManifest(
    directory: string,
    manifest: BackupManifest,
    projectId: string,
    requireRegisteredProject: boolean,
  ): Promise<void> {
    const projectManifest = await this.store.readManifest(directory);
    const currentProject = requireRegisteredProject
      ? await this.store.projectDirectory(projectId)
      : undefined;
    if (
      projectManifest.id !== projectId ||
      (currentProject !== undefined && projectManifest.slug !== currentProject.slug) ||
      projectManifest.name !== manifest.project.name ||
      projectManifest.slug !== manifest.project.slug
    )
      throw invalid("项目清单与备份元数据不一致", "project.json");
  }

  private async verifyFiles(
    directory: string,
    names: string[],
    manifest: BackupManifest,
  ): Promise<void> {
    const declared = new Set<string>();
    for (const item of manifest.files) {
      validateEntryName(item.path);
      if (
        item.path === "manifest.json" ||
        declared.has(item.path) ||
        !names.includes(item.path) ||
        !Number.isInteger(item.size) ||
        item.size < 0 ||
        !/^[a-f0-9]{64}$/.test(item.sha256)
      )
        throw invalid("备份文件清单无效", "manifest.json");
      declared.add(item.path);
      const path = join(directory, ...item.path.split("/"));
      const actualHash = await sha256File(path);
      const details = await stat(path);
      if (details.size !== item.size || actualHash !== item.sha256)
        throw new DomainError("BACKUP_HASH_MISMATCH", "备份文件哈希不匹配", {
          field: item.path,
        });
    }
    const actualFiles = names.filter((name) => name !== "manifest.json");
    if (
      declared.size !== actualFiles.length ||
      actualFiles.some((name) => !declared.has(name))
    )
      throw invalid("备份清单与文件不一致", "manifest.json");
  }
}

function invalid(message: string, field: string): DomainError {
  return new DomainError("BACKUP_INVALID", message, { field });
}
