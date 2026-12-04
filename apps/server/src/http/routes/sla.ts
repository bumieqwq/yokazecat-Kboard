import type { FastifyInstance } from "fastify";
import { DomainError, SlaPolicySchema } from "@kboard/shared";
import type { SlaService } from "../../services/sla-service.js";

export function registerSlaRoutes(app: FastifyInstance, service: SlaService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla-policy", async (request) => ({ policies: service.listPolicies(request.params.pid) }));
  app.put<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla-policy", async (request) => {
    const parsed = SlaPolicySchema.safeParse(request.body);
    if (!parsed.success) throw new DomainError("SLA_POLICY_INVALID", "SLA 策略无效", { field: "body" });
    return { policy: service.updatePolicy(request.params.pid, parsed.data) };
  });
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla/overdue", async (request) => ({ items: service.overdue(request.params.pid) }));
}
