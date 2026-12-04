import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveWorkspace } from "./infra/workspace.js";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const host = process.env.HOST?.trim() || "127.0.0.1";
const port = Number(process.env.PORT ?? "3100");
const workspace = resolveWorkspace(process.env.WORKSPACE_DIR ?? "./workspace");
mkdirSync(workspace.projectsRoot, { recursive: true });
const registry = openDatabase(workspace.registryPath);

const defaultWebDist = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const webDistDir = process.env.WEB_DIST_DIR?.trim()
  ? resolve(process.env.WEB_DIST_DIR.trim())
  : defaultWebDist;
const serveWebEnv = process.env.SERVE_WEB?.trim().toLowerCase();
const serveWeb =
  serveWebEnv === "false" || serveWebEnv === "0"
    ? false
    : serveWebEnv === "true" || serveWebEnv === "1"
      ? true
      : existsSync(webDistDir);

const disabledModules = (process.env.DISABLED_MODULES ?? "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

const app = createApp({
  registry,
  workspaceRoot: workspace.root,
  serveWeb,
  webDistDir,
  ...(disabledModules.length ? { disabledModules } : {}),
});

try {
  await app.listen({ host, port });
  app.log.info(
    { traceId: "system", host, port, serveWeb, workspace: workspace.root },
    "server listening",
  );
} catch (error: unknown) {
  app.log.error({ err: error }, "server startup failed");
  await app.close();
  registry.close();
  process.exitCode = 1;
}

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ traceId: "system", signal }, "server shutting down");
  void app
    .close()
    .catch((err: unknown) => app.log.error({ err }, "error while closing server"))
    .finally(() => {
      try {
        registry.close();
      } catch {
        /* ignore close error during shutdown */
      }
      process.exit(0);
    });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
