import type { FastifyInstance } from "fastify";
import {
  DomainError,
  RecurringRuleCreateSchema,
  RecurringRulePatchSchema,
} from "@kboard/shared";
import type { RecurringService } from "../../services/recurring-service.js";

export function registerRecurringRoutes(
  app: FastifyInstance,
  service: RecurringService,
): void {
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/recurring",
    async (request) => ({ rules: service.list(request.params.pid) }),
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/recurring",
    async (request, reply) => {
      const parsed = RecurringRuleCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "周期任务规则参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      const rule = service.create(request.params.pid, parsed.data);
      return reply.code(201).send({ rule });
    },
  );

  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/recurring/:id",
    async (request) => {
      const parsed = RecurringRulePatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "周期任务规则参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      return { rule: service.patch(request.params.pid, request.params.id, parsed.data) };
    },
  );

  app.delete<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/recurring/:id",
    async (request, reply) => {
      service.delete(request.params.pid, request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/recurring/:id/run",
    async (request) => service.runNow(request.params.pid, request.params.id),
  );
}
