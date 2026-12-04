import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import type { ModuleManifestDto } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { WorkspacePaths } from "../infra/workspace.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { ActivityRepo } from "../repos/activity-repo.js";
import type { SettingsService } from "../services/settings-service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { TicketStore } from "../realtime/tickets.js";
import type { McpToolName } from "../mcp/tools.js";
import type { ServiceRegistry } from "./service-registry.js";

export type ModuleCategory = ModuleManifestDto["category"];

export interface KernelLogger {
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface CoreKernel {
  readonly registryDb: Database.Database;
  readonly workspaceRoot: string;
  readonly clock: Clock;
  readonly logger: KernelLogger;
  readonly paths: WorkspacePaths;
  readonly bus: EventBus;
  readonly registryRepo: RegistryRepo;
  readonly projectStore: ProjectStore;
  readonly projectDb: ProjectDbRepo;
  readonly activityRepo: ActivityRepo;
  readonly settingsService: SettingsService;
  readonly hub: RealtimeHub;
  readonly tickets: TicketStore;
}

export type RouteRegistrar = (app: FastifyInstance) => void;
export type LifecycleHook = () => Promise<void> | void;

export interface ServerModuleContext {
  readonly kernel: CoreKernel;
  readonly services: ServiceRegistry;
  registerRoutes(registrar: RouteRegistrar): void;
  onStart(hook: LifecycleHook): void;
  onDispose(hook: () => void): void;
  isModuleEnabled(id: string): boolean;
  isMcpToolEnabled(tool: McpToolName): boolean;
}

export interface ServerModule {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly category: ModuleCategory;
  readonly required?: boolean;
  readonly dependsOn?: readonly string[];
  readonly mcpTools?: readonly McpToolName[];
  register(ctx: ServerModuleContext): void;
}
