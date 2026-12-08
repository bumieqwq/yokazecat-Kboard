import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type {
  McpAuditEntryDto,
  McpAuditQuery,
  McpAuditSummaryDto,
  McpAuditToolStatDto,
} from "@kboard/shared";

export interface McpAuditEntry {
  tokenId: string | null;
  tool: string;
  action: string | null;
  projectId: string | null;
  target: string | null;
  ok: boolean;
  errorCode: string | null;
  durationMs: number;
  params: string | null;
  createdAt: string;
}

interface McpAuditJoinedRow {
  id: string;
  token_id: string | null;
  token_name: string | null;
  tool: string;
  action: string | null;
  project_id: string | null;
  target: string | null;
  ok: number;
  error_code: string | null;
  duration_ms: number;
  params: string | null;
  created_at: string;
}

export class McpAuditRepo {
  public constructor(private readonly db: Database.Database) {}

  public append(entry: McpAuditEntry): void {
    this.db
      .prepare(
        "INSERT INTO mcp_audit(id,token_id,tool,action,project_id,target,ok,error_code,duration_ms,params,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        entry.tokenId,
        entry.tool,
        entry.action,
        entry.projectId,
        entry.target,
        entry.ok ? 1 : 0,
        entry.errorCode,
        entry.durationMs,
        entry.params,
        entry.createdAt,
      );
  }

  public query(
    filters: McpAuditQuery,
    projectNames: ReadonlyMap<string, string> = new Map(),
  ): { entries: McpAuditEntryDto[]; total: number; summary: McpAuditSummaryDto } {
    const { whereSql, params } = buildWhereClause(filters);

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM mcp_audit a ${whereSql}`)
      .get(...params) as { cnt: number };

    const rows = this.db
      .prepare(
        `SELECT a.id, a.token_id, t.name AS token_name, a.tool, a.action, a.project_id,
                a.target, a.ok, a.error_code, a.duration_ms, a.params, a.created_at
         FROM mcp_audit a
         LEFT JOIN mcp_tokens t ON t.id = a.token_id
         ${whereSql}
         ORDER BY a.created_at DESC, a.rowid DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, filters.limit, filters.offset) as McpAuditJoinedRow[];

    const entries: McpAuditEntryDto[] = rows.map((row) => ({
      id: row.id,
      tokenId: row.token_id,
      tokenName: row.token_name,
      tool: row.tool,
      action: row.action,
      projectId: row.project_id,
      projectName: row.project_id ? (projectNames.get(row.project_id) ?? row.project_id) : null,
      target: row.target,
      ok: row.ok === 1,
      errorCode: row.error_code,
      durationMs: row.duration_ms,
      params: row.params,
      createdAt: row.created_at,
    }));

    const summary = this.computeSummary(whereSql, params);
    return { entries, total: totalRow.cnt, summary };
  }

  private computeSummary(whereSql: string, params: unknown[]): McpAuditSummaryDto {
    const agg = this.db
      .prepare(
        `SELECT COUNT(*) AS total_count,
                COALESCE(SUM(CASE WHEN a.ok = 1 THEN 1 ELSE 0 END), 0) AS success_count,
                COALESCE(SUM(CASE WHEN a.ok = 0 THEN 1 ELSE 0 END), 0) AS error_count,
                COALESCE(AVG(a.duration_ms), 0) AS avg_ms
         FROM mcp_audit a ${whereSql}`,
      )
      .get(...params) as {
      total_count: number;
      success_count: number;
      error_count: number;
      avg_ms: number;
    };

    const durations = this.db
      .prepare(`SELECT a.duration_ms FROM mcp_audit a ${whereSql} ORDER BY a.duration_ms ASC`)
      .all(...params) as Array<{ duration_ms: number }>;
    const p95Index =
      durations.length > 0 ? Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1) : -1;
    const p95DurationMs = p95Index >= 0 ? (durations[p95Index]?.duration_ms ?? 0) : 0;

    const topRows = this.db
      .prepare(
        `SELECT a.tool,
                COUNT(*) AS cnt,
                COALESCE(SUM(CASE WHEN a.ok = 0 THEN 1 ELSE 0 END), 0) AS err_cnt,
                COALESCE(AVG(a.duration_ms), 0) AS avg_ms
         FROM mcp_audit a ${whereSql}
         GROUP BY a.tool
         ORDER BY cnt DESC, a.tool ASC
         LIMIT 6`,
      )
      .all(...params) as Array<{ tool: string; cnt: number; err_cnt: number; avg_ms: number }>;

    const topTools: McpAuditToolStatDto[] = topRows.map((row) => ({
      tool: row.tool,
      count: row.cnt,
      errorCount: row.err_cnt,
      avgDurationMs: Math.round(row.avg_ms),
    }));

    const successRate =
      agg.total_count > 0 ? Math.round((agg.success_count / agg.total_count) * 1000) / 10 : 100;

    return {
      totalCount: agg.total_count,
      successCount: agg.success_count,
      errorCount: agg.error_count,
      successRate,
      avgDurationMs: Math.round(agg.avg_ms),
      p95DurationMs,
      topTools,
    };
  }
}

function buildWhereClause(filters: McpAuditQuery): { whereSql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.tokenId) {
    clauses.push("a.token_id = ?");
    params.push(filters.tokenId);
  }
  if (filters.tool) {
    clauses.push("a.tool = ?");
    params.push(filters.tool);
  }
  if (filters.status === "ok") {
    clauses.push("a.ok = 1");
  } else if (filters.status === "error") {
    clauses.push("a.ok = 0");
  }
  if (filters.projectId) {
    clauses.push("a.project_id = ?");
    params.push(filters.projectId);
  }
  if (filters.q) {
    const like = `%${filters.q}%`;
    clauses.push("(a.tool LIKE ? OR a.action LIKE ? OR a.target LIKE ? OR a.error_code LIKE ?)");
    params.push(like, like, like, like);
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    params,
  };
}
