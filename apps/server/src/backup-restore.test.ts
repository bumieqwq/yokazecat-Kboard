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
  type Fixture,
} from "./backup-test-support.js";

afterEach(closeFixtures);

describe("项目备份与恢复", () => {
  it("恢复成功后条目评论标签逐字段回到备份态", async () => {
    const fixture = await createFixture();
    const beforeItems = fixture.database
      .prepare("SELECT * FROM items ORDER BY id")
      .all();
    const beforeComments = fixture.database
      .prepare("SELECT * FROM comments ORDER BY id")
      .all();
    const beforeLabels = fixture.database
      .prepare("SELECT * FROM labels ORDER BY id")
      .all();
    const backup = await exportBackup(fixture);
    fixture.database.prepare("UPDATE items SET title='被修改'").run();
    const preview = await previewBackup(fixture, backup.name);
    fixture.database.close();
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name, token: preview.token },
    });
    expect(response.statusCode).toBe(200);
    const restored = new Database(
      join(fixture.root, "projects", "alpha", "project.db"),
      { readonly: true },
    );
    expect(restored.prepare("SELECT * FROM items ORDER BY id").all()).toEqual(
      beforeItems,
    );
    expect(
      restored.prepare("SELECT * FROM comments ORDER BY id").all(),
    ).toEqual(beforeComments);
    expect(restored.prepare("SELECT * FROM labels ORDER BY id").all()).toEqual(
      beforeLabels,
    );
    restored.close();
    const listed = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
    });
    expect(
      listed.json().backups.map((entry: { name: string }) => entry.name),
    ).toContain(backup.name);
  });

  it("恢复后保留旧项目目录且旧数据仍可读", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    fixture.database.prepare("UPDATE items SET title='新值'").run();
    const preview = await previewBackup(fixture, backup.name);
    fixture.database.close();
    await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name, token: preview.token },
    });
    const names = await readdir(join(fixture.root, "projects"));
    const previous = names.find((name) =>
      name.startsWith("alpha.pre-restore-"),
    );
    expect(previous).toBeDefined();
    const old = new Database(
      join(fixture.root, "projects", previous!, "project.db"),
      { readonly: true },
    );
    expect(old.prepare("SELECT title FROM items").get()).toEqual({
      title: "新值",
    });
    old.close();
  });

  it("从归档状态恢复后项目重新变为活动状态", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/archive`,
    });
    const preview = await previewBackup(fixture, backup.name);
    fixture.database.close();
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name, token: preview.token },
    });
    expect(response.statusCode).toBe(200);
    expect(
      fixture.registry
        .prepare("SELECT state FROM projects WHERE id=?")
        .get(fixture.projectId),
    ).toEqual({ state: "active" });
  });

  it("恢复替换中途失败后删除暂存目录并恢复原项目名", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    fixture.database.prepare("UPDATE items SET title='恢复前现场'").run();
    let renameAttempts = 0;
    const faulty = new BackupService(
      fixture.store,
      fixture.projects,
      new RegistryRepo(fixture.registry),
      fixture.settings,
      { now: fixture.now },
      { error: () => undefined },
      {
        renameDirectory: async (source, destination) => {
          renameAttempts += 1;
          if (renameAttempts === 2)
            throw new DomainError("BACKUP_INVALID", "模拟替换失败");
          await rename(source, destination);
        },
      },
    );
    const preview = await faulty.preview(fixture.projectId, backup.name);
    fixture.database.close();
    await expect(
      faulty.restore(fixture.projectId, backup.name, String(preview.token)),
    ).rejects.toMatchObject({ code: "BACKUP_INVALID" });
    const current = new Database(
      join(fixture.root, "projects", "alpha", "project.db"),
      { readonly: true },
    );
    expect(current.prepare("SELECT title FROM items").get()).toEqual({
      title: "恢复前现场",
    });
    current.close();
    expect(
      (await readdir(join(fixture.root, "projects"))).filter((name) =>
        name.includes("restore-"),
      ),
    ).toEqual([]);
  });
});
