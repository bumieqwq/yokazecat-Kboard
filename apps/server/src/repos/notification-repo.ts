import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type NotificationCategory,
  type NotificationDto,
  type NotificationListQuery,
  type NotificationReadAllInput,
  type NotificationSeverity,
  type NotificationsResponseDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export interface CreateNotificationInput {
  category: NotificationCategory;
  severity: NotificationSeverity;
  projectId: string;
  projectName: string;
  itemKey?: string | null;
  title: string;
  body: string;
  dedupeKey?: string | null;
  createdAt: string;
}

export interface ProjectAlertCandidate {
  id: string;
  key: string;
  title: string;
  kind: string;
  dueDate: string | null;
  slaResolveDue: string | null;
}

export interface UnblockedItemEntry {
  id: string;
  key: string;
  title: string;
}

interface NotificationRow {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  projectId: string;
  projectName: string;
  itemKey: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

/** 通知中心仓储（L1）：工作区 `registry.db` 通知存储 + 项目库到期/阻塞只读查询。 */
export class NotificationRepo {
  public constructor(
    private readonly registryDb: Database.Database,
    private readonly projectDb: ProjectDbRepo,
  ) {}

  public list(query: Partial<NotificationListQuery> = {}): NotificationsResponseDto {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (query.unreadOnly === "true") {
      clauses.push("read_at IS NULL");
    }
    if (query.category) {
      clauses.push("category = ?");
      params.push(query.category);
    }
    if (query.projectId) {
      clauses.push("project_id = ?");
      params.push(query.projectId);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));

    const total = (
      this.registryDb
        .prepare(`SELECT COUNT(*) AS count FROM notifications ${whereSql}`)
        .get(...params) as { count: number }
    ).count;

    const unreadCount = (
      this.registryDb
        .prepare("SELECT COUNT(*) AS count FROM notifications WHERE read_at IS NULL")
        .get() as { count: number }
    ).count;

    const rows = this.registryDb
      .prepare(
        `SELECT
           id,
           category,
           severity,
           project_id AS projectId,
           project_name AS projectName,
           item_key AS itemKey,
           title,
           body,
           read_at AS readAt,
           created_at AS createdAt
         FROM notifications
         ${whereSql}
         ORDER BY CASE WHEN read_at IS NULL THEN 0 ELSE 1 END ASC, created_at DESC, id DESC
         LIMIT ?`,
      )
      .all(...params, limit) as NotificationRow[];

    return {
      notifications: rows,
      unreadCount,
      total,
    };
  }

  /** 幂等写入通知：命中 dedupe_key 时静默忽略并返回 null。 */
  public insert(input: CreateNotificationInput): NotificationDto | null {
    const id = randomUUID();
    const res = this.registryDb
      .prepare(
        `INSERT OR IGNORE INTO notifications(
           id, category, severity, project_id, project_name, item_key, title, body, dedupe_key, read_at, created_at
         ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        id,
        input.category,
        input.severity,
        input.projectId,
        input.projectName,
        input.itemKey ?? null,
        input.title,
        input.body,
        input.dedupeKey ?? null,
        input.createdAt,
      );
    if (res.changes === 0) return null;
    return {
      id,
      category: input.category,
      severity: input.severity,
      projectId: input.projectId,
      projectName: input.projectName,
      itemKey: input.itemKey ?? null,
      title: input.title,
      body: input.body,
      readAt: null,
      createdAt: input.createdAt,
    };
  }

  public markRead(id: string, readAt: string): NotificationDto {
    const existing = this.registryDb
      .prepare(
        `SELECT
           id, category, severity, project_id AS projectId, project_name AS projectName,
           item_key AS itemKey, title, body, read_at AS readAt, created_at AS createdAt
         FROM notifications WHERE id = ?`,
      )
      .get(id) as NotificationRow | undefined;
    if (!existing) {
      throw new DomainError("NOTIFICATION_NOT_FOUND", "通知不存在", { field: "id" });
    }
    if (!existing.readAt) {
      this.registryDb
        .prepare("UPDATE notifications SET read_at = ? WHERE id = ?")
        .run(readAt, id);
      return { ...existing, readAt };
    }
    return existing;
  }

  public markAllRead(readAt: string, filter: NotificationReadAllInput = {}): number {
    const clauses = ["read_at IS NULL"];
    const params: unknown[] = [readAt];
    if (filter.category) {
      clauses.push("category = ?");
      params.push(filter.category);
    }
    if (filter.projectId) {
      clauses.push("project_id = ?");
      params.push(filter.projectId);
    }
    const res = this.registryDb
      .prepare(`UPDATE notifications SET read_at = ? WHERE ${clauses.join(" AND ")}`)
      .run(...params);
    return res.changes;
  }

  public remove(id: string): void {
    const res = this.registryDb.prepare("DELETE FROM notifications WHERE id = ?").run(id);
    if (res.changes === 0) {
      throw new DomainError("NOTIFICATION_NOT_FOUND", "通知不存在", { field: "id" });
    }
  }

  public clearRead(): number {
    return this.registryDb.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL").run().changes;
  }

  public scanProjectCandidates(projectId: string): ProjectAlertCandidate[] {
    return this.projectDb.withConnection(projectId, (database) => {
      return database
        .prepare(
          `SELECT
             i.id,
             i.key,
             i.title,
             i.kind,
             i.due_date AS dueDate,
             i.sla_resolve_due AS slaResolveDue
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.archived_at IS NULL
             AND s.category NOT IN ('completed', 'canceled')
             AND (i.due_date IS NOT NULL OR i.sla_resolve_due IS NOT NULL)`,
        )
        .all() as ProjectAlertCandidate[];
    });
  }

  /** 查找因 sourceItemId 完成而彻底解除全部阻塞的下游未完成条目。 */
  public findNewlyUnblocked(projectId: string, sourceItemId: string): UnblockedItemEntry[] {
    return this.projectDb.withConnection(projectId, (database) => {
      return database
        .prepare(
          `SELECT DISTINCT t.id, t.key, t.title
           FROM item_relations r
           JOIN items t ON t.id = r.target_item_id
           JOIN statuses ts ON ts.id = t.status_id
           WHERE r.source_item_id = ?
             AND r.kind = 'blocks'
             AND t.archived_at IS NULL
             AND ts.category NOT IN ('completed', 'canceled')
             AND NOT EXISTS (
               SELECT 1
               FROM item_relations r2
               JOIN items blocker ON blocker.id = r2.source_item_id
               JOIN statuses bs ON bs.id = blocker.status_id
               WHERE r2.target_item_id = t.id
                 AND r2.kind = 'blocks'
                 AND blocker.archived_at IS NULL
                 AND bs.category NOT IN ('completed', 'canceled')
             )`,
        )
        .all(sourceItemId) as UnblockedItemEntry[];
    });
  }
}
