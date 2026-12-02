import type { FastifyInstance } from "fastify";
import {
  DomainError,
  ActivityQuerySchema,
  CommentCreateSchema,
  CommentListQuerySchema,
  CommentPatchSchema,
  LabelCreateSchema,
  LabelPatchSchema,
  LabelAttachSchema,
  ChecklistCreateSchema,
  ChecklistPatchSchema,
} from "@kboard/shared";
import type { CollaborationService } from "../../services/collaboration-service.js";

export function registerCollaborationRoutes(
  app: FastifyInstance,
  service: CollaborationService,
): void {
  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/comments",
    async (r) => {
      const q = CommentListQuerySchema.safeParse(r.query);
      if (!q.success) throw invalid("query");
      return {
        comments: service.commentsFor(
          r.params.pid,
          r.params.key,
          q.data.includeDeleted === "true",
        ),
      };
    },
  );
  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/comments",
    async (r, reply) => {
      const p = CommentCreateSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return reply
        .code(201)
        .send({
          comment: service.createComment(
            r.params.pid,
            r.params.key,
            p.data.body,
          ),
        });
    },
  );
  app.patch<{ Params: { pid: string; key: string; id: string } }>(
    "/api/v1/projects/:pid/items/:key/comments/:id",
    async (r) => {
      const p = CommentPatchSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return {
        comment: service.patchComment(
          r.params.pid,
          r.params.key,
          r.params.id,
          p.data.body,
        ),
      };
    },
  );
  app.delete<{ Params: { pid: string; key: string; id: string } }>(
    "/api/v1/projects/:pid/items/:key/comments/:id",
    async (r, reply) => {
      service.deleteComment(r.params.pid, r.params.key, r.params.id);
      return reply.code(204).send();
    },
  );
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/labels",
    async (r) => ({ labels: service.listLabels(r.params.pid) }),
  );
  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/labels",
    async (r, reply) => {
      const p = LabelCreateSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return reply
        .code(201)
        .send({
          label: service.createLabel(r.params.pid, p.data.name, p.data.color),
        });
    },
  );
  app.patch<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/labels/:id",
    async (r) => {
      const p = LabelPatchSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return { label: service.patchLabel(r.params.pid, r.params.id, p.data) };
    },
  );
  app.delete<{ Params: { pid: string; id: string } }>(
    "/api/v1/projects/:pid/labels/:id",
    async (r, reply) => {
      service.deleteLabel(r.params.pid, r.params.id);
      return reply.code(204).send();
    },
  );
  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/labels",
    async (r, reply) => {
      const p = LabelAttachSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      service.attachLabel(
        r.params.pid,
        r.params.key,
        p.data.labelId,
        p.data.action,
      );
      return reply.code(204).send();
    },
  );
  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/checklist",
    async (r) => ({
      checklist: service.checklistFor(r.params.pid, r.params.key),
    }),
  );
  app.post<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/checklist",
    async (r, reply) => {
      const p = ChecklistCreateSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return reply
        .code(201)
        .send({
          item: service.addChecklist(
            r.params.pid,
            r.params.key,
            p.data.content,
          ),
        });
    },
  );
  app.patch<{ Params: { pid: string; key: string; id: string } }>(
    "/api/v1/projects/:pid/items/:key/checklist/:id",
    async (r) => {
      const p = ChecklistPatchSchema.safeParse(r.body);
      if (!p.success) throw invalid("body");
      return {
        item: service.patchChecklist(
          r.params.pid,
          r.params.key,
          r.params.id,
          p.data,
        ),
      };
    },
  );
  app.delete<{ Params: { pid: string; key: string; id: string } }>(
    "/api/v1/projects/:pid/items/:key/checklist/:id",
    async (r, reply) => {
      service.removeChecklist(r.params.pid, r.params.key, r.params.id);
      return reply.code(204).send();
    },
  );
  app.get<{ Params: { pid: string; key: string } }>(
    "/api/v1/projects/:pid/items/:key/activity",
    async (r) => {
      const q = ActivityQuerySchema.safeParse(r.query);
      if (!q.success) throw invalid("query");
      return {
        activities: service.itemActivity(
          r.params.pid,
          r.params.key,
          q.data.limit,
        ),
      };
    },
  );
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/activity",
    async (r) => {
      const q = ActivityQuerySchema.safeParse(r.query);
      if (!q.success) throw invalid("query");
      return {
        activities: service.projectActivity(r.params.pid, q.data.limit),
      };
    },
  );
}
function invalid(field: string): DomainError {
  return new DomainError("VALIDATION_FAILED", "请求参数无效", { field });
}
