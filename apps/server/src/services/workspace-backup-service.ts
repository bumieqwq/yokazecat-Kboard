import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  APP_VERSION,
  DomainError,
  type WorkspaceBackupCreateResultDto,
  type WorkspaceBackupEntryDto,
  type WorkspaceBackupProjectEntryDto,
  type WorkspaceBackupSkippedProjectDto,
  type WorkspaceBackupSummaryDto,
  type WorkspaceRestorePreviewDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import { writeFileAtomic } from "../infra/fs-atomic.js";
import { sha256File } from "../infra/hash.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import {
  extractZip,
  WORKSPACE_ZIP_POLICY,
  writeZip,
  type ZipEntrySource,
} from "../infra/zip.js";
import type { BackupStore } from "../repos/backup-store.js";
import { CURRENT_SCHEMA_VERSION, type ProjectDbRepo } from "../repos/project-db.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { WorkspaceBackupStore } from "../repos/workspace-backup-store.js";
import {
  countDatabase,
  formatTimestamp,
  inspectDatabase,
  normalizeFailure,
  tokenInvalid,
} from "./backup-format.js";
import {
  computeWorkspaceSummary,
  createWorkspaceBackupManifest,
  inspectWorkspaceArchive,
  isWorkspaceBackupManifest,
  readProjectSchemaVersion,
} from "./workspace-backup-format.js";

const TOKEN_TTL_MS = 5 * 60 * 1000;

interface WorkspaceRestoreToken {
  name: string;
  archiveHash: string;
  expiresAt: number;
}

export class WorkspaceBackupService {
  private readonly tokens = new Map<string, WorkspaceRestoreToken>();
  private restoring = false;

  public constructor(
    private readonly workspaceStore: WorkspaceBackupStore,
    private readonly backupStore: BackupStore,
    private readonly projectDb: ProjectDbRepo,
    private readonly registry: RegistryRepo,
    private readonly paths: WorkspacePaths,
    private readonly clock: Clock,
    private readonly bus?: EventBus,
  ) {}

  public async export(
    includeAttachments = true,
    exportedBy = "user",
  ): Promise<WorkspaceBackupCreateResultDto> {
    if (this.restoring) {
      throw new DomainError("PROJECT_BUSY", "工作区正在执行全量恢复，请稍后重试", {
        field: "workspace",
      });
    }
    const workingDir = await this.workspaceStore.prepareWorkDirectory();
    const archiveTemp = join(workingDir, "archive.tmp");
    const now = this.clock.now();
    const nowIso = now.toISOString();

    try {
      const registrySnapshot = join(workingDir, "registry.db");
      await this.workspaceStore.createRegistrySnapshot(registrySnapshot);

      const workspaceJsonPath = join(workingDir, "workspace.json");
      await writeFile(workspaceJsonPath, await this.workspaceStore.readWorkspaceJson(nowIso));

      const readmePath = join(workingDir, "README.md");
      await writeFile(
        readmePath,
        [
          "KBoard 完整工作区备份（包含所有未缺失项目的数据库、项目清单、可选附件以及全局注册表）。",
          "请通过工作区「全量备份」页面进行完整性校验或执行恢复预演与确认恢复。",
          "",
        ].join("\n"),
      );

      const hashEntries: Array<{ path: string; filename: string }> = [
        { path: "registry.db", filename: registrySnapshot },
        { path: "workspace.json", filename: workspaceJsonPath },
        { path: "README.md", filename: readmePath },
      ];
      const zipEntries: ZipEntrySource[] = [
        { name: "workspace.json", filename: workspaceJsonPath },
        { name: "registry.db", filename: registrySnapshot },
        { name: "README.md", filename: readmePath },
      ];

      const projects: WorkspaceBackupProjectEntryDto[] = [];
      const skippedProjects: WorkspaceBackupSkippedProjectDto[] = [];

      for (const record of this.registry.all()) {
        if (record.state === "missing") {
          skippedProjects.push({
            id: record.id,
            name: record.name,
            path: record.path,
            reason: "项目目录缺失",
          });
          continue;
        }
        this.projectDb.assertAvailable(record.id);

        let projectDir: { path: string; slug: string };
        try {
          projectDir = await this.backupStore.projectDirectory(record.id);
        } catch (error: unknown) {
          skippedProjects.push({
            id: record.id,
            name: record.name,
            path: record.path,
            reason: error instanceof Error ? error.message : "项目目录不可用",
          });
          continue;
        }

        const stageProjectDir = join(workingDir, "projects", projectDir.slug);
        await mkdir(stageProjectDir, { recursive: true });

        this.projectDb.withConnection(record.id, () => undefined);
        const snapshotPath = join(stageProjectDir, "project.db");
        await this.workspaceStore.createProjectSnapshot(record.id, snapshotPath);
        const counts = inspectDatabase(snapshotPath);
        const schemaVersion = readProjectSchemaVersion(snapshotPath);

        const projectManifest = await this.backupStore.readManifest(projectDir.path);
        const projectJsonPath = join(stageProjectDir, "project.json");
        await writeFile(projectJsonPath, `${JSON.stringify(projectManifest, null, 2)}\n`);

        const dbEntryPath = `projects/${projectDir.slug}/project.db`;
        const jsonEntryPath = `projects/${projectDir.slug}/project.json`;
        hashEntries.push(
          { path: dbEntryPath, filename: snapshotPath },
          { path: jsonEntryPath, filename: projectJsonPath },
        );
        zipEntries.push(
          { name: jsonEntryPath, filename: projectJsonPath },
          { name: dbEntryPath, filename: snapshotPath },
        );

        const attachments = includeAttachments
          ? await this.backupStore.attachmentFiles(record.id)
          : [];
        counts.attachments = attachments.length;
        for (const attachment of attachments) {
          const entryPath = `projects/${projectDir.slug}/${attachment.name}`;
          hashEntries.push({ path: entryPath, filename: attachment.filename });
          zipEntries.push({ name: entryPath, filename: attachment.filename });
        }

        projects.push({
          id: record.id,
          name: projectManifest.name,
          slug: projectDir.slug,
          state: record.state === "archived" ? "archived" : "active",
          keyPrefix: projectManifest.keyPrefix ?? "KB",
          schemaVersion,
          counts,
        });
      }

      const manifest = await createWorkspaceBackupManifest({
        appVersion: APP_VERSION,
        exportedAt: nowIso,
        exportedBy,
        includeAttachments,
        projects,
        skippedProjects,
        entries: hashEntries,
      });
      const manifestPath = join(workingDir, "manifest.json");
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      await writeZip(
        archiveTemp,
        [{ name: "manifest.json", filename: manifestPath }, ...zipEntries],
        WORKSPACE_ZIP_POLICY,
      );

      const name = `kboard-full-${formatTimestamp(now)}-${randomUUID().slice(0, 8)}.kbwkp.zip`;
      const committedPath = await this.workspaceStore.commitBackup(archiveTemp, name);
      await this.workspaceStore.writeManifestSidecar(name, manifest);

      return {
        name,
        size: (await stat(committedPath)).size,
        exportedAt: manifest.exportedAt,
        includeAttachments,
        summary: manifest.summary,
        projects: manifest.projects,
        skippedProjects: manifest.skippedProjects,
      };
    } catch (error: unknown) {
      throw normalizeFailure(error, "工作区全量备份创建失败");
    } finally {
      await rm(workingDir, { recursive: true, force: true });
    }
  }

  public async list(): Promise<WorkspaceBackupEntryDto[]> {
    const entries = await this.workspaceStore.list();
    return entries.map((entry) => {
      const manifest = isWorkspaceBackupManifest(entry.manifest) ? entry.manifest : null;
      return {
        name: entry.name,
        size: entry.size,
        exportedAt: manifest?.exportedAt ?? null,
        exportedBy: manifest?.exportedBy ?? null,
        includeAttachments: manifest?.options.includeAttachments ?? true,
        summary: manifest?.summary ?? null,
        projects: manifest?.projects ?? [],
        skippedProjects: manifest?.skippedProjects ?? [],
        verified: entry.verified && manifest !== null,
      };
    });
  }

  public async resolveDownload(
    name: string,
  ): Promise<{ path: string; size: number; name: string }> {
    const resolved = await this.workspaceStore.resolveBackup(name);
    return { path: resolved.path, size: resolved.size, name };
  }

  public async verify(
    name: string,
  ): Promise<{ ok: true; summary: WorkspaceBackupSummaryDto; projectCount: number }> {
    const resolved = await this.workspaceStore.resolveBackup(name);
    const inspected = await inspectWorkspaceArchive(resolved.path, this.backupStore);
    const expected = await this.workspaceStore.expectedHash(name);
    if (expected !== undefined && expected !== inspected.archiveHash) {
      throw new DomainError("BACKUP_HASH_MISMATCH", "全量备份归档哈希不匹配", {
        field: "archive",
      });
    }
    return {
      ok: true,
      summary: inspected.manifest.summary,
      projectCount: inspected.manifest.projects.length,
    };
  }

  public async delete(name: string): Promise<void> {
    await this.workspaceStore.remove(name);
  }

  public async previewRestore(name: string): Promise<WorkspaceRestorePreviewDto> {
    if (this.restoring) {
      throw new DomainError("PROJECT_BUSY", "工作区正在执行全量恢复，请稍后重试", {
        field: "workspace",
      });
    }
    const resolved = await this.workspaceStore.resolveBackup(name);
    const inspected = await inspectWorkspaceArchive(resolved.path, this.backupStore);
    const unsupported = inspected.manifest.projects.find(
      (project) => project.schemaVersion > CURRENT_SCHEMA_VERSION,
    );
    if (unsupported) {
      throw new DomainError(
        "BACKUP_VERSION_UNSUPPORTED",
        `项目 ${unsupported.name} 的备份由更新版本创建，请升级应用`,
        { field: "schemaVersion" },
      );
    }

    const currentSnapshot = await this.summarizeCurrentWorkspace();
    const token = randomUUID();
    this.tokens.set(token, {
      name,
      archiveHash: inspected.archiveHash,
      expiresAt: this.clock.now().getTime() + TOKEN_TTL_MS,
    });

    const warnings: string[] = [];
    if (inspected.manifest.skippedProjects.length > 0) {
      warnings.push(
        `该备份创建时跳过了 ${inspected.manifest.skippedProjects.length} 个目录缺失项目。`,
      );
    }
    if (!inspected.manifest.options.includeAttachments) {
      warnings.push("该备份未包含项目附件文件，恢复后现有项目的附件将不会保留在当前目录中（旧目录仍会保留备份）。");
    }

    return {
      token,
      backup: inspected.manifest.summary,
      current: currentSnapshot.summary,
      projects: inspected.manifest.projects,
      currentProjects: currentSnapshot.projects,
      warnings,
    };
  }

  public async restore(
    name: string,
    token: string,
  ): Promise<{ restored: true; previousDirectory: string; summary: WorkspaceBackupSummaryDto }> {
    if (this.restoring) {
      throw new DomainError("PROJECT_BUSY", "工作区正在执行全量恢复，请稍后重试", {
        field: "workspace",
      });
    }
    const stored = this.tokens.get(token);
    this.tokens.delete(token);
    if (
      !stored ||
      stored.name !== name ||
      stored.expiresAt < this.clock.now().getTime()
    ) {
      throw tokenInvalid();
    }

    const resolved = await this.workspaceStore.resolveBackup(name);
    const archiveHash = await sha256File(resolved.path);
    if (archiveHash !== stored.archiveHash) throw tokenInvalid();

    const inspected = await inspectWorkspaceArchive(resolved.path, this.backupStore);
    const unsupported = inspected.manifest.projects.find(
      (project) => project.schemaVersion > CURRENT_SCHEMA_VERSION,
    );
    if (unsupported) {
      throw new DomainError(
        "BACKUP_VERSION_UNSUPPORTED",
        `项目 ${unsupported.name} 的备份由更新版本创建，请升级应用`,
        { field: "schemaVersion" },
      );
    }

    this.restoring = true;
    const lockedIds = this.registry.all().map((project) => project.id);
    const releases: Array<() => void> = [];
    try {
      for (const id of lockedIds) {
        releases.push(this.projectDb.lockForRestore(id));
      }
    } catch (error: unknown) {
      releases.forEach((release) => release());
      this.restoring = false;
      throw error;
    }

    this.projectDb.closeAll();

    const stage = join(this.paths.root, `.workspace-restore-${randomUUID()}`);
    const oldProjectsPath = join(
      this.paths.root,
      `.projects.pre-restore-${this.clock.now().getTime()}`,
    );
    let oldMoved = false;
    let newMoved = false;

    try {
      await extractZip(resolved.path, stage, WORKSPACE_ZIP_POLICY);
      const stagedProjects = join(stage, "projects");
      await mkdir(stagedProjects, { recursive: true });

      const hadProjectsDir = await pathExists(this.paths.projectsRoot);
      if (hadProjectsDir) {
        await rename(this.paths.projectsRoot, oldProjectsPath);
        oldMoved = true;
      }
      await rename(stagedProjects, this.paths.projectsRoot);
      newMoved = true;

      const workspaceJsonContent = await readFile(join(stage, "workspace.json"), "utf8");
      await writeFileAtomic(join(this.paths.root, "workspace.json"), workspaceJsonContent);

      this.workspaceStore.replaceRegistryTablesFromSnapshot(join(stage, "registry.db"));

      await this.workspaceStore.prunePreviousProjects();

      this.bus?.publish({
        projectId: "*",
        kind: "workspace.restored",
        entityId: name,
        data: { name, projectCount: inspected.manifest.projects.length },
      });

      return {
        restored: true,
        previousDirectory: oldMoved ? oldProjectsPath : "",
        summary: inspected.manifest.summary,
      };
    } catch (error: unknown) {
      let rollbackError: unknown;
      try {
        if (newMoved) {
          await rm(this.paths.projectsRoot, { recursive: true, force: true });
        }
        if (oldMoved) {
          await rename(oldProjectsPath, this.paths.projectsRoot);
        }
      } catch (failure: unknown) {
        rollbackError = failure;
      }
      if (rollbackError !== undefined) {
        throw new DomainError(
          "INTERNAL_ERROR",
          "全量恢复失败且回滚未完成，请保留旧目录并检查磁盘状态",
          { field: "restore" },
        );
      }
      throw normalizeFailure(error, "全量恢复失败，原工作区已恢复");
    } finally {
      await rm(stage, { recursive: true, force: true });
      releases.forEach((release) => release());
      this.restoring = false;
    }
  }

  private async summarizeCurrentWorkspace(): Promise<{
    summary: WorkspaceBackupSummaryDto;
    projects: Array<{ id: string; name: string; slug: string; state: "active" | "missing" | "archived" }>;
  }> {
    const entries: WorkspaceBackupProjectEntryDto[] = [];
    const currentProjects: Array<{
      id: string;
      name: string;
      slug: string;
      state: "active" | "missing" | "archived";
    }> = [];
    let skippedMissingCount = 0;

    for (const record of this.registry.all()) {
      const slug = record.path.split(/[\\/]/).at(-1) ?? "";
      currentProjects.push({
        id: record.id,
        name: record.name,
        slug,
        state: record.state,
      });
      if (record.state === "missing") {
        skippedMissingCount += 1;
        continue;
      }
      try {
        const counts = this.projectDb.withConnection(record.id, (db) => countDatabase(db));
        counts.attachments = (await this.backupStore.attachmentFiles(record.id)).length;
        entries.push({
          id: record.id,
          name: record.name,
          slug,
          state: record.state === "archived" ? "archived" : "active",
          keyPrefix: "KB",
          schemaVersion: CURRENT_SCHEMA_VERSION,
          counts,
        });
      } catch {
        skippedMissingCount += 1;
      }
    }

    return {
      summary: computeWorkspaceSummary(entries, skippedMissingCount),
      projects: currentProjects,
    };
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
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
