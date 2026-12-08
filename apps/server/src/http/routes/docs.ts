import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import {
  DocCreateSchema,
  DocListQuerySchema,
  DocPatchSchema,
  DomainError,
} from "@kboard/shared";
import type { DocService } from "../../services/doc-service.js";

const INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/svg+xml",
]);

export function registerDocRoutes(app: FastifyInstance, service: DocService): void {
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/docs", async (request) => {
    const parsed = DocListQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "文档筛选参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "query",
      });
    }
    return service.list(request.params.pid, parsed.data);
  });

  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/docs", async (request, reply) => {
    const parsed = DocCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", "文档参数无效", {
        field: parsed.error.issues[0]?.path.join(".") || "body",
      });
    }
    const doc = service.create(request.params.pid, parsed.data);
    return reply.code(201).send({ doc });
  });

  app.get<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id",
    async (request) => ({ doc: service.get(request.params.pid, request.params.id) }),
  );

  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id",
    async (request) => {
      const parsed = DocPatchSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "文档更新参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      return { doc: service.patch(request.params.pid, request.params.id, parsed.data) };
    },
  );

  app.post<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id/archive",
    async (request) => ({ doc: service.archive(request.params.pid, request.params.id) }),
  );

  app.post<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id/restore",
    async (request) => ({ doc: service.restore(request.params.pid, request.params.id) }),
  );

  app.delete<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id",
    async (request, reply) => {
      await service.remove(request.params.pid, request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/docs/:id/attachments",
    async (request, reply) => {
      try {
        const file = await request.file();
        if (!file || file.fieldname !== "file") {
          throw new DomainError("VALIDATION_FAILED", "附件参数无效", { field: "file" });
        }
        const data = await file.toBuffer();
        const attachment = await service.uploadAttachment(request.params.pid, request.params.id, {
          name: file.filename,
          mime: file.mimetype,
          data,
        });
        return reply.code(201).send({ attachment });
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "FST_REQ_FILE_TOO_LARGE"
        ) {
          throw new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", {
            field: "file",
          });
        }
        throw error;
      }
    },
  );

  app.get<{ Params: { pid: string; aid: string } }>(
    "/api/v1/projects/:pid/docs/attachments/:aid/content",
    async (request, reply) => {
      const file = service.readAttachment(request.params.pid, request.params.aid);
      try {
        await access(file.path);
      } catch {
        throw new DomainError("ATTACHMENT_NOT_FOUND", "文档附件文件不存在", { field: "aid" });
      }
      const encoded = encodeURIComponent(file.name).replace(
        /['()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      const disposition = INLINE_IMAGE_MIMES.has(file.mime) ? "inline" : "attachment";
      return reply
        .type(file.mime)
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .header("Content-Length", file.size)
        .header("Content-Disposition", `${disposition}; filename*=UTF-8''${encoded}`)
        .send(createReadStream(file.path));
    },
  );
}
