import { mkdtemp, readFile, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { rename } from "node:fs/promises";
import { DomainError } from "@kboard/shared";
import { createApp } from "./app.js";
import { sha256File } from "./infra/hash.js";
import { extractZip } from "./infra/zip.js";
import { BackupStore } from "./repos/backup-store.js";
import { RegistryRepo } from "./repos/registry-repo.js";
import { ProjectStore } from "./repos/project-store.js";
import { ProjectDbRepo } from "./repos/project-db.js";
import { resolveWorkspace } from "./infra/workspace.js";
import { BackupService } from "./services/backup-service.js";
import { SettingsService } from "./services/settings-service.js";
import { BackupScheduler } from "./services/backup-scheduler.js";
import {
  closeFixtures,
  createFixture,
  exportBackup,
  previewBackup,
  readArchive,
  createScheduler,
  type Fixture,
} from "./backup-test-support.js";

afterEach(closeFixtures);

describe("项目备份安全与自动策略", () => {
  it("坏包恢复被拒后现场仍能读写", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const path = join(
      fixture.root,
      "projects",
      "alpha",
      "backups",
      backup.name,
    );
    const archive = unzipSync(
      await import("node:fs/promises").then(({ readFile }) => readFile(path)),
    );
    archive["project.db"]![100] = archive["project.db"]![100]! ^ 1;
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(path, zipSync(archive)),
    );
    const preview = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore/preview`,
      payload: { name: backup.name },
    });
    expect(preview.json().code).toBe("BACKUP_HASH_MISMATCH");
    fixture.database.prepare("UPDATE items SET title='现场可写'").run();
    expect(fixture.database.prepare("SELECT title FROM items").get()).toEqual({
      title: "现场可写",
    });
  });

  it("ZIP 路径穿越条目被拒绝", async () => {
    const fixture = await createFixture();
    const destination = join(fixture.root, "unsafe-extract");
    await expect(
      extractZip(join(fixture.root, "../missing.zip"), destination),
    ).rejects.toMatchObject({ code: "BACKUP_INVALID" });
    const archivePath = join(fixture.root, "unsafe.zip");
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(archivePath, zipSync({ "../evil": strToU8("bad") })),
    );
    await expect(extractZip(archivePath, destination)).rejects.toMatchObject({
      code: "BACKUP_INVALID",
    });
  });

  it("超高压缩比条目被拒绝", async () => {
    const fixture = await createFixture();
    const archivePath = join(fixture.root, "bomb.zip");
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(
        archivePath,
        zipSync(
          { "attachments/repeated": strToU8("a".repeat(100_000)) },
          { level: 9 },
        ),
      ),
    );
    await expect(
      extractZip(archivePath, join(fixture.root, "bomb-output")),
    ).rejects.toMatchObject({ code: "BACKUP_INVALID" });
  });

  it("更高数据库版本的备份不支持恢复", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const archivePath = join(
      fixture.root,
      "projects",
      "alpha",
      "backups",
      backup.name,
    );
    const archive = unzipSync(
      await import("node:fs/promises").then(({ readFile }) =>
        readFile(archivePath),
      ),
    );
    const manifest = JSON.parse(
      new TextDecoder().decode(archive["manifest.json"]!),
    ) as { schemaVersion: number };
    manifest.schemaVersion = 99;
    archive["manifest.json"] = strToU8(JSON.stringify(manifest));
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(archivePath, zipSync(archive)),
    );
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore/preview`,
      payload: { name: backup.name },
    });
    expect(response.json().code).toBe("BACKUP_VERSION_UNSUPPORTED");
  });

  it("保留策略删除最旧备份并保留最新一份", async () => {
    const fixture = await createFixture();
    const first = await exportBackup(fixture);
    fixture.advance(1000);
    const second = await exportBackup(fixture);
    fixture.advance(1000);
    const third = await exportBackup(fixture);
    fixture.settings.updateBackupSettings({
      enabled: false,
      intervalHours: 24,
      keep: 1,
    });
    await fixture.backups.runRetention(fixture.projectId);
    const listed = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
    });
    expect(
      listed.json().backups.map((entry: { name: string }) => entry.name),
    ).toEqual([third.name]);
    expect(first.name).not.toBe(second.name);
  });

  it("自动备份到期才执行且失败写入最近错误", async () => {
    const fixture = await createFixture();
    fixture.settings.updateBackupSettings({
      enabled: true,
      intervalHours: 1,
      keep: 10,
    });
    const scheduler = createScheduler(fixture);
    await scheduler.checkOnce();
    const first = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
    });
    expect(first.json().backups).toHaveLength(1);
    await scheduler.checkOnce();
    expect(
      (
        await fixture.app.inject({
          method: "GET",
          url: `/api/v1/projects/${fixture.projectId}/backups`,
        })
      ).json().backups,
    ).toHaveLength(1);
    fixture.advance(60 * 60 * 1000 + 1);
    await scheduler.checkOnce();
    expect(
      (
        await fixture.app.inject({
          method: "GET",
          url: `/api/v1/projects/${fixture.projectId}/backups`,
        })
      ).json().backups,
    ).toHaveLength(2);
    fixture.registry
      .prepare("UPDATE projects SET path='projects/../escape' WHERE id=?")
      .run(fixture.projectId);
    await scheduler.checkOnce();
    expect(
      (
        await fixture.app.inject({
          method: "GET",
          url: "/api/v1/backups/status",
        })
      ).json().lastError,
    ).toBeTruthy();
    scheduler.stop();
  });
});
