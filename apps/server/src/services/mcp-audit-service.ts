import type { McpAuditQuery, McpAuditResponseDto } from "@kboard/shared";
import type { McpAuditRepo } from "../repos/mcp-audit-repo.js";
import type { ProjectService } from "./project-service.js";

/** MCP 审计只读查询服务（L2）：聚合项目名称映射并委托审计仓储执行分页与统计。 */
export class McpAuditService {
  public constructor(
    private readonly repo: McpAuditRepo,
    private readonly projects: ProjectService,
  ) {}

  public query(filters: McpAuditQuery): McpAuditResponseDto {
    const projectNames = new Map<string, string>();
    for (const project of this.projects.list()) {
      projectNames.set(project.id, project.name);
    }
    return this.repo.query(filters, projectNames);
  }
}
