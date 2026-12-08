import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type Database from "better-sqlite3";
import { systemClock, type Clock } from "../infra/clock.js";
import { EventBus } from "../infra/event-bus.js";
import { resolveWorkspace } from "../infra/workspace.js";
import { runMigrations } from "../repos/migrations.js";
import { RegistryRepo } from "../repos/registry-repo.js";
import { ProjectStore } from "../repos/project-store.js";
import { ProjectDbRepo } from "../repos/project-db.js";
import { ActivityRepo } from "../repos/activity-repo.js";
import { SettingsService } from "../services/settings-service.js";
import { RealtimeHub } from "../realtime/hub.js";
import { TicketStore } from "../realtime/tickets.js";
import type { CoreKernel, KernelLogger } from "./types.js";

const REGISTRY_MIGRATION = fileURLToPath(
  new URL("../repos/migrations/001_registry.sql", import.meta.url),
);
const REGISTRY_MIGRATION_V2 = fileURLToPath(
  new URL("../repos/migrations/002_registry.sql", import.meta.url),
);
const REGISTRY_MIGRATION_V3 = fileURLToPath(
  new URL("../repos/migrations/003_registry.sql", import.meta.url),
);
const REGISTRY_MIGRATION_V4 = fileURLToPath(
  new URL("../repos/migrations/004_registry.sql", import.meta.url),
);

let cachedRegistryMigrations: Array<{ version: number; sql: string }> | null = null;

function registryMigrations(): Array<{ version: number; sql: string }> {
  if (!cachedRegistryMigrations) {
    cachedRegistryMigrations = [
      { version: 1, sql: readFileSync(REGISTRY_MIGRATION, "utf8") },
      { version: 2, sql: readFileSync(REGISTRY_MIGRATION_V2, "utf8") },
      { version: 3, sql: readFileSync(REGISTRY_MIGRATION_V3, "utf8") },
      { version: 4, sql: readFileSync(REGISTRY_MIGRATION_V4, "utf8") },
    ];
  }
  return cachedRegistryMigrations;
}

const noopLogger: KernelLogger = {
  warn: () => undefined,
  error: () => undefined,
};

export interface KernelOptions {
  registry: Database.Database;
  workspaceRoot: string;
  clock?: Clock;
  logger?: KernelLogger;
}

export function createCoreKernel(options: KernelOptions): CoreKernel {
  const clock = options.clock ?? systemClock;
  const logger = options.logger ?? noopLogger;
  runMigrations(options.registry, registryMigrations());

  const paths = resolveWorkspace(options.workspaceRoot);
  const registryRepo = new RegistryRepo(options.registry);
  const projectStore = new ProjectStore(paths);
  const projectDb = new ProjectDbRepo(registryRepo, projectStore);
  const activityRepo = new ActivityRepo();
  const settingsService = new SettingsService(registryRepo);
  const bus = new EventBus((err, event) =>
    logger.error({ err, kind: event.kind }, "realtime publish failed"),
  );
  const hub = new RealtimeHub(bus, (projectId) =>
    logger.warn({ projectId }, "websocket client is backpressured"),
  );
  const tickets = new TicketStore();

  return {
    registryDb: options.registry,
    workspaceRoot: options.workspaceRoot,
    clock,
    logger,
    paths,
    bus,
    registryRepo,
    projectStore,
    projectDb,
    activityRepo,
    settingsService,
    hub,
    tickets,
  };
}
