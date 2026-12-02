import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { sha256File } from "./infra/hash.js";
import { resolveWorkspace } from "./infra/workspace.js";
import { RegistryRepo } from "./repos/registry-repo.js";
import { VaultStore } from "./repos/vault-store.js";
import { closeFixtures, createFixture, exportBackup } from "./backup-test-support.js";

describe("工作区保险库", () => {
  it("同名不同内容的备份不会覆盖保险库原文件", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const target = join(fixture.root, "_backups", fixture.projectId, name);
      const before = await readFile(target);
      const source = await fixture.store.resolveBackup(fixture.projectId, name);
      await writeFile(source, Buffer.concat([await readFile(source), Buffer.from("changed")]));
      const vault = new VaultStore(resolveWorkspace(fixture.root), fixture.store);
      await expect(vault.copyBackup(fixture.projectId, name)).rejects.toMatchObject({ code: "BACKUP_INVALID" });
      expect(await readFile(target)).toEqual(before);
    } finally { await closeFixtures(); }
  });

  it("同名同内容的备份复制为幂等成功且不改写原文件", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const target = join(fixture.root, "_backups", fixture.projectId, name);
      const before = await readFile(target);
      const vault = new VaultStore(resolveWorkspace(fixture.root), fixture.store);
      await expect(vault.copyBackup(fixture.projectId, name)).resolves.toBeUndefined();
      expect(await readFile(target)).toEqual(before);
    } finally { await closeFixtures(); }
  });

  it("导出后复制 zip 与 sidecar 且哈希一致", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const zip = join(fixture.root, "_backups", fixture.projectId, name);
      const sidecar = JSON.parse(await readFile(`${zip}.manifest.json`, "utf8")) as { archiveSha256: string };
      expect(sidecar.archiveSha256).toBe(await sha256File(zip));
    } finally { await closeFixtures(); }
  });

  it("列表包含项目元数据并支持项目过滤", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const all = await fixture.app.inject({ method: "GET", url: "/api/v1/vault/backups" });
      const filtered = await fixture.app.inject({ method: "GET", url: `/api/v1/vault/backups?projectId=${fixture.projectId}` });
      expect(all.json().backups[0].name).toBe(name);
      expect(filtered.json().backups).toHaveLength(1);
      expect(filtered.json().backups[0].projectId).toBe(fixture.projectId);
    } finally { await closeFixtures(); }
  });

  it("物理删除原项目后仍可预览并恢复且三处 id 一致", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      fixture.database.close();
      await rm(join(fixture.root, "projects", "alpha"), { recursive: true, force: true });
      const scan = await fixture.app.inject({ method: "POST", url: "/api/v1/projects/rescan" });
      expect(scan.json().missing).toBe(1);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      expect(preview.statusCode).toBe(200);
      const restored = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token } });
      expect(restored.statusCode).toBe(201);
      const newId = restored.json().projectId as string;
      expect(newId).not.toBe(fixture.projectId);
      const record = fixture.registry.prepare("SELECT id, path, state FROM projects WHERE id = ?").get(newId) as { id: string; path: string; state: string };
      const manifest = JSON.parse(await readFile(join(fixture.root, record.path, "project.json"), "utf8")) as { id: string; restoredFrom: { projectId: string } };
      const database = new Database(join(fixture.root, record.path, "project.db"), { readonly: true });
      const meta = database.prepare("SELECT value FROM meta WHERE key = 'project_id'").get() as { value: string };
      const restoredFrom = database.prepare("SELECT value FROM meta WHERE key = 'restored_from'").get() as { value: string };
      expect(record.id).toBe(newId);
      expect(manifest.id).toBe(newId);
      expect(meta.value).toBe(newId);
      expect(manifest.restoredFrom.projectId).toBe(fixture.projectId);
      expect(JSON.parse(restoredFrom.value)).toMatchObject({ projectId: fixture.projectId, backupName: name });
      expect(database.pragma("integrity_check", { simple: true })).toBe("ok");
      database.close();
      expect(record.state).toBe("active");
      const opened = await fixture.app.inject({ method: "GET", url: `/api/v1/projects/${newId}` });
      expect(opened.statusCode).toBe(200);
      const items = await fixture.app.inject({ method: "GET", url: `/api/v1/projects/${newId}/items` });
      expect(items.json().items).toHaveLength(1);
    } finally { await closeFixtures(); }
  });

  it("恢复数据计数与备份清单一致", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      const restored = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token } });
      expect(restored.json().counts).toMatchObject({ items: 1, comments: 1, labels: 1, checklistItems: 0 });
    } finally { await closeFixtures(); }
  });

  it("slug 冲突时自动选择 -2", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      const restored = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token } });
      expect(restored.json().slug).toBe("alpha-2");
    } finally { await closeFixtures(); }
  });

  it("允许恢复时自定义项目名称与 slug", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      const restored = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token, newName: "恢复副本", slug: "alpha-copy" } });
      expect(restored.json().slug).toBe("alpha-copy");
      const row = fixture.registry.prepare("SELECT name FROM projects WHERE id = ?").get(restored.json().projectId) as { name: string };
      expect(row.name).toBe("恢复副本");
    } finally { await closeFixtures(); }
  });

  it("令牌缺失时返回 400", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const response = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: "" } });
      expect(response.statusCode).toBe(400);
      expect(response.json().code).toBe("RESTORE_TOKEN_INVALID");
    } finally { await closeFixtures(); }
  });

  it("令牌过期时返回 400", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      fixture.advance(5 * 60 * 1000 + 1);
      const response = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token } });
      expect(response.statusCode).toBe(400);
    } finally { await closeFixtures(); }
  });

  it("令牌与项目不匹配时返回 400", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      const response = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: "p_00000000000000000000000000", backupName: name, token: preview.json().token } });
      expect(response.statusCode).toBe(400);
    } finally { await closeFixtures(); }
  });

  it("篡改保险库包会被拒绝且不产生新项目", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const archive = join(fixture.root, "_backups", fixture.projectId, name);
      const bytes = await readFile(archive);
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
      await import("node:fs/promises").then(({ writeFile }) => writeFile(archive, bytes));
      const registry = new RegistryRepo(fixture.registry);
      const before = registry.all().length;
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      expect(preview.statusCode).toBe(400);
      expect(registry.all()).toHaveLength(before);
    } finally { await closeFixtures(); }
  });

  it("恢复后原 missing 记录与保险库副本保持不变", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      fixture.database.close();
      await rm(join(fixture.root, "projects", "alpha"), { recursive: true, force: true });
      await fixture.app.inject({ method: "POST", url: "/api/v1/projects/rescan" });
      const before = await sha256File(join(fixture.root, "_backups", fixture.projectId, name));
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, backupName: name } });
      await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: preview.json().token } });
      expect(new RegistryRepo(fixture.registry).get(fixture.projectId)?.state).toBe("missing");
      expect(await sha256File(join(fixture.root, "_backups", fixture.projectId, name))).toBe(before);
    } finally { await closeFixtures(); }
  });

  it("保险库按 keep 设置删除最旧副本", async () => {
    const fixture = await createFixture();
    try {
      await fixture.app.inject({ method: "PUT", url: "/api/v1/backups/settings", payload: { enabled: false, intervalHours: 24, keep: 1 } });
      await exportBackup(fixture);
      fixture.advance(1000);
      const newest = await exportBackup(fixture);
      const list = await fixture.app.inject({ method: "GET", url: `/api/v1/vault/backups?projectId=${fixture.projectId}` });
      expect(list.json().backups).toHaveLength(1);
      expect(list.json().backups[0].name).toBe(newest.name);
    } finally { await closeFixtures(); }
  });

  it("恢复接口拒绝旧的同义字段", async () => {
    const fixture = await createFixture();
    try {
      const { name } = await exportBackup(fixture);
      const preview = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore/preview", payload: { projectId: fixture.projectId, name } });
      expect(preview.statusCode).toBe(400);
      expect(preview.json().code).toBe("VALIDATION_FAILED");
      const restore = await fixture.app.inject({ method: "POST", url: "/api/v1/vault/restore", payload: { projectId: fixture.projectId, backupName: name, token: "unused", projectName: "旧名称" } });
      expect(restore.statusCode).toBe(400);
      expect(restore.json().code).toBe("VALIDATION_FAILED");
    } finally { await closeFixtures(); }
  });
});
