import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type ModuleCreateInput,
  type ModulePatchInput,
  type ProjectModuleDto,
  type ProjectModulesResponseDto,
} from "@kboard/shared";
import { rankBetween } from "../infra/rank.js";
import type { ProjectDbRepo } from "./project-db.js";

interface ModuleRow {
  id: string;
  parent_id: string | null;
  name: string;
  description: string;
  rank: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export class ModuleRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string): ProjectModulesResponseDto {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(
          `SELECT id, parent_id, name, description, rank, archived_at, created_at, updated_at
           FROM modules
           WHERE archived_at IS NULL
           ORDER BY rank ASC, created_at ASC`,
        )
        .all() as ModuleRow[];

      const countRows = database
        .prepare(
          `SELECT module_id AS moduleId, COUNT(*) AS cnt
           FROM items
           WHERE archived_at IS NULL
           GROUP BY module_id`,
        )
        .all() as Array<{ moduleId: string | null; cnt: number }>;

      const directById = new Map<string, number>();
      let unassignedCount = 0;
      let totalCount = 0;
      for (const entry of countRows) {
        totalCount += entry.cnt;
        if (entry.moduleId === null) {
          unassignedCount += entry.cnt;
        } else {
          directById.set(entry.moduleId, entry.cnt);
        }
      }

      // 构建父子邻接，自底向上汇总每个模块包含全部子孙模块的条目数
      const childrenByParent = new Map<string | null, string[]>();
      for (const row of rows) {
        const list = childrenByParent.get(row.parent_id);
        if (list) list.push(row.id);
        else childrenByParent.set(row.parent_id, [row.id]);
      }

      const totalCache = new Map<string, number>();
      const computeTotal = (id: string, visiting = new Set<string>()): number => {
        const cached = totalCache.get(id);
        if (cached !== undefined) return cached;
        if (visiting.has(id)) return directById.get(id) ?? 0;
        visiting.add(id);
        let sum = directById.get(id) ?? 0;
        for (const childId of childrenByParent.get(id) ?? []) {
          sum += computeTotal(childId, visiting);
        }
        visiting.delete(id);
        totalCache.set(id, sum);
        return sum;
      };

      const modules: ProjectModuleDto[] = rows.map((row) => ({
        id: row.id,
        parentId: row.parent_id,
        name: row.name,
        description: row.description,
        rank: row.rank,
        directItemCount: directById.get(row.id) ?? 0,
        totalItemCount: computeTotal(row.id),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));

      return { modules, totalCount, unassignedCount };
    });
  }

  public create(projectId: string, input: ModuleCreateInput, now: string): ProjectModuleDto {
    return this.projects.transaction(projectId, (database) => {
      const parentId = input.parentId ?? null;
      if (parentId !== null) {
        this.requireActiveModule(database, parentId, "parentId");
      }
      const siblings = this.listSiblings(database, parentId);
      const lastRank = siblings.at(-1)?.rank ?? null;
      const id = randomUUID();
      const rank = rankBetween(lastRank, null);
      const description = input.description ?? "";
      database
        .prepare(
          `INSERT INTO modules(id, parent_id, name, description, rank, archived_at, created_at, updated_at)
           VALUES(?,?,?,?,?,NULL,?,?)`,
        )
        .run(id, parentId, input.name.trim(), description, rank, now, now);

      return {
        id,
        parentId,
        name: input.name.trim(),
        description,
        rank,
        directItemCount: 0,
        totalItemCount: 0,
        createdAt: now,
        updatedAt: now,
      };
    });
  }

  public patch(
    projectId: string,
    moduleId: string,
    input: ModulePatchInput,
    now: string,
  ): ProjectModuleDto {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireActiveModule(database, moduleId, "id");
      const nextParentId = input.parentId !== undefined ? input.parentId : current.parent_id;

      if (nextParentId !== null) {
        if (nextParentId === current.id) {
          throw new DomainError("MODULE_CYCLE_DETECTED", "模块不能将自身设为父模块", {
            field: "parentId",
          });
        }
        this.requireActiveModule(database, nextParentId, "parentId");
        this.assertNoCycle(database, current.id, nextParentId);
      }

      let nextRank = current.rank;
      const parentChanged = nextParentId !== current.parent_id;
      if (parentChanged || input.beforeId !== undefined || input.afterId !== undefined) {
        const siblings = this.listSiblings(database, nextParentId).filter((s) => s.id !== current.id);
        let index = siblings.length;
        if (input.beforeId !== undefined) {
          const found = siblings.findIndex((s) => s.id === input.beforeId);
          if (found < 0) {
            throw new DomainError("VALIDATION_FAILED", "锚点模块不在同一父级下", {
              field: "beforeId",
            });
          }
          index = found;
        } else if (input.afterId !== undefined) {
          const found = siblings.findIndex((s) => s.id === input.afterId);
          if (found < 0) {
            throw new DomainError("VALIDATION_FAILED", "锚点模块不在同一父级下", {
              field: "afterId",
            });
          }
          index = found + 1;
        }
        const prevRank = index > 0 ? (siblings[index - 1]?.rank ?? null) : null;
        const afterRank = index < siblings.length ? (siblings[index]?.rank ?? null) : null;
        nextRank = rankBetween(prevRank, afterRank);
      }

      const nextName = input.name !== undefined ? input.name.trim() : current.name;
      const nextDesc = input.description !== undefined ? input.description : current.description;
      database
        .prepare(
          `UPDATE modules
           SET parent_id=?, name=?, description=?, rank=?, updated_at=?
           WHERE id=?`,
        )
        .run(nextParentId, nextName, nextDesc, nextRank, now, current.id);

      const directRow = database
        .prepare("SELECT COUNT(*) AS cnt FROM items WHERE module_id=? AND archived_at IS NULL")
        .get(current.id) as { cnt: number };

      return {
        id: current.id,
        parentId: nextParentId,
        name: nextName,
        description: nextDesc,
        rank: nextRank,
        directItemCount: directRow.cnt,
        totalItemCount: directRow.cnt,
        createdAt: current.created_at,
        updatedAt: now,
      };
    });
  }

  public delete(projectId: string, moduleId: string, now: string): void {
    this.projects.transaction(projectId, (database) => {
      const current = this.requireActiveModule(database, moduleId, "id");
      // 子模块上移至被删模块的父级，保留树结构不丢子模块
      database
        .prepare("UPDATE modules SET parent_id=?, updated_at=? WHERE parent_id=? AND archived_at IS NULL")
        .run(current.parent_id, now, current.id);
      // 关联条目退回未归类，绝不删除条目
      database
        .prepare("UPDATE items SET module_id=NULL, updated_at=? WHERE module_id=?")
        .run(now, current.id);
      database.prepare("DELETE FROM modules WHERE id=?").run(current.id);
    });
  }

  private requireActiveModule(database: Database.Database, id: string, field: string): ModuleRow {
    const row = database
      .prepare(
        "SELECT id, parent_id, name, description, rank, archived_at, created_at, updated_at FROM modules WHERE id=? AND archived_at IS NULL",
      )
      .get(id) as ModuleRow | undefined;
    if (!row) {
      throw new DomainError("MODULE_NOT_FOUND", "功能模块不存在", { field });
    }
    return row;
  }

  private listSiblings(
    database: Database.Database,
    parentId: string | null,
  ): Array<{ id: string; rank: string }> {
    if (parentId === null) {
      return database
        .prepare(
          "SELECT id, rank FROM modules WHERE parent_id IS NULL AND archived_at IS NULL ORDER BY rank ASC, created_at ASC",
        )
        .all() as Array<{ id: string; rank: string }>;
    }
    return database
      .prepare(
        "SELECT id, rank FROM modules WHERE parent_id=? AND archived_at IS NULL ORDER BY rank ASC, created_at ASC",
      )
      .all(parentId) as Array<{ id: string; rank: string }>;
  }

  private assertNoCycle(database: Database.Database, selfId: string, candidateParentId: string): void {
    let cursor: string | null = candidateParentId;
    const visited = new Set<string>([selfId]);
    while (cursor !== null) {
      if (visited.has(cursor)) {
        throw new DomainError("MODULE_CYCLE_DETECTED", "不能将子孙模块设为父模块（形成循环嵌套）", {
          field: "parentId",
        });
      }
      visited.add(cursor);
      const row = database
        .prepare("SELECT parent_id FROM modules WHERE id=? AND archived_at IS NULL")
        .get(cursor) as { parent_id: string | null } | undefined;
      cursor = row?.parent_id ?? null;
    }
  }
}
