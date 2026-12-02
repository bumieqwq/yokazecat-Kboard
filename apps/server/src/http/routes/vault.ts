import type { FastifyInstance } from "fastify";
import { DomainError, VaultPreviewSchema, VaultRestoreSchema } from "@kboard/shared";
import type { VaultService } from "../../services/vault-service.js";

export function registerVaultRoutes(app: FastifyInstance, vault: VaultService): void {
  app.get<{ Querystring: { projectId?: string } }>("/api/v1/vault/backups", async (request) => {
    if (request.query.projectId !== undefined && typeof request.query.projectId !== "string") throw invalid("projectId");
    return vault.list(request.query.projectId);
  });
  app.post("/api/v1/vault/restore/preview", async (request) => {
    const parsed = VaultPreviewSchema.safeParse(request.body);
    if (!parsed.success) throw invalid("body");
    return vault.preview(parsed.data.projectId, parsed.data.backupName);
  });
  app.post("/api/v1/vault/restore", async (request, reply) => {
    const parsed = VaultRestoreSchema.safeParse(request.body);
    if (!parsed.success) throw invalid("body");
    const body = parsed.data;
    return reply.code(201).send(await vault.restore(body.projectId, body.backupName, body.token, body.newName, body.slug));
  });
  app.delete<{ Params: { projectId: string; name: string } }>("/api/v1/vault/backups/:projectId/:name", async (request, reply) => {
    await vault.delete(request.params.projectId, request.params.name);
    return reply.code(204).send();
  });
}

function invalid(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
