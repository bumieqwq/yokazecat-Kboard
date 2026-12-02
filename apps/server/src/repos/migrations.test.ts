import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrations, type Migration } from "./migrations.js";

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
});
