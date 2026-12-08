import type { FastifyInstance } from "fastify";
import {
  DomainError,
  RoadmapCreateSchema,
  RoadmapItemsBatchSchema,
  RoadmapListQuerySchema,
  RoadmapPatchSchema,
  WorkspaceRoadmapQuerySchema,
} from "@kboard/shared";
import type { RoadmapService } from "../../services/roadmap-service.js";

export function registerRoadmapRoutes(
  app: FastifyInstance,
  service: RoadmapService,
): void {
  app.get("/api/v1/roadmaps/workspace", async (request) => {
    const parsed = WorkspaceRoadmapQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "跨项目路线图查询参数无效", {
        field: "query",
      });
    }
    return service.getWorkspaceRoadmap(parsed.data);
  });

  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/roadmaps",
    async (request) => {
      const parsed = RoadmapListQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "路线图列表查询参数无效", {
          field: "query",
        });
      }
      return service.list(request.params.pid, parsed.data);
    },
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/roadmaps",
    async (request, reply) => {
      const parsed = RoadmapCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "路线图创建参数无效", {
          field: "body",
        });
      }
      const roadmap = service.create(request.params.pid, parsed.data);
      return reply.code(201).send({ roadmap });
    },
  );

  app.get<{ Params: { pid: string; rid: string } }>(
    "/api/v1/projects/:pid/roadmaps/:rid",
    async (request) => service.get(request.params.pid, request.params.rid),
  );

  app.patch<{ Params: { pid: string; rid: string } }>(
    "/api/v1/projects/:pid/roadmaps/:rid",
    async (request) => {
      const parsed = RoadmapPatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "路线图更新参数无效", {
          field: "body",
        });
      }
      const roadmap = service.patch(
        request.params.pid,
        request.params.rid,
        parsed.data,
      );
      return { roadmap };
    },
  );

  app.delete<{ Params: { pid: string; rid: string } }>(
    "/api/v1/projects/:pid/roadmaps/:rid",
    async (request, reply) => {
      service.delete(request.params.pid, request.params.rid);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { pid: string; rid: string } }>(
    "/api/v1/projects/:pid/roadmaps/:rid/items",
    async (request) => {
      const parsed = RoadmapItemsBatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "工作项 KEY 列表无效", {
          field: "keys",
        });
      }
      return service.addItems(
        request.params.pid,
        request.params.rid,
        parsed.data.keys,
      );
    },
  );

  app.delete<{ Params: { pid: string; rid: string; key: string } }>(
    "/api/v1/projects/:pid/roadmaps/:rid/items/:key",
    async (request, reply) => {
      service.removeItem(request.params.pid, request.params.rid, request.params.key);
      return reply.code(204).send();
    },
  );
}
