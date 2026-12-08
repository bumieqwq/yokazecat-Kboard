import { APP_VERSION } from "@kboard/shared";
import { McpTokenRepo } from "../../repos/mcp-token-repo.js";
import { McpAuditRepo } from "../../repos/mcp-audit-repo.js";
import { AgentChangeRepo } from "../../repos/agent-change-repo.js";
import { McpTokenService } from "../../services/mcp-token-service.js";
import { McpAuditService } from "../../services/mcp-audit-service.js";
import { AgentChangeService } from "../../services/agent-change-service.js";
import { McpToolService } from "../../mcp/service.js";
import { registerMcpRoutes } from "../../http/routes/mcp.js";
import { TOKENS, type ServerModule } from "../../kernel/index.js";

export const mcpModule: ServerModule = {
  id: "mod.mcp",
  name: "MCP Agent 集成",
  version: APP_VERSION,
  category: "integration",
  dependsOn: [
    "core.projects",
    "core.items",
    "core.collaboration",
    "core.search",
    "core.views",
  ],
  register(ctx) {
    const tokenService = new McpTokenService(new McpTokenRepo(ctx.kernel.registryDb));
    const mcpAudit = new McpAuditRepo(ctx.kernel.registryDb);
    const agentChangeService = new AgentChangeService(
      ctx.kernel.projectDb,
      ctx.kernel.registryRepo,
      new AgentChangeRepo(ctx.kernel.activityRepo),
      ctx.kernel.clock,
      ctx.kernel.bus,
      { warn: (fields, message) => ctx.kernel.logger.warn(fields, message) },
    );
    const backupService = ctx.services.optional(TOKENS.backupService);
    const workspaceBackupService = ctx.services.optional(TOKENS.workspaceBackupService);
    const sprintService = ctx.services.optional(TOKENS.sprintService);
    const releaseService = ctx.services.optional(TOKENS.releaseService);
    const m5Service = ctx.services.optional(TOKENS.m5Service);
    const fieldService = ctx.services.optional(TOKENS.fieldService);
    const reportService = ctx.services.optional(TOKENS.reportService);
    const attachmentService = ctx.services.optional(TOKENS.attachmentService);
    const gitService = ctx.services.optional(TOKENS.gitService);
    const relationService = ctx.services.optional(TOKENS.relationService);
    const graphService = ctx.services.optional(TOKENS.graphService);
    const dashboardService = ctx.services.optional(TOKENS.dashboardService);
    const recurringService = ctx.services.optional(TOKENS.recurringService);
    const docService = ctx.services.optional(TOKENS.docService);
    const roadmapService = ctx.services.optional(TOKENS.roadmapService);
    const trashService = ctx.services.optional(TOKENS.trashService);
    const projectService = ctx.services.get(TOKENS.projectService);
    const auditService = new McpAuditService(mcpAudit, projectService);

    const mcpToolService = new McpToolService(
      {
        projects: projectService,
        items: ctx.services.get(TOKENS.itemService),
        modules: ctx.services.get(TOKENS.moduleService),
        collaboration: ctx.services.get(TOKENS.collaborationService),
        search: ctx.services.get(TOKENS.searchService),
        views: ctx.services.get(TOKENS.viewService),
        agentChanges: agentChangeService,
        ...(sprintService ? { sprints: sprintService } : {}),
        ...(releaseService ? { releases: releaseService } : {}),
        ...(m5Service ? { m5: m5Service } : {}),
        ...(fieldService ? { fields: fieldService } : {}),
        ...(backupService
          ? {
              backups: {
                list: (projectId) => backupService.list(projectId),
                export: (projectId) => backupService.export(projectId, true, "mcp"),
                verify: (projectId, name) => backupService.verify(projectId, name),
                preview: (projectId, name) => backupService.preview(projectId, name),
                restore: (projectId, name, token) => backupService.restore(projectId, name, token),
                ...(workspaceBackupService
                  ? {
                      workspaceList: () => workspaceBackupService.list(),
                      workspaceExport: (includeAttachments = true) =>
                        workspaceBackupService.export(includeAttachments, "mcp"),
                      workspaceVerify: (name: string) => workspaceBackupService.verify(name),
                      workspaceDelete: (name: string) => workspaceBackupService.delete(name),
                    }
                  : {}),
              },
            }
          : {}),
        ...(reportService ? { reports: reportService } : {}),
        ...(attachmentService ? { attachments: attachmentService } : {}),
        ...(gitService ? { git: gitService } : {}),
        ...(relationService ? { relations: relationService } : {}),
        ...(graphService ? { graph: graphService } : {}),
        ...(dashboardService ? { dashboard: dashboardService } : {}),
        ...(recurringService ? { recurring: recurringService } : {}),
        ...(docService ? { docs: docService } : {}),
        ...(roadmapService ? { roadmaps: roadmapService } : {}),
        ...(trashService ? { trash: trashService } : {}),
      },
      tokenService,
      mcpAudit,
      (message) => ctx.kernel.logger.warn({ message }, "MCP audit warning"),
      (tool) => ctx.isMcpToolEnabled(tool),
    );

    ctx.services.provide(TOKENS.mcpTokenService, tokenService);
    ctx.services.provide(TOKENS.mcpToolService, mcpToolService);
    ctx.services.provide(TOKENS.agentChangeService, agentChangeService);
    ctx.registerRoutes((app) => {
      registerMcpRoutes(app, mcpToolService, tokenService, agentChangeService, auditService);
    });
  },
};
