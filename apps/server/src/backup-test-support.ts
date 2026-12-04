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

export interface Fixture {
  root: string;
  app: ReturnType<typeof createApp>;
  registry: Database.Database;
  projectId: string;
  database: Database.Database;
  backups: BackupService;
  store: BackupStore;
  projects: ProjectDbRepo;
  settings: SettingsService;
  advance(milliseconds: number): void;
  now(): Date;
  close(): Promise<void>;
}

const fixtures: Fixture[] = [];

export async function closeFixtures(): Promise<void> {
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.close()));
}

export async function createFixture(
  prefix = "kanban-backup-test-",
): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  let currentTime = new Date("2026-12-02T00:00:00.000Z").getTime();
  const clock = { now: () => new Date(currentTime) };
  const registry = new Database(join(root, "registry.db"));
  const app = createApp({
    registry,
    workspaceRoot: root,
    logger: false,
    clock,
  });
  await app.ready();
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name: "Alpha", slug: "alpha" },
  });
  const projectId = created.json().project.id as string;
  await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}` });
  const database = new Database(join(root, "projects", "alpha", "project.db"));
  database
    .prepare(
      "INSERT INTO items(id,seq,key,kind,title,body,status_id,priority,rank,version,created_at,updated_at) VALUES('item-1',1,'KB-1','task','原始标题','正文','backlog',2,'a',1,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')",
    )
    .run();
  database
    .prepare(
      "INSERT INTO comments(id,item_id,body,created_at,updated_at) VALUES('comment-1','item-1','评论','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')",
    )
    .run();
  database
    .prepare(
      "INSERT INTO labels(id,name,color,created_at) VALUES('label-1','标签','#123456','2026-01-01T00:00:00.000Z')",
    )
    .run();
  const registryRepo = new RegistryRepo(registry);
  const settings = new SettingsService(registryRepo);
  const projects = new ProjectDbRepo(
    registryRepo,
    new ProjectStore(resolveWorkspace(root)),
  );
  const store = new BackupStore(resolveWorkspace(root), registryRepo);
  const backups = new BackupService(
    store,
    projects,
    registryRepo,
    settings,
    clock,
    { error: () => undefined },
  );
  const fixture: Fixture = {
    root,
    app,
    registry,
    projectId,
    database,
    backups,
    store,
    projects,
    settings,
    now: () => new Date(currentTime),
    advance: (milliseconds) => {
      currentTime += milliseconds;
    },
    close: async () => {
      projects.closeAll();
      if (database.open) database.close();
      await app.close();
      if (registry.open) registry.close();
      await rm(root, { recursive: true, force: true });
    },
  };
  fixtures.push(fixture);
  return fixture;
}

export function createScheduler(fixture: Fixture): BackupScheduler {
  const clock = { now: fixture.now };
  const registryRepo = new RegistryRepo(fixture.registry);
  return new BackupScheduler(
    fixture.backups,
    fixture.settings,
    registryRepo,
    clock,
    { error: () => undefined },
  );
}

export async function exportBackup(
  fixture: Fixture,
): Promise<{ name: string }> {
  const response = await fixture.app.inject({
    method: "POST",
    url: `/api/v1/projects/${fixture.projectId}/backups`,
    payload: {},
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { name: string };
}

export async function previewBackup(
  fixture: Fixture,
  name: string,
): Promise<{ token: string }> {
  const response = await fixture.app.inject({
    method: "POST",
    url: `/api/v1/projects/${fixture.projectId}/restore/preview`,
    payload: { name },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as { token: string };
}

export async function readArchive(
  fixture: Fixture,
  name: string,
): Promise<Record<string, Uint8Array>> {
  return unzipSync(
    await readFile(join(fixture.root, "projects", "alpha", "backups", name)),
  );
}
