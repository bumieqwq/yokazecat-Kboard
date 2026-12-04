import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type {
  GithubConfigDto,
  GithubItemLinkDto,
  GithubSyncLogDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

interface GithubConfigRow {
  enabled: number;
  owner: string;
  repo: string;
  api_base_url: string;
  token_encrypted: string;
  token_hint: string;
  last_synced_at: string | null;
  last_error: string | null;
  updated_at: string;
}

export interface GithubItemLinkRow {
  id: string;
  item_id: string;
  github_number: number;
  github_kind: "issue" | "pr";
  github_state: "open" | "closed" | "merged";
  github_url: string;
  github_title: string;
  github_updated_at: string | null;
  last_synced_at: string;
}

interface GithubSyncLogRow {
  id: string;
  direction: "pull" | "push" | "full";
  status: "ok" | "error";
  pulled_count: number;
  created_count: number;
  updated_count: number;
  pushed_count: number;
  message: string;
  created_at: string;
}

export interface SaveGithubConfigInput {
  enabled?: boolean | undefined;
  owner?: string | undefined;
  repo?: string | undefined;
  apiBaseUrl?: string | undefined;
  token?: string | null | undefined;
}

const DEFAULT_API_BASE = "https://api.github.com";

function deriveKey(projectId: string): Buffer {
  const secret = process.env.KBOARD_SECRET_KEY ?? "kboard-local-pat-seal-v1";
  return createHash("sha256").update(`${secret}:${projectId}`).digest();
}

export function encryptToken(projectId: string, token: string): string {
  if (!token) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(projectId), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptToken(projectId: string, sealed: string): string {
  if (!sealed) return "";
  const parts = sealed.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return "";
  try {
    const iv = Buffer.from(parts[1]!, "base64");
    const tag = Buffer.from(parts[2]!, "base64");
    const data = Buffer.from(parts[3]!, "base64");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(projectId), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskTokenHint(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••";
  const prefix = trimmed.includes("_") ? `${trimmed.split("_")[0]}_` : trimmed.slice(0, 4);
  return `${prefix}••••${trimmed.slice(-4)}`;
}

export class GithubSyncRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public getConfig(projectId: string): GithubConfigDto {
    return this.projects.withConnection(projectId, (database) => {
      const row = database
        .prepare("SELECT * FROM github_sync_config WHERE id=1")
        .get() as GithubConfigRow | undefined;
      return mapConfig(row);
    });
  }

  public getConfigWithToken(
    projectId: string,
  ): { config: GithubConfigDto; token: string } {
    return this.projects.withConnection(projectId, (database) => {
      const row = database
        .prepare("SELECT * FROM github_sync_config WHERE id=1")
        .get() as GithubConfigRow | undefined;
      return {
        config: mapConfig(row),
        token: row?.token_encrypted ? decryptToken(projectId, row.token_encrypted) : "",
      };
    });
  }

  public saveConfig(
    projectId: string,
    input: SaveGithubConfigInput,
    now: string,
  ): GithubConfigDto {
    return this.projects.transaction(projectId, (database) => {
      const existing = database
        .prepare("SELECT * FROM github_sync_config WHERE id=1")
        .get() as GithubConfigRow | undefined;

      const enabled =
        input.enabled !== undefined ? (input.enabled ? 1 : 0) : (existing?.enabled ?? 0);
      const owner = input.owner !== undefined ? input.owner.trim() : (existing?.owner ?? "");
      const repo = input.repo !== undefined ? input.repo.trim() : (existing?.repo ?? "");
      const apiBaseUrl =
        input.apiBaseUrl !== undefined
          ? input.apiBaseUrl.trim().replace(/\/+$/, "")
          : (existing?.api_base_url ?? DEFAULT_API_BASE);

      let tokenEncrypted = existing?.token_encrypted ?? "";
      let tokenHint = existing?.token_hint ?? "";
      if (input.token === null) {
        tokenEncrypted = "";
        tokenHint = "";
      } else if (typeof input.token === "string" && input.token.trim().length > 0) {
        tokenEncrypted = encryptToken(projectId, input.token.trim());
        tokenHint = maskTokenHint(input.token.trim());
      }

      database
        .prepare(
          `INSERT INTO github_sync_config(
             id, enabled, owner, repo, api_base_url, token_encrypted, token_hint,
             last_synced_at, last_error, updated_at
           ) VALUES(1,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             enabled=excluded.enabled,
             owner=excluded.owner,
             repo=excluded.repo,
             api_base_url=excluded.api_base_url,
             token_encrypted=excluded.token_encrypted,
             token_hint=excluded.token_hint,
             updated_at=excluded.updated_at`,
        )
        .run(
          enabled,
          owner,
          repo,
          apiBaseUrl,
          tokenEncrypted,
          tokenHint,
          existing?.last_synced_at ?? null,
          existing?.last_error ?? null,
          now,
        );

      const updated = database
        .prepare("SELECT * FROM github_sync_config WHERE id=1")
        .get() as GithubConfigRow;
      return mapConfig(updated);
    });
  }

  public recordSyncOutcome(
    projectId: string,
    input: {
      direction: "pull" | "push" | "full";
      status: "ok" | "error";
      pulledCount: number;
      createdCount: number;
      updatedCount: number;
      pushedCount: number;
      message: string;
      now: string;
    },
  ): GithubSyncLogDto {
    return this.projects.transaction(projectId, (database) => {
      if (input.status === "ok") {
        database
          .prepare(
            "UPDATE github_sync_config SET last_synced_at=?, last_error=NULL, updated_at=? WHERE id=1",
          )
          .run(input.now, input.now);
      } else {
        database
          .prepare("UPDATE github_sync_config SET last_error=?, updated_at=? WHERE id=1")
          .run(input.message, input.now);
      }
      const id = randomUUID();
      database
        .prepare(
          `INSERT INTO github_sync_logs(
             id, direction, status, pulled_count, created_count, updated_count, pushed_count, message, created_at
           ) VALUES(?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id,
          input.direction,
          input.status,
          input.pulledCount,
          input.createdCount,
          input.updatedCount,
          input.pushedCount,
          input.message,
          input.now,
        );
      return {
        id,
        direction: input.direction,
        status: input.status,
        pulledCount: input.pulledCount,
        createdCount: input.createdCount,
        updatedCount: input.updatedCount,
        pushedCount: input.pushedCount,
        message: input.message,
        createdAt: input.now,
      };
    });
  }

  public listLogs(projectId: string, limit = 20): GithubSyncLogDto[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare("SELECT * FROM github_sync_logs ORDER BY created_at DESC, rowid DESC LIMIT ?")
        .all(limit) as GithubSyncLogRow[];
      return rows.map((row) => ({
        id: row.id,
        direction: row.direction,
        status: row.status,
        pulledCount: row.pulled_count,
        createdCount: row.created_count,
        updatedCount: row.updated_count,
        pushedCount: row.pushed_count,
        message: row.message,
        createdAt: row.created_at,
      }));
    });
  }

  public listLinks(projectId: string, itemKey?: string): GithubItemLinkDto[] {
    return this.projects.withConnection(projectId, (database) => {
      if (itemKey) {
        const rows = database
          .prepare(
            `SELECT l.*
             FROM github_item_links l
             JOIN items i ON i.id = l.item_id
             WHERE i.key=?
             ORDER BY l.github_number ASC`,
          )
          .all(itemKey) as GithubItemLinkRow[];
        return rows.map(mapLink);
      }
      const rows = database
        .prepare("SELECT * FROM github_item_links ORDER BY github_number DESC")
        .all() as GithubItemLinkRow[];
      return rows.map(mapLink);
    });
  }

  public findLinkByNumber(
    database: Database.Database,
    githubNumber: number,
  ): GithubItemLinkRow | undefined {
    return database
      .prepare("SELECT * FROM github_item_links WHERE github_number=?")
      .get(githubNumber) as GithubItemLinkRow | undefined;
  }

  public upsertLink(
    database: Database.Database,
    input: {
      itemId: string;
      githubNumber: number;
      githubKind: "issue" | "pr";
      githubState: "open" | "closed" | "merged";
      githubUrl: string;
      githubTitle: string;
      githubUpdatedAt: string | null;
      lastSyncedAt: string;
    },
  ): void {
    const id = randomUUID();
    database
      .prepare(
        `INSERT INTO github_item_links(
           id, item_id, github_number, github_kind, github_state, github_url,
           github_title, github_updated_at, last_synced_at
         ) VALUES(?,?,?,?,?,?,?,?,?)
         ON CONFLICT(github_number) DO UPDATE SET
           github_kind=excluded.github_kind,
           github_state=excluded.github_state,
           github_url=excluded.github_url,
           github_title=excluded.github_title,
           github_updated_at=excluded.github_updated_at,
           last_synced_at=excluded.last_synced_at`,
      )
      .run(
        id,
        input.itemId,
        input.githubNumber,
        input.githubKind,
        input.githubState,
        input.githubUrl,
        input.githubTitle,
        input.githubUpdatedAt,
        input.lastSyncedAt,
      );
  }
}

function mapConfig(row: GithubConfigRow | undefined): GithubConfigDto {
  if (!row) {
    return {
      enabled: false,
      owner: "",
      repo: "",
      apiBaseUrl: DEFAULT_API_BASE,
      hasToken: false,
      tokenHint: "",
      lastSyncedAt: null,
      lastError: null,
    };
  }
  return {
    enabled: row.enabled === 1,
    owner: row.owner,
    repo: row.repo,
    apiBaseUrl: row.api_base_url,
    hasToken: row.token_encrypted.length > 0,
    tokenHint: row.token_hint,
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
  };
}

export function mapLink(row: GithubItemLinkRow): GithubItemLinkDto {
  return {
    id: row.id,
    itemId: row.item_id,
    githubNumber: row.github_number,
    githubKind: row.github_kind,
    githubState: row.github_state,
    githubUrl: row.github_url,
    githubTitle: row.github_title,
    githubUpdatedAt: row.github_updated_at,
    lastSyncedAt: row.last_synced_at,
  };
}
