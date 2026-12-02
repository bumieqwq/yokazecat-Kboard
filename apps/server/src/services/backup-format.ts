import { stat } from "node:fs/promises";
import Database from "better-sqlite3";
import { DomainError, type ProjectManifest } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import { CURRENT_SCHEMA_VERSION } from "../repos/project-db.js";

export interface BackupManifest {
  format: "kboard-backup";
  formatVersion: number;
  appVersion: string;
  schemaVersion: number;
  project: { id: string; name: string; slug: string; keyPrefix: string };
  exportedAt: string;
  exportedBy: string;
  options: { includeAttachments: boolean };
  counts: Record<string, number>;
  files: Array<{ path: string; size: number; sha256: string }>;
}

export async function createBackupManifest(
  project: ProjectManifest,
  counts: Record<string, number>,
  includeAttachments: boolean,
  exportedBy: string,
  exportedAt: string,
  entries: Array<{ path: string; filename: string }>,
  appVersion: string,
): Promise<BackupManifest> {
  const files = await Promise.all(
    entries.map(async (entry) => ({
      path: entry.path,
      size: (await stat(entry.filename)).size,
      sha256: await sha256File(entry.filename),
    })),
  );
  return {
    format: "kboard-backup",
    formatVersion: 1,
    appVersion,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    project: {
      id: project.id,
      name: project.name,
      slug: project.slug,
      keyPrefix: project.keyPrefix ?? "KB",
    },
    exportedAt,
    exportedBy,
    options: { includeAttachments },
    counts,
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
  };
}

export function inspectDatabase(filename: string): Record<string, number> {
  const database = new Database(filename, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    if (database.pragma("integrity_check", { simple: true }) !== "ok")
      throw new DomainError("BACKUP_INVALID", "项目库完整性检查失败", {
        field: "project.db",
      });
    const foreignKeys = database.pragma("foreign_key_check") as unknown[];
    if (foreignKeys.length > 0)
      throw new DomainError("BACKUP_INVALID", "项目库外键检查失败", {
        field: "project.db",
      });
    return countDatabase(database);
  } finally {
    database.close();
  }
}

export function countDatabase(
  database: Database.Database,
): Record<string, number> {
  return {
    items: tableCount(database, "items"),
    comments: tableCount(database, "comments"),
    labels: tableCount(database, "labels"),
    checklistItems: tableCount(database, "checklist_items"),
    activities: tableCount(database, "activities"),
    attachments: 0,
  };
}

export function isBackupManifest(value: unknown): value is BackupManifest {
  if (typeof value !== "object" || value === null) return false;
  const manifest = value as Record<string, unknown>;
  const project = manifest.project;
  const options = manifest.options;
  const counts = manifest.counts;
  return (
    manifest.format === "kboard-backup" &&
    typeof manifest.formatVersion === "number" &&
    typeof manifest.schemaVersion === "number" &&
    typeof manifest.appVersion === "string" &&
    typeof manifest.exportedAt === "string" &&
    typeof manifest.exportedBy === "string" &&
    typeof project === "object" &&
    project !== null &&
    "id" in project &&
    typeof project.id === "string" &&
    "name" in project &&
    typeof project.name === "string" &&
    "slug" in project &&
    typeof project.slug === "string" &&
    typeof options === "object" &&
    options !== null &&
    "includeAttachments" in options &&
    typeof options.includeAttachments === "boolean" &&
    isCounts(counts) &&
    Array.isArray(manifest.files) &&
    manifest.files.every(isBackupFile)
  );
}

function isCounts(value: unknown): value is Record<string, number> {
  if (typeof value !== "object" || value === null) return false;
  const counts = value as Record<string, unknown>;
  return [
    "items",
    "comments",
    "labels",
    "checklistItems",
    "activities",
    "attachments",
  ].every((key) => typeof counts[key] === "number");
}

function isBackupFile(
  value: unknown,
): value is BackupManifest["files"][number] {
  if (typeof value !== "object" || value === null) return false;
  const file = value as Record<string, unknown>;
  return (
    typeof file.path === "string" &&
    Number.isInteger(file.size) &&
    typeof file.sha256 === "string"
  );
}

export function formatTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "")
    .replace("T", "-");
}

export function tokenInvalid(): DomainError {
  return new DomainError("RESTORE_TOKEN_INVALID", "恢复令牌无效或已过期", {
    field: "token",
  });
}

export function normalizeFailure(error: unknown, message: string): DomainError {
  return error instanceof DomainError
    ? error
    : new DomainError("INTERNAL_ERROR", message, { field: "backup" });
}

function tableCount(database: Database.Database, table: string): number {
  const row = database
    .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
    .get() as { count: number };
  return row.count;
}
