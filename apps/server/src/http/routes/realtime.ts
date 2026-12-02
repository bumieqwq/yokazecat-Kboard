import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { RegistryRepo } from "../../repos/registry-repo.js";
import type { TicketStore } from "../../realtime/tickets.js";
import { isAllowedOrigin } from "../../infra/http-origin.js";

export function registerRealtimeRoutes(
  app: FastifyInstance,
  registry: RegistryRepo,
  tickets: TicketStore,
): void {
  app.post<{ Params: { pid: string } }>(
    "/api/v1/projects/:pid/ws-ticket",
    async (request, reply) => {
      if (
        !isAllowedOrigin(request.headers.origin, request.raw.socket.localPort)
      ) {
        throw new DomainError("VALIDATION_FAILED", "Origin 不允许", {
          field: "origin",
        });
      }
      const project = registry.get(request.params.pid);
      if (!project || project.state === "missing") {
        throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", {
          field: "pid",
        });
      }
      const issued = tickets.issue(project.id);
      reply.header(
        "set-cookie",
        `kb_ws=${issued.ticket}; HttpOnly; SameSite=Strict; Path=/ws; Max-Age=60`,
      );
      return issued;
    },
  );
}
