import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../infra/database.js";
import { createApp } from "../app.js";
import { createServicesContainer } from "../composition/container.js";
import { createCoreKernel, ModuleRegistry, type ServerModule } from "./index.js";

const dirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "kboard-mod-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Server ModuleRegistry & plugin architecture", () => {
  it("topologically sorts modules and rejects cycles or missing dependencies", () => {
    const dir = createTempDir();
    const db = openDatabase(join(dir, "registry.db"));
    const kernel = createCoreKernel({ registry: db, workspaceRoot: dir });
    const order: string[] = [];

    const modB: ServerModule = {
      id: "mod.b",
      name: "B",
      version: "1.0.0",
      category: "feature",
      dependsOn: ["mod.a"],
      register: () => { order.push("b"); },
    };
    const modA: ServerModule = {
      id: "mod.a",
      name: "A",
      version: "1.0.0",
      category: "core",
      required: true,
      register: () => { order.push("a"); },
    };

    const registry = new ModuleRegistry(kernel, [modB, modA]);
    registry.registerAll();
    expect(order).toEqual(["a", "b"]);

    const cycleA: ServerModule = {
      id: "cycle.a",
      name: "CA",
      version: "1.0.0",
      category: "feature",
      dependsOn: ["cycle.b"],
      register: () => undefined,
    };
    const cycleB: ServerModule = {
      id: "cycle.b",
      name: "CB",
      version: "1.0.0",
      category: "feature",
      dependsOn: ["cycle.a"],
      register: () => undefined,
    };
    expect(() => new ModuleRegistry(kernel, [cycleA, cycleB])).toThrow(/循环依赖/);

    const missingDep: ServerModule = {
      id: "mod.orphan",
      name: "Orphan",
      version: "1.0.0",
      category: "feature",
      dependsOn: ["mod.ghost"],
      register: () => undefined,
    };
    expect(() => new ModuleRegistry(kernel, [missingDep])).toThrow(/未注册的模块/);

    registry.dispose();
    db.close();
  });

  it("supports disabling feature modules, cascades dependents, and exposes /api/v1/modules", async () => {
    const dir = createTempDir();
    const db = openDatabase(join(dir, "registry.db"));
    const app = createApp({
      registry: db,
      workspaceRoot: dir,
      logger: false,
      disabledModules: ["core.projects", "mod.sprints", "mod.git"],
    });
    await app.ready();

    try {
      // 1. /api/v1/modules 正确反映启用/禁用/级联状态，且核心模块不可被禁用
      const modRes = await app.inject({ method: "GET", url: "/api/v1/modules" });
      expect(modRes.statusCode).toBe(200);
      const { modules } = modRes.json<{ modules: Array<{ id: string; enabled: boolean }> }>();
      const stateOf = (id: string) => modules.find((m) => m.id === id)?.enabled;

      expect(stateOf("core.projects")).toBe(true);
      expect(stateOf("core.items")).toBe(true);
      expect(stateOf("core.board")).toBe(true);
      expect(stateOf("mod.sprints")).toBe(false);
      expect(stateOf("mod.git")).toBe(false);
      // mod.milestones 依赖 mod.sprints，应自动级联关闭
      expect(stateOf("mod.milestones")).toBe(false);
      // 其他可选模块不受影响
      expect(stateOf("mod.releases")).toBe(true);

      // 2. 核心功能（创建项目 + 创建条目 + 看板）在禁用可选模块时仍完全可用
      const projRes = await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        payload: { name: "模块化测试", slug: "mod-test", keyPrefix: "MOD" },
      });
      expect(projRes.statusCode).toBe(201);
      const projectId = projRes.json<{ project: { id: string } }>().project.id;

      const itemRes = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${projectId}/items`,
        payload: { title: "核心条目", kind: "task" },
      });
      expect(itemRes.statusCode).toBe(201);

      const boardRes = await app.inject({
        method: "GET",
        url: `/api/v1/projects/${projectId}/board`,
      });
      expect(boardRes.statusCode).toBe(200);

      // 3. 被禁用模块的路由未挂载，返回 404
      const sprintsRes = await app.inject({
        method: "GET",
        url: `/api/v1/projects/${projectId}/sprints`,
      });
      expect(sprintsRes.statusCode).toBe(404);

      const gitRes = await app.inject({
        method: "GET",
        url: `/api/v1/projects/${projectId}/git/status`,
      });
      expect(gitRes.statusCode).toBe(404);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("blocks MCP tools belonging to disabled modules with MODULE_DISABLED", async () => {
    const dir = createTempDir();
    const db = openDatabase(join(dir, "registry.db"));
    const container = createServicesContainer({
      registry: db,
      workspaceRoot: dir,
      disabledModules: ["mod.git", "mod.sprints"],
    });

    try {
      const mcp = container.mcpToolService;
      expect(mcp).toBeDefined();
      const toolNames = mcp!.listTools().map((t) => t.name);
      expect(toolNames).not.toContain("kb_git");
      expect(toolNames).not.toContain("kb_sprint");
      expect(toolNames).toContain("kb_item");

      await expect(mcp!.call("kb_sprint", { action: "list", projectId: "p1" }, null)).rejects.toMatchObject({
        code: "MODULE_DISABLED",
      });
      await expect(mcp!.call("kb_git", { action: "status", projectId: "p1" }, null)).rejects.toMatchObject({
        code: "MODULE_DISABLED",
      });
    } finally {
      container.dispose();
      db.close();
    }
  });
});
