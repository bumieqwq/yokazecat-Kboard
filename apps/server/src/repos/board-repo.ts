import type { StatusCategory } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";
import { mapItem, type ItemRecord, type ItemRow } from "./item-repo.js";

export interface BoardColumn {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wipLimit: number | null;
  isDefault: boolean;
  count: number;
  items: ItemRecord[];
}

/**
 * 看板快照：一个连接内完成状态、计数与列内条目三次查询。
 *
 * 之前的实现按列分别开连接（1 + 2N 次），在 4 列时一次请求要开关 9 次数据库。
 */
export class BoardRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public snapshot(projectId: string, limit = 30): BoardColumn[] {
    const { database } = this.projects.open(projectId);
    try {
      const statuses = database
        .prepare("SELECT * FROM statuses ORDER BY position, id")
        .all() as StatusRow[];
      const counts = database
        .prepare(
          "SELECT status_id, COUNT(*) AS count FROM items WHERE archived_at IS NULL GROUP BY status_id",
        )
        .all() as Array<{ status_id: string; count: number }>;
      const rows = database
        .prepare(
          `SELECT * FROM (
             SELECT items.*, ROW_NUMBER() OVER (PARTITION BY status_id ORDER BY rank) AS row_number
             FROM items WHERE archived_at IS NULL
           ) WHERE row_number <= ? ORDER BY status_id, rank`,
        )
        .all(limit) as Array<ItemRow & { row_number: number }>;

      const countByStatus = new Map(
        counts.map((row) => [row.status_id, row.count]),
      );
      const itemsByStatus = new Map<string, ItemRecord[]>();
      for (const row of rows) {
        const bucket = itemsByStatus.get(row.status_id) ?? [];
        bucket.push(mapItem(row));
        itemsByStatus.set(row.status_id, bucket);
      }

      return statuses.map((status) => ({
        ...mapStatus(status),
        count: countByStatus.get(status.id) ?? 0,
        items: itemsByStatus.get(status.id) ?? [],
      }));
    } finally {
      database.close();
    }
  }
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

function mapStatus(row: StatusRow) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    color: row.color,
    position: row.position,
    wipLimit: row.wip_limit,
    isDefault: row.is_default === 1,
  };
}
