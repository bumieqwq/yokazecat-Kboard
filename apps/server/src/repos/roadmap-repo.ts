import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type BoardColumnDto,
  type CalendarMilestoneDto,
  type ItemKind,
  type LabelDto,
  type MilestoneDto,
  type Priority,
  type RoadmapAutoRule,
  type RoadmapBlockerEdgeDto,
  type RoadmapCategoryCountDto,
  type RoadmapConfig,
  type RoadmapCreateInput,
  type RoadmapDetailDto,
  type RoadmapDto,
  type RoadmapListQuery,
  type RoadmapListResponseDto,
  type RoadmapMemberItemDto,
  type RoadmapPatchInput,
  type RoadmapType,
  type StatusCategory,
  type WorkspaceRoadmapItemDto,
  type WorkspaceRoadmapProjectSummaryDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { mapItem, type ItemRow } from "./item-repo.js";

interface RoadmapRow {
  id: string;
  name: string;
  type: RoadmapType;
  category: string;
  description: string;
  config_json: string;
  auto_rule_json: string | null;
  rank: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface StatusRow {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wip_limit: number | null;
  is_default: number;
}

interface ManualLinkRow {
  item_id: string;
  position: number;
}

export interface WorkspaceRoadmapProjectMeta {
  id: string;
  name: string;
  keyPrefix: string;
  color: string;
}

export interface WorkspaceRoadmapFilter {
  priority?: Priority | undefined;
  kind?: ItemKind | undefined;
  statusCategory?: StatusCategory | undefined;
  q?: string | undefined;
  onlyScheduled?: boolean | undefined;
  includeDone?: boolean | undefined;
}

export interface WorkspaceRoadmapSlice {
  summary: WorkspaceRoadmapProjectSummaryDto;
  items: WorkspaceRoadmapItemDto[];
  milestones: CalendarMilestoneDto[];
}

/** 路线图仓储：单一事实源映射，支持手动勾选与多级模块树自动收录二合一。 */
export class RoadmapRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(
    projectId: string,
    query: RoadmapListQuery = {},
  ): RoadmapListResponseDto {
    return this.projects.withConnection(projectId, (database) => {
      const includeArchived = query.includeArchived === "true";
      const allActiveRows = database
        .prepare(
          `SELECT * FROM roadmaps
           WHERE archived_at IS NULL
           ORDER BY rank ASC, updated_at DESC`,
        )
        .all() as RoadmapRow[];

      const categoryMap = new Map<string, number>();
      for (const row of allActiveRows) {
        categoryMap.set(row.category, (categoryMap.get(row.category) ?? 0) + 1);
      }
      const categories: RoadmapCategoryCountDto[] = Array.from(categoryMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => {
          if (a.name === "默认") return -1;
          if (b.name === "默认") return 1;
          return a.name.localeCompare(b.name, "zh-CN");
        });

      const baseRows = includeArchived
        ? (database
            .prepare("SELECT * FROM roadmaps ORDER BY archived_at IS NOT NULL, rank ASC, updated_at DESC")
            .all() as RoadmapRow[])
        : allActiveRows;

      const keyword = query.q?.trim().toLowerCase() ?? "";
      const filtered = baseRows.filter((row) => {
        if (query.type && row.type !== query.type) return false;
        if (query.category && row.category !== query.category) return false;
        if (keyword) {
          const hay = `${row.name} ${row.category} ${row.description}`.toLowerCase();
          if (!hay.includes(keyword)) return false;
        }
        return true;
      });

      const roadmaps = filtered.map((row) => this.buildSummaryDto(database, row));
      return {
        roadmaps,
        categories,
        total: allActiveRows.length,
      };
    });
  }

  public get(projectId: string, roadmapId: string): RoadmapDetailDto {
    return this.projects.withConnection(projectId, (database) => {
      const row = this.requireRoadmap(database, roadmapId);
      const statusRows = database
        .prepare("SELECT id, name, category, color, position, wip_limit, is_default FROM statuses ORDER BY position ASC, id ASC")
        .all() as StatusRow[];
      const statusById = new Map(statusRows.map((status) => [status.id, status]));

      const resolved = this.resolveMembership(database, row);
      const itemIds = resolved.items.map((entry) => entry.row.id);

      const labelsByItem = this.loadLabelsByItem(database, itemIds);
      const subtasksByItem = this.loadSubtaskProgress(database, itemIds);
      const blockedByCount = this.loadBlockedCounts(database, itemIds);
      const lastAgentByItem = this.loadAgentActors(database, itemIds);
      const recurringByItem = this.loadRecurringRules(database, itemIds);

      const memberItems: RoadmapMemberItemDto[] = resolved.items.map((entry) => {
        const base = mapItem(entry.row);
        const status = statusById.get(base.statusId);
        const subtasks = subtasksByItem.get(base.id);
        return {
          ...base,
          labels: labelsByItem.get(base.id) ?? [],
          ...(subtasks ? { subtaskProgress: subtasks } : {}),
          blockedByCount: blockedByCount.get(base.id) ?? 0,
          modifiedByAgent: lastAgentByItem.has(base.id),
          lastAgentActor: lastAgentByItem.get(base.id) ?? null,
          recurringRuleId: recurringByItem.get(base.id) ?? null,
          inclusionSource: entry.source,
          position: entry.position,
          statusName: status?.name ?? base.statusId,
          statusCategory: status?.category ?? "unstarted",
          statusColor: status?.color ?? "#39C5BB",
        };
      });

      const summary = this.mapRoadmapRow(row, resolved.stats);

      const milestones = (
        database
          .prepare(
            "SELECT id, name, due_date AS dueDate, release_id AS releaseId, status FROM milestones ORDER BY position ASC, due_date ASC",
          )
          .all() as MilestoneDto[]
      );

      const blockers = this.loadBlockersBetweenItems(database, itemIds);

      const itemsByStatus = new Map<string, RoadmapMemberItemDto[]>();
      for (const item of memberItems) {
        const bucket = itemsByStatus.get(item.statusId);
        if (bucket) {
          bucket.push(item);
        } else {
          itemsByStatus.set(item.statusId, [item]);
        }
      }

      const columns: BoardColumnDto[] = statusRows.map((status) => {
        const list = itemsByStatus.get(status.id) ?? [];
        return {
          id: status.id,
          name: status.name,
          category: status.category,
          color: status.color,
          position: status.position,
          wipLimit: status.wip_limit,
          isDefault: status.is_default === 1,
          count: list.length,
          items: list,
        };
      });

      return {
        roadmap: summary,
        items: memberItems,
        milestones,
        blockers,
        columns,
      };
    });
  }

  public create(
    projectId: string,
    input: RoadmapCreateInput,
    now: string,
  ): RoadmapDto {
    return this.projects.transaction(projectId, (database) => {
      this.assertNameUnique(database, input.name);
      const maxRank = database
        .prepare("SELECT COALESCE(MAX(rank), -1) AS maxRank FROM roadmaps WHERE archived_at IS NULL")
        .get() as { maxRank: number };

      const id = randomUUID();
      const defaultConfig: RoadmapConfig =
        input.type === "board"
          ? { groupBy: "status", defaultView: "board", ...(input.config ?? {}) }
          : { zoom: "month", showMilestones: true, showBlockers: true, ...(input.config ?? {}) };
      const autoRuleJson = input.autoRule ? JSON.stringify(input.autoRule) : null;

      database
        .prepare(
          `INSERT INTO roadmaps(id, name, type, category, description, config_json, auto_rule_json, rank, created_at, updated_at, archived_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          id,
          input.name,
          input.type,
          input.category || "默认",
          input.description ?? "",
          JSON.stringify(defaultConfig),
          autoRuleJson,
          maxRank.maxRank + 1,
          now,
          now,
        );

      const created = this.requireRoadmap(database, id);
      return this.buildSummaryDto(database, created);
    });
  }

  public patch(
    projectId: string,
    roadmapId: string,
    input: RoadmapPatchInput,
    now: string,
  ): RoadmapDto {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireRoadmap(database, roadmapId);
      if (input.name !== undefined && input.name !== current.name) {
        this.assertNameUnique(database, input.name, roadmapId);
      }

      const nextName = input.name ?? current.name;
      const nextType = input.type ?? current.type;
      const nextCategory = input.category ?? current.category;
      const nextDescription = input.description ?? current.description;
      const currentConfig = parseConfig(current.config_json);
      const nextConfig = input.config
        ? { ...currentConfig, ...input.config }
        : currentConfig;
      const nextAutoRuleJson =
        input.autoRule === undefined
          ? current.auto_rule_json
          : input.autoRule === null
            ? null
            : JSON.stringify(input.autoRule);
      const nextRank = input.rank ?? current.rank;

      database
        .prepare(
          `UPDATE roadmaps
           SET name = ?, type = ?, category = ?, description = ?,
               config_json = ?, auto_rule_json = ?, rank = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextName,
          nextType,
          nextCategory,
          nextDescription,
          JSON.stringify(nextConfig),
          nextAutoRuleJson,
          nextRank,
          now,
          roadmapId,
        );

      const updated = this.requireRoadmap(database, roadmapId);
      return this.buildSummaryDto(database, updated);
    });
  }

  public delete(projectId: string, roadmapId: string, now: string): void {
    this.projects.transaction(projectId, (database) => {
      this.requireRoadmap(database, roadmapId);
      database
        .prepare("UPDATE roadmaps SET archived_at = ?, updated_at = ? WHERE id = ?")
        .run(now, now, roadmapId);
    });
  }

  public addItems(
    projectId: string,
    roadmapId: string,
    keys: string[],
    now: string,
  ): { added: number; skipped: number } {
    return this.projects.transaction(projectId, (database) => {
      this.requireRoadmap(database, roadmapId);
      const maxPosRow = database
        .prepare("SELECT COALESCE(MAX(position), -1) AS maxPos FROM roadmap_items WHERE roadmap_id = ?")
        .get(roadmapId) as { maxPos: number };
      let nextPos = maxPosRow.maxPos + 1;

      const findItem = database.prepare(
        "SELECT id FROM items WHERE key = ? AND archived_at IS NULL",
      );
      const insertLink = database.prepare(
        `INSERT OR IGNORE INTO roadmap_items(roadmap_id, item_id, position, added_at)
         VALUES(?, ?, ?, ?)`,
      );

      let added = 0;
      let skipped = 0;
      const seen = new Set<string>();
      for (const rawKey of keys) {
        const key = rawKey.trim().toUpperCase();
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        const item = findItem.get(key) as { id: string } | undefined;
        if (!item) {
          throw new DomainError("ITEM_NOT_FOUND", `工作项 ${key} 不存在或已归档`, {
            field: "keys",
          });
        }
        const res = insertLink.run(roadmapId, item.id, nextPos, now);
        if (res.changes > 0) {
          added += 1;
          nextPos += 1;
        } else {
          skipped += 1;
        }
      }

      if (added > 0) {
        database
          .prepare("UPDATE roadmaps SET updated_at = ? WHERE id = ?")
          .run(now, roadmapId);
      }

      return { added, skipped };
    });
  }

  public removeItem(
    projectId: string,
    roadmapId: string,
    key: string,
    now: string,
  ): boolean {
    return this.projects.transaction(projectId, (database) => {
      this.requireRoadmap(database, roadmapId);
      const item = database
        .prepare("SELECT id FROM items WHERE key = ?")
        .get(key.trim().toUpperCase()) as { id: string } | undefined;
      if (!item) {
        throw new DomainError("ITEM_NOT_FOUND", `工作项 ${key} 不存在`, { field: "key" });
      }
      const res = database
        .prepare("DELETE FROM roadmap_items WHERE roadmap_id = ? AND item_id = ?")
        .run(roadmapId, item.id);
      if (res.changes > 0) {
        database
          .prepare("UPDATE roadmaps SET updated_at = ? WHERE id = ?")
          .run(now, roadmapId);
      }
      return res.changes > 0;
    });
  }

  public queryWorkspaceSlice(
    meta: WorkspaceRoadmapProjectMeta,
    filter: WorkspaceRoadmapFilter,
  ): WorkspaceRoadmapSlice {
    return this.projects.withConnection(meta.id, (database) => {
      const statuses = database
        .prepare("SELECT id, name, category, color FROM statuses ORDER BY position ASC, id ASC")
        .all() as Array<{ id: string; name: string; category: StatusCategory; color: string }>;

      const clauses = ["i.archived_at IS NULL"];
      const params: Array<string | number> = [];

      if (filter.priority !== undefined) {
        clauses.push("i.priority = ?");
        params.push(filter.priority);
      }
      if (filter.kind !== undefined) {
        clauses.push("i.kind = ?");
        params.push(filter.kind);
      }
      if (filter.statusCategory !== undefined) {
        clauses.push("s.category = ?");
        params.push(filter.statusCategory);
      }
      if (filter.includeDone === false) {
        clauses.push("s.category NOT IN ('completed', 'canceled')");
      }
      if (filter.onlyScheduled === true) {
        clauses.push("(i.start_date IS NOT NULL OR i.due_date IS NOT NULL)");
      }
      if (filter.q && filter.q.trim() !== "") {
        const pattern = `%${filter.q.trim()}%`;
        clauses.push("(i.key LIKE ? OR i.title LIKE ?)");
        params.push(pattern, pattern);
      }

      interface RawWsRow {
        id: string;
        key: string;
        title: string;
        kind: ItemKind;
        statusId: string;
        statusName: string;
        statusCategory: StatusCategory;
        statusColor: string;
        priority: Priority;
        startDate: string | null;
        dueDate: string | null;
        version: number;
        updatedAt: string;
        subtaskTotal: number;
        subtaskDone: number;
      }

      const rows = database
        .prepare(
          `SELECT i.id, i.key, i.title, i.kind,
                  i.status_id AS statusId, s.name AS statusName,
                  s.category AS statusCategory, s.color AS statusColor,
                  i.priority, i.start_date AS startDate, i.due_date AS dueDate,
                  i.version, i.updated_at AS updatedAt,
                  (SELECT COUNT(*) FROM items ch WHERE ch.parent_id = i.id AND ch.archived_at IS NULL) AS subtaskTotal,
                  (SELECT COUNT(*) FROM items ch JOIN statuses cs ON cs.id = ch.status_id
                   WHERE ch.parent_id = i.id AND ch.archived_at IS NULL AND cs.category = 'completed') AS subtaskDone
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE ${clauses.join(" AND ")}
           ORDER BY COALESCE(i.start_date, i.due_date, '9999-12-31') ASC, i.priority ASC, i.seq ASC
           LIMIT 200`,
        )
        .all(...params) as RawWsRow[];

      const items: WorkspaceRoadmapItemDto[] = rows.map((row) => ({
        projectId: meta.id,
        projectName: meta.name,
        projectKeyPrefix: meta.keyPrefix,
        projectColor: meta.color,
        id: row.id,
        key: row.key,
        title: row.title,
        kind: row.kind,
        statusId: row.statusId,
        statusName: row.statusName,
        statusCategory: row.statusCategory,
        statusColor: row.statusColor,
        priority: row.priority,
        startDate: row.startDate,
        dueDate: row.dueDate,
        version: row.version,
        ...(row.subtaskTotal > 0
          ? { subtaskProgress: { total: row.subtaskTotal, done: row.subtaskDone } }
          : {}),
        updatedAt: row.updatedAt,
      }));

      const milestoneRows = database
        .prepare(
          "SELECT id, name, due_date AS dueDate, status FROM milestones WHERE due_date IS NOT NULL ORDER BY due_date ASC",
        )
        .all() as Array<{ id: string; name: string; dueDate: string; status: string }>;

      const milestones: CalendarMilestoneDto[] = milestoneRows.map((m) => ({
        projectId: meta.id,
        projectName: meta.name,
        projectColor: meta.color,
        id: m.id,
        name: m.name,
        targetDate: m.dueDate,
        done: m.status === "reached",
      }));

      const scheduledCount = items.filter((item) => item.startDate || item.dueDate).length;
      const completedCount = items.filter((item) => item.statusCategory === "completed").length;

      return {
        summary: {
          id: meta.id,
          name: meta.name,
          keyPrefix: meta.keyPrefix,
          color: meta.color,
          itemCount: items.length,
          scheduledCount,
          completedCount,
          statuses,
        },
        items,
        milestones,
      };
    });
  }

  private requireRoadmap(database: Database.Database, roadmapId: string): RoadmapRow {
    const row = database
      .prepare("SELECT * FROM roadmaps WHERE id = ? AND archived_at IS NULL")
      .get(roadmapId) as RoadmapRow | undefined;
    if (!row) {
      throw new DomainError("ROADMAP_NOT_FOUND", "路线图不存在", { field: "rid" });
    }
    return row;
  }

  private assertNameUnique(
    database: Database.Database,
    name: string,
    excludeId?: string,
  ): void {
    const existing = excludeId
      ? database
          .prepare("SELECT id FROM roadmaps WHERE name = ? AND archived_at IS NULL AND id <> ?")
          .get(name, excludeId)
      : database
          .prepare("SELECT id FROM roadmaps WHERE name = ? AND archived_at IS NULL")
          .get(name);
    if (existing) {
      throw new DomainError("ROADMAP_NAME_TAKEN", `路线图「${name}」已存在`, {
        field: "name",
      });
    }
  }

  private buildSummaryDto(database: Database.Database, row: RoadmapRow): RoadmapDto {
    const resolved = this.resolveMembership(database, row);
    return this.mapRoadmapRow(row, resolved.stats);
  }

  private mapRoadmapRow(
    row: RoadmapRow,
    stats: {
      itemCount: number;
      completedCount: number;
      manualCount: number;
      autoCount: number;
    },
  ): RoadmapDto {
    const autoRule = parseAutoRule(row.auto_rule_json);
    const autoRuleActive = Boolean(autoRule && autoRule.enabled !== false && hasActiveAutoCondition(autoRule));
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      category: row.category,
      description: row.description,
      config: parseConfig(row.config_json),
      autoRule,
      autoRuleActive,
      rank: row.rank,
      itemCount: stats.itemCount,
      completedCount: stats.completedCount,
      manualCount: stats.manualCount,
      autoCount: stats.autoCount,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      archivedAt: row.archived_at,
    };
  }

  private resolveMembership(
    database: Database.Database,
    row: RoadmapRow,
  ): {
    items: Array<{ row: ItemRow; source: "manual" | "auto" | "both"; position: number }>;
    stats: {
      itemCount: number;
      completedCount: number;
      manualCount: number;
      autoCount: number;
    };
  } {
    const manualLinks = database
      .prepare(
        `SELECT ri.item_id, ri.position
         FROM roadmap_items ri
         JOIN items i ON i.id = ri.item_id
         WHERE ri.roadmap_id = ? AND i.archived_at IS NULL
         ORDER BY ri.position ASC, ri.added_at ASC`,
      )
      .all(row.id) as ManualLinkRow[];

    const manualMap = new Map<string, number>();
    for (const link of manualLinks) {
      manualMap.set(link.item_id, link.position);
    }

    const autoRule = parseAutoRule(row.auto_rule_json);
    const autoMatchedIds = new Set<string>();
    if (autoRule && autoRule.enabled !== false && hasActiveAutoCondition(autoRule)) {
      const autoIds = this.queryAutoMatchedItemIds(database, autoRule);
      for (const id of autoIds) {
        autoMatchedIds.add(id);
      }
    }

    const allIds = Array.from(new Set([...manualMap.keys(), ...autoMatchedIds]));
    if (allIds.length === 0) {
      return {
        items: [],
        stats: { itemCount: 0, completedCount: 0, manualCount: 0, autoCount: 0 },
      };
    }

    const placeholders = allIds.map(() => "?").join(",");
    const rows = database
      .prepare(
        `SELECT i.*, s.category AS _status_category
         FROM items i
         JOIN statuses s ON s.id = i.status_id
         WHERE i.id IN (${placeholders}) AND i.archived_at IS NULL`,
      )
      .all(...allIds) as Array<ItemRow & { _status_category: StatusCategory }>;

    const rowMap = new Map(rows.map((entry) => [entry.id, entry]));
    const resolvedItems: Array<{
      row: ItemRow;
      source: "manual" | "auto" | "both";
      position: number;
    }> = [];
    let completedCount = 0;
    let manualCount = 0;
    let autoCount = 0;

    let fallbackPosition = manualLinks.length;
    for (const id of allIds) {
      const itemRow = rowMap.get(id);
      if (!itemRow) continue;
      const inManual = manualMap.has(id);
      const inAuto = autoMatchedIds.has(id);
      const source: "manual" | "auto" | "both" =
        inManual && inAuto ? "both" : inManual ? "manual" : "auto";
      if (inManual) manualCount += 1;
      if (inAuto) autoCount += 1;
      if (itemRow._status_category === "completed") completedCount += 1;
      const pos = inManual ? (manualMap.get(id) ?? 0) : fallbackPosition++;
      resolvedItems.push({ row: itemRow, source, position: pos });
    }

    resolvedItems.sort((a, b) => {
      if (a.position !== b.position) return a.position - b.position;
      return a.row.seq - b.row.seq;
    });

    return {
      items: resolvedItems,
      stats: {
        itemCount: resolvedItems.length,
        completedCount,
        manualCount,
        autoCount,
      },
    };
  }

  private queryAutoMatchedItemIds(
    database: Database.Database,
    rule: RoadmapAutoRule,
  ): string[] {
    const clauses = ["i.archived_at IS NULL"];
    const params: Array<string | number> = [];

    if (rule.moduleId) {
      if (rule.includeChildModules !== false) {
        const moduleIds = this.collectModuleSubtree(database, rule.moduleId);
        const placeholders = moduleIds.map(() => "?").join(",");
        clauses.push(`i.module_id IN (${placeholders})`);
        params.push(...moduleIds);
      } else {
        clauses.push("i.module_id = ?");
        params.push(rule.moduleId);
      }
    }

    if (rule.releaseId) {
      clauses.push("i.release_id = ?");
      params.push(rule.releaseId);
    }

    if (rule.sprintId) {
      clauses.push("i.sprint_id = ?");
      params.push(rule.sprintId);
    }

    if (rule.priorities && rule.priorities.length > 0) {
      const placeholders = rule.priorities.map(() => "?").join(",");
      clauses.push(`i.priority IN (${placeholders})`);
      params.push(...rule.priorities);
    }

    if (rule.kinds && rule.kinds.length > 0) {
      const placeholders = rule.kinds.map(() => "?").join(",");
      clauses.push(`i.kind IN (${placeholders})`);
      params.push(...rule.kinds);
    }

    if (rule.excludeDone) {
      clauses.push("s.category NOT IN ('completed', 'canceled')");
    }

    const rows = database
      .prepare(
        `SELECT i.id
         FROM items i
         JOIN statuses s ON s.id = i.status_id
         WHERE ${clauses.join(" AND ")}
         ORDER BY i.seq ASC
         LIMIT 500`,
      )
      .all(...params) as Array<{ id: string }>;

    return rows.map((entry) => entry.id);
  }

  private collectModuleSubtree(
    database: Database.Database,
    rootId: string,
  ): string[] {
    const rows = database
      .prepare(
        `WITH RECURSIVE tree(id) AS (
           SELECT id FROM modules WHERE id = ? AND archived_at IS NULL
           UNION ALL
           SELECT m.id FROM modules m JOIN tree t ON m.parent_id = t.id WHERE m.archived_at IS NULL
         )
         SELECT id FROM tree`,
      )
      .all(rootId) as Array<{ id: string }>;
    return rows.length > 0 ? rows.map((entry) => entry.id) : [rootId];
  }

  private loadLabelsByItem(
    database: Database.Database,
    itemIds: string[],
  ): Map<string, LabelDto[]> {
    const map = new Map<string, LabelDto[]>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = database
      .prepare(
        `SELECT il.item_id AS itemId, l.id, l.name, l.color
         FROM item_labels il
         JOIN labels l ON l.id = il.label_id
         WHERE il.item_id IN (${placeholders})`,
      )
      .all(...itemIds) as Array<{ itemId: string; id: string; name: string; color: string }>;
    for (const row of rows) {
      const bucket = map.get(row.itemId);
      const label: LabelDto = { id: row.id, name: row.name, color: row.color };
      if (bucket) {
        bucket.push(label);
      } else {
        map.set(row.itemId, [label]);
      }
    }
    return map;
  }

  private loadAgentActors(
    database: Database.Database,
    itemIds: string[],
  ): Map<string, string> {
    const map = new Map<string, string>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(", ");
    const rows = database
      .prepare(
        `SELECT item_id, actor_id
         FROM agent_change_snapshots
         WHERE item_id IN (${placeholders}) AND rolled_back_at IS NULL
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(...itemIds) as Array<{ item_id: string; actor_id: string }>;
    for (const row of rows) {
      if (!map.has(row.item_id)) {
        map.set(row.item_id, row.actor_id);
      }
    }
    return map;
  }

  private loadRecurringRules(
    database: Database.Database,
    itemIds: string[],
  ): Map<string, string> {
    const map = new Map<string, string>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(", ");
    const rows = database
      .prepare(
        `SELECT source_item_id, id
         FROM recurring_rules
         WHERE enabled = 1 AND source_item_id IN (${placeholders})`,
      )
      .all(...itemIds) as Array<{ source_item_id: string; id: string }>;
    for (const row of rows) {
      map.set(row.source_item_id, row.id);
    }
    return map;
  }

  private loadSubtaskProgress(
    database: Database.Database,
    itemIds: string[],
  ): Map<string, { total: number; done: number }> {
    const map = new Map<string, { total: number; done: number }>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = database
      .prepare(
        `SELECT ch.parent_id AS parentId,
                COUNT(*) AS total,
                SUM(CASE WHEN s.category = 'completed' THEN 1 ELSE 0 END) AS done
         FROM items ch
         JOIN statuses s ON s.id = ch.status_id
         WHERE ch.parent_id IN (${placeholders}) AND ch.archived_at IS NULL
         GROUP BY ch.parent_id`,
      )
      .all(...itemIds) as Array<{ parentId: string; total: number; done: number }>;
    for (const row of rows) {
      if (row.total > 0) {
        map.set(row.parentId, { total: row.total, done: row.done });
      }
    }
    return map;
  }

  private loadBlockedCounts(
    database: Database.Database,
    itemIds: string[],
  ): Map<string, number> {
    const map = new Map<string, number>();
    if (itemIds.length === 0) return map;
    const placeholders = itemIds.map(() => "?").join(",");
    const rows = database
      .prepare(
        `SELECT r.target_item_id AS itemId, COUNT(*) AS cnt
         FROM item_relations r
         JOIN items src ON src.id = r.source_item_id
         JOIN statuses s ON s.id = src.status_id
         WHERE r.kind = 'blocks'
           AND r.target_item_id IN (${placeholders})
           AND src.archived_at IS NULL
           AND s.category NOT IN ('completed', 'canceled')
         GROUP BY r.target_item_id`,
      )
      .all(...itemIds) as Array<{ itemId: string; cnt: number }>;
    for (const row of rows) {
      map.set(row.itemId, row.cnt);
    }
    return map;
  }

  private loadBlockersBetweenItems(
    database: Database.Database,
    itemIds: string[],
  ): RoadmapBlockerEdgeDto[] {
    if (itemIds.length < 2) return [];
    const placeholders = itemIds.map(() => "?").join(",");
    return database
      .prepare(
        `SELECT src.key AS sourceKey, tgt.key AS targetKey, r.kind
         FROM item_relations r
         JOIN items src ON src.id = r.source_item_id
         JOIN items tgt ON tgt.id = r.target_item_id
         WHERE r.source_item_id IN (${placeholders})
           AND r.target_item_id IN (${placeholders})
           AND r.kind = 'blocks'`,
      )
      .all(...itemIds, ...itemIds) as RoadmapBlockerEdgeDto[];
  }
}

function parseConfig(raw: string): RoadmapConfig {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as RoadmapConfig;
    }
    return {};
  } catch {
    return {};
  }
}

function parseAutoRule(raw: string | null): RoadmapAutoRule | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as RoadmapAutoRule;
    }
    return null;
  } catch {
    return null;
  }
}

function hasActiveAutoCondition(rule: RoadmapAutoRule): boolean {
  return Boolean(
    rule.moduleId ||
      rule.releaseId ||
      rule.sprintId ||
      (rule.priorities && rule.priorities.length > 0) ||
      (rule.kinds && rule.kinds.length > 0),
  );
}
