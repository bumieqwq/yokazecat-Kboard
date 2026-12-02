import type { BoardColumn, BoardRepo } from "../repos/board-repo.js";

export class BoardService {
  public constructor(private readonly boards: BoardRepo) {}

  public get(projectId: string): { columns: BoardColumn[] } {
    return { columns: this.boards.snapshot(projectId) };
  }
}
