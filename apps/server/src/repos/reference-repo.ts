import type Database from "better-sqlite3";
import type { ItemKind, ItemReferenceEntryDto, ItemReferencesDto } from "@kboard/shared";

const KEY_MENTION_RE = /(?:^|[^A-Za-z0-9/])#([A-Z][A-Z0-9]{0,9}-\d+)\b/g;

/** 从 Markdown 正文或评论文本中提取去重后的 #KEY 引用列表。 */
export function extractMentionedKeys(text: string): string[] {
  if (!text) return [];
  const keys = new Set<string>();
  KEY_MENTION_RE.lastIndex = 0;
  let match: RegExpExecArray | null = KEY_MENTION_RE.exec(text);
  while (match !== null) {
    const key = match[1];
    if (key) keys.add(key);
    match = KEY_MENTION_RE.exec(text);
  }
  return [...keys];
}

/** 同步条目正文中的 #KEY 引用关系（事务内调用）。 */
export function syncBodyReferences(
  database: Database.Database,
  sourceItemId: string,
  body: string,
  now: string,
): void {
  database
    .prepare("DELETE FROM item_references WHERE source_item_id=? AND source_kind='body'")
    .run(sourceItemId);
  insertResolvedReferences(database, sourceItemId, "body", "", extractMentionedKeys(body), now);
}

/** 同步评论中的 #KEY 引用关系（事务内调用）。 */
export function syncCommentReferences(
  database: Database.Database,
  sourceItemId: string,
  commentId: string,
  body: string,
  now: string,
): void {
  database
    .prepare(
      "DELETE FROM item_references WHERE source_item_id=? AND source_kind='comment' AND source_comment_id=?",
    )
    .run(sourceItemId, commentId);
  insertResolvedReferences(
    database,
    sourceItemId,
    "comment",
    commentId,
    extractMentionedKeys(body),
    now,
  );
}

/** 删除已软删评论对应的引用记录（事务内调用）。 */
export function removeCommentReferences(
  database: Database.Database,
  sourceItemId: string,
  commentId: string,
): void {
  database
    .prepare(
      "DELETE FROM item_references WHERE source_item_id=? AND source_kind='comment' AND source_comment_id=?",
    )
    .run(sourceItemId, commentId);
}

/** 读取指定条目的双向引用列表（仅返回未归档条目）。 */
export function queryItemReferences(
  database: Database.Database,
  itemId: string,
): ItemReferencesDto {
  const outgoingRows = database
    .prepare(
      `SELECT DISTINCT t.id, t.key, t.title, t.kind, t.status_id AS statusId, s.name AS statusName, r.source_kind AS sourceKind
       FROM item_references r
       JOIN items t ON t.id = r.target_item_id
       JOIN statuses s ON s.id = t.status_id
       WHERE r.source_item_id=? AND t.archived_at IS NULL
       ORDER BY t.seq ASC`,
    )
    .all(itemId) as RefRow[];

  const incomingRows = database
    .prepare(
      `SELECT DISTINCT src.id, src.key, src.title, src.kind, src.status_id AS statusId, s.name AS statusName, r.source_kind AS sourceKind
       FROM item_references r
       JOIN items src ON src.id = r.source_item_id
       JOIN statuses s ON s.id = src.status_id
       WHERE r.target_item_id=? AND src.archived_at IS NULL
       ORDER BY src.seq ASC`,
    )
    .all(itemId) as RefRow[];

  return {
    outgoing: deduplicateRefs(outgoingRows),
    incoming: deduplicateRefs(incomingRows),
  };
}

interface RefRow {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  statusName: string;
  sourceKind: "body" | "comment";
}

function deduplicateRefs(rows: RefRow[]): ItemReferenceEntryDto[] {
  const seen = new Map<string, ItemReferenceEntryDto>();
  for (const row of rows) {
    if (!seen.has(row.id)) {
      seen.set(row.id, {
        id: row.id,
        key: row.key,
        title: row.title,
        kind: row.kind,
        statusId: row.statusId,
        statusName: row.statusName,
        sourceKind: row.sourceKind,
      });
    }
  }
  return [...seen.values()];
}

function insertResolvedReferences(
  database: Database.Database,
  sourceItemId: string,
  sourceKind: "body" | "comment",
  sourceCommentId: string,
  keys: readonly string[],
  now: string,
): void {
  if (!keys.length) return;
  const lookup = database.prepare(
    "SELECT id FROM items WHERE key=? AND archived_at IS NULL",
  );
  const insert = database.prepare(
    `INSERT OR IGNORE INTO item_references(source_item_id, target_item_id, source_kind, source_comment_id, created_at)
     VALUES(?, ?, ?, ?, ?)`,
  );
  for (const key of keys) {
    const target = lookup.get(key) as { id: string } | undefined;
    if (!target || target.id === sourceItemId) continue;
    insert.run(sourceItemId, target.id, sourceKind, sourceCommentId, now);
  }
}
