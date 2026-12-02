import type Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";

export type McpScope = "read" | "write" | "admin";
export interface McpTokenRecord {
  id: string; name: string; secretHash: string; scope: McpScope;
  projects: "*" | string[]; createdAt: string; expiresAt: string | null;
  lastUsedAt: string | null; revokedAt: string | null; useCount?: number;
}
export class McpTokenRepo {
  public constructor(private readonly db: Database.Database) {}
  public insert(token: McpTokenRecord): void {
    this.db.prepare("INSERT INTO mcp_tokens(id,name,secret_hash,scope,projects,created_at,expires_at) VALUES(?,?,?,?,?,?,?)")
      .run(token.id, token.name, token.secretHash, token.scope, token.projects === "*" ? "*" : JSON.stringify(token.projects), token.createdAt, token.expiresAt);
  }
  public get(id: string): McpTokenRecord | undefined {
    const row = this.db.prepare("SELECT * FROM mcp_tokens WHERE id=?").get(id) as TokenRow | undefined;
    return row ? mapToken(row) : undefined;
  }
  public all(): McpTokenRecord[] {
    return (this.db.prepare("SELECT * FROM mcp_tokens ORDER BY created_at").all() as TokenRow[]).map(mapToken);
  }
  public markUsed(id: string, now: string): void {
    this.db.prepare("UPDATE mcp_tokens SET last_used_at=?,use_count=use_count+1 WHERE id=?").run(now, id);
  }
  public revoke(id: string, now: string): void {
    this.db.prepare("UPDATE mcp_tokens SET revoked_at=? WHERE id=? AND revoked_at IS NULL").run(now, id);
  }
}
interface TokenRow { id: string; name: string; secret_hash: string; scope: McpScope; projects: string; created_at: string; expires_at: string | null; last_used_at: string | null; use_count: number; revoked_at: string | null }
function mapToken(row: TokenRow): McpTokenRecord {
  let projects: "*" | string[] = "*";
  if (row.projects !== "*") {
    const parsed: unknown = JSON.parse(row.projects);
    if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string")) throw new DomainError("INTERNAL_ERROR", "MCP 令牌项目范围记录损坏", { field: "projects" });
    projects = parsed;
  }
  return { id: row.id, name: row.name, secretHash: row.secret_hash, scope: row.scope, projects, createdAt: row.created_at, expiresAt: row.expires_at, lastUsedAt: row.last_used_at, useCount: row.use_count, revokedAt: row.revoked_at };
}
