import type { FastifyInstance } from "fastify";
import { DomainError, ExportQuerySchema, MarkdownImportSchema } from "@kboard/shared";
import type { ExportService } from "../../services/export-service.js";

export function registerExportRoutes(app: FastifyInstance, service: ExportService): void {
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/export",
    async (request) => {
      const parsed = ExportQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "导出参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "query",
        });
      }
      return service.exportProject(request.params.pid, {
        format: parsed.data.format,
        sprintId: parsed.data.sprintId,
        releaseId: parsed.data.releaseId,
        statusId: parsed.data.statusId,
        includeArchived: parsed.data.includeArchived === "true",
      });
    },
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/import/markdown",
    async (request) => {
      const parsed = MarkdownImportSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "Markdown 导入参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      return service.importMarkdown(request.params.pid, parsed.data);
    },
  );
}
