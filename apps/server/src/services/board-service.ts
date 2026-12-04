import { EventBus } from "../infra/event-bus.js";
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
  ) {}

  public get(projectId: string): { columns: BoardColumn[] } {
    return { columns: this.boards.snapshot(projectId) };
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
