import type { FastifyInstance } from "fastify";
import { DomainError, SlaPolicySchema } from "@kboard/shared";
import type { SlaRepo } from "../../repos/sla-repo.js";
import type { Clock } from "../../infra/clock.js";

export function registerSlaRoutes(app: FastifyInstance, repo: SlaRepo, clock: Clock): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla-policy", async (request) => ({ policies: repo.listPolicies(request.params.pid) }));
  app.put<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla-policy", async (request) => {
    const parsed = SlaPolicySchema.safeParse(request.body);
    if (!parsed.success) throw new DomainError("SLA_POLICY_INVALID", "SLA 策略无效", { field: "body" });
    repo.updatePolicy(request.params.pid, parsed.data);
    return { policy: parsed.data };
  });
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/sla/overdue", async (request) => ({ items: repo.overdue(request.params.pid, clock.now().toISOString()) }));
}
