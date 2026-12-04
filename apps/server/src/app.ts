import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { LogController, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import type Database from "better-sqlite3";
import { APP_VERSION } from "@kboard/shared";
import { createLogger } from "./infra/logger.js";
import { isAllowedCorsOrigin } from "./infra/http-origin.js";
import { systemClock, type Clock } from "./infra/clock.js";
import { createServicesContainer } from "./composition/container.js";
import { getHealthStatus } from "./services/health-service.js";
import { registerErrorHandler } from "./http/errors.js";
import type { ServerModule } from "./kernel/index.js";

export interface AppOptions {
  registry: Database.Database;
  workspaceRoot: string;
  clock?: Clock;
  logger?: boolean;
  serveWeb?: boolean;
  webDistDir?: string;
  modules?: readonly ServerModule[];
  disabledModules?: readonly string[];
}

export function createApp(options: AppOptions): FastifyInstance {
  const clock = options.clock ?? systemClock;
  const startedAt = clock.now().getTime();

  const app = Fastify({
    logger: options.logger === false ? false : createLogger(),
    requestIdHeader: "x-trace-id",
    logController: new LogController({ requestIdLogLabel: "traceId" }),
  });

  app.register(fastifyMultipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });

  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && isAllowedCorsOrigin(origin)) {
      reply.header("Access-Control-Allow-Origin", origin);
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Credentials", "true");
      reply.header("Access-Control-Allow-Headers", "content-type,authorization,x-trace-id");
      reply.header("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
      if (request.method === "OPTIONS") {
        return reply.code(204).send();
      }
    }
  });

  app.get("/health", async () =>
    getHealthStatus(startedAt, clock, APP_VERSION),
  );

  const webDist =
    options.webDistDir ?? fileURLToPath(new URL("../../web/dist/", import.meta.url));
  const serveWeb = options.serveWeb === true && existsSync(webDist);

  registerErrorHandler(
    app,
    serveWeb
      ? async (request, reply) => {
          if (request.url.startsWith("/api/") || request.url.startsWith("/ws")) {
            return reply.code(404).type("application/problem+json").send({
              type: "about:blank",
              title: "NOT_FOUND",
              status: 404,
              detail: `路由不存在：${request.method} ${request.url}`,
              code: "NOT_FOUND",
            });
          }
          return reply.sendFile("index.html");
        }
      : undefined,
  );

  const container = createServicesContainer({
    registry: options.registry,
    workspaceRoot: options.workspaceRoot,
    clock,
    logger: {
      warn: (details, message) => app.log.warn(details, message),
      error: (details, message) => app.log.error(details, message),
    },
    ...(options.modules ? { modules: options.modules } : {}),
    ...(options.disabledModules ? { disabledModules: options.disabledModules } : {}),
  });

  // 暴露运行态插件模块清单供前端与诊断工具动态发现
  app.get("/api/v1/modules", async () => ({
    modules: container.modules.listManifests(),
  }));

  container.modules.mountRoutes(app);

  app.addHook("onReady", async () => {
    await container.modules.start();
  });
  app.addHook("onClose", async () => {
    container.dispose();
  });

  if (serveWeb) {
    app.register(fastifyStatic, { root: webDist });
  }

  return app;
}
