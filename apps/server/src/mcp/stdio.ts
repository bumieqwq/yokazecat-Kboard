import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { APP_VERSION, DomainError, ITEM_KINDS, z } from "@kboard/shared";
import { openDatabase } from "../infra/database.js";
import { systemClock } from "../infra/clock.js";
import { resolveWorkspace } from "../infra/workspace.js";
import { runMigrations } from "../repos/migrations.js";
import { RegistryRepo } from "../repos/registry-repo.js";
import { ProjectStore } from "../repos/project-store.js";
import { ProjectDbRepo } from "../repos/project-db.js";
import { ProjectService } from "../services/project-service.js";
import { ItemRepo } from "../repos/item-repo.js";
import { ItemService } from "../services/item-service.js";
import { ActivityRepo } from "../repos/activity-repo.js";
import { EventBus } from "../infra/event-bus.js";
import { SlaRepo } from "../repos/sla-repo.js";
import { CollaborationService } from "../services/collaboration-service.js";
import { CommentRepo } from "../repos/comment-repo.js";
import { LabelRepo } from "../repos/label-repo.js";
import { ChecklistRepo } from "../repos/checklist-repo.js";
import { SearchService } from "../services/search-service.js";
import { SearchRepo } from "../repos/search-repo.js";
import { SprintService } from "../services/sprint-service.js";
import { SprintRepo } from "../repos/sprint-repo.js";
import { ReleaseService } from "../services/release-service.js";
import { ReleaseRepo } from "../repos/release-repo.js";
import { M5Service } from "../services/m5-service.js";
import { M5Repo } from "../repos/m5-repo.js";
import { ViewService } from "../services/view-service.js";
import { ViewRepo } from "../repos/view-repo.js";
import { BackupStore } from "../repos/backup-store.js";
import { BackupService } from "../services/backup-service.js";
import { SettingsService } from "../services/settings-service.js";
import { GitRepo } from "../repos/git-repo.js";
import { GitService } from "../services/git-service.js";
import { ReportService } from "../services/report-service.js";
import { InboxRepo } from "../repos/inbox-repo.js";
import { McpTokenRepo } from "../repos/mcp-token-repo.js";
import { McpAuditRepo } from "../repos/mcp-audit-repo.js";
import { McpTokenService } from "../services/mcp-token-service.js";
import { AttachmentRepo } from "../repos/attachment-repo.js";
import { AttachmentService } from "../services/attachment-service.js";
import { McpToolService, type McpInput } from "./service.js";
import { MCP_TOOLS, type McpToolName } from "./tools.js";

const workspace = resolveWorkspace(process.env.WORKSPACE_DIR ?? "./workspace");
await mkdir(workspace.projectsRoot, { recursive: true });
const registry = openDatabase(workspace.registryPath);
const v1 = fileURLToPath(new URL("../repos/migrations/001_registry.sql", import.meta.url));
const v2 = fileURLToPath(new URL("../repos/migrations/002_registry.sql", import.meta.url));
const { readFile } = await import("node:fs/promises");
runMigrations(registry, [
  { version: 1, sql: await readFile(v1, "utf8") },
  { version: 2, sql: await readFile(v2, "utf8") },
]);
const registryRepo = new RegistryRepo(registry);
const store = new ProjectStore(workspace);
const projectDb = new ProjectDbRepo(registryRepo, store);
const attachmentService = new AttachmentService(new AttachmentRepo(projectDb), registryRepo, store, systemClock);
const projectService = new ProjectService(registryRepo, store, projectDb);
const backupStore = new BackupStore(workspace, registryRepo);
const backupService = new BackupService(backupStore, projectDb, registryRepo, new SettingsService(registryRepo), systemClock, { error: (fields, message) => process.stderr.write(`${message}: ${JSON.stringify(fields)}\n`) });
const eventBus = new EventBus();
const sla = new SlaRepo(projectDb);
const items = new ItemService(new ItemRepo(projectDb), systemClock, new ActivityRepo(), eventBus, sla);
const collaboration = new CollaborationService(projectDb, new CommentRepo(), new LabelRepo(), new ChecklistRepo(), new ActivityRepo(), systemClock, eventBus, sla);
const tokens = new McpTokenService(new McpTokenRepo(registry));
let auth = null;
if (process.env.MCP_TOKEN) auth = await tokens.verify(process.env.MCP_TOKEN);
const tools = new McpToolService({
  projects: projectService, items, collaboration,
  search: new SearchService(new SearchRepo(projectDb)),
  sprints: new SprintService(new SprintRepo(projectDb), systemClock),
  releases: new ReleaseService(new ReleaseRepo(projectDb), systemClock),
  m5: new M5Service(new M5Repo(projectDb), systemClock),
  views: new ViewService(new ViewRepo(projectDb), systemClock),
  backups: { list: (projectId) => backupService.list(projectId), export: (projectId) => backupService.export(projectId, true, "mcp"), verify: (projectId, name) => backupService.verify(projectId, name), preview: (projectId, name) => backupService.preview(projectId, name), restore: (projectId, name, token) => backupService.restore(projectId, name, token) },
  reports: new ReportService(registryRepo, new InboxRepo(projectDb), systemClock),
  attachments: attachmentService,
  git: new GitService(registryRepo, store, new GitRepo(projectDb), workspace.root, systemClock),
}, tokens, new McpAuditRepo(registry), (message) => process.stderr.write(`${message}\n`));
const server = new McpServer({ name: "kboard", version: APP_VERSION });
const inputSchema = z.object({
  action: z.string().optional(), projectId: z.string().optional(), id: z.string().optional(), key: z.string().optional(),
  name: z.string().optional(), slug: z.string().optional(), icon: z.string().optional(), color: z.string().optional(), title: z.string().optional(), content: z.string().optional(), kind: z.enum(ITEM_KINDS).optional(),
  mime: z.string().optional(), data: z.string().optional(), attachmentId: z.string().optional(),
  statusId: z.string().optional(), version: z.number().optional(), body: z.string().optional(), query: z.string().optional(),
  filters: z.record(z.string(), z.unknown()).optional(), dueDate: z.string().nullable().optional(), startDate: z.string().nullable().optional(), endDate: z.string().nullable().optional(), targetDate: z.string().nullable().optional(), goal: z.string().nullable().optional(), status: z.string().optional(), done: z.boolean().optional(),
  labelIds: z.array(z.string()).optional(), sprintId: z.string().nullable().optional(), releaseId: z.string().nullable().optional(),
  dry_run: z.boolean().optional(), keys: z.array(z.string()).optional(), changes: z.record(z.string(), z.unknown()).optional(),
}).passthrough();
for (const [name, description] of MCP_TOOLS) {
  server.registerTool(name, { description, inputSchema, annotations: { destructiveHint: name === "kb_bulk" || name === "kb_item" || name === "kb_backup" } }, async (input) => {
    try {
      const result = await tools.call(name as McpToolName, input as McpInput, auth);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error: unknown) {
      const code = error instanceof DomainError ? error.code : "INTERNAL_ERROR";
      const response = {
        code,
        field: error instanceof DomainError ? error.field : undefined,
        message: error instanceof Error ? error.message : "工具调用失败",
        ...(code === "NOT_IMPLEMENTED" ? { availableActions: error instanceof DomainError ? error.availableActions : [] } : {}),
        suggestion: error instanceof DomainError ? error.suggestion : undefined,
      };
      return { content: [{ type: "text", text: JSON.stringify(response) }], isError: true };
    }
  });
}
await server.connect(new StdioServerTransport());
const shutdown = async (): Promise<void> => { await server.close(); registry.close(); };
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });
