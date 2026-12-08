import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import {
  DomainError,
  type DocAttachmentDto,
  type DocCategory,
  type DocCreateInput,
  type DocListQuery,
  type DocPatchInput,
  type ItemKind,
  type ItemReferenceEntryDto,
  type ProjectDocDetailDto,
  type ProjectDocsResponseDto,
  type ProjectDocSummaryDto,
} from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { extractMentionedKeys } from "./reference-repo.js";

interface DocRow {
  id: string;
  title: string;
  category: DocCategory;
  moduleId: string | null;
  moduleName: string | null;
  body: string;
  pinned: number;
  version: number;
  linkedItemCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

interface LinkedItemRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
}

function makeExcerpt(body: string): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

function toSummary(row: DocRow): ProjectDocSummaryDto {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    moduleId: row.moduleId,
    moduleName: row.moduleName,
    pinned: Boolean(row.pinned),
    version: row.version,
    excerpt: makeExcerpt(row.body),
    linkedItemCount: row.linkedItemCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
  };
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}

function buildFtsQuery(input: string): string | null {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  if (!tokens.every((token) => [...token].length >= 3)) return null;
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" ");
}

/** 项目级轻量知识库 / ADR 笔记仓储（L1）。 */
export class DocRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public list(projectId: string, query: Partial<DocListQuery> = {}): ProjectDocsResponseDto {
    return this.projects.withConnection(projectId, (database) => {
      const clauses: string[] = [];
      const params: unknown[] = [];

      if (query.includeArchived !== "true") {
        clauses.push("d.archived_at IS NULL");
      }
      if (query.category) {
        clauses.push("d.category = ?");
        params.push(query.category);
      }
      if (query.pinned === "true") {
        clauses.push("d.pinned = 1");
      } else if (query.pinned === "false") {
        clauses.push("d.pinned = 0");
      }
      if (query.moduleId === "__unassigned__") {
        clauses.push("d.module_id IS NULL");
      } else if (query.moduleId) {
        clauses.push(
          `d.module_id IN (
            WITH RECURSIVE mod_tree(id) AS (
              SELECT id FROM modules WHERE id = ? AND archived_at IS NULL
              UNION ALL
              SELECT m.id FROM modules m JOIN mod_tree mt ON m.parent_id = mt.id WHERE m.archived_at IS NULL
            )
            SELECT id FROM mod_tree
          )`,
        );
        params.push(query.moduleId);
      }

      const trimmedQ = query.q?.trim() ?? "";
      if (trimmedQ) {
        const ftsExpr = buildFtsQuery(trimmedQ);
        if (ftsExpr) {
          clauses.push("d.rowid IN (SELECT rowid FROM project_docs_fts WHERE project_docs_fts MATCH ?)");
          params.push(ftsExpr);
        } else {
          const pattern = `%${escapeLike(trimmedQ)}%`;
          clauses.push("(d.title LIKE ? ESCAPE '\\' OR d.body LIKE ? ESCAPE '\\')");
          params.push(pattern, pattern);
        }
      }

      const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const limit = Math.min(200, Math.max(1, query.limit ?? 100));

      const countRow = database
        .prepare(`SELECT COUNT(*) AS total FROM project_docs d ${whereSql}`)
        .get(...params) as { total: number };

      const rows = database
        .prepare(
          `SELECT
             d.id,
             d.title,
             d.category,
             d.module_id AS moduleId,
             m.name AS moduleName,
             d.body,
             d.pinned,
             d.version,
             (
               SELECT COUNT(*)
               FROM doc_item_links l
               JOIN items i ON i.id = l.item_id
               WHERE l.doc_id = d.id AND i.archived_at IS NULL
             ) AS linkedItemCount,
             d.created_at AS createdAt,
             d.updated_at AS updatedAt,
             d.archived_at AS archivedAt
           FROM project_docs d
           LEFT JOIN modules m ON m.id = d.module_id AND m.archived_at IS NULL
           ${whereSql}
           ORDER BY d.pinned DESC, d.updated_at DESC, d.id ASC
           LIMIT ?`,
        )
        .all(...params, limit) as DocRow[];

      return {
        docs: rows.map(toSummary),
        total: countRow.total,
      };
    });
  }

  public get(projectId: string, docId: string): ProjectDocDetailDto {
    return this.projects.withConnection(projectId, (database) => this.loadDetail(database, docId));
  }

  public create(projectId: string, input: DocCreateInput, now: string): ProjectDocDetailDto {
    return this.projects.transaction(projectId, (database) => {
      const moduleId = input.moduleId ?? null;
      if (moduleId) this.requireModule(database, moduleId);
      const id = randomUUID();
      database
        .prepare(
          `INSERT INTO project_docs(id, title, category, module_id, body, pinned, version, created_at, updated_at, archived_at)
           VALUES(?, ?, ?, ?, ?, ?, 1, ?, ?, NULL)`,
        )
        .run(id, input.title, input.category, moduleId, input.body, input.pinned ? 1 : 0, now, now);
      this.syncDocItemLinks(database, id, input.body, now);
      return this.loadDetail(database, id);
    });
  }

  public patch(
    projectId: string,
    docId: string,
    input: DocPatchInput,
    now: string,
  ): ProjectDocDetailDto {
    return this.projects.transaction(projectId, (database) => {
      const current = this.requireRow(database, docId);
      if (current.version !== input.version) {
        throw new DomainError("DOC_VERSION_CONFLICT", "文档已被修改，请刷新后重试", {
          field: "version",
          suggestion: "重新读取最新文档版本后再次保存",
        });
      }
      const nextModuleId = input.moduleId !== undefined ? input.moduleId : current.moduleId;
      if (nextModuleId) this.requireModule(database, nextModuleId);

      const nextTitle = input.title ?? current.title;
      const nextCategory = input.category ?? current.category;
      const nextBody = input.body ?? current.body;
      const nextPinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : current.pinned;

      database
        .prepare(
          `UPDATE project_docs
           SET title = ?, category = ?, module_id = ?, body = ?, pinned = ?, version = version + 1, updated_at = ?
           WHERE id = ?`,
        )
        .run(nextTitle, nextCategory, nextModuleId, nextBody, nextPinned, now, docId);

      if (input.body !== undefined) {
        this.syncDocItemLinks(database, docId, nextBody, now);
      }
      return this.loadDetail(database, docId);
    });
  }

  public archive(projectId: string, docId: string, now: string): ProjectDocDetailDto {
    return this.projects.transaction(projectId, (database) => {
      this.requireRow(database, docId);
      database
        .prepare(
          "UPDATE project_docs SET archived_at = ?, updated_at = ?, version = version + 1 WHERE id = ?",
        )
        .run(now, now, docId);
      return this.loadDetail(database, docId);
    });
  }

  public restore(projectId: string, docId: string, now: string): ProjectDocDetailDto {
    return this.projects.transaction(projectId, (database) => {
      this.requireRow(database, docId);
      database
        .prepare(
          "UPDATE project_docs SET archived_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?",
        )
        .run(now, docId);
      return this.loadDetail(database, docId);
    });
  }

  public remove(projectId: string, docId: string): { attachments: DocAttachmentDto[] } {
    return this.projects.transaction(projectId, (database) => {
      this.requireRow(database, docId);
      const attachments = this.queryAttachments(database, docId);
      database.prepare("DELETE FROM project_docs WHERE id = ?").run(docId);
      return { attachments };
    });
  }

  public listForItem(projectId: string, itemId: string): ProjectDocSummaryDto[] {
    return this.projects.withConnection(projectId, (database) => {
      const rows = database
        .prepare(
          `SELECT
             d.id,
             d.title,
             d.category,
             d.module_id AS moduleId,
             m.name AS moduleName,
             d.body,
             d.pinned,
             d.version,
             (
               SELECT COUNT(*)
               FROM doc_item_links l2
               JOIN items i2 ON i2.id = l2.item_id
               WHERE l2.doc_id = d.id AND i2.archived_at IS NULL
             ) AS linkedItemCount,
             d.created_at AS createdAt,
             d.updated_at AS updatedAt,
             d.archived_at AS archivedAt
           FROM doc_item_links l
           JOIN project_docs d ON d.id = l.doc_id
           LEFT JOIN modules m ON m.id = d.module_id AND m.archived_at IS NULL
           WHERE l.item_id = ? AND d.archived_at IS NULL
           ORDER BY d.pinned DESC, d.updated_at DESC, d.id ASC`,
        )
        .all(itemId) as DocRow[];
      return rows.map(toSummary);
    });
  }

  public exists(projectId: string, docId: string): boolean {
    return this.projects.withConnection(
      projectId,
      (database) =>
        Boolean(database.prepare("SELECT 1 FROM project_docs WHERE id = ?").get(docId)),
    );
  }

  public createAttachment(projectId: string, record: DocAttachmentDto): void {
    this.projects.transaction(projectId, (database) => {
      this.requireRow(database, record.docId);
      database
        .prepare(
          "INSERT INTO doc_attachments(id, doc_id, name, mime, size, created_at) VALUES(?, ?, ?, ?, ?, ?)",
        )
        .run(record.id, record.docId, record.name, record.mime, record.size, record.createdAt);
    });
  }

  public getAttachment(projectId: string, attachmentId: string): DocAttachmentDto | undefined {
    return this.projects.withConnection(
      projectId,
      (database) =>
        database
          .prepare(
            "SELECT id, doc_id AS docId, name, mime, size, created_at AS createdAt FROM doc_attachments WHERE id = ?",
          )
          .get(attachmentId) as DocAttachmentDto | undefined,
    );
  }

  private requireModule(database: Database.Database, moduleId: string): void {
    const found = database
      .prepare("SELECT id FROM modules WHERE id = ? AND archived_at IS NULL")
      .get(moduleId);
    if (!found) {
      throw new DomainError("MODULE_NOT_FOUND", "指定的功能模块不存在", { field: "moduleId" });
    }
  }

  private requireRow(database: Database.Database, docId: string): DocRow {
    const row = database
      .prepare(
        `SELECT
           d.id,
           d.title,
           d.category,
           d.module_id AS moduleId,
           m.name AS moduleName,
           d.body,
           d.pinned,
           d.version,
           (
             SELECT COUNT(*)
             FROM doc_item_links l
             JOIN items i ON i.id = l.item_id
             WHERE l.doc_id = d.id AND i.archived_at IS NULL
           ) AS linkedItemCount,
           d.created_at AS createdAt,
           d.updated_at AS updatedAt,
           d.archived_at AS archivedAt
         FROM project_docs d
         LEFT JOIN modules m ON m.id = d.module_id AND m.archived_at IS NULL
         WHERE d.id = ?`,
      )
      .get(docId) as DocRow | undefined;
    if (!row) {
      throw new DomainError("DOC_NOT_FOUND", "文档不存在", { field: "id" });
    }
    return row;
  }

  private loadDetail(database: Database.Database, docId: string): ProjectDocDetailDto {
    const row = this.requireRow(database, docId);
    const linkedRows = database
      .prepare(
        `SELECT i.id, i.key, i.title, i.kind, i.status_id AS statusId, s.name AS statusName
         FROM doc_item_links l
         JOIN items i ON i.id = l.item_id
         JOIN statuses s ON s.id = i.status_id
         WHERE l.doc_id = ? AND i.archived_at IS NULL
         ORDER BY i.seq ASC`,
      )
      .all(docId) as LinkedItemRow[];

    const linkedItems: ItemReferenceEntryDto[] = linkedRows.map((entry) => ({
      id: entry.id,
      key: entry.key,
      title: entry.title,
      kind: entry.kind,
      statusId: entry.statusId,
      statusName: entry.statusName,
      sourceKind: "body",
    }));

    return {
      ...toSummary(row),
      body: row.body,
      module: row.moduleId && row.moduleName ? { id: row.moduleId, name: row.moduleName } : null,
      linkedItems,
      attachments: this.queryAttachments(database, docId),
    };
  }

  private queryAttachments(database: Database.Database, docId: string): DocAttachmentDto[] {
    return database
      .prepare(
        "SELECT id, doc_id AS docId, name, mime, size, created_at AS createdAt FROM doc_attachments WHERE doc_id = ? ORDER BY created_at ASC, id ASC",
      )
      .all(docId) as DocAttachmentDto[];
  }

  private syncDocItemLinks(
    database: Database.Database,
    docId: string,
    body: string,
    now: string,
  ): void {
    database.prepare("DELETE FROM doc_item_links WHERE doc_id = ?").run(docId);
    const keys = extractMentionedKeys(body);
    if (!keys.length) return;
    const lookup = database.prepare("SELECT id FROM items WHERE key = ? AND archived_at IS NULL");
    const insert = database.prepare(
      "INSERT OR IGNORE INTO doc_item_links(doc_id, item_id, created_at) VALUES(?, ?, ?)",
    );
    for (const key of keys) {
      const target = lookup.get(key) as { id: string } | undefined;
      if (!target) continue;
      insert.run(docId, target.id, now);
    }
  }
}
