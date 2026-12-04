import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type {
  AutomationRule,
  AutomationService,
  RuleAction,
  RuleTrigger,
} from "../../services/automation-service.js";

export function registerAutomationRoutes(
  app: FastifyInstance,
  s: AutomationService,
): void {
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/automation",
    async (r) => ({ rules: s.list(r.params.pid) }),
  );
  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/automation",
    async (r, reply) => reply.code(201).send({ rule: s.create(r.params.pid, parse(r.body)) }),
  );
  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/automation/:id",
    async (r) => ({ rule: s.patch(r.params.pid, r.params.id, parsePatch(r.body)) }),
  );
  app.delete<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/automation/:id",
    async (r) => {
      s.delete(r.params.pid, r.params.id);
      return { deleted: true };
    },
  );
  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/automation/run-scheduled",
    async (r) => s.runScheduled(r.params.pid),
  );
}

function parse(v: unknown): {
  name: string;
  trigger: RuleTrigger;
  condition?: AutomationRule["condition"];
  actions: RuleAction[];
  enabled?: boolean;
  position?: number;
} {
  const b = obj(v);
  if (
    typeof b.name !== "string" ||
    typeof b.trigger !== "string" ||
    !Array.isArray(b.actions)
  ) {
    throw bad();
  }
  return {
    name: b.name,
    trigger: b.trigger as RuleTrigger,
    actions: b.actions as RuleAction[],
    ...(typeof b.enabled === "boolean" ? { enabled: b.enabled } : {}),
    ...(typeof b.position === "number" ? { position: b.position } : {}),
    ...(b.condition !== undefined ? { condition: b.condition as AutomationRule["condition"] } : {}),
  };
}

function parsePatch(v: unknown): Partial<Omit<AutomationRule, "id">> {
  const b = obj(v);
  return {
    ...(typeof b.name === "string" ? { name: b.name } : {}),
    ...(typeof b.enabled === "boolean" ? { enabled: b.enabled } : {}),
    ...(typeof b.trigger === "string" ? { trigger: b.trigger as RuleTrigger } : {}),
    ...(Array.isArray(b.actions) ? { actions: b.actions as RuleAction[] } : {}),
    ...(b.condition !== undefined ? { condition: b.condition as AutomationRule["condition"] } : {}),
    ...(typeof b.position === "number" ? { position: b.position } : {}),
  };
}

function obj(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
}

function bad(): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field: "body" });
}
