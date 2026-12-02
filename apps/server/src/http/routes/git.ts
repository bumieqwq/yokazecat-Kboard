import type { FastifyInstance } from "fastify";
import type { GitService } from "../../services/git-service.js";

export function registerGitRoutes(app: FastifyInstance, service: GitService): void {
  app.post<{ Params: { pid: string } }>("/api/v1/projects/:pid/git/sync", async (request) => service.sync(request.params.pid));
  app.get<{ Params: { pid: string; key: string } }>("/api/v1/projects/:pid/items/:key/commits", async (request) => ({ commits: service.commits(request.params.pid, request.params.key) }));
  app.get<{ Params: { pid: string } }>("/api/v1/projects/:pid/git/status", async (request) => service.status(request.params.pid));
}
