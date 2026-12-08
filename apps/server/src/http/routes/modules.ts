import type { FastifyInstance } from "fastify";
import { DomainError, ModuleCreateSchema, ModulePatchSchema } from "@kboard/shared";
import type { ModuleService } from "../../services/module-service.js";

export function registerModuleRoutes(app: FastifyInstance, modules: ModuleService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/modules", async (request) => {
    return modules.list(request.params.pid);
  });

  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/modules", async (request, reply) => {
    const parsed = ModuleCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "模块参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "name",
      });
    }
    const mod = modules.create(request.params.pid, parsed.data);
    return reply.code(201).send({ module: mod });
  });

  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/modules/:id",
    async (request) => {
      const parsed = ModulePatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "模块更新参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "name",
        });
      }
      return { module: modules.patch(request.params.pid, request.params.id, parsed.data) };
    },
  );

  app.delete<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/modules/:id",
    async (request, reply) => {
      modules.delete(request.params.pid, request.params.id);
      return reply.code(204).send();
    },
  );
}
