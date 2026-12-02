import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveWorkspace } from "./infra/workspace.js";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const host = "127.0.0.1";
const port = Number(process.env.PORT ?? "3100");
const workspace = resolveWorkspace(process.env.WORKSPACE_DIR ?? "./workspace");
mkdirSync(workspace.projectsRoot, { recursive: true });
const registry = openDatabase(workspace.registryPath);
const webDist = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const app = createApp({ registry, workspaceRoot: workspace.root, serveWeb: existsSync(webDist) });

try {
  await app.listen({ host, port });
  app.log.info({ traceId: "system", host, port }, "server listening");
} catch (error: unknown) {
  app.log.error({ err: error }, "server startup failed");
  await app.close();
  registry.close();
  process.exitCode = 1;
}

process.on("SIGINT", () => {
  void app.close().finally(() => registry.close());
});

process.on("SIGTERM", () => {
  void app.close().finally(() => registry.close());
});
