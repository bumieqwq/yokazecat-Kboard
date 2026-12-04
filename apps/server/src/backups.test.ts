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
  it("导出包含清单副本、数据库与说明", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const archive = await readArchive(fixture, backup.name);
    expect(Object.keys(archive).sort()).toEqual([
      "README.md",
      "manifest.json",
      "project.db",
      "project.json",
    ]);
  });

  it("清单数据库哈希与实际文件一致", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const archive = await readArchive(fixture, backup.name);
    const manifest = JSON.parse(
      new TextDecoder().decode(archive["manifest.json"]!),
    ) as { files: Array<{ path: string; size: number; sha256: string }> };
    const dbFile = manifest.files.find((file) => file.path === "project.db");
    expect(dbFile?.size).toBe(archive["project.db"]?.length);
    const snapshotPath = join(fixture.root, "snapshot-hash.db");
    await writeFile(snapshotPath, archive["project.db"]!);
    expect(dbFile?.sha256).toBe(await sha256File(snapshotPath));
  });

  it("VACUUM 快照通过 SQLite 完整性检查", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const archive = await readArchive(fixture, backup.name);
    const extracted = await mkdtemp(join(tmpdir(), "kboard-db-check-"));
    try {
      await rm(extracted, { recursive: true, force: true });
      const target = join(fixture.root, "snapshot-check.db");
      await import("node:fs/promises").then(({ writeFile }) =>
        writeFile(target, archive["project.db"]!),
      );
      const db = new Database(target, { readonly: true });
      expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
      db.close();
    } finally {
      await rm(extracted, { recursive: true, force: true });
    }
  });

  it("VACUUM INTO 路径含单引号时仍能正确转义", async () => {
    const fixture = await createFixture("kanban's-backup-test-");
    const backup = await exportBackup(fixture);
    expect(backup.name).toContain("alpha-");
  });

  it("可以选择不导出附件", async () => {
    const fixture = await createFixture();
    await import("node:fs/promises").then(({ mkdir, writeFile }) =>
      mkdir(join(fixture.root, "projects", "alpha", "attachments"), {
        recursive: true,
      }).then(() =>
        writeFile(
          join(fixture.root, "projects", "alpha", "attachments", "note.txt"),
          "secret",
        ),
      ),
    );
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
      payload: { includeAttachments: false },
    });
    const archive = unzipSync(
      await import("node:fs/promises").then(({ readFile }) =>
        readFile(
          join(
            fixture.root,
            "projects",
            "alpha",
            "backups",
            response.json().name,
          ),
        ),
      ),
    );
    expect(
      Object.keys(archive).some((name) => name.startsWith("attachments/")),
    ).toBe(false);
  });

  it("附件文件进入备份且清单带哈希", async () => {
    const fixture = await createFixture();
    const attachments = join(fixture.root, "projects", "alpha", "attachments");
    await import("node:fs/promises").then(({ mkdir, writeFile }) =>
      mkdir(attachments, { recursive: true }).then(() =>
        writeFile(join(attachments, "note.txt"), "attachment"),
      ),
    );
    const backup = await exportBackup(fixture);
    const archive = await readArchive(fixture, backup.name);
    const manifest = JSON.parse(
      new TextDecoder().decode(archive["manifest.json"]!),
    ) as { files: Array<{ path: string; sha256: string }> };
    expect(new TextDecoder().decode(archive["attachments/note.txt"]!)).toBe(
      "attachment",
    );
    expect(
      manifest.files.some(
        (file) =>
          file.path === "attachments/note.txt" && file.sha256.length === 64,
      ),
    ).toBe(true);
  });

  it("附件导出计数与恢复预演一致，恢复后附件仍可读取", async () => {
    const fixture = await createFixture();
    const boundary = "kboard-backup-attachment-boundary";
    const upload = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/items/KB-1/attachments`,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="note.txt"\r\nContent-Type: text/plain\r\n\r\n`),
        Buffer.from("backup attachment"),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(upload.statusCode).toBe(201);
    const attachment = upload.json().attachment as { id: string };

    const exported = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
      payload: {},
    });
    expect(exported.statusCode).toBe(201);
    expect(exported.json().counts.attachments).toBeGreaterThan(0);
    const name = exported.json().name as string;

    const preview = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore/preview`,
      payload: { name },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().backup.attachments).toBe(exported.json().counts.attachments);
    expect(preview.json().current.attachments).toBe(exported.json().counts.attachments);

    fixture.database.close();
    const restored = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name, token: preview.json().token },
    });
    expect(restored.statusCode).toBe(200);
    const attachments = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/items/KB-1/attachments`,
    });
    expect(attachments.json().attachments).toHaveLength(exported.json().counts.attachments);
    expect(attachments.json().attachments[0].id).toBe(attachment.id);
  });

  it("列表按最新备份优先且带文件信息", async () => {
    const fixture = await createFixture();
    const first = await exportBackup(fixture);
    const second = await exportBackup(fixture);
    const response = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
    });
    expect(response.json().backups[0].name).toBe(second.name);
    expect(response.json().backups[1].name).toBe(first.name);
    expect(response.json().backups[0].size).toBeGreaterThan(0);
  });

  it("删除只移除指定备份", async () => {
    const fixture = await createFixture();
    const first = await exportBackup(fixture);
    const second = await exportBackup(fixture);
    const response = await fixture.app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${fixture.projectId}/backups/${first.name}`,
    });
    expect(response.statusCode).toBe(204);
    expect(
      await fixture.app
        .inject({
          method: "GET",
          url: `/api/v1/projects/${fixture.projectId}/backups`,
        })
        .then((value) =>
          value.json().backups.map((entry: { name: string }) => entry.name),
        ),
    ).toEqual([second.name]);
  });

  it("合法备份校验通过", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    expect(
      (
        await fixture.app.inject({
          method: "POST",
          url: `/api/v1/projects/${fixture.projectId}/backups/${backup.name}/verify`,
        })
      ).json().ok,
    ).toBe(true);
  });

  it("数据库字节篡改被哈希检测拒绝", async () => {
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
    const database = archive["project.db"]!;
    database[database.length - 1] = database[database.length - 1]! ^ 1;
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(archivePath, zipSync(archive)),
    );
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/backups/${backup.name}/verify`,
    });
    expect(response.json().code).toBe("BACKUP_HASH_MISMATCH");
  });

  it("预演不会改变项目数据", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const before = fixture.database.prepare("SELECT * FROM items").all();
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore/preview`,
      payload: { name: backup.name },
    });
    expect(response.statusCode).toBe(200);
    expect(fixture.database.prepare("SELECT * FROM items").all()).toEqual(
      before,
    );
  });

  it("恢复缺少令牌时拒绝", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name },
    });
    expect(response.json().code).toBe("RESTORE_TOKEN_INVALID");
  });

  it("恢复错误令牌时拒绝", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name, token: "wrong" },
    });
    expect(response.json().code).toBe("RESTORE_TOKEN_INVALID");
  });

  it("恢复令牌超过五分钟后失效", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const preview = await previewBackup(fixture, backup.name);
    fixture.advance(5 * 60 * 1000 + 1);
    const response = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/restore`,
      payload: { name: backup.name, token: preview.token },
    });
    expect(response.json().code).toBe("RESTORE_TOKEN_INVALID");
  });

  it("恢复锁期间拒绝同项目数据库操作", async () => {
    const fixture = await createFixture();
    const release = fixture.projects.lockForRestore(fixture.projectId);
    try {
      expect(() => fixture.projects.open(fixture.projectId)).toThrowError(
        DomainError,
      );
      expect(() =>
        fixture.projects.transaction(fixture.projectId, () => undefined),
      ).toThrowError(DomainError);
    } finally {
      release();
    }
  });
});
