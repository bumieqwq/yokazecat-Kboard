import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DomainError, type ProjectManifest, type ProjectRecord } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import { createProjectId } from "../infra/id.js";
import { extractZip } from "../infra/zip.js";
import type { Clock } from "../infra/clock.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { VaultStore } from "../repos/vault-store.js";
import type { ProjectService } from "./project-service.js";
import { countDatabase, tokenInvalid } from "./backup-format.js";
import { BackupVerifier } from "./backup-verifier.js";

const TOKEN_TTL_MS = 5 * 60 * 1000;

interface VaultToken {
  projectId: string;
  name: string;
  archiveHash: string;
  expiresAt: number;
}

export class VaultService {
  private readonly tokens = new Map<string, VaultToken>();
  private readonly verifier: BackupVerifier;

  public constructor(
    private readonly vault: VaultStore,
    private readonly backups: import("../repos/backup-store.js").BackupStore,
    private readonly registry: RegistryRepo,
    private readonly projects: ProjectService,
    private readonly paths: WorkspacePaths,
    private readonly clock: Clock,
  ) {
    this.verifier = new BackupVerifier(backups);
  }

  public async list(projectId?: string): Promise<{ backups: Array<Record<string, unknown>> }> {
    const entries = await this.vault.list(projectId);
    return { backups: entries.map((entry) => {
      const manifest = entry.manifest;
      const projectMeta = manifest?.project && typeof manifest.project === "object"
        ? (manifest.project as Record<string, unknown>)
        : null;
      return {
        projectId: entry.projectId ?? (typeof projectMeta?.id === "string" ? projectMeta.id : projectId),
        name: entry.name,
        slug: typeof projectMeta?.slug === "string" ? projectMeta.slug : null,
        projectName: typeof projectMeta?.name === "string" ? projectMeta.name : null,
        exportedAt: manifest?.exportedAt ?? null,
        counts: manifest?.counts ?? null,
        size: entry.size,
        verified: entry.verified,
      };
    }) };
  }

  public async preview(projectId: string, name: string): Promise<Record<string, unknown>> {
    const archive = await this.vault.resolveBackup(projectId, name);
    const inspected = await this.verifier.inspectArchive(archive, projectId, false);
    if (await this.vault.expectedHash(projectId, name) !== inspected.archiveHash)
      throw new DomainError("BACKUP_HASH_MISMATCH", "保险库备份哈希不匹配", { field: "archive" });
    const source = inspected.manifest.project;
    const token = randomUUID();
    this.tokens.set(token, { projectId, name, archiveHash: inspected.archiveHash,
      expiresAt: this.clock.now().getTime() + TOKEN_TTL_MS });
    const suggestedSlug = await this.projects.suggestAvailableSlug(source.slug);
    return { token,
      manifest: { name: source.name, slug: source.slug, keyPrefix: source.keyPrefix ?? "KB" },
      counts: inspected.manifest.counts,
      suggested: { name: `${source.name} (恢复)`, slug: suggestedSlug },
      conflicts: suggestedSlug === source.slug ? [] : ["slug-taken"] };
  }

  public async restore(
    projectId: string,
    backupName: string,
    token: string,
    requestedName?: string,
    requestedSlug?: string,
  ): Promise<{ projectId: string; slug: string; counts: Record<string, number> }> {
    const stored = this.tokens.get(token);
    this.tokens.delete(token);
    if (!stored || stored.projectId !== projectId || stored.name !== backupName ||
      stored.expiresAt <= this.clock.now().getTime()) throw tokenInvalid();
    const archive = await this.vault.resolveBackup(projectId, backupName);
    if (await sha256File(archive) !== stored.archiveHash) throw tokenInvalid();
    if (await this.vault.expectedHash(projectId, backupName) !== stored.archiveHash)
      throw new DomainError("BACKUP_HASH_MISMATCH", "保险库备份哈希不匹配", { field: "archive" });
    const inspected = await this.verifier.inspectArchive(archive, projectId, false);
    const source = inspected.manifest.project;
    const name = requestedName ?? `${source.name} (恢复)`;
    if (!name.trim() || name.length > 100) throw validation("name");
    const slug = requestedSlug === undefined ? await this.projects.suggestAvailableSlug(source.slug) : await this.validateRequestedSlug(requestedSlug);
    let id = createProjectId(this.clock.now().getTime());
    while (id === projectId) id = createProjectId(this.clock.now().getTime());
    const stage = join(this.paths.projectsRoot, `.restore-${randomUUID()}`);
    const destination = join(this.paths.projectsRoot, slug);
    let moved = false;
    try {
      await extractZip(archive, stage);
      const manifest = await this.backups.readManifest(stage);
      if (manifest.id !== projectId || manifest.slug !== source.slug)
        throw new DomainError("BACKUP_INVALID", "备份项目清单与保险库元数据不一致", { field: "project.json" });
      const now = this.clock.now().toISOString();
      const restored: ProjectManifest = { ...manifest, id, name, slug, createdAt: now,
        restoredFrom: { projectId, backupName, at: now } };
      await writeFile(join(stage, "project.json"), `${JSON.stringify(restored, null, 2)}\n`);
      const database = new Database(join(stage, "project.db"));
      let counts: Record<string, number>;
      try {
        database.pragma("foreign_keys = ON");
        database.transaction(() => {
          const existingId = database.prepare("SELECT value FROM meta WHERE key = 'project_id'").get() as { value?: unknown } | undefined;
          if (existingId?.value !== projectId)
            throw new DomainError("BACKUP_INVALID", "原项目库标识与备份不一致", { field: "project.db" });
          const updated = database.prepare("UPDATE meta SET value = ? WHERE key = 'project_id'").run(id);
          if (updated.changes !== 1)
            throw new DomainError("BACKUP_INVALID", "项目库缺少 project_id", { field: "project.db" });
          database.prepare("INSERT INTO meta(key, value) VALUES('restored_from', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
            .run(JSON.stringify({ projectId, backupName, at: now }));
        }).immediate();
        if (database.pragma("integrity_check", { simple: true }) !== "ok")
          throw new DomainError("BACKUP_INVALID", "项目库完整性检查失败", { field: "project.db" });
        const foreignKeys = database.pragma("foreign_key_check") as unknown[];
        if (foreignKeys.length > 0) throw new DomainError("BACKUP_INVALID", "项目库外键检查失败", { field: "project.db" });
        counts = { ...countDatabase(database), attachments: inspected.manifest.counts.attachments ?? 0 };
      } finally { database.close(); }
      await mkdir(this.paths.projectsRoot, { recursive: true });
      const record: ProjectRecord = { id, path: `projects/${slug}`, name, state: "active", createdAt: now, lastOpenedAt: null };
      this.registry.upsert(record);
      await rename(stage, destination);
      moved = true;
      const countKeys = ["items", "comments", "labels", "checklistItems", "activities", "attachments"] as const;
      if (countKeys.some((key) => (counts[key] ?? 0) !== (inspected.manifest.counts[key] ?? 0)))
        throw new DomainError("BACKUP_INVALID", "恢复数据计数与备份清单不一致", { field: "counts" });
      return { projectId: id, slug, counts };
    } catch (error: unknown) {
      await rm(stage, { recursive: true, force: true });
      if (moved) await rm(destination, { recursive: true, force: true });
      this.registry.delete(id);
      throw error instanceof DomainError ? error : new DomainError("BACKUP_INVALID", "保险库恢复失败", { field: "restore" });
    }
  }

  public async delete(projectId: string, name: string): Promise<void> {
    await this.vault.remove(projectId, name);
  }

  private async validateRequestedSlug(slug: string): Promise<string> {
    if (!/^[a-z0-9-]{1,64}$/.test(slug)) throw validation("slug");
    await this.projects.assertSlugAvailable(slug);
    return slug;
  }
}

function validation(field: string): DomainError { return new DomainError("VALIDATION_FAILED", "请求参数无效", { field }); }
