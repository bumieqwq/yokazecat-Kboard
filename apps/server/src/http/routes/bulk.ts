import type { FastifyInstance } from "fastify";
import { BULK_ACTIONS, DomainError, type BulkActionType } from "@kboard/shared";
import type { BulkService } from "../../services/bulk-service.js";

const VALID_ACTIONS = new Set<string>(BULK_ACTIONS);

export function registerBulkRoutes(app: FastifyInstance, service: BulkService): void {
  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/items/bulk", async (request) => {
    const body = asRecord(request.body);
    if (
      !Array.isArray(body.keys) ||
      !body.keys.every((k) => typeof k === "string") ||
      typeof body.action !== "string" ||
      !VALID_ACTIONS.has(body.action) ||
      !body.payload ||
      typeof body.payload !== "object" ||
      Array.isArray(body.payload)
    ) {
      throw invalid();
    }
    return service.run(request.params.pid, {
      keys: body.keys as string[],
      action: body.action as BulkActionType,
      payload: body.payload as Record<string, unknown>,
      ...(typeof body.dry_run === "boolean" ? { dry_run: body.dry_run } : {}),
    });
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function invalid(): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field: "body" });
}
