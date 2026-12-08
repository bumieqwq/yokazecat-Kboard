import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { APP_VERSION, DOC_CATEGORIES, DomainError, ITEM_KINDS, WORKSPACE_LINK_KINDS, z } from "@kboard/shared";
import type { VerifiedMcpToken } from "../services/mcp-token-service.js";
import type { McpInput, McpToolService } from "./service.js";

export const MCP_INPUT_SCHEMA = z.object({
  action: z.string().optional(),
  projectId: z.string().optional(),
  id: z.string().optional(),
  attachmentId: z.string().optional(),
  key: z.string().optional(),
  parentKey: z.string().nullable().optional(),
  name: z.string().optional(),
  backupName: z.string().optional(),
  mime: z.string().optional(),
  data: z.string().optional(),
  slug: z.string().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  title: z.string().optional(),
  content: z.string().optional(),
  kind: z.enum([...ITEM_KINDS, ...WORKSPACE_LINK_KINDS]).optional(),
  targetProjectId: z.string().optional(),
  targetKey: z.string().optional(),
  direction: z.enum(["outgoing", "incoming"]).optional(),
  scope: z.enum(["project", "workspace"]).optional(),
  sourceType: z.enum(["project", "item"]).optional(),
  targetType: z.enum(["project", "item"]).optional(),
  sourceProjectId: z.string().optional(),
  sourceItemKey: z.string().optional(),
  targetItemKey: z.string().optional(),
  note: z.string().optional(),
  statusId: z.string().optional(),
  version: z.number().optional(),
  priority: z.number().int().min(0).max(4).optional(),
  severity: z.number().int().min(1).max(4).nullable().optional(),
  estimatePts: z.number().nullable().optional(),
  body: z.string().optional(),
  query: z.string().optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
  dueDate: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  targetDate: z.string().nullable().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  type: z.string().optional(),
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
  position: z.number().optional(),
  goal: z.string().nullable().optional(),
  status: z.string().optional(),
  done: z.boolean().optional(),
  labelIds: z.array(z.string()).optional(),
  sprintId: z.string().nullable().optional(),
  releaseId: z.string().nullable().optional(),
  moduleId: z.string().nullable().optional(),
  category: z.enum(DOC_CATEGORIES).optional(),
  pinned: z.boolean().optional(),
  parentId: z.string().nullable().optional(),
  description: z.string().optional(),
  beforeId: z.string().optional(),
  afterId: z.string().optional(),
  dry_run: z.boolean().optional(),
  keys: z.array(z.string()).optional(),
  changes: z.record(z.string(), z.unknown()).optional(),
  confirmName: z.string().optional(),
  backupBeforeDelete: z.boolean().optional(),
  deleteVaultBackups: z.boolean().optional(),
  includeAttachments: z.boolean().optional(),
  includeArchived: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  frequency: z.enum(["daily", "weekly", "monthly", "after_complete"]).optional(),
  interval: z.number().int().min(1).max(365).optional(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  titleTemplate: z.string().optional(),
  defaultKind: z.enum(ITEM_KINDS).optional(),
  defaultStatusId: z.string().optional(),
  defaultPriority: z.number().int().min(0).max(4).optional(),
  defaultBody: z.string().optional(),
  enabled: z.boolean().optional(),
}).passthrough();

export function createMcpServer(tools: McpToolService, token: VerifiedMcpToken | null): McpServer {
  const server = new McpServer({ name: "kboard", version: APP_VERSION });
  for (const { name, description } of tools.listTools()) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: MCP_INPUT_SCHEMA,
        annotations: {
          destructiveHint:
            name === "kb_bulk" ||
            name === "kb_item" ||
            name === "kb_backup" ||
            name === "kb_project" ||
            name === "kb_trash",
        },
      },
      async (input) => {
        try {
          const result = await tools.call(name, input as McpInput, token);
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (error: unknown) {
          const code = error instanceof DomainError ? error.code : "INTERNAL_ERROR";
          const response = {
            code,
            field: error instanceof DomainError ? error.field : undefined,
            message: error instanceof Error ? error.message : "工具调用失败",
            ...(code === "NOT_IMPLEMENTED"
              ? { availableActions: error instanceof DomainError ? error.availableActions : [] }
              : {}),
            suggestion: error instanceof DomainError ? error.suggestion : undefined,
          };
          return { content: [{ type: "text", text: JSON.stringify(response) }], isError: true };
        }
      },
    );
  }
  return server;
}
