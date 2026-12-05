import { randomUUID } from "node:crypto";
import { rename, rm, writeFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DomainError, APP_VERSION, type ProjectManifest } from "@kboard/shared";
import { sha256File } from "../infra/hash.js";
import { extractZip, writeZip, type ZipEntrySource } from "../infra/zip.js";
import type { Clock } from "../infra/clock.js";
import type { BackupStore } from "../repos/backup-store.js";
import type { VaultStore } from "../repos/vault-store.js";
import { CURRENT_SCHEMA_VERSION, type ProjectDbRepo } from "../repos/project-db.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { SettingsService } from "./settings-service.js";
import {
  countDatabase,
  createBackupManifest,
  formatTimestamp,
  inspectDatabase,
  normalizeFailure,
  tokenInvalid,
} from "./backup-format.js";
import { BackupVerifier } from "./backup-verifier.js";

const TOKEN_TTL_MS = 5 * 60 * 1000;

export interface BackupFileOperations {
  renameDirectory(source: string, destination: string): Promise<void>;
}

interface RestoreToken {
  projectId: string;
  name: string;
  archiveHash: string;
  expiresAt: number;
}

export class BackupService {
  private readonly tokens = new Map<string, RestoreToken>();
  private readonly verifier: BackupVerifier;

  public constructor(
    private readonly store: BackupStore,
    private readonly projects: ProjectDbRepo,
    private readonly registry: RegistryRepo,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly logger: { error(fields: object, message: string): void },
    private readonly fileOperations: BackupFileOperations = {
      renameDirectory: rename,
    },
    private readonly vault?: VaultStore,
    private readonly warningLogger?: { warn(fields: object, message: string): void },
  ) {
    this.verifier = new BackupVerifier(store);
  }

  public async export(
    projectId: string,
    includeAttachments = true,
    exportedBy = "user",
  ): Promise<Record<string, unknown>> {
    this.projects.assertAvailable(projectId);
    this.projects.withConnection(projectId, () => undefined);
    const working = await this.store.prepareWorkDirectory(projectId);
    const snapshot = join(working.directory, "project.db");
    const archiveTemp = join(working.directory, "archive.tmp");
    try {
      await this.store.createSnapshot(projectId, snapshot);
      const counts = inspectDatabase(snapshot);
      const projectManifest = await this.store.readManifest(
        working.projectPath,
      );
      const projectJson = join(working.directory, "project.json");
      const readme = join(working.directory, "README.md");
      await writeFile(
        projectJson,
        `${JSON.stringify(projectManifest, null, 2)}\n`,
      );
      await writeFile(
        readme,
        "KBoard 项目备份。请通过恢复预演和确认令牌执行恢复。\n",
      );
      const fileEntries = [
        { path: "project.db", filename: snapshot },
        { path: "project.json", filename: projectJson },
        { path: "README.md", filename: readme },
      ];
      const attachments = includeAttachments
        ? await this.store.attachmentFiles(projectId)
        : [];
      counts.attachments = attachments.length;
      const attachmentEntries = attachments.map((entry) => ({
        path: entry.name,
        filename: entry.filename,
      }));
      const manifest = await createBackupManifest(
        projectManifest,
        counts,
        includeAttachments,
        exportedBy,
        this.clock.now().toISOString(),
        [...fileEntries, ...attachmentEntries],
        APP_VERSION,
      );
      const manifestPath = join(working.directory, "manifest.json");
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      const entries: ZipEntrySource[] = [
        { name: "manifest.json", filename: manifestPath },
        { name: "project.json", filename: projectJson },
        { name: "project.db", filename: snapshot },
        { name: "README.md", filename: readme },
        ...attachments,
      ];
      await writeZip(archiveTemp, entries);
      const name = `${working.slug}-${formatTimestamp(this.clock.now())}-${randomUUID().slice(0, 8)}.kbkp.zip`;
      const path = await this.store.commitBackup(projectId, archiveTemp, name);
      await this.store.writeManifestSidecar(projectId, name, manifest);
      let vaultCopied = false;
      if (this.vault) {
        try {
          await this.vault.copyBackup(projectId, name);
          await this.vault.retain(projectId, this.settings.getBackupSettings().keep);
          vaultCopied = true;
        } catch (error: unknown) {
          this.warningLogger?.warn({ projectId, name, error }, "vault backup copy failed");
        }
      }
      return {
        name,
        size: (await stat(path)).size,
        exportedAt: manifest.exportedAt,
        counts,
        vaultCopied,
      };
    } catch (error: unknown) {
      throw normalizeFailure(error, "备份创建失败");
    } finally {
      await rm(working.directory, { recursive: true, force: true });
    }
  }

  public async list(
    projectId: string,
  ): Promise<Array<Record<string, unknown>>> {
    this.projects.assertAvailable(projectId);
    const backups = await this.store.list(projectId);
    return backups.map((backup) => {
      const manifest = backup.manifest;
      return {
        name: backup.name,
        size: backup.size,
        exportedAt: manifest?.exportedAt ?? null,
        schemaVersion: manifest?.schemaVersion ?? null,
        counts: manifest?.counts ?? null,
        verified: backup.verified,
      };
    });
  }

  public async verify(
    projectId: string,
    name: string,
  ): Promise<{ ok: true; counts: Record<string, number> }> {
    this.projects.assertAvailable(projectId);
    const archive = await this.store.resolveBackup(projectId, name);
    const inspected = await this.verifier.inspectArchive(archive, projectId);
    return { ok: true, counts: inspected.manifest.counts };
  }

  public async delete(projectId: string, name: string): Promise<void> {
    this.projects.assertAvailable(projectId);
    await this.store.remove(projectId, name);
  }

  public async resolveDownload(
    projectId: string,
    name: string,
  ): Promise<{ path: string; size: number; name: string }> {
    this.projects.assertAvailable(projectId);
    const path = await this.store.resolveBackup(projectId, name);
    const details = await stat(path);
    return { path, size: details.size, name };
  }

  public async preview(
    projectId: string,
    name: string,
  ): Promise<Record<string, unknown>> {
    this.projects.assertAvailable(projectId);
    const archive = await this.store.resolveBackup(projectId, name);
    const inspected = await this.verifier.inspectArchive(archive, projectId);
    if (inspected.manifest.schemaVersion > CURRENT_SCHEMA_VERSION)
      throw new DomainError(
        "BACKUP_VERSION_UNSUPPORTED",
        "备份由更新版本创建，请升级应用",
        { field: "schemaVersion" },
      );
    const current = this.projects.transaction(projectId, (db) =>
      countDatabase(db),
    );
    current.attachments = (await this.store.attachmentFiles(projectId)).length;
    const token = randomUUID();
    this.tokens.set(token, {
      projectId,
      name,
      archiveHash: inspected.archiveHash,
      expiresAt: this.clock.now().getTime() + TOKEN_TTL_MS,
    });
    return {
      token,
      backup: inspected.manifest.counts,
      current,
      schemaVersion: inspected.manifest.schemaVersion,
      warnings: [],
    };
  }

  public async restore(
    projectId: string,
    name: string,
    token: string,
  ): Promise<{ restored: true; previousDirectory: string }> {
    this.projects.assertAvailable(projectId);
    const stored = this.tokens.get(token);
    this.tokens.delete(token);
    if (
      !stored ||
      stored.projectId !== projectId ||
      stored.name !== name ||
      stored.expiresAt < this.clock.now().getTime()
    )
      throw tokenInvalid();
    const archive = await this.store.resolveBackup(projectId, name);
    const archiveHash = await sha256File(archive);
    if (archiveHash !== stored.archiveHash) throw tokenInvalid();
    const inspected = await this.verifier.inspectArchive(archive, projectId);
    if (inspected.manifest.schemaVersion > CURRENT_SCHEMA_VERSION)
      throw new DomainError(
        "BACKUP_VERSION_UNSUPPORTED",
        "备份由更新版本创建，请升级应用",
        { field: "schemaVersion" },
      );
    const project = await this.store.projectDirectory(projectId);
    const releaseLock = this.projects.lockForRestore(projectId);
    const stage = join(
      dirname(project.path),
      `.${project.slug}.restore-${randomUUID()}`,
    );
    const oldPath = join(
      dirname(project.path),
      `${project.slug}.pre-restore-${this.clock.now().getTime()}`,
    );
    let oldMoved = false;
    try {
      await extractZip(archive, stage);
      const restoredManifest = await this.store.readManifest(stage);
      if (
        restoredManifest.id !== projectId ||
        restoredManifest.slug !== project.slug
      )
        throw new DomainError("BACKUP_INVALID", "备份不属于当前项目", {
          field: "project.json",
        });
      const restoredDb = join(stage, "project.db");
      inspectDatabase(restoredDb);
      await this.store.copyBackupsTo(projectId, stage);
      await this.fileOperations.renameDirectory(project.path, oldPath);
      oldMoved = true;
      await this.fileOperations.renameDirectory(stage, project.path);
      await this.verifier.prunePrevious(dirname(project.path), project.slug);
      const existing = this.registry.get(projectId);
      this.registry.upsert({
        id: projectId,
        path: `projects/${project.slug}`,
        name: restoredManifest.name,
        state: "active",
        createdAt: restoredManifest.createdAt,
        lastOpenedAt: existing?.lastOpenedAt ?? null,
      });
      return { restored: true, previousDirectory: oldPath };
    } catch (error: unknown) {
      let rollbackError: unknown;
      try {
        await rm(stage, { recursive: true, force: true });
        if (oldMoved) {
          await rm(project.path, { recursive: true, force: true });
          await this.fileOperations.renameDirectory(oldPath, project.path);
        }
      } catch (failure: unknown) {
        rollbackError = failure;
      }
      if (rollbackError !== undefined)
        throw new DomainError(
          "INTERNAL_ERROR",
          "恢复失败且回滚未完成，请保留旧目录并检查磁盘状态",
          { field: "restore" },
        );
      throw normalizeFailure(error, "恢复失败，原项目已恢复");
    } finally {
      releaseLock();
    }
  }

  public async runRetention(projectId: string): Promise<void> {
    const keep = this.settings.getBackupSettings().keep;
    const backups = await this.store.list(projectId);
    await Promise.all(
      backups
        .slice(keep)
        .map((backup) => this.store.remove(projectId, backup.name)),
    );
  }

  public async automaticBackup(projectId: string): Promise<void> {
    await this.export(projectId, true, "auto");
    await this.runRetention(projectId);
  }

  public async lastAutomaticBackupAt(
    projectId: string,
  ): Promise<string | null> {
    this.projects.assertAvailable(projectId);
    return this.verifier.lastAutomaticBackupAt(projectId);
  }
}
