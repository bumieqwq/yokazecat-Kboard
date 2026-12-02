import type { FastifyInstance } from "fastify";
import type { BoardService } from "../../services/board-service.js";

export function registerBoardRoutes(app: FastifyInstance, service: BoardService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/board", async (request) => service.get(request.params.pid));
}
