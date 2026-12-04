import type { FastifyInstance } from "fastify";
import type { ModuleManifestDto } from "@kboard/shared";
import type { McpToolName } from "../mcp/tools.js";
import { ServiceRegistry } from "./service-registry.js";
import type {
  CoreKernel,
  LifecycleHook,
  RouteRegistrar,
  ServerModule,
  ServerModuleContext,
} from "./types.js";

export interface ModuleRegistryOptions {
  disabledModules?: readonly string[];
}

/**
 * 服务端插件化模块注册中心：
 * - 校验唯一性与依赖拓扑（含环依赖检测）
 * - 支持按配置禁用非核心模块，并自动级联关闭强依赖它的可选模块
 * - 统一管理路由挂载、启动钩子、逆序销毁与 MCP 工具启用态
 */
export class ModuleRegistry {
  public readonly services = new ServiceRegistry();
  private readonly orderedModules: ServerModule[];
  private readonly enabledIds = new Set<string>();
  private readonly routeRegistrars: RouteRegistrar[] = [];
  private readonly startHooks: LifecycleHook[] = [];
  private readonly disposeHooks: Array<() => void> = [];
  private readonly toolOwners = new Map<McpToolName, string>();
  private initialized = false;

  public constructor(
    private readonly kernel: CoreKernel,
    modules: readonly ServerModule[],
    options: ModuleRegistryOptions = {},
  ) {
    this.orderedModules = topologicalSort(modules);
    const requestedDisabled = new Set(
      (options.disabledModules ?? []).map((id) => id.trim()).filter(Boolean),
    );

    for (const mod of this.orderedModules) {
      for (const tool of mod.mcpTools ?? []) {
        this.toolOwners.set(tool, mod.id);
      }
      if (mod.required) {
        if (requestedDisabled.has(mod.id)) {
          this.kernel.logger.warn(
            { moduleId: mod.id },
            "core module cannot be disabled; ignoring",
          );
        }
        this.enabledIds.add(mod.id);
        continue;
      }
      if (requestedDisabled.has(mod.id)) {
        continue;
      }
      const missingDep = (mod.dependsOn ?? []).find((dep) => !this.enabledIds.has(dep));
      if (missingDep) {
        this.kernel.logger.warn(
          { moduleId: mod.id, missingDep },
          "disabling module because dependency is disabled",
        );
        continue;
      }
      this.enabledIds.add(mod.id);
    }
  }

  public registerAll(): void {
    if (this.initialized) return;
    this.initialized = true;
    const ctx: ServerModuleContext = {
      kernel: this.kernel,
      services: this.services,
      registerRoutes: (registrar) => {
        this.routeRegistrars.push(registrar);
      },
      onStart: (hook) => {
        this.startHooks.push(hook);
      },
      onDispose: (hook) => {
        this.disposeHooks.push(hook);
      },
      isModuleEnabled: (id) => this.enabledIds.has(id),
      isMcpToolEnabled: (tool) => this.isMcpToolEnabled(tool),
    };

    for (const mod of this.orderedModules) {
      if (!this.enabledIds.has(mod.id)) continue;
      mod.register(ctx);
    }
  }

  public mountRoutes(app: FastifyInstance): void {
    this.registerAll();
    for (const registrar of this.routeRegistrars) {
      registrar(app);
    }
  }

  public async start(): Promise<void> {
    this.registerAll();
    for (const hook of this.startHooks) {
      await hook();
    }
  }

  public dispose(): void {
    for (let index = this.disposeHooks.length - 1; index >= 0; index -= 1) {
      const hook = this.disposeHooks[index];
      if (!hook) continue;
      try {
        hook();
      } catch (error: unknown) {
        this.kernel.logger.error({ err: error }, "module dispose hook failed");
      }
    }
    this.kernel.projectDb.closeAll();
  }

  public isEnabled(moduleId: string): boolean {
    return this.enabledIds.has(moduleId);
  }

  public isMcpToolEnabled(tool: McpToolName): boolean {
    const owner = this.toolOwners.get(tool);
    if (!owner) return true;
    return this.enabledIds.has(owner);
  }

  public listManifests(): ModuleManifestDto[] {
    return this.orderedModules.map((mod) => ({
      id: mod.id,
      name: mod.name,
      version: mod.version,
      category: mod.category,
      required: Boolean(mod.required),
      enabled: this.enabledIds.has(mod.id),
      dependsOn: [...(mod.dependsOn ?? [])],
      mcpTools: [...(mod.mcpTools ?? [])],
    }));
  }
}

function topologicalSort(modules: readonly ServerModule[]): ServerModule[] {
  const byId = new Map<string, ServerModule>();
  for (const mod of modules) {
    if (byId.has(mod.id)) {
      throw new Error(`重复的模块标识：${mod.id}`);
    }
    byId.set(mod.id, mod);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const result: ServerModule[] = [];

  function visit(mod: ServerModule, stack: string[]): void {
    if (visited.has(mod.id)) return;
    if (visiting.has(mod.id)) {
      throw new Error(`检测到模块循环依赖：${[...stack, mod.id].join(" -> ")}`);
    }
    visiting.add(mod.id);
    for (const depId of mod.dependsOn ?? []) {
      const dep = byId.get(depId);
      if (!dep) {
        throw new Error(`模块 ${mod.id} 依赖未注册的模块：${depId}`);
      }
      visit(dep, [...stack, mod.id]);
    }
    visiting.delete(mod.id);
    visited.add(mod.id);
    result.push(mod);
  }

  for (const mod of modules) {
    visit(mod, []);
  }
  return result;
}
