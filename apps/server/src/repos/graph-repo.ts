import type {
  DocCategory,
  ExplicitItemRelationKind,
  ItemKind,
  Priority,
  RoadmapAutoRule,
  RoadmapType,
  StatusCategory,
} from "@kboard/shared";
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
  moduleId: string | null;
  moduleName: string | null;
  roadmapIds: string[];
  linkedDocCount: number;
  parentKey: string | null;
  startDate: string | null;
  dueDate: string | null;
  archived: boolean;
  updatedAt: string;
  labelIds: string[];
  mentionedKeys: string[];
}

export interface GraphRepoDocRow {
  id: string;
  title: string;
  category: DocCategory;
  moduleId: string | null;
  moduleName: string | null;
  pinned: boolean;
  linkedItemKeys: string[];
  archived: boolean;
  updatedAt: string;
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
  modules: Array<{ id: string; name: string; parentId: string | null }>;
  roadmaps: Array<{ id: string; name: string; type: RoadmapType }>;
  docs: GraphRepoDocRow[];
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
  moduleId: string | null;
  parentKey: string | null;
  startDate: string | null;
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

      const modules = database
        .prepare("SELECT id, name, parent_id AS parentId FROM modules WHERE archived_at IS NULL ORDER BY rank ASC, created_at ASC")
        .all() as Array<{ id: string; name: string; parentId: string | null }>;
      const moduleNameById = new Map(modules.map((m) => [m.id, m.name]));

      const rawRoadmaps = database
        .prepare("SELECT id, name, type, auto_rule_json AS autoRuleJson FROM roadmaps WHERE archived_at IS NULL ORDER BY rank ASC, updated_at DESC")
        .all() as Array<{ id: string; name: string; type: RoadmapType; autoRuleJson: string | null }>;
      const roadmaps = rawRoadmaps.map((rm) => ({ id: rm.id, name: rm.name, type: rm.type }));

      const roadmapLinks = database
        .prepare("SELECT roadmap_id AS roadmapId, item_id AS itemId FROM roadmap_items")
        .all() as Array<{ roadmapId: string; itemId: string }>;
      const roadmapsByItem = new Map<string, Set<string>>();
      for (const link of roadmapLinks) {
        const set = roadmapsByItem.get(link.itemId) ?? new Set<string>();
        set.add(link.roadmapId);
        roadmapsByItem.set(link.itemId, set);
      }

      const rawDocs = database
        .prepare(
          `SELECT id, title, category, module_id AS moduleId, pinned, archived_at AS archivedAt, updated_at AS updatedAt
           FROM project_docs
           ${includeArchivedItems ? "" : "WHERE archived_at IS NULL"}
           ORDER BY pinned DESC, updated_at DESC`,
        )
        .all() as Array<{
          id: string;
          title: string;
          category: DocCategory;
          moduleId: string | null;
          pinned: number;
          archivedAt: string | null;
          updatedAt: string;
        }>;
      const docLinks = database
        .prepare(
          `SELECT l.doc_id AS docId, i.id AS itemId, i.key AS itemKey
           FROM doc_item_links l
           JOIN items i ON i.id = l.item_id
           ${includeArchivedItems ? "" : "WHERE i.archived_at IS NULL"}`,
        )
        .all() as Array<{ docId: string; itemId: string; itemKey: string }>;
      const docKeysByDoc = new Map<string, string[]>();
      const docCountByItem = new Map<string, number>();
      for (const link of docLinks) {
        const list = docKeysByDoc.get(link.docId);
        if (list) list.push(link.itemKey);
        else docKeysByDoc.set(link.docId, [link.itemKey]);
        docCountByItem.set(link.itemId, (docCountByItem.get(link.itemId) ?? 0) + 1);
      }
      const docs: GraphRepoDocRow[] = rawDocs.map((doc) => ({
        id: doc.id,
        title: doc.title,
        category: doc.category,
        moduleId: doc.moduleId ?? null,
        moduleName: doc.moduleId ? (moduleNameById.get(doc.moduleId) ?? null) : null,
        pinned: doc.pinned === 1,
        linkedItemKeys: docKeysByDoc.get(doc.id) ?? [],
        archived: doc.archivedAt !== null,
        updatedAt: doc.updatedAt,
      }));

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
                  i.priority, i.sprint_id AS sprintId, i.release_id AS releaseId, i.module_id AS moduleId,
                  p.key AS parentKey, i.start_date AS startDate, i.due_date AS dueDate,
                  i.archived_at AS archivedAt, i.updated_at AS updatedAt,
                  CASE WHEN instr(i.body, '#') > 0 THEN i.body ELSE '' END AS body
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           LEFT JOIN items p ON p.id = i.parent_id
           ${itemWhere}
           ORDER BY i.archived_at IS NOT NULL ASC, i.updated_at DESC`,
        )
        .all() as RawItemRow[];

      const parsedAutoRules = rawRoadmaps
        .map((rm) => {
          if (!rm.autoRuleJson) return null;
          try {
            const rule = JSON.parse(rm.autoRuleJson) as RoadmapAutoRule;
            if (!rule || rule.enabled === false) return null;
            const subtree = rule.moduleId
              ? collectModuleSubtreeIds(modules, rule.moduleId, rule.includeChildModules !== false)
              : null;
            return { roadmapId: rm.id, rule, subtree };
          } catch {
            return null;
          }
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      const items: GraphRepoItemRow[] = rawItems.map((row) => {
        const rmSet = new Set(roadmapsByItem.get(row.id) ?? []);
        for (const auto of parsedAutoRules) {
          if (matchesAutoRule(row, auto.rule, auto.subtree)) {
            rmSet.add(auto.roadmapId);
          }
        }
        return {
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
          moduleId: row.moduleId ?? null,
          moduleName: row.moduleId ? (moduleNameById.get(row.moduleId) ?? null) : null,
          roadmapIds: Array.from(rmSet),
          linkedDocCount: docCountByItem.get(row.id) ?? 0,
          parentKey: row.parentKey,
          startDate: row.startDate ?? null,
          dueDate: row.dueDate,
          archived: row.archivedAt !== null,
          updatedAt: row.updatedAt,
          labelIds: labelsByItem.get(row.id) ?? [],
          mentionedKeys: row.body ? extractMentionedKeys(row.body) : [],
        };
      });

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
        modules,
        roadmaps,
        docs,
        items,
        references,
        explicitRelations,
        archivedItemCount: archivedCountRow?.count ?? 0,
      };
    });
  }
}

function collectModuleSubtreeIds(
  modules: ReadonlyArray<{ id: string; parentId: string | null }>,
  rootId: string,
  includeChildren: boolean,
): Set<string> {
  const result = new Set<string>([rootId]);
  if (!includeChildren) return result;
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of modules) {
      if (mod.parentId && result.has(mod.parentId) && !result.has(mod.id)) {
        result.add(mod.id);
        changed = true;
      }
    }
  }
  return result;
}

function matchesAutoRule(
  row: RawItemRow,
  rule: RoadmapAutoRule,
  moduleSubtree: ReadonlySet<string> | null,
): boolean {
  if (row.archivedAt !== null) return false;
  const hasAny = Boolean(
    rule.moduleId ||
      rule.releaseId ||
      rule.sprintId ||
      (rule.priorities && rule.priorities.length > 0) ||
      (rule.kinds && rule.kinds.length > 0),
  );
  if (!hasAny) return false;
  if (moduleSubtree && (!row.moduleId || !moduleSubtree.has(row.moduleId))) return false;
  if (rule.releaseId && row.releaseId !== rule.releaseId) return false;
  if (rule.sprintId && row.sprintId !== rule.sprintId) return false;
  if (rule.priorities && rule.priorities.length > 0 && !rule.priorities.includes(row.priority)) {
    return false;
  }
  if (rule.kinds && rule.kinds.length > 0 && !rule.kinds.includes(row.kind)) return false;
  if (rule.excludeDone && (row.statusCategory === "completed" || row.statusCategory === "canceled")) {
    return false;
  }
  return true;
}
