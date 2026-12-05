import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type ExplicitItemRelationKind,
  type GraphNodeType,
  type ItemKind,
  type StatusCategory,
  type WorkspaceLinkDto,
  type WorkspaceLinkKind,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export interface ProjectItemRelationRow {
  id: string;
  sourceItemId: string;
  sourceKey: string;
  targetItemId: string;
  targetKey: string;
  kind: ExplicitItemRelationKind;
  note: string;
  createdAt: string;
}

export interface ItemLookupRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  archived: boolean;
}

export interface ItemRelationPeerRow {
  id: string;
  kind: ExplicitItemRelationKind;
  direction: "outgoing" | "incoming";
  note: string;
  createdAt: string;
  peerId: string;
  peerKey: string;
  peerTitle: string;
  peerKind: ItemKind;
  peerStatusId: string;
  peerStatusName: string;
  peerStatusCategory: StatusCategory;
  peerArchived: boolean;
}

interface RawWorkspaceLinkRow {
  id: string;
  sourceType: GraphNodeType;
  sourceProjectId: string;
  sourceItemKey: string;
  targetType: GraphNodeType;
  targetProjectId: string;
  targetItemKey: string;
  kind: WorkspaceLinkKind;
  note: string;
  createdAt: string;
}

function mapWorkspaceLink(row: RawWorkspaceLinkRow): WorkspaceLinkDto {
  return {
    id: row.id,
    sourceType: row.sourceType,
    sourceProjectId: row.sourceProjectId,
    sourceItemKey: row.sourceItemKey || null,
    targetType: row.targetType,
    targetProjectId: row.targetProjectId,
    targetItemKey: row.targetItemKey || null,
    kind: row.kind,
    note: row.note,
    createdAt: row.createdAt,
  };
}

/** 显式关系仓储：统一管理项目库 `item_relations` 与注册表 `workspace_links`。 */
export class RelationRepo {
  public constructor(
    private readonly registryDb: Database.Database,
    private readonly projectDb: ProjectDbRepo,
  ) {}

  public findItemByKey(projectId: string, key: string): ItemLookupRow | null {
    return this.projectDb.withConnection(projectId, (db) => {
      const row = db
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind, i.status_id AS statusId,
                  s.name AS statusName, s.category AS statusCategory,
                  i.archived_at AS archivedAt
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.key = ?`,
        )
        .get(key) as (Omit<ItemLookupRow, "archived"> & { archivedAt: string | null }) | undefined;
      if (!row) return null;
      return {
        id: row.id,
        key: row.key,
        title: row.title,
        kind: row.kind,
        statusId: row.statusId,
        statusName: row.statusName,
        statusCategory: row.statusCategory,
        archived: row.archivedAt !== null,
      };
    });
  }

  public listProjectItemRelationsForItem(projectId: string, itemKey: string): ItemRelationPeerRow[] {
    return this.projectDb.withConnection(projectId, (db) => {
      const item = db.prepare("SELECT id FROM items WHERE key = ?").get(itemKey) as
        | { id: string }
        | undefined;
      if (!item) {
        throw new DomainError("ITEM_NOT_FOUND", `条目 ${itemKey} 不存在`, { field: "key" });
      }
      const outgoing = db
        .prepare(
          `SELECT r.id, r.kind, r.note, r.created_at AS createdAt,
                  t.id AS peerId, t.key AS peerKey, t.title AS peerTitle, t.kind AS peerKind,
                  t.status_id AS peerStatusId, s.name AS peerStatusName, s.category AS peerStatusCategory,
                  t.archived_at AS peerArchivedAt
           FROM item_relations r
           JOIN items t ON t.id = r.target_item_id
           JOIN statuses s ON s.id = t.status_id
           WHERE r.source_item_id = ?
           ORDER BY r.created_at DESC`,
        )
        .all(item.id) as Array<
        Omit<ItemRelationPeerRow, "direction" | "peerArchived"> & { peerArchivedAt: string | null }
      >;

      const incoming = db
        .prepare(
          `SELECT r.id, r.kind, r.note, r.created_at AS createdAt,
                  src.id AS peerId, src.key AS peerKey, src.title AS peerTitle, src.kind AS peerKind,
                  src.status_id AS peerStatusId, s.name AS peerStatusName, s.category AS peerStatusCategory,
                  src.archived_at AS peerArchivedAt
           FROM item_relations r
           JOIN items src ON src.id = r.source_item_id
           JOIN statuses s ON s.id = src.status_id
           WHERE r.target_item_id = ?
           ORDER BY r.created_at DESC`,
        )
        .all(item.id) as Array<
        Omit<ItemRelationPeerRow, "direction" | "peerArchived"> & { peerArchivedAt: string | null }
      >;

      return [
        ...outgoing.map((r) => ({
          id: r.id,
          kind: r.kind,
          direction: "outgoing" as const,
          note: r.note,
          createdAt: r.createdAt,
          peerId: r.peerId,
          peerKey: r.peerKey,
          peerTitle: r.peerTitle,
          peerKind: r.peerKind,
          peerStatusId: r.peerStatusId,
          peerStatusName: r.peerStatusName,
          peerStatusCategory: r.peerStatusCategory,
          peerArchived: r.peerArchivedAt !== null,
        })),
        ...incoming.map((r) => ({
          id: r.id,
          kind: r.kind,
          direction: "incoming" as const,
          note: r.note,
          createdAt: r.createdAt,
          peerId: r.peerId,
          peerKey: r.peerKey,
          peerTitle: r.peerTitle,
          peerKind: r.peerKind,
          peerStatusId: r.peerStatusId,
          peerStatusName: r.peerStatusName,
          peerStatusCategory: r.peerStatusCategory,
          peerArchived: r.peerArchivedAt !== null,
        })),
      ];
    });
  }

  public listProjectBlockPairs(projectId: string): Array<{ sourceKey: string; targetKey: string }> {
    return this.projectDb.withConnection(projectId, (db) => {
      return db
        .prepare(
          `SELECT src.key AS sourceKey, tgt.key AS targetKey
           FROM item_relations r
           JOIN items src ON src.id = r.source_item_id
           JOIN items tgt ON tgt.id = r.target_item_id
           WHERE r.kind = 'blocks'`,
        )
        .all() as Array<{ sourceKey: string; targetKey: string }>;
    });
  }

  public createProjectItemRelation(
    projectId: string,
    input: {
      sourceKey: string;
      targetKey: string;
      kind: ExplicitItemRelationKind;
      note: string;
      now: string;
    },
    onWrite?: (db: Database.Database, sourceItemId: string, targetItemId: string, relationId: string) => void,
  ): ProjectItemRelationRow {
    return this.projectDb.transaction(projectId, (db) => {
      const src = db.prepare("SELECT id, key FROM items WHERE key = ?").get(input.sourceKey) as
        | { id: string; key: string }
        | undefined;
      if (!src) {
        throw new DomainError("ITEM_NOT_FOUND", `条目 ${input.sourceKey} 不存在`, { field: "key" });
      }
      const tgt = db.prepare("SELECT id, key FROM items WHERE key = ?").get(input.targetKey) as
        | { id: string; key: string }
        | undefined;
      if (!tgt) {
        throw new DomainError("ITEM_NOT_FOUND", `目标条目 ${input.targetKey} 不存在`, {
          field: "targetKey",
        });
      }
      if (src.id === tgt.id) {
        throw new DomainError("VALIDATION_FAILED", "不能将条目与自身建立关系", {
          field: "targetKey",
        });
      }

      const duplicate =
        input.kind === "blocks"
          ? (db
              .prepare(
                "SELECT id FROM item_relations WHERE source_item_id = ? AND target_item_id = ? AND kind = ?",
              )
              .get(src.id, tgt.id, input.kind) as { id: string } | undefined)
          : (db
              .prepare(
                `SELECT id FROM item_relations
                 WHERE kind = ?
                   AND ((source_item_id = ? AND target_item_id = ?)
                     OR (source_item_id = ? AND target_item_id = ?))`,
              )
              .get(input.kind, src.id, tgt.id, tgt.id, src.id) as { id: string } | undefined);

      if (duplicate) {
        throw new DomainError("RELATION_EXISTS", "该显式关系已存在", { field: "kind" });
      }

      const id = randomUUID();
      db.prepare(
        `INSERT INTO item_relations (id, source_item_id, target_item_id, kind, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, src.id, tgt.id, input.kind, input.note, input.now);

      onWrite?.(db, src.id, tgt.id, id);

      return {
        id,
        sourceItemId: src.id,
        sourceKey: src.key,
        targetItemId: tgt.id,
        targetKey: tgt.key,
        kind: input.kind,
        note: input.note,
        createdAt: input.now,
      };
    });
  }

  public deleteProjectItemRelation(
    projectId: string,
    relationId: string,
    onDelete?: (db: Database.Database, deleted: ProjectItemRelationRow) => void,
  ): ProjectItemRelationRow {
    return this.projectDb.transaction(projectId, (db) => {
      const existing = db
        .prepare(
          `SELECT r.id, r.source_item_id AS sourceItemId, src.key AS sourceKey,
                  r.target_item_id AS targetItemId, tgt.key AS targetKey,
                  r.kind, r.note, r.created_at AS createdAt
           FROM item_relations r
           JOIN items src ON src.id = r.source_item_id
           JOIN items tgt ON tgt.id = r.target_item_id
           WHERE r.id = ?`,
        )
        .get(relationId) as ProjectItemRelationRow | undefined;
      if (!existing) {
        throw new DomainError("RELATION_NOT_FOUND", "关系记录不存在", { field: "relationId" });
      }
      db.prepare("DELETE FROM item_relations WHERE id = ?").run(relationId);
      onDelete?.(db, existing);
      return existing;
    });
  }

  public listWorkspaceLinks(): WorkspaceLinkDto[] {
    const rows = this.registryDb
      .prepare(
        `SELECT id, source_type AS sourceType, source_project_id AS sourceProjectId,
                source_item_key AS sourceItemKey, target_type AS targetType,
                target_project_id AS targetProjectId, target_item_key AS targetItemKey,
                kind, note, created_at AS createdAt
         FROM workspace_links
         ORDER BY created_at DESC`,
      )
      .all() as RawWorkspaceLinkRow[];
    return rows.map(mapWorkspaceLink);
  }

  public listWorkspaceLinksForItem(projectId: string, itemKey: string): WorkspaceLinkDto[] {
    const rows = this.registryDb
      .prepare(
        `SELECT id, source_type AS sourceType, source_project_id AS sourceProjectId,
                source_item_key AS sourceItemKey, target_type AS targetType,
                target_project_id AS targetProjectId, target_item_key AS targetItemKey,
                kind, note, created_at AS createdAt
         FROM workspace_links
         WHERE (source_type = 'item' AND source_project_id = ? AND source_item_key = ?)
            OR (target_type = 'item' AND target_project_id = ? AND target_item_key = ?)
         ORDER BY created_at DESC`,
      )
      .all(projectId, itemKey, projectId, itemKey) as RawWorkspaceLinkRow[];
    return rows.map(mapWorkspaceLink);
  }

  public listWorkspaceIncomingItemBlockers(targetProjectId: string): WorkspaceLinkDto[] {
    const rows = this.registryDb
      .prepare(
        `SELECT id, source_type AS sourceType, source_project_id AS sourceProjectId,
                source_item_key AS sourceItemKey, target_type AS targetType,
                target_project_id AS targetProjectId, target_item_key AS targetItemKey,
                kind, note, created_at AS createdAt
         FROM workspace_links
         WHERE kind = 'blocks' AND target_type = 'item' AND target_project_id = ?`,
      )
      .all(targetProjectId) as RawWorkspaceLinkRow[];
    return rows.map(mapWorkspaceLink);
  }

  public createWorkspaceLink(input: {
    sourceType: GraphNodeType;
    sourceProjectId: string;
    sourceItemKey: string | null;
    targetType: GraphNodeType;
    targetProjectId: string;
    targetItemKey: string | null;
    kind: WorkspaceLinkKind;
    note: string;
    now: string;
  }): WorkspaceLinkDto {
    const srcKey = input.sourceItemKey ?? "";
    const tgtKey = input.targetItemKey ?? "";
    const isDirected = input.kind === "blocks" || input.kind === "project_depends";

    const duplicate = isDirected
      ? (this.registryDb
          .prepare(
            `SELECT id FROM workspace_links
             WHERE source_type = ? AND source_project_id = ? AND source_item_key = ?
               AND target_type = ? AND target_project_id = ? AND target_item_key = ?
               AND kind = ?`,
          )
          .get(
            input.sourceType,
            input.sourceProjectId,
            srcKey,
            input.targetType,
            input.targetProjectId,
            tgtKey,
            input.kind,
          ) as { id: string } | undefined)
      : (this.registryDb
          .prepare(
            `SELECT id FROM workspace_links
             WHERE kind = ?
               AND ((source_type = ? AND source_project_id = ? AND source_item_key = ?
                     AND target_type = ? AND target_project_id = ? AND target_item_key = ?)
                 OR (source_type = ? AND source_project_id = ? AND source_item_key = ?
                     AND target_type = ? AND target_project_id = ? AND target_item_key = ?))`,
          )
          .get(
            input.kind,
            input.sourceType,
            input.sourceProjectId,
            srcKey,
            input.targetType,
            input.targetProjectId,
            tgtKey,
            input.targetType,
            input.targetProjectId,
            tgtKey,
            input.sourceType,
            input.sourceProjectId,
            srcKey,
          ) as { id: string } | undefined);

    if (duplicate) {
      throw new DomainError("RELATION_EXISTS", "该跨项目显式关系已存在", { field: "kind" });
    }

    const id = randomUUID();
    this.registryDb
      .prepare(
        `INSERT INTO workspace_links (
           id, source_type, source_project_id, source_item_key,
           target_type, target_project_id, target_item_key,
           kind, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sourceType,
        input.sourceProjectId,
        srcKey,
        input.targetType,
        input.targetProjectId,
        tgtKey,
        input.kind,
        input.note,
        input.now,
      );

    return {
      id,
      sourceType: input.sourceType,
      sourceProjectId: input.sourceProjectId,
      sourceItemKey: input.sourceItemKey,
      targetType: input.targetType,
      targetProjectId: input.targetProjectId,
      targetItemKey: input.targetItemKey,
      kind: input.kind,
      note: input.note,
      createdAt: input.now,
    };
  }

  public deleteWorkspaceLink(linkId: string): WorkspaceLinkDto {
    const existing = this.registryDb
      .prepare(
        `SELECT id, source_type AS sourceType, source_project_id AS sourceProjectId,
                source_item_key AS sourceItemKey, target_type AS targetType,
                target_project_id AS targetProjectId, target_item_key AS targetItemKey,
                kind, note, created_at AS createdAt
         FROM workspace_links
         WHERE id = ?`,
      )
      .get(linkId) as RawWorkspaceLinkRow | undefined;
    if (!existing) {
      throw new DomainError("RELATION_NOT_FOUND", "跨项目关系不存在", { field: "linkId" });
    }
    this.registryDb.prepare("DELETE FROM workspace_links WHERE id = ?").run(linkId);
    return mapWorkspaceLink(existing);
  }

  public deleteWorkspaceLinksByProject(projectId: string): void {
    this.registryDb
      .prepare(
        "DELETE FROM workspace_links WHERE source_project_id = ? OR target_project_id = ?",
      )
      .run(projectId, projectId);
  }
}
