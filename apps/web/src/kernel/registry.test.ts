import { describe, expect, it } from "vitest";
import { WebModuleRegistry } from "./registry";
import { BUILTIN_WEB_MODULES } from "../modules";

describe("WebModuleRegistry", () => {
  it("dynamically hides disabled feature modules from nav, commands, and routes while keeping core modules enabled", () => {
    const registry = new WebModuleRegistry(BUILTIN_WEB_MODULES);
    expect(registry.isEnabled("core.board")).toBe(true);
    expect(registry.isEnabled("mod.sprints")).toBe(true);
    expect(registry.projectNavItems.value.some((item) => item.suffix === "sprints")).toBe(true);
    expect(registry.workspaceNavItems.value.some((item) => item.key === "workspace-inbox")).toBe(true);

    registry.applyServerManifests([
      {
        id: "core.board",
        name: "看板视图",
        version: "2.0.0",
        category: "core",
        required: true,
        enabled: false,
        dependsOn: [],
        mcpTools: [],
      },
      {
        id: "mod.sprints",
        name: "迭代管理",
        version: "2.0.0",
        category: "feature",
        required: false,
        enabled: false,
        dependsOn: ["core.items"],
        mcpTools: ["kb_sprint"],
      },
      {
        id: "mod.inbox",
        name: "缺陷收件箱",
        version: "2.0.0",
        category: "feature",
        required: false,
        enabled: false,
        dependsOn: ["core.projects"],
        mcpTools: [],
      },
      {
        id: "mod.git",
        name: "Git",
        version: "2.0.0",
        category: "integration",
        required: false,
        enabled: false,
        dependsOn: ["core.items"],
        mcpTools: ["kb_git"],
      },
    ]);

    // 核心模块不可被关闭
    expect(registry.isEnabled("core.board")).toBe(true);
    expect(registry.isRouteEnabled("board")).toBe(true);

    // 可选模块关闭后，导航、后缀、命令、路由守卫全部自动生效
    expect(registry.isEnabled("mod.sprints")).toBe(false);
    expect(registry.isRouteEnabled("sprints")).toBe(false);
    expect(registry.projectNavItems.value.some((item) => item.suffix === "sprints")).toBe(false);
    expect(registry.projectSuffixes.value.has("sprints")).toBe(false);

    expect(registry.isEnabled("mod.inbox")).toBe(false);
    expect(registry.isRouteEnabled("inbox")).toBe(false);
    expect(registry.workspaceNavItems.value.some((item) => item.key === "workspace-inbox")).toBe(false);
    expect(registry.workspaceCommands.value.some((cmd) => cmd.path === "/inbox")).toBe(false);

    expect(registry.isEnabled("mod.git")).toBe(false);
  });
});
