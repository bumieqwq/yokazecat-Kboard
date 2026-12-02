import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { BackupService } from "../../services/backup-service.js";
import type { SettingsService } from "../../services/settings-service.js";

export function registerBackupRoutes(
  app: FastifyInstance,
  backups: BackupService,
  settings: SettingsService,
): void {
  app.post<{ Params: { pid: string }; Body: { includeAttachments?: boolean } }>(
    "/api/v1/projects/:pid/backups",
    async (request, reply) => {
      const includeAttachments = request.body?.includeAttachments ?? true;
      if (typeof includeAttachments !== "boolean")
        throw validation("includeAttachments");
      return reply
        .code(201)
        .send(await backups.export(request.params.pid, includeAttachments));
    },
  );
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/backups",
    async (request) => ({ backups: await backups.list(request.params.pid) }),
  );
  app.post<{ Params: { pid: string; name: string } }>(
    "/api/v1/projects/:pid/backups/:name/verify",
    async (request) => backups.verify(request.params.pid, request.params.name),
  );
  app.delete<{ Params: { pid: string; name: string } }>(
    "/api/v1/projects/:pid/backups/:name",
    async (request, reply) => {
      await backups.delete(request.params.pid, request.params.name);
      return reply.code(204).send();
    },
  );
  app.post<{ Params: { pid: string }; Body: { name: string } }>(
    "/api/v1/projects/:pid/restore/preview",
    async (request) => {
      if (typeof request.body?.name !== "string") throw validation("name");
      return backups.preview(request.params.pid, request.body.name);
    },
  );
  app.post<{ Params: { pid: string }; Body: { name: string; token: string } }>(
    "/api/v1/projects/:pid/restore",
    async (request) => {
      if (typeof request.body?.name !== "string") throw validation("name");
      const token =
        typeof request.body.token === "string" ? request.body.token : "";
      return backups.restore(request.params.pid, request.body.name, token);
    },
  );
  app.get("/api/v1/backups/status", async () => settings.getBackupSettings());
  app.put<{ Body: { enabled: boolean; intervalHours: number; keep: number } }>(
    "/api/v1/backups/settings",
    async (request) => {
      const body = request.body;
      if (
        typeof body?.enabled !== "boolean" ||
        typeof body.intervalHours !== "number" ||
        typeof body.keep !== "number"
      )
        throw validation("settings");
      return settings.updateBackupSettings(body);
    },
  );
}

function validation(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
