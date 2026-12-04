import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrations, type Migration } from "./migrations.js";
import { MIGRATIONS, CURRENT_SCHEMA_VERSION } from "./project-db.js";

const temporaryDirectories: string[] = [];

async function createDatabase(): Promise<Database.Database> {
  const directory = await mkdtemp(join(tmpdir(), "kanban-migration-"));
  temporaryDirectories.push(directory);
  return new Database(join(directory, "test.db"));
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const createMeta: Migration = {
  version: 1,
  sql: "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
};

describe("runMigrations", () => {
  it("从空数据库升级到最新版本", async () => {
    const database = await createDatabase();

    expect(runMigrations(database, [createMeta])).toBe(1);
    expect(Number(database.pragma("user_version", { simple: true }))).toBe(1);
    expect(
      database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
        )
        .get(),
    ).toBeDefined();
    database.close();
  });

  it("重复执行保持幂等", async () => {
    const database = await createDatabase();

    expect(runMigrations(database, [createMeta])).toBe(1);
    expect(runMigrations(database, [createMeta])).toBe(1);
    expect(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
        )
        .get(),
    ).toEqual({ count: 1 });
    database.close();
  });

  it("迁移失败时回滚结构与版本号", async () => {
    const database = await createDatabase();
    const broken: Migration = {
      version: 1,
      sql: "CREATE TABLE partial (id INTEGER); INVALID SQL;",
    };

    expect(() => runMigrations(database, [broken])).toThrow();
    expect(Number(database.pragma("user_version", { simple: true }))).toBe(0);
    expect(
      database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'partial'",
        )
        .get(),
    ).toBeUndefined();
    database.close();
  });

  it("版本号跳跃时报稳定错误码", async () => {
    const database = await createDatabase();
    const skip: Migration = { version: 2, sql: "CREATE TABLE later (id INTEGER);" };

    expect(() => runMigrations(database, [skip])).toThrowError(
      expect.objectContaining({ code: "MIGRATION_SEQUENCE_GAP" }),
    );
    expect(Number(database.pragma("user_version", { simple: true }))).toBe(0);
    database.close();
  });

  it("旧项目库从 10 迁移到 13 并创建附件表、父子列、引用表、周期任务表与 Agent 变更快照表", async () => {
    const database = await createDatabase();
    const migrations = MIGRATIONS.map((entry) => ({
      version: entry.version,
      sql: readFileSync(fileURLToPath(new URL(`./migrations/${entry.filename}`, import.meta.url)), "utf8"),
    }));
    expect(runMigrations(database, migrations.slice(0, 10))).toBe(10);
    expect(runMigrations(database, migrations.slice(0, 11))).toBe(11);
    expect(runMigrations(database, migrations.slice(0, 12))).toBe(12);
    expect(runMigrations(database, migrations)).toBe(13);
    expect(CURRENT_SCHEMA_VERSION).toBe(13);
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='attachments'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_attachments_item'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='item_references'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_items_parent'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_item_refs_target'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='recurring_rules'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_recurring_next_run'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_change_snapshots'").get()).toBeDefined();
    expect(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_agent_changes_created'").get()).toBeDefined();
    database.close();
  });
});
