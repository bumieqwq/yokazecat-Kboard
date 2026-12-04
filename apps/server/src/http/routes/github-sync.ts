import type { FastifyInstance } from "fastify";
import {
  DomainError,
  GithubConfigPatchSchema,
  GithubSyncRequestSchema,
} from "@kboard/shared";
import type { GithubSyncService } from "../../services/github-sync-service.js";

export function registerGithubSyncRoutes(
  app: FastifyInstance,
  service: GithubSyncService,
): void {
  app.get<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/github/config",
    async (request) => service.getConfigAndLogs(request.params.pid),
  );

  app.put<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/github/config",
    async (request) => {
      const parsed = GithubConfigPatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "GitHub 同步配置参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      return { config: service.saveConfig(request.params.pid, parsed.data) };
    },
  );

  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/github/sync",
    async (request) => {
      const parsed = GithubSyncRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new DomainError("VALIDATION_FAILED", "同步方向参数无效", {
          field: parsed.error.issues[0]?.path.join(".") || "body",
        });
      }
      return service.sync(request.params.pid, parsed.data.direction);
    },
  );

  app.get<{ Params: { pid: string }; Querystring: { key?: string } }>(
    "/api/v1/projects/:pid/github/links",
    async (request) => ({
      links: service.listLinks(request.params.pid, request.query.key),
    }),
  );
}
