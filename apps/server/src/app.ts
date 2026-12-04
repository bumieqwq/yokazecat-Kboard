import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { LogController, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import type Database from "better-sqlite3";
import { APP_VERSION } from "@kboard/shared";
import { createLogger } from "./infra/logger.js";
import { systemClock, type Clock } from "./infra/clock.js";
import { resolveWorkspace } from "./infra/workspace.js";
import { runMigrations } from "./repos/migrations.js";
import { RegistryRepo } from "./repos/registry-repo.js";
import { ProjectStore } from "./repos/project-store.js";
import { ProjectService } from "./services/project-service.js";
import { getHealthStatus } from "./services/health-service.js";
import { registerProjectRoutes } from "./http/routes/projects.js";
import { registerItemRoutes } from "./http/routes/items.js";
import { registerBoardRoutes } from "./http/routes/board.js";
import { ProjectDbRepo } from "./repos/project-db.js";
import { ItemRepo } from "./repos/item-repo.js";
import { BoardRepo } from "./repos/board-repo.js";
import { ItemService } from "./services/item-service.js";
import { BoardService } from "./services/board-service.js";
import { registerErrorHandler } from "./http/errors.js";
import { CollaborationService } from "./services/collaboration-service.js";
import { CommentRepo } from "./repos/comment-repo.js";
import { LabelRepo } from "./repos/label-repo.js";
import { ChecklistRepo } from "./repos/checklist-repo.js";
import { ActivityRepo } from "./repos/activity-repo.js";
import { registerCollaborationRoutes } from "./http/routes/collaboration.js";
import { EventBus } from "./infra/event-bus.js";
import { RealtimeHub } from "./realtime/hub.js";
import { TicketStore } from "./realtime/tickets.js";
import { registerRealtimeRoutes } from "./http/routes/realtime.js";
import { registerWebSocketServer } from "./ws/server.js";
import { BackupStore } from "./repos/backup-store.js";
import { BackupService } from "./services/backup-service.js";
import { SettingsService } from "./services/settings-service.js";
import { BackupScheduler } from "./services/backup-scheduler.js";
import { registerBackupRoutes } from "./http/routes/backups.js";
import { VaultStore } from "./repos/vault-store.js";
import { VaultService } from "./services/vault-service.js";
import { registerVaultRoutes } from "./http/routes/vault.js";
import { SlaRepo } from "./repos/sla-repo.js";
import { registerSlaRoutes } from "./http/routes/sla.js";
import { GitRepo } from "./repos/git-repo.js";
import { GitService } from "./services/git-service.js";
import { registerGitRoutes } from "./http/routes/git.js";
import { SprintRepo } from "./repos/sprint-repo.js";
import { ReleaseRepo } from "./repos/release-repo.js";
import { SprintService } from "./services/sprint-service.js";
import { ReleaseService } from "./services/release-service.js";
import { registerSprintRoutes } from "./http/routes/sprints.js";
import { registerReleaseRoutes } from "./http/routes/releases.js";
import { SearchRepo } from "./repos/search-repo.js";
import { SearchService } from "./services/search-service.js";
import { ViewRepo } from "./repos/view-repo.js";
import { ViewService } from "./services/view-service.js";
import { InboxRepo } from "./repos/inbox-repo.js";
import { InboxService } from "./services/inbox-service.js";
import { ReportService } from "./services/report-service.js";
import { registerInboxRoutes } from "./http/routes/inbox.js";
import { registerReportRoutes } from "./http/routes/reports.js";
import { registerViewRoutes } from "./http/routes/views.js";
import { M5Repo } from "./repos/m5-repo.js";
import { M5Service } from "./services/m5-service.js";
import { registerM5Routes } from "./http/routes/m5.js";
import { registerMcpRoutes } from "./http/routes/mcp.js";
import { McpTokenRepo } from "./repos/mcp-token-repo.js";
import { McpAuditRepo } from "./repos/mcp-audit-repo.js";
import { McpTokenService } from "./services/mcp-token-service.js";
import { McpToolService } from "./mcp/service.js";
import { FieldRepo } from "./repos/field-repo.js";
import { FieldService } from "./services/field-service.js";
import { registerFieldRoutes } from "./http/routes/fields.js";
import { AutomationRepo } from "./repos/automation-repo.js";
import { AutomationService } from "./services/automation-service.js";
import { registerAutomationRoutes } from "./http/routes/automation.js";
import { BulkService } from "./services/bulk-service.js";
import { registerBulkRoutes } from "./http/routes/bulk.js";
import { TemplateRepo } from "./repos/template-repo.js";
import { TemplateService } from "./services/template-service.js";
import { registerTemplateRoutes } from "./http/routes/templates.js";
import { AttachmentRepo } from "./repos/attachment-repo.js";
import { AttachmentService } from "./services/attachment-service.js";
import { registerAttachmentRoutes } from "./http/routes/attachments.js";

const REGISTRY_MIGRATION = fileURLToPath(
  new URL("./repos/migrations/001_registry.sql", import.meta.url),
);
const REGISTRY_MIGRATION_V2 = fileURLToPath(
  new URL("./repos/migrations/002_registry.sql", import.meta.url),
);

export interface AppOptions {
  registry: Database.Database;
  workspaceRoot: string;
  clock?: Clock;
  logger?: boolean;
  serveWeb?: boolean;
}

export function createApp(options: AppOptions): FastifyInstance {
  const clock = options.clock ?? systemClock;
  const startedAt = clock.now().getTime();
  runMigrations(options.registry, [
    { version: 1, sql: readFileSync(REGISTRY_MIGRATION, "utf8") },
    { version: 2, sql: readFileSync(REGISTRY_MIGRATION_V2, "utf8") },
  ]);

  const app = Fastify({
    logger: options.logger === false ? false : createLogger(),
    requestIdHeader: "x-trace-id",
    logController: new LogController({ requestIdLogLabel: "traceId" }),
  });

  app.register(fastifyMultipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });

  app.get("/health", async () =>
    getHealthStatus(startedAt, clock, APP_VERSION),
  );

  const webDist = fileURLToPath(new URL("../../web/dist/", import.meta.url));
  const serveWeb = options.serveWeb === true && existsSync(webDist);
  registerErrorHandler(app, serveWeb ? async (request, reply) => {
    if (request.url.startsWith("/api/") || request.url.startsWith("/ws")) {
      return reply.code(404).type("application/problem+json").send({
        type: "about:blank", title: "NOT_FOUND", status: 404,
        detail: `路由不存在：${request.method} ${request.url}`, code: "NOT_FOUND",
      });
    }
    return reply.sendFile("index.html");
  } : undefined);

  const paths = resolveWorkspace(options.workspaceRoot);
  const registryRepo = new RegistryRepo(options.registry);
  const projectStore = new ProjectStore(paths);
  const projectDb = new ProjectDbRepo(registryRepo, projectStore);
  const attachmentService = new AttachmentService(new AttachmentRepo(projectDb), registryRepo, projectStore, clock);
  registerAttachmentRoutes(app, attachmentService);
  const inboxRepo = new InboxRepo(projectDb);
  registerInboxRoutes(app, new InboxService(registryRepo, inboxRepo, clock));
  registerReportRoutes(app, new ReportService(registryRepo, inboxRepo, clock));
  const projectService = new ProjectService(
    registryRepo,
    projectStore,
    projectDb,
    { warn: (details, message) => app.log.warn(details, message) },
  );
  const backupStore = new BackupStore(paths, registryRepo);
  const vaultStore = new VaultStore(paths, backupStore);
  const settingsService = new SettingsService(registryRepo);
  const backupService = new BackupService(
    backupStore,
    projectDb,
    registryRepo,
    settingsService,
    clock,
    {
      error: (fields, message) => app.log.error(fields, message),
    },
    undefined,
    vaultStore,
    { warn: (fields, message) => app.log.warn(fields, message) },
  );
  const backupScheduler = new BackupScheduler(
    backupService,
    settingsService,
    registryRepo,
    clock,
    {
      error: (fields, message) => app.log.error(fields, message),
    },
  );
  registerBackupRoutes(app, backupService, settingsService);
  registerVaultRoutes(app, new VaultService(
    vaultStore,
    backupStore,
    registryRepo,
    projectService,
    paths,
    clock,
  ));
  app.addHook("onReady", async () => backupScheduler.start());
  app.addHook("onClose", async () => backupScheduler.stop());
  const bus = new EventBus((err, event) =>
    app.log.error({ err, kind: event.kind }, "realtime publish failed"),
  );
  const hub = new RealtimeHub(bus, (projectId) =>
    app.log.warn({ projectId }, "websocket client is backpressured"),
  );
  const tickets = new TicketStore();
  registerRealtimeRoutes(app, registryRepo, tickets);
  void registerWebSocketServer(app, registryRepo, hub, tickets);
  registerProjectRoutes(app, projectService);
  const itemRepo = new ItemRepo(projectDb);
  const fieldService = new FieldService(new FieldRepo(projectDb), clock);
  registerFieldRoutes(app, fieldService);
  const fieldRepo = new FieldRepo(projectDb);
  const automationRepo = new AutomationRepo(fieldRepo,new ActivityRepo());
  registerAutomationRoutes(app,new AutomationService(projectDb,automationRepo,clock));
  const searchService = new SearchService(new SearchRepo(projectDb));
  registerViewRoutes(app, new ViewService(new ViewRepo(projectDb), clock));
  const sprintService = new SprintService(new SprintRepo(projectDb), clock);
  const releaseService = new ReleaseService(new ReleaseRepo(projectDb), clock);
  registerSprintRoutes(app, sprintService);
  registerReleaseRoutes(app, releaseService);
  registerM5Routes(app, new M5Service(new M5Repo(projectDb), clock));
  const slaRepo = new SlaRepo(projectDb);
  const boardRepo = new BoardRepo(projectDb);
  registerItemRoutes(
    app,
    new ItemService(itemRepo, clock, new ActivityRepo(), bus, slaRepo, fieldRepo, automationRepo),
    searchService,
  );
  registerSlaRoutes(app, slaRepo, clock);
  const gitService = new GitService(registryRepo, projectStore, new GitRepo(projectDb), options.workspaceRoot, clock);
  registerGitRoutes(app, gitService);
  registerBoardRoutes(app, new BoardService(boardRepo));
  const collaborationService = new CollaborationService(
      projectDb,
      new CommentRepo(),
      new LabelRepo(),
      new ChecklistRepo(),
      new ActivityRepo(),
      clock,
      bus,
      slaRepo,
    );
  registerCollaborationRoutes(app, collaborationService);
  registerBulkRoutes(app,new BulkService(new ItemService(itemRepo,clock,new ActivityRepo(),bus,slaRepo,fieldRepo,automationRepo),collaborationService));
  registerTemplateRoutes(app,new TemplateService(new TemplateRepo(projectDb),new ItemService(itemRepo,clock,new ActivityRepo(),bus,slaRepo,fieldRepo,automationRepo),collaborationService,clock));
  const tokenService = new McpTokenService(new McpTokenRepo(options.registry));
  const mcpAudit = new McpAuditRepo(options.registry);
  registerMcpRoutes(app, new McpToolService({
    projects: projectService,
    fields: fieldService,
    items: new ItemService(itemRepo, clock, new ActivityRepo(), bus, slaRepo, fieldRepo, automationRepo),
    collaboration: collaborationService,
    search: searchService,
    sprints: sprintService,
    releases: releaseService,
    m5: new M5Service(new M5Repo(projectDb), clock),
    views: new ViewService(new ViewRepo(projectDb), clock),
    backups: {
      list: (projectId) => backupService.list(projectId),
      export: (projectId) => backupService.export(projectId, true, "mcp"),
      verify: (projectId, name) => backupService.verify(projectId, name),
      preview: (projectId, name) => backupService.preview(projectId, name),
      restore: (projectId, name, token) => backupService.restore(projectId, name, token),
    },
    reports: new ReportService(registryRepo, inboxRepo, clock),
    attachments: attachmentService,
    git: gitService,
  }, tokenService, mcpAudit, (message) => app.log.warn({ message }, "MCP audit warning")), tokenService);
  app.addHook("onReady", async () => projectService.initialize());

  if (serveWeb) {
    app.register(fastifyStatic, { root: webDist });
  }

  return app;
}
