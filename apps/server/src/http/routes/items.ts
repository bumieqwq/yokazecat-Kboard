import type { FastifyInstance } from "fastify";
import {
  DomainError,
  ItemCreateSchema,
  ItemListQuerySchema,
  ItemMoveSchema,
  ItemPatchSchema,
  ItemSetParentSchema,
  SearchQuerySchema,
} from "@kboard/shared";
import type { ItemService } from "../../services/item-service.js";
import type { SearchService } from "../../services/search-service.js";

export function registerItemRoutes(
  app: FastifyInstance,
  service: ItemService,
  searchService: SearchService,
): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/items/search", async (request) => {
    const query = SearchQuerySchema.safeParse(request.query);
    if (!query.success) throw validationError("query");
    return { items: searchService.search(request.params.pid, query.data) };
  });
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/items",
    async (request) => {
      const query = ItemListQuerySchema.safeParse(request.query);
      if (!query.success) throw validationError("query");
      return {
        items: service.list(request.params.pid, {
          statusId: query.data.statusId,
          kind: query.data.kind,
          includeArchived: query.data.includeArchived === "true",
          limit: query.data.limit,
          labelId: query.data.labelId,
          sprintId: query.data.sprintId,
          releaseId: query.data.releaseId,
          moduleId: query.data.moduleId,
        }),
      };
    },
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/items",
    async (request, reply) => {
      const input = ItemCreateSchema.safeParse(request.body);
      if (!input.success) throw validationError("body");
      return reply
        .code(201)
        .send({ item: service.create(request.params.pid, input.data) });
    },
  );

  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key",
    async (request) => ({
      item: service.getDetail(request.params.pid, request.params.key),
    }),
  );

  app.patch<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key",
    async (request) => {
      const body = withHeaderVersion(request.body, request.headers["if-match"]);
      const input = ItemPatchSchema.safeParse(body);
      if (!input.success || input.data.version === undefined)
        throw validationError("version");
      return {
        item: service.patch(request.params.pid, request.params.key, {
          ...input.data,
          version: input.data.version,
          ...(input.data.fields !== undefined ? { fields: input.data.fields } : {}),
        }),
      };
    },
  );

  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/move",
    async (request) => {
      const input = ItemMoveSchema.safeParse(request.body);
      if (!input.success) throw validationError("body");
      return {
        item: service.move(request.params.pid, request.params.key, input.data),
      };
    },
  );

  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/parent",
    async (request) => {
      const input = ItemSetParentSchema.safeParse(request.body);
      if (!input.success) throw validationError("body");
      return {
        item: service.setParent(request.params.pid, request.params.key, input.data.parentKey),
      };
    },
  );

  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/references",
    async (request) => service.getReferences(request.params.pid, request.params.key),
  );

  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/archive",
    async (request, reply) => {
      service.archive(request.params.pid, request.params.key);
      return reply.code(204).send();
    },
  );
}

function withHeaderVersion(body: unknown, header: string | undefined): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return body;
  const object = Object.fromEntries(Object.entries(body));
  if (object.version !== undefined || header === undefined) return body;
  const normalized = header.replace(/^W\//, "").replace(/^"|"$/g, "");
  const version = Number(normalized);
  if (!Number.isInteger(version) || version < 1)
    throw validationError("version");
  return { ...object, version };
}

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
