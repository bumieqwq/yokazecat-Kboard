import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, it } from "vitest";
import { createServicesContainer } from "../composition/container.js";
import { openDatabase } from "../infra/database.js";

const require = createRequire(import.meta.url);
const tsxImportUrl = pathToFileURL(require.resolve("tsx")).href;
const stdioEntry = fileURLToPath(new URL("./stdio.ts", import.meta.url));
const serverRoot = fileURLToPath(new URL("../..", import.meta.url));

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function prepareWorkspace() {
  const dir = await mkdtemp(join(tmpdir(), "kboard-mcp-stdio-"));
  tempDirs.push(dir);
  await mkdir(join(dir, "projects"), { recursive: true });
  const registry = openDatabase(join(dir, "registry.db"));
  const container = createServicesContainer({ registry, workspaceRoot: dir });
  try {
    const created = await container.projectService.create({
      name: "Stdio 项目",
      slug: "stdio-proj",
      keyPrefix: "ST",
      icon: "iconoven:folder-open",
      color: "#39C5BB",
      git: { enabled: false, repoPath: null },
    });
    const writeToken = await container.tokenService!.create({
      name: "stdio-writer",
      scope: "write",
      projects: [created.project.id],
    });
    const revokedToken = await container.tokenService!.create({
      name: "stdio-revoked",
      scope: "write",
      projects: [created.project.id],
    });
    container.tokenService!.revoke(revokedToken.tokenId);
    return {
      dir,
      projectId: created.project.id,
      writeToken: writeToken.token,
      revokedToken: revokedToken.token,
    };
  } finally {
    container.dispose();
    registry.close();
  }
}

function createStdioTransport(workspaceDir: string, token?: string): StdioClientTransport {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string" && k !== "MCP_TOKEN" && k !== "WORKSPACE_DIR") {
      env[k] = v;
    }
  }
  env.WORKSPACE_DIR = workspaceDir;
  if (token !== undefined) env.MCP_TOKEN = token;
  return new StdioClientTransport({
    command: process.execPath,
    args: ["--import", tsxImportUrl, stdioEntry],
    cwd: serverRoot,
    env,
    stderr: "pipe",
  });
}

describe("MCP Stdio 子进程端到端测试", () => {
  it("无 MCP_TOKEN 时以只读模式启动：可发现 26 工具并查询，拒绝写操作", async () => {
    const ws = await prepareWorkspace();
    const transport = createStdioTransport(ws.dir);
    const client = new Client({ name: "stdio-readonly-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(26);

      const ctxRes = await client.callTool({ name: "kb_context", arguments: {} });
      expect(ctxRes.isError).not.toBe(true);
      const ctxText = (ctxRes.content as Array<{ text?: string }>)[0]?.text ?? "";
      expect(ctxText).toContain("Stdio 项目");

      const writeRes = await client.callTool({
        name: "kb_item",
        arguments: { action: "create", projectId: ws.projectId, title: "只读应拒绝" },
      });
      expect(writeRes.isError).toBe(true);
      const errText = (writeRes.content as Array<{ text?: string }>)[0]?.text ?? "";
      expect(errText).toContain("FORBIDDEN_SCOPE");
    } finally {
      await client.close();
    }
  }, 20_000);

  it("携带有效 MCP_TOKEN 时支持读写闭环并持久化到 SQLite 与 mcp_audit", async () => {
    const ws = await prepareWorkspace();
    const transport = createStdioTransport(ws.dir, ws.writeToken);
    const client = new Client({ name: "stdio-write-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      const createdRes = await client.callTool({
        name: "kb_item",
        arguments: {
          action: "create",
          projectId: ws.projectId,
          title: "Stdio 代理创建条目",
          kind: "feature",
          priority: 1,
          body: "通过 Stdio 传输持久化",
        },
      });
      expect(createdRes.isError).not.toBe(true);
      const created = JSON.parse((createdRes.content as Array<{ text?: string }>)[0]?.text ?? "{}") as {
        key: string;
        priority: number;
      };
      expect(created.key).toBe("ST-1");
      expect(created.priority).toBe(1);

      const commentRes = await client.callTool({
        name: "kb_comment",
        arguments: { action: "create", projectId: ws.projectId, key: created.key, body: "Stdio 评论留痕" },
      });
      expect(commentRes.isError).not.toBe(true);

      const searchRes = await client.callTool({
        name: "kb_search",
        arguments: { action: "search", projectId: ws.projectId, query: "代理创建" },
      });
      expect(searchRes.isError).not.toBe(true);
      const found = JSON.parse((searchRes.content as Array<{ text?: string }>)[0]?.text ?? "[]") as Array<{
        key: string;
      }>;
      expect(found.map((item) => item.key)).toEqual(["ST-1"]);
    } finally {
      await client.close();
    }

    // 验证子进程退出后数据与审计均已真实落盘
    const registry = openDatabase(join(ws.dir, "registry.db"));
    try {
      const audits = registry
        .prepare("SELECT tool, action, ok FROM mcp_audit ORDER BY rowid")
        .all() as Array<{ tool: string; action: string | null; ok: number }>;
      expect(audits).toEqual([
        { tool: "kb_item", action: "create", ok: 1 },
        { tool: "kb_comment", action: "create", ok: 1 },
        { tool: "kb_search", action: "search", ok: 1 },
      ]);
    } finally {
      registry.close();
    }
  }, 20_000);

  it("携带无效或已吊销 MCP_TOKEN 时启动即失败（Fail-closed）", async () => {
    const ws = await prepareWorkspace();
    const badToken = `kb_${"0".repeat(12)}_${"0".repeat(32)}`;
    const badTransport = createStdioTransport(ws.dir, badToken);
    const badClient = new Client({ name: "stdio-bad-token", version: "1.0.0" });
    await expect(badClient.connect(badTransport)).rejects.toThrow();

    const revokedTransport = createStdioTransport(ws.dir, ws.revokedToken);
    const revokedClient = new Client({ name: "stdio-revoked-token", version: "1.0.0" });
    await expect(revokedClient.connect(revokedTransport)).rejects.toThrow();
  }, 20_000);
});
