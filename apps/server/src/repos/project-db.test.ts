import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { resolveWorkspace } from "../infra/workspace.js";
import { runMigrations } from "./migrations.js";
import { RegistryRepo } from "./registry-repo.js";
import { ProjectStore } from "./project-store.js";
import { ProjectDbRepo } from "./project-db.js";
import { ProjectService } from "../services/project-service.js";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
});

async function setup(maxPoolSize = 3) {
  const dir = await mkdtemp(join(tmpdir(), "kboard-pool-"));
  const registry = new Database(join(dir, "registry.db"));
  const v1 = await readFile(fileURLToPath(new URL("./migrations/001_registry.sql", import.meta.url)), "utf8");
  const v2 = await readFile(fileURLToPath(new URL("./migrations/002_registry.sql", import.meta.url)), "utf8");
  runMigrations(registry, [{ version: 1, sql: v1 }, { version: 2, sql: v2 }]);
  const registryRepo = new RegistryRepo(registry);
  const store = new ProjectStore(resolveWorkspace(dir));
  const projectDb = new ProjectDbRepo(registryRepo, store, maxPoolSize);
  const projects = new ProjectService(registryRepo, store, projectDb);
  await projects.initialize();
  cleanups.push(async () => {
    projectDb.closeAll();
    if (registry.open) registry.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, projects, projectDb };
}

describe("ProjectDbRepo 有界 LRU 连接池", () => {
  it("复用同一项目连接并在超过上限时驱逐最久未用连接", async () => {
    const { projects, projectDb } = await setup(2);
    const ids: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const created = await projects.create({ name: `项目 ${i}`, slug: `proj-${i}`, icon: "iconoven:folder-open", color: "#39C5BB", git: { enabled: false, repoPath: null } });
      ids.push(created.project.id);
    }

    const db1First = projectDb.withConnection(ids[0]!, (db) => db);
    const db1Second = projectDb.withConnection(ids[0]!, (db) => db);
    expect(db1Second).toBe(db1First);
    expect(projectDb.poolSize()).toBe(1);

    const db2 = projectDb.withConnection(ids[1]!, (db) => db);
    expect(projectDb.poolSize()).toBe(2);
    // 刷新 ids[0] 的 LRU 热度，打开 ids[2] 应驱逐 ids[1]
    projectDb.withConnection(ids[0]!, () => undefined);
    projectDb.withConnection(ids[2]!, () => undefined);
    expect(projectDb.poolSize()).toBe(2);
    expect(db1First.open).toBe(true);
    expect(db2.open).toBe(false);
  });

  it("嵌套打开两库时不驱逐使用中的连接，退出后自动修剪", async () => {
    const { projects, projectDb } = await setup(1);
    const p1 = (await projects.create({ name: "源项目", slug: "src-proj", icon: "iconoven:folder-open", color: "#39C5BB", git: { enabled: false, repoPath: null } })).project.id;
    const p2 = (await projects.create({ name: "目标项目", slug: "dst-proj", icon: "iconoven:folder-open", color: "#39C5BB", git: { enabled: false, repoPath: null } })).project.id;

    projectDb.withConnection(p1, (db1) => {
      projectDb.withConnection(p2, (db2) => {
        expect(db1.open).toBe(true);
        expect(db2.open).toBe(true);
      });
      expect(db1.open).toBe(true);
    });
    expect(projectDb.poolSize()).toBe(1);
  });

  it("lockForRestore 与 closeAll 正确释放连接句柄", async () => {
    const { projects, projectDb } = await setup(4);
    const p1 = (await projects.create({ name: "锁测试", slug: "lock-proj", icon: "iconoven:folder-open", color: "#39C5BB", git: { enabled: false, repoPath: null } })).project.id;
    const db = projectDb.withConnection(p1, (conn) => conn);
    expect(db.open).toBe(true);
    const release = projectDb.lockForRestore(p1);
    expect(db.open).toBe(false);
    expect(projectDb.poolSize()).toBe(0);
    release();
    projectDb.withConnection(p1, () => undefined);
    expect(projectDb.poolSize()).toBe(1);
    projectDb.closeAll();
    expect(projectDb.poolSize()).toBe(0);
  });

  it("maxPoolSize=0 时即用即关不保留文件句柄", async () => {
    const { projects, projectDb } = await setup(0);
    const p1 = (await projects.create({ name: "无池项目", slug: "nopool-proj", icon: "iconoven:folder-open", color: "#39C5BB", git: { enabled: false, repoPath: null } })).project.id;
    const db = projectDb.withConnection(p1, (conn) => {
      expect(conn.open).toBe(true);
      return conn;
    });
    expect(db.open).toBe(false);
    expect(projectDb.poolSize()).toBe(0);
  });
});
