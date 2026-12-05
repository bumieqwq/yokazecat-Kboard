import type { ExplicitItemRelationKind, ItemKind, Priority, StatusCategory } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { extractMentionedKeys } from "./reference-repo.js";

export interface GraphRepoItemRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  sprintId: string | null;
  releaseId: string | null;
  parentKey: string | null;
  dueDate: string | null;
  archived: boolean;
  updatedAt: string;
  labelIds: string[];
  mentionedKeys: string[];
}

export interface GraphRepoReferenceRow {
  sourceKey: string;
  targetKey: string;
  archived: boolean;
}

export interface GraphRepoExplicitRelationRow {
  id: string;
  sourceKey: string;
  targetKey: string;
  kind: ExplicitItemRelationKind;
  note: string;
  archived: boolean;
}

export interface GraphRepoProjectSnapshot {
  statuses: Array<{ id: string; name: string; category: StatusCategory; color: string }>;
  sprints: Array<{ id: string; name: string; status: string }>;
  releases: Array<{ id: string; name: string; status: string }>;
  labels: Array<{ id: string; name: string; color: string }>;
  items: GraphRepoItemRow[];
  references: GraphRepoReferenceRow[];
  explicitRelations: GraphRepoExplicitRelationRow[];
  archivedItemCount: number;
}

interface RawItemRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  statusCategory: StatusCategory;
  priority: Priority;
  sprintId: string | null;
  releaseId: string | null;
  parentKey: string | null;
  dueDate: string | null;
  archivedAt: string | null;
  updatedAt: string;
  body: string;
}

interface RawRefRow {
  sourceKey: string;
  targetKey: string;
  sourceArchived: number;
  targetArchived: number;
}

interface RawExplicitRelRow {
  id: string;
  sourceKey: string;
  targetKey: string;
  kind: ExplicitItemRelationKind;
  note: string;
  sourceArchived: number;
  targetArchived: number;
}

/** 跨项目星图只读仓储：单连接批量读取项目内节点、标签、迭代、版本与引用边。 */
export class GraphRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public projectSnapshot(
    projectId: string,
    includeArchivedItems: boolean,
  ): GraphRepoProjectSnapshot {
    return this.projects.withConnection(projectId, (database) => {
      const statuses = database
        .prepare("SELECT id, name, category, color FROM statuses ORDER BY position, id")
        .all() as Array<{ id: string; name: string; category: StatusCategory; color: string }>;

      const sprints = database
        .prepare("SELECT id, name, status FROM sprints ORDER BY created_at, name")
        .all() as Array<{ id: string; name: string; status: string }>;

      const releases = database
        .prepare("SELECT id, name, status FROM releases ORDER BY created_at, name")
        .all() as Array<{ id: string; name: string; status: string }>;

      const labels = database
        .prepare("SELECT id, name, color FROM labels ORDER BY name")
        .all() as Array<{ id: string; name: string; color: string }>;

      const archivedCountRow = database
        .prepare("SELECT COUNT(*) AS count FROM items WHERE archived_at IS NOT NULL")
        .get() as { count: number } | undefined;

      const labelLinks = database
        .prepare("SELECT item_id AS itemId, label_id AS labelId FROM item_labels")
        .all() as Array<{ itemId: string; labelId: string }>;
      const labelsByItem = new Map<string, string[]>();
      for (const link of labelLinks) {
        const list = labelsByItem.get(link.itemId);
        if (list) list.push(link.labelId);
        else labelsByItem.set(link.itemId, [link.labelId]);
      }

      const itemWhere = includeArchivedItems ? "" : "WHERE i.archived_at IS NULL";
      const rawItems = database
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind, i.status_id AS statusId,
                  s.name AS statusName, s.category AS statusCategory,
                  i.priority, i.sprint_id AS sprintId, i.release_id AS releaseId,
                  p.key AS parentKey, i.due_date AS dueDate,
                  i.archived_at AS archivedAt, i.updated_at AS updatedAt,
                  CASE WHEN instr(i.body, '#') > 0 THEN i.body ELSE '' END AS body
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           LEFT JOIN items p ON p.id = i.parent_id
           ${itemWhere}
           ORDER BY i.archived_at IS NOT NULL ASC, i.updated_at DESC`,
        )
        .all() as RawItemRow[];

      const items: GraphRepoItemRow[] = rawItems.map((row) => ({
        id: row.id,
        key: row.key,
        title: row.title,
        kind: row.kind,
        statusId: row.statusId,
        statusName: row.statusName,
        statusCategory: row.statusCategory,
        priority: row.priority,
        sprintId: row.sprintId,
        releaseId: row.releaseId,
        parentKey: row.parentKey,
        dueDate: row.dueDate,
        archived: row.archivedAt !== null,
        updatedAt: row.updatedAt,
        labelIds: labelsByItem.get(row.id) ?? [],
        mentionedKeys: row.body ? extractMentionedKeys(row.body) : [],
      }));

      const refWhere = includeArchivedItems
        ? ""
        : "WHERE src.archived_at IS NULL AND tgt.archived_at IS NULL";
      const rawRefs = database
        .prepare(
          `SELECT DISTINCT src.key AS sourceKey, tgt.key AS targetKey,
                  CASE WHEN src.archived_at IS NOT NULL THEN 1 ELSE 0 END AS sourceArchived,
                  CASE WHEN tgt.archived_at IS NOT NULL THEN 1 ELSE 0 END AS targetArchived
           FROM item_references r
           JOIN items src ON src.id = r.source_item_id
           JOIN items tgt ON tgt.id = r.target_item_id
           ${refWhere}`,
        )
        .all() as RawRefRow[];

      const references: GraphRepoReferenceRow[] = rawRefs.map((row) => ({
        sourceKey: row.sourceKey,
        targetKey: row.targetKey,
        archived: row.sourceArchived === 1 || row.targetArchived === 1,
      }));

      const rawExplicit = database
        .prepare(
          `SELECT r.id, src.key AS sourceKey, tgt.key AS targetKey, r.kind, r.note,
                  CASE WHEN src.archived_at IS NOT NULL THEN 1 ELSE 0 END AS sourceArchived,
                  CASE WHEN tgt.archived_at IS NOT NULL THEN 1 ELSE 0 END AS targetArchived
           FROM item_relations r
           JOIN items src ON src.id = r.source_item_id
           JOIN items tgt ON tgt.id = r.target_item_id
           ${refWhere}`,
        )
        .all() as RawExplicitRelRow[];

      const explicitRelations: GraphRepoExplicitRelationRow[] = rawExplicit.map((row) => ({
        id: row.id,
        sourceKey: row.sourceKey,
        targetKey: row.targetKey,
        kind: row.kind,
        note: row.note,
        archived: row.sourceArchived === 1 || row.targetArchived === 1,
      }));

      return {
        statuses,
        sprints,
        releases,
        labels,
        items,
        references,
        explicitRelations,
        archivedItemCount: archivedCountRow?.count ?? 0,
      };
    });
  }
}
