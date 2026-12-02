import { DomainError } from "@kboard/shared";
import type { RegistryRepo } from "../repos/registry-repo.js";

export interface BackupSettings {
  enabled: boolean;
  intervalHours: number;
  keep: number;
  lastRunAt: string | null;
  lastError: string | null;
}

const KEYS = {
  enabled: "backup.auto.enabled",
  intervalHours: "backup.auto.intervalHours",
  keep: "backup.auto.keep",
  lastRunAt: "backup.auto.lastRunAt",
  lastError: "backup.auto.lastError",
} as const;

export class SettingsService {
  public constructor(private readonly registry: RegistryRepo) {}

  public getBackupSettings(): BackupSettings {
    return {
      enabled: this.registry.getSetting(KEYS.enabled) === "true",
      intervalHours: numberSetting(
        this.registry.getSetting(KEYS.intervalHours),
        24,
      ),
      keep: numberSetting(this.registry.getSetting(KEYS.keep), 10),
      lastRunAt: this.registry.getSetting(KEYS.lastRunAt) ?? null,
      lastError: this.registry.getSetting(KEYS.lastError) ?? null,
    };
  }

  public updateBackupSettings(input: {
    enabled: boolean;
    intervalHours: number;
    keep: number;
  }): BackupSettings {
    if (
      !Number.isInteger(input.intervalHours) ||
      input.intervalHours < 1 ||
      input.intervalHours > 720 ||
      !Number.isInteger(input.keep) ||
      input.keep < 1 ||
      input.keep > 100
    ) {
      throw new DomainError("VALIDATION_FAILED", "自动备份设置超出允许范围", {
        field: "settings",
      });
    }
    this.registry.setSetting(KEYS.enabled, String(input.enabled));
    this.registry.setSetting(KEYS.intervalHours, String(input.intervalHours));
    this.registry.setSetting(KEYS.keep, String(input.keep));
    return this.getBackupSettings();
  }

  public recordRun(at: string): void {
    this.registry.setSetting(KEYS.lastRunAt, at);
    this.registry.setSetting(KEYS.lastError, "");
  }

  public recordFailure(at: string, message: string): void {
    this.registry.setSetting(KEYS.lastRunAt, at);
    this.registry.setSetting(KEYS.lastError, message.slice(0, 500));
  }
}

function numberSetting(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
