import { EventBus } from "../infra/event-bus.js";
import type { RelationService } from "./relation-service.js";
import type {
  BoardColumn,
  BoardColumnMeta,
  BoardRepo,
  CreateColumnInput,
  PatchColumnInput,
} from "../repos/board-repo.js";

export class BoardService {
  public constructor(
    private readonly boards: BoardRepo,
    private readonly bus: EventBus = new EventBus(),
    private readonly relations?: RelationService,
  ) {}

  public get(projectId: string): { columns: BoardColumn[] } {
    const columns = this.boards.snapshot(projectId);
    const crossBlockers = this.relations?.countCrossProjectBlockers(projectId);
    if (crossBlockers && crossBlockers.size > 0) {
      for (const col of columns) {
        for (const item of col.items) {
          const extra = crossBlockers.get(item.key) ?? 0;
          if (extra > 0) item.blockedByCount += extra;
        }
      }
    }
    return { columns };
  }

  public createColumn(projectId: string, input: CreateColumnInput): BoardColumnMeta {
    const column = this.boards.createColumn(projectId, input);
    this.bus.publish({
      projectId,
      kind: "board.updated",
      entityId: column.id,
      data: { action: "created", columnId: column.id },
    });
    return column;
  }

  public patchColumn(
    projectId: string,
    columnId: string,
    input: PatchColumnInput,
  ): BoardColumnMeta {
    const column = this.boards.patchColumn(projectId, columnId, input);
    this.bus.publish({
      projectId,
      kind: "board.updated",
      entityId: column.id,
      data: { action: "updated", columnId: column.id },
    });
    return column;
  }

  public reorderColumns(projectId: string, orderedIds: readonly string[]): BoardColumnMeta[] {
    const columns = this.boards.reorderColumns(projectId, orderedIds);
    this.bus.publish({
      projectId,
      kind: "board.updated",
      entityId: projectId,
      data: { action: "reordered" },
    });
    return columns;
  }

  public deleteColumn(projectId: string, columnId: string): void {
    this.boards.deleteColumn(projectId, columnId);
    this.bus.publish({
      projectId,
      kind: "board.updated",
      entityId: columnId,
      data: { action: "deleted", columnId },
    });
  }
}
