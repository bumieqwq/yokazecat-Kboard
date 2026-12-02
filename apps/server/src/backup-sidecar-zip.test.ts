import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractZip, writeZip } from "./infra/zip.js";
import { CURRENT_SCHEMA_VERSION } from "./repos/project-db.js";
import {
  closeFixtures,
  createFixture,
  exportBackup,
} from "./backup-test-support.js";

afterEach(closeFixtures);

describe("backup sidecars and ZIP streams", () => {
  it("lists sidecar metadata after archive damage while verification fails", async () => {
    const fixture = await createFixture();
    const backup = await exportBackup(fixture);
    const archivePath = join(
      fixture.root,
      "projects",
      "alpha",
      "backups",
      backup.name,
    );
    await writeFile(archivePath, "damaged archive");
    const listed = await fixture.app.inject({
      method: "GET",
      url: `/api/v1/projects/${fixture.projectId}/backups`,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().backups[0]).toMatchObject({
      name: backup.name,
      verified: true,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
    const verified = await fixture.app.inject({
      method: "POST",
      url: `/api/v1/projects/${fixture.projectId}/backups/${backup.name}/verify`,
    });
    expect(verified.statusCode).toBe(400);
  });

  it("reads automatic backup time from sidecar when archive is damaged", async () => {
    const fixture = await createFixture();
    await fixture.backups.automaticBackup(fixture.projectId);
    const entry = (await fixture.store.list(fixture.projectId))[0]!;
    await writeFile(entry.path, "damaged archive");
    await expect(
      fixture.backups.lastAutomaticBackupAt(fixture.projectId),
    ).resolves.toBe(fixture.now().toISOString());
  });

  it("round-trips a multi-chunk file without listener warnings", async () => {
    const fixture = await createFixture();
    const source = join(fixture.root, "pressure-source.bin");
    const archive = join(fixture.root, "pressure.zip");
    const extracted = join(fixture.root, "pressure-extracted");
    const expected = randomBytes(6 * 1024 * 1024);
    await writeFile(source, expected);
    const warnings: Error[] = [];
    const onWarning = (warning: Error): void => {
      if (warning.name === "MaxListenersExceededWarning") warnings.push(warning);
    };
    process.on("warning", onWarning);
    try {
      await writeZip(archive, [
        { name: "manifest.json", filename: source },
        { name: "project.json", filename: source },
        { name: "project.db", filename: source },
        { name: "README.md", filename: source },
        { name: "attachments/large.bin", filename: source },
      ]);
      await extractZip(archive, extracted);
      expect(await readFile(join(extracted, "attachments", "large.bin"))).toEqual(
        expected,
      );
      expect(warnings).toEqual([]);
    } finally {
      process.off("warning", onWarning);
    }
  });
});
