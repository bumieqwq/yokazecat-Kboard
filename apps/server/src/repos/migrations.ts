import type Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";

export interface Migration {
  version: number;
  sql: string;
}

/**
 * 按版本号顺序执行迁移。
 *
 * - 幂等：版本号不大于当前 `user_version` 的迁移会跳过；
 * - 顺序严格：发现版本跳跃即抛 MIGRATION_SEQUENCE_GAP，避免漏迁移；
 * - 回滚：每个迁移与版本号更新在同一事务内，失败则结构和版本一起回滚。
 */
export function runMigrations(
  database: Database.Database,
  migrations: readonly Migration[],
): number {
  const ordered = [...migrations].sort(
    (left, right) => left.version - right.version,
  );
  let currentVersion = Number(
    database.pragma("user_version", { simple: true }),
  );

  for (const migration of ordered) {
    if (migration.version <= currentVersion) {
      continue;
    }
    if (migration.version !== currentVersion + 1) {
      throw new DomainError(
        "MIGRATION_SEQUENCE_GAP",
        `迁移版本不连续：期望 ${currentVersion + 1}，实际 ${migration.version}`,
        { field: "version", suggestion: "检查 migrations 目录是否缺文件" },
      );
    }
    database.transaction(() => {
      database.exec(migration.sql);
      database.pragma(`user_version = ${migration.version}`);
    })();
    currentVersion = migration.version;
  }

  return currentVersion;
}
