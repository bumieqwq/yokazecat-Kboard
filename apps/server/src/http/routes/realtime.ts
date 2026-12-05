import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { ProjectService } from "../../services/project-service.js";
import type { TicketStore } from "../../realtime/tickets.js";
import { isAllowedOrigin } from "../../infra/http-origin.js";

export function registerRealtimeRoutes(
  app: FastifyInstance,
  projects: ProjectService,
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
      const project = projects.assertActive(request.params.pid);
      const issued = tickets.issue(project.id);
      reply.header(
        "set-cookie",
        `kb_ws=${issued.ticket}; HttpOnly; SameSite=Strict; Path=/ws; Max-Age=60`,
      );
      return issued;
    },
  );

  app.post("/api/v1/ws-ticket", async (request, reply) => {
    if (!isAllowedOrigin(request.headers.origin, request.raw.socket.localPort)) {
      throw new DomainError("VALIDATION_FAILED", "Origin 不允许", {
        field: "origin",
      });
    }
    const issued = tickets.issue("*");
    reply.header(
      "set-cookie",
      `kb_ws=${issued.ticket}; HttpOnly; SameSite=Strict; Path=/ws; Max-Age=60`,
    );
    return issued;
  });
}
