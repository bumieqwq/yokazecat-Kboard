import type { FastifyInstance } from "fastify";
import {
  DomainError,
  ProjectCreateSchema,
  ProjectDeleteSchema,
  ProjectPatchSchema,
  ProjectQuerySchema,
} from "@kboard/shared";
import type { ProjectService } from "../../services/project-service.js";

export function registerProjectRoutes(
  app: FastifyInstance,
  service: ProjectService,
): void {
  app.get("/api/v1/projects", async (request) => {
    const query = ProjectQuerySchema.safeParse(request.query);
    if (!query.success) {
      throw validationError("state");
    }
    const projects = service.listWithMeta(query.data.state);
    return {
      projects,
      counts: {
        total: projects.length,
        active: projects.filter((item) => item.state === "active").length,
        missing: projects.filter((item) => item.state === "missing").length,
      },
    };
  });

  app.post("/api/v1/projects/rescan", async () => service.rescan());

  app.post("/api/v1/projects", async (request, reply) => {
    const parsed = ProjectCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError("body");
    }
    const input = {
      ...parsed.data,
      slug: parsed.data.slug ?? slugify(parsed.data.name),
    };
    const created = await service.create(input);
    return reply.code(201).send(created);
  });

  app.get<{ Params: { id: string } }>("/api/v1/projects/:id", async (request) =>
    service.get(request.params.id),
  );

  app.patch<{ Params: { id: string } }>(
    "/api/v1/projects/:id",
    async (request) => {
      const parsed = ProjectPatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError("body");
      }
      return service.patch(request.params.id, parsed.data);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/projects/:id/archive",
    async (request, reply) => {
      await service.archive(request.params.id);
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/v1/projects/:id",
    async (request) => {
      const parsed = ProjectDeleteSchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError(parsed.error.issues[0]?.path.join(".") || "body");
      }
      return service.delete(request.params.id, parsed.data);
    },
  );
}

/** 从显示名生成 slug；中文名会被过滤成空串，此时退化为随机后缀，保证目录可用。 */
function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64)
    .replace(/-$/g, "");
  return slug || `project-${Date.now().toString(36)}`;
}

function validationError(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
