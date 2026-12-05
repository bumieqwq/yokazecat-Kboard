import { createReadStream } from "node:fs";
import type { FastifyInstance } from "fastify";
import {
  DomainError,
  WorkspaceBackupCreateSchema,
  WorkspaceRestoreExecuteSchema,
  WorkspaceRestorePreviewSchema,
} from "@kboard/shared";
import type { BackupService } from "../../services/backup-service.js";
import type { SettingsService } from "../../services/settings-service.js";
import type { WorkspaceBackupService } from "../../services/workspace-backup-service.js";

export function registerBackupRoutes(
  app: FastifyInstance,
  backups: BackupService,
  settings: SettingsService,
  workspaceBackups?: WorkspaceBackupService,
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
  app.get<{ Params: { pid: string; name: string } }>(
    "/api/v1/projects/:pid/backups/:name/download",
    async (request, reply) => {
      const file = await backups.resolveDownload(request.params.pid, request.params.name);
      return sendZipDownload(reply, file);
    },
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

  if (workspaceBackups) {
    app.post("/api/v1/backups/workspace", async (request, reply) => {
      const parsed = WorkspaceBackupCreateSchema.safeParse(request.body ?? {});
      if (!parsed.success) throw validation("includeAttachments");
      return reply
        .code(201)
        .send(await workspaceBackups.export(parsed.data.includeAttachments, "user"));
    });
    app.get("/api/v1/backups/workspace", async () => ({
      backups: await workspaceBackups.list(),
    }));
    app.get<{ Params: { name: string } }>(
      "/api/v1/backups/workspace/:name/download",
      async (request, reply) => {
        const file = await workspaceBackups.resolveDownload(request.params.name);
        return sendZipDownload(reply, file);
      },
    );
    app.post<{ Params: { name: string } }>(
      "/api/v1/backups/workspace/:name/verify",
      async (request) => workspaceBackups.verify(request.params.name),
    );
    app.delete<{ Params: { name: string } }>(
      "/api/v1/backups/workspace/:name",
      async (request, reply) => {
        await workspaceBackups.delete(request.params.name);
        return reply.code(204).send();
      },
    );
    app.post("/api/v1/backups/workspace/restore/preview", async (request) => {
      const parsed = WorkspaceRestorePreviewSchema.safeParse(request.body);
      if (!parsed.success) throw validation("name");
      return workspaceBackups.previewRestore(parsed.data.name);
    });
    app.post("/api/v1/backups/workspace/restore", async (request) => {
      const parsed = WorkspaceRestoreExecuteSchema.safeParse(request.body);
      if (!parsed.success) throw validation("body");
      return workspaceBackups.restore(parsed.data.name, parsed.data.token);
    });
  }
}

function sendZipDownload(
  reply: import("fastify").FastifyReply,
  file: { path: string; size: number; name: string },
) {
  const encoded = encodeURIComponent(file.name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return reply
    .type("application/zip")
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Length", file.size)
    .header("Content-Disposition", `attachment; filename*=UTF-8''${encoded}`)
    .send(createReadStream(file.path));
}

function validation(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
