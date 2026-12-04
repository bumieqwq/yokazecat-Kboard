import type { FastifyInstance } from "fastify";
import {
  BoardColumnCreateSchema,
  BoardColumnPatchSchema,
  BoardColumnsReorderSchema,
  DomainError,
} from "@kboard/shared";
import type { BoardService } from "../../services/board-service.js";

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", `参数校验失败：${field}`, { field });
}

export function registerBoardRoutes(app: FastifyInstance, service: BoardService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/board", async (request) =>
    service.get(request.params.pid),
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/board/columns",
    async (request, reply) => {
      const parsed = BoardColumnCreateSchema.safeParse(request.body);
      if (!parsed.success) throw validationError("body");
      const column = service.createColumn(request.params.pid, parsed.data);
      return reply.code(201).send({ column });
    },
  );

  app.patch<{ Params: { pid: string; cid: string } }>(
    "/api/v1/projects/:pid/board/columns/:cid",
    async (request) => {
      const parsed = BoardColumnPatchSchema.safeParse(request.body);
      if (!parsed.success) throw validationError("body");
      return { column: service.patchColumn(request.params.pid, request.params.cid, parsed.data) };
    },
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/board/columns/reorder",
    async (request) => {
      const parsed = BoardColumnsReorderSchema.safeParse(request.body);
      if (!parsed.success) throw validationError("orderedIds");
      return { columns: service.reorderColumns(request.params.pid, parsed.data.orderedIds) };
    },
  );

  app.delete<{ Params: { pid: string; cid: string } }>(
    "/api/v1/projects/:pid/board/columns/:cid",
    async (request, reply) => {
      service.deleteColumn(request.params.pid, request.params.cid);
      return reply.code(204).send();
    },
  );
}
