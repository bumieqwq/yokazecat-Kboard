import { APP_VERSION, DomainError } from "@kboard/shared";
import { BackupStore } from "../../repos/backup-store.js";
import { VaultStore } from "../../repos/vault-store.js";
import { WorkspaceBackupStore } from "../../repos/workspace-backup-store.js";
import { BackupService } from "../../services/backup-service.js";
import { BackupScheduler } from "../../services/backup-scheduler.js";
import { VaultService } from "../../services/vault-service.js";
import { WorkspaceBackupService } from "../../services/workspace-backup-service.js";
import { registerBackupRoutes } from "../../http/routes/backups.js";
import { registerVaultRoutes } from "../../http/routes/vault.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const backupsModule: ServerModule = {
  id: "mod.backups",
  name: "备份、恢复与保险库",
  version: APP_VERSION,
  category: "integration",
  dependsOn: ["core.projects"],
  mcpTools: ["kb_backup"],
  register(ctx) {
    const projectService = ctx.services.get(TOKENS.projectService);
    const backupStore = new BackupStore(ctx.kernel.paths, ctx.kernel.registryRepo);
    const vaultStore = new VaultStore(ctx.kernel.paths, backupStore);
    const workspaceBackupStore = new WorkspaceBackupStore(
      ctx.kernel.paths,
      ctx.kernel.registryDb,
      backupStore,
    );
    const backupService = new BackupService(
      backupStore,
      ctx.kernel.projectDb,
      ctx.kernel.registryRepo,
      ctx.kernel.settingsService,
      ctx.kernel.clock,
      { error: (fields, message) => ctx.kernel.logger.error(fields, message) },
      undefined,
      vaultStore,
      { warn: (fields, message) => ctx.kernel.logger.warn(fields, message) },
    );
    const workspaceBackupService = new WorkspaceBackupService(
      workspaceBackupStore,
      backupStore,
      ctx.kernel.projectDb,
      ctx.kernel.registryRepo,
      ctx.kernel.paths,
      ctx.kernel.clock,
      ctx.kernel.bus,
    );
    const backupScheduler = new BackupScheduler(
      backupService,
      ctx.kernel.settingsService,
      ctx.kernel.registryRepo,
      ctx.kernel.clock,
      { error: (fields, message) => ctx.kernel.logger.error(fields, message) },
    );
    const vaultService = new VaultService(
      vaultStore,
      backupStore,
      ctx.kernel.registryRepo,
      projectService,
      ctx.kernel.paths,
      ctx.kernel.clock,
    );

    projectService.setDeleteHooks({
      backupBeforeDelete: async (projectId) => {
        const exported = await backupService.export(projectId, true, "pre-delete");
        if (exported.vaultCopied !== true || typeof exported.name !== "string") {
          throw new DomainError(
            "INTERNAL_ERROR",
            "删除前向保险库留存备份失败，已中止删除",
            { field: "backupBeforeDelete" },
          );
        }
        return exported.name;
      },
      purgeVault: (projectId) => vaultStore.removeProject(projectId),
    });

    ctx.services.provide(TOKENS.backupService, backupService);
    ctx.services.provide(TOKENS.backupScheduler, backupScheduler);
    ctx.services.provide(TOKENS.vaultService, vaultService);
    ctx.services.provide(TOKENS.workspaceBackupService, workspaceBackupService);

    ctx.registerRoutes((app) => {
      registerBackupRoutes(
        app,
        backupService,
        ctx.kernel.settingsService,
        workspaceBackupService,
      );
      registerVaultRoutes(app, vaultService);
    });
    ctx.onStart(() => {
      backupScheduler.start();
    });
    ctx.onDispose(() => {
      backupScheduler.stop();
    });
  },
};
