import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { TicketStore } from "../realtime/tickets.js";
import { isAllowedOrigin } from "../infra/http-origin.js";

const DEFAULT_HEARTBEAT_MS = 25_000;
const LOST_CLOSE_CODE = 4002;
const ORIGIN_CLOSE_CODE = 4003;
const TICKET_CLOSE_CODE = 4001;
const PROJECT_CLOSE_CODE = 4004;

export function registerWebSocketServer(
  app: FastifyInstance,
  registry: RegistryRepo,
  hub: RealtimeHub,
  tickets: TicketStore,
): void {
  app.register(websocket);
  const heartbeatMs = Math.max(
    1,
    Number(process.env.REALTIME_HEARTBEAT_MS ?? DEFAULT_HEARTBEAT_MS),
  );

  app.register(async (wsApp) => {
    wsApp.get("/ws", { websocket: true }, (socket: WebSocket, request) => {
      const requestUrl = new URL(request.raw.url ?? "/", "http://localhost");
      const projectId = requestUrl.searchParams.get("projectId") ?? "";
      const ticket = request.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith("kb_ws="))
        ?.slice("kb_ws=".length);
      const origin = request.headers.origin;
      if (!isAllowedOrigin(origin, request.raw.socket.localPort)) {
        socket.close(ORIGIN_CLOSE_CODE, "origin rejected");
        return;
      }
      if (!ticket || !tickets.consume(ticket, projectId)) {
        socket.close(TICKET_CLOSE_CODE, "ticket rejected");
        return;
      }
      if (projectId !== "*") {
        const project = registry.get(projectId);
        if (!project || project.state === "missing") {
          socket.close(PROJECT_CLOSE_CODE, "project unavailable");
          return;
        }
      }

      let lastMessageAt = Date.now();
      const unregister = hub.register(projectId, socket);
      const send = (message: object) => {
        if (socket.readyState === socket.OPEN)
          socket.send(JSON.stringify(message));
      };
      send({
        v: 1,
        type: "welcome",
        payload: { projectId, seq: hub.currentSeq(projectId), heartbeatMs },
      });
      const heartbeat = setInterval(() => {
        if (Date.now() - lastMessageAt >= heartbeatMs * 2) {
          socket.close(LOST_CLOSE_CODE, "heartbeat timeout");
          return;
        }
        send({ v: 1, type: "ping", payload: { t: Date.now() } });
      }, heartbeatMs);
      socket.on("message", (raw) => {
        lastMessageAt = Date.now();
        let message: unknown;
        try {
          message = JSON.parse(raw.toString()) as unknown;
        } catch {
          send({
            v: 1,
            type: "error",
            payload: { code: "INVALID_MESSAGE", message: "消息格式无效" },
          });
          return;
        }
        if (
          typeof message !== "object" ||
          message === null ||
          !("type" in message)
        )
          return;
        const incoming = message as { type: unknown; payload?: unknown };
        if (incoming.type === "ping")
          send({ v: 1, type: "pong", payload: incoming.payload ?? {} });
        if (
          incoming.type === "resume" &&
          typeof incoming.payload === "object" &&
          incoming.payload !== null &&
          "lastSeq" in incoming.payload
        ) {
          const lastSeq = incoming.payload.lastSeq;
          if (
            typeof lastSeq === "number" &&
            Number.isInteger(lastSeq) &&
            lastSeq >= 0
          )
            hub.replay(projectId, lastSeq, send);
        }
        if (
          incoming.type === "hello" &&
          typeof incoming.payload === "object" &&
          incoming.payload !== null &&
          "lastSeq" in incoming.payload
        ) {
          const lastSeq = incoming.payload.lastSeq;
          if (
            typeof lastSeq === "number" &&
            Number.isInteger(lastSeq) &&
            lastSeq >= 0
          )
            hub.replay(projectId, lastSeq, send);
        }
      });
      socket.on("close", () => {
        clearInterval(heartbeat);
        unregister();
      });
      socket.on("error", () => {
        clearInterval(heartbeat);
        unregister();
      });
    });
  });
  app.addHook("onClose", async () => hub.close());
}
