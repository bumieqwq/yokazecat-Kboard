import type { ItemKind, Priority, StatusCategory } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export interface DashboardProjectSnapshot {
  statuses: Array<{ id: string; name: string; category: StatusCategory }>;
  items: Array<{
    key: string;
    title: string;
    kind: ItemKind;
    statusId: string;
    statusName: string;
    statusCategory: StatusCategory;
    priority: Priority;
    startDate: string | null;
    dueDate: string | null;
    updatedAt: string;
  }>;
}

/** 跨项目今日聚焦仓储：每个活跃项目单连接读取未关闭条目与状态清单。 */
export class DashboardRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}

  public projectOpenItems(projectId: string): DashboardProjectSnapshot {
    return this.projects.withConnection(projectId, (database) => {
      const statuses = database
        .prepare("SELECT id, name, category FROM statuses ORDER BY position, id")
        .all() as Array<{ id: string; name: string; category: StatusCategory }>;

      const rows = database
        .prepare(
          `SELECT i.key, i.title, i.kind, i.status_id AS statusId, s.name AS statusName,
                  s.category AS statusCategory, i.priority, i.start_date AS startDate,
                  i.due_date AS dueDate, i.updated_at AS updatedAt
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           WHERE i.archived_at IS NULL AND s.category NOT IN ('completed', 'canceled')
           ORDER BY i.updated_at DESC`,
        )
        .all() as DashboardProjectSnapshot["items"];

      return { statuses, items: rows };
    });
  }
}
