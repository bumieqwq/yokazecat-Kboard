import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
export interface McpAuditEntry { tokenId: string | null; tool: string; action: string | null; projectId: string | null; target: string | null; ok: boolean; errorCode: string | null; durationMs: number; params: string | null; createdAt: string }
export class McpAuditRepo {
  public constructor(private readonly db: Database.Database) {}
  public append(entry: McpAuditEntry): void {
    this.db.prepare("INSERT INTO mcp_audit(id,token_id,tool,action,project_id,target,ok,error_code,duration_ms,params,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(randomUUID(), entry.tokenId, entry.tool, entry.action, entry.projectId, entry.target, entry.ok ? 1 : 0, entry.errorCode, entry.durationMs, entry.params, entry.createdAt);
  }
}
