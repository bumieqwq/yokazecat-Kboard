import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { AttachmentService } from "../../services/attachment-service.js";

export function registerAttachmentRoutes(app: FastifyInstance, service: AttachmentService): void {
  app.get<{ Params: { pid: string; key: string } }>("/api/v1/projects/:pid/items/:key/attachments", async (request) => ({ attachments: service.list(request.params.pid, request.params.key) }));
  app.route<{ Params: { pid: string; key: string } }>({
    method: "POST", url: "/api/v1/projects/:pid/items/:key/attachments",
    handler: async (request, reply) => {
      let file;
      try {
        file = await request.file();
        if (!file || file.fieldname !== "file") throw new DomainError("VALIDATION_FAILED", "附件参数无效", { field: "file" });
        const data = await file.toBuffer();
        return reply.code(201).send({ attachment: await service.upload(request.params.pid, request.params.key, { name: file.filename, mime: file.mimetype, data }) });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "FST_REQ_FILE_TOO_LARGE") {
          throw new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", { field: "file" });
        }
        throw error;
      }
    },
  });
  app.get<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/attachments/:id", async (request, reply) => {
    const file = service.read(request.params.pid, request.params.id);
    try {
      await access(file.path);
    } catch {
      throw new DomainError("ATTACHMENT_NOT_FOUND", "附件文件不存在", { field: "id" });
    }
    const encoded = encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return reply
      .type(file.mime)
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Length", file.size)
      .header("Content-Disposition", `attachment; filename*=UTF-8''${encoded}`)
      .send(createReadStream(file.path));
  });
  app.delete<{ Params: { pid: string; id: string } }>("/api/v1/projects/:pid/attachments/:id", async (request, reply) => {
    await service.delete(request.params.pid, request.params.id);
    return reply.code(204).send();
  });
}
