import { mkdir } from "node:fs/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { openDatabase } from "../infra/database.js";
import { systemClock } from "../infra/clock.js";
import { resolveWorkspace } from "../infra/workspace.js";
import { createServicesContainer } from "../composition/container.js";
import { createMcpServer } from "./server-factory.js";

const workspace = resolveWorkspace(process.env.WORKSPACE_DIR ?? "./workspace");
await mkdir(workspace.projectsRoot, { recursive: true });
const registry = openDatabase(workspace.registryPath);

const container = createServicesContainer({
  registry,
  workspaceRoot: workspace.root,
  clock: systemClock,
  logger: {
    warn: (fields, message) => process.stderr.write(`${message}: ${JSON.stringify(fields)}\n`),
    error: (fields, message) => process.stderr.write(`${message}: ${JSON.stringify(fields)}\n`),
  },
});

if (!container.tokenService || !container.mcpToolService) {
  throw new Error("MCP 模块未启用，无法启动 stdio 服务");
}
const auth = process.env.MCP_TOKEN ? await container.tokenService.verify(process.env.MCP_TOKEN) : null;
const server = createMcpServer(container.mcpToolService, auth);

await server.connect(new StdioServerTransport());
const shutdown = async (): Promise<void> => {
  await server.close();
  container.dispose();
  registry.close();
};
process.on("SIGINT", () => { void shutdown(); });
process.on("SIGTERM", () => { void shutdown(); });
