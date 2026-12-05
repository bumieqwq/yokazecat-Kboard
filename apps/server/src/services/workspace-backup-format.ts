import { randomUUID } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import {
  DomainError,
  type WorkspaceBackupProjectEntryDto,
  type WorkspaceBackupSkippedProjectDto,
  type WorkspaceBackupSummaryDto,
} from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import {
  extractZip,
  validateEntryName,
  WORKSPACE_ZIP_POLICY,
} from "../infra/zip.js";
import type { BackupStore } from "../repos/backup-store.js";
import { inspectDatabase } from "./backup-format.js";

export interface WorkspaceBackupManifest {
  format: "kboard-workspace-backup";
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  options: { includeAttachments: boolean };
  summary: WorkspaceBackupSummaryDto;
  projects: WorkspaceBackupProjectEntryDto[];
  skippedProjects: WorkspaceBackupSkippedProjectDto[];
  files: Array<{ path: string; size: number; sha256: string }>;
}

export function computeWorkspaceSummary(
  projects: readonly WorkspaceBackupProjectEntryDto[],
  skippedMissingCount: number,
): WorkspaceBackupSummaryDto {
  let activeProjectCount = 0;
  let archivedProjectCount = 0;
  let totalItems = 0;
  let totalComments = 0;
  let totalLabels = 0;
  let totalChecklistItems = 0;
  let totalActivities = 0;
  let totalAttachments = 0;

  for (const project of projects) {
    if (project.state === "archived") archivedProjectCount += 1;
    else activeProjectCount += 1;
    totalItems += project.counts.items ?? 0;
    totalComments += project.counts.comments ?? 0;
    totalLabels += project.counts.labels ?? 0;
    totalChecklistItems += project.counts.checklistItems ?? 0;
    totalActivities += project.counts.activities ?? 0;
    totalAttachments += project.counts.attachments ?? 0;
  }

  return {
    projectCount: projects.length,
    activeProjectCount,
    archivedProjectCount,
    skippedMissingCount,
    totalItems,
    totalComments,
    totalLabels,
    totalChecklistItems,
    totalActivities,
    totalAttachments,
  };
}

export async function createWorkspaceBackupManifest(input: {
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  includeAttachments: boolean;
  projects: WorkspaceBackupProjectEntryDto[];
  skippedProjects: WorkspaceBackupSkippedProjectDto[];
  entries: Array<{ path: string; filename: string }>;
}): Promise<WorkspaceBackupManifest> {
  const files = await Promise.all(
    input.entries.map(async (entry) => ({
      path: entry.path,
      size: (await stat(entry.filename)).size,
      sha256: await sha256File(entry.filename),
    })),
  );
  return {
    format: "kboard-workspace-backup",
    formatVersion: 1,
    appVersion: input.appVersion,
    exportedAt: input.exportedAt,
    exportedBy: input.exportedBy,
    options: { includeAttachments: input.includeAttachments },
    summary: computeWorkspaceSummary(input.projects, input.skippedProjects.length),
    projects: input.projects,
    skippedProjects: input.skippedProjects,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
  };
}

export function inspectRegistryDatabase(filename: string): void {
  const database = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    if (database.pragma("integrity_check", { simple: true }) !== "ok") {
      throw new DomainError("BACKUP_INVALID", "注册表库 registry.db 完整性检查失败", {
        field: "registry.db",
      });
    }
    const table = database
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='projects'")
      .get();
    if (!table) {
      throw new DomainError("BACKUP_INVALID", "注册表库缺少 projects 表", {
        field: "registry.db",
      });
    }
  } finally {
    database.close();
  }
}

export function readProjectSchemaVersion(filename: string): number {
  const database = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    return Number(database.pragma("user_version", { simple: true }));
  } finally {
    database.close();
  }
}

export async function inspectWorkspaceArchive(
  archivePath: string,
  backupStore: BackupStore,
): Promise<{ manifest: WorkspaceBackupManifest; archiveHash: string }> {
  const directory = join(tmpdir(), `kboard-ws-verify-${randomUUID()}`);
  try {
    const names = await extractZip(archivePath, directory, WORKSPACE_ZIP_POLICY);
    const raw = await readFile(join(directory, "manifest.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!isWorkspaceBackupManifest(parsed) || parsed.formatVersion !== 1) {
      throw invalid("全量备份清单无效", "manifest.json");
    }

    await verifyWorkspaceFiles(directory, names, parsed);
    inspectRegistryDatabase(join(directory, "registry.db"));

    const seenSlugs = new Set<string>();
    const seenIds = new Set<string>();
    for (const project of parsed.projects) {
      if (seenSlugs.has(project.slug) || seenIds.has(project.id)) {
        throw invalid("全量备份清单包含重复项目", "manifest.json");
      }
      seenSlugs.add(project.slug);
      seenIds.add(project.id);

      const projectDir = join(directory, "projects", project.slug);
      const manifest = await backupStore.readManifest(projectDir);
      if (manifest.id !== project.id || manifest.slug !== project.slug) {
        throw invalid(`项目 ${project.slug} 清单与全量备份元数据不一致`, "project.json");
      }
      const dbPath = join(projectDir, "project.db");
      inspectDatabase(dbPath);
      const db = new Database(dbPath, { readonly: true, fileMustExist: true });
      try {
        const row = db
          .prepare("SELECT value FROM meta WHERE key = 'project_id'")
          .get() as { value?: unknown } | undefined;
        if (row?.value !== project.id) {
          throw invalid(`项目库 ${project.slug} 标识不一致`, "project.db");
        }
      } finally {
        db.close();
      }
    }

    return {
      manifest: parsed,
      archiveHash: await sha256File(archivePath),
    };
  } catch (error: unknown) {
    if (error instanceof DomainError) throw error;
    throw invalid("全量备份无法校验", "backup");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function verifyWorkspaceFiles(
  directory: string,
  names: string[],
  manifest: WorkspaceBackupManifest,
): Promise<void> {
  const declared = new Set<string>();
  for (const item of manifest.files) {
    validateEntryName(item.path, WORKSPACE_ZIP_POLICY);
    if (
      item.path === "manifest.json" ||
      declared.has(item.path) ||
      !names.includes(item.path) ||
      !Number.isInteger(item.size) ||
      item.size < 0 ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    ) {
      throw invalid("全量备份文件清单无效", "manifest.json");
    }
    declared.add(item.path);
    const fullPath = join(directory, ...item.path.split("/"));
    const actualHash = await sha256File(fullPath);
    const details = await stat(fullPath);
    if (details.size !== item.size || actualHash !== item.sha256) {
      throw new DomainError("BACKUP_HASH_MISMATCH", "备份文件哈希不匹配", {
        field: item.path,
      });
    }
  }
  const actualFiles = names.filter((name) => name !== "manifest.json");
  if (
    declared.size !== actualFiles.length ||
    actualFiles.some((name) => !declared.has(name))
  ) {
    throw invalid("全量备份清单与归档文件不一致", "manifest.json");
  }
}

export function isWorkspaceBackupManifest(
  value: unknown,
): value is WorkspaceBackupManifest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  const options = record.options;
  const summary = record.summary;
  return (
    record.format === "kboard-workspace-backup" &&
    typeof record.formatVersion === "number" &&
    typeof record.appVersion === "string" &&
    typeof record.exportedAt === "string" &&
    typeof record.exportedBy === "string" &&
    typeof options === "object" &&
    options !== null &&
    "includeAttachments" in options &&
    typeof options.includeAttachments === "boolean" &&
    isSummary(summary) &&
    Array.isArray(record.projects) &&
    record.projects.every(isProjectEntry) &&
    Array.isArray(record.skippedProjects) &&
    record.skippedProjects.every(isSkippedProject) &&
    Array.isArray(record.files) &&
    record.files.every(isBackupFile)
  );
}

function isSummary(value: unknown): value is WorkspaceBackupSummaryDto {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return [
    "projectCount",
    "activeProjectCount",
    "archivedProjectCount",
    "skippedMissingCount",
    "totalItems",
    "totalComments",
    "totalLabels",
    "totalChecklistItems",
    "totalActivities",
    "totalAttachments",
  ].every((key) => typeof record[key] === "number");
}

function isProjectEntry(value: unknown): value is WorkspaceBackupProjectEntryDto {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.slug === "string" &&
    (record.state === "active" || record.state === "archived") &&
    typeof record.keyPrefix === "string" &&
    typeof record.schemaVersion === "number" &&
    typeof record.counts === "object" &&
    record.counts !== null
  );
}

function isSkippedProject(value: unknown): value is WorkspaceBackupSkippedProjectDto {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.path === "string" &&
    typeof record.reason === "string"
  );
}

function isBackupFile(
  value: unknown,
): value is WorkspaceBackupManifest["files"][number] {
  if (typeof value !== "object" || value === null) return false;
  const file = value as Record<string, unknown>;
  return (
    typeof file.path === "string" &&
    Number.isInteger(file.size) &&
    typeof file.sha256 === "string"
  );
}

function invalid(message: string, field: string): DomainError {
  return new DomainError("BACKUP_INVALID", message, { field });
}
