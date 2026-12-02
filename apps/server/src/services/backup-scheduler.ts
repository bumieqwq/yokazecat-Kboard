import type { Clock } from "../infra/clock.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { BackupService } from "./backup-service.js";
import type { SettingsService } from "./settings-service.js";

const CHECK_INTERVAL_MS = 10 * 60 * 1000;

export class BackupScheduler {
  private timer: NodeJS.Timeout | undefined;
  private checking = false;

  public constructor(
    private readonly backups: BackupService,
    private readonly settings: SettingsService,
    private readonly registry: RegistryRepo,
    private readonly clock: Clock,
    private readonly logger: { error(fields: object, message: string): void },
  ) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.checkOnce();
    }, CHECK_INTERVAL_MS);
    this.timer.unref();
    void this.checkOnce();
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  public async checkOnce(): Promise<void> {
    if (this.checking) return;
    const settings = this.settings.getBackupSettings();
    if (!settings.enabled) return;
    this.checking = true;
    const now = this.clock.now();
    let failed = false;
    let didRun = false;
    try {
      const projects = this.registry.list("active");
      for (const project of projects) {
        try {
          const lastRun = await this.backups.lastAutomaticBackupAt(project.id);
          const elapsed = lastRun
            ? now.getTime() - Date.parse(lastRun)
            : Number.POSITIVE_INFINITY;
          if (elapsed < settings.intervalHours * 60 * 60 * 1000) continue;
          await this.backups.automaticBackup(project.id);
          didRun = true;
        } catch (error: unknown) {
          failed = true;
          const message =
            error instanceof Error ? error.message : "自动备份失败";
          this.settings.recordFailure(now.toISOString(), message);
          this.logger.error(
            { projectId: project.id, err: error },
            "automatic backup failed",
          );
        }
      }
      if (didRun && !failed) this.settings.recordRun(now.toISOString());
    } finally {
      this.checking = false;
    }
  }
}
