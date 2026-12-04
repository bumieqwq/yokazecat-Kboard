import { computed, ref } from "vue";
import type { RouteRecordRaw } from "vue-router";
import type { ModuleManifest } from "../api/types";
import { kbApi } from "../api";
import type { ModuleCommand, ModuleNavItem, ModuleRouteTitle, WebModule } from "./module";

export class WebModuleRegistry {
  private readonly modules: readonly WebModule[];
  private readonly enabledMap = ref<Record<string, boolean>>({});
  private readonly routeModuleIndex = new Map<string, string>();
  private readonly routeTitleIndex = new Map<string, ModuleRouteTitle>();
  private synced = false;

  public constructor(modules: readonly WebModule[]) {
    this.modules = modules;
    const initial: Record<string, boolean> = {};
    for (const mod of modules) {
      initial[mod.id] = true;
      for (const route of mod.routes ?? []) {
        if (typeof route.name === "string") {
          this.routeModuleIndex.set(route.name, mod.id);
        }
      }
      for (const [name, meta] of Object.entries(mod.routeTitles ?? {})) {
        this.routeTitleIndex.set(name, meta);
      }
    }
    this.enabledMap.value = initial;
  }

  public isEnabled(moduleId: string): boolean {
    const mod = this.modules.find((entry) => entry.id === moduleId);
    if (mod?.required) return true;
    return this.enabledMap.value[moduleId] !== false;
  }

  public isRouteEnabled(routeName: string): boolean {
    const owner = this.routeModuleIndex.get(routeName);
    if (!owner) return true;
    return this.isEnabled(owner);
  }

  public getRouteTitle(routeName: string): ModuleRouteTitle | undefined {
    return this.routeTitleIndex.get(routeName);
  }

  public applyServerManifests(manifests: readonly ModuleManifest[]): void {
    const next = { ...this.enabledMap.value };
    for (const manifest of manifests) {
      next[manifest.id] = manifest.required ? true : manifest.enabled;
    }
    this.enabledMap.value = next;
    this.synced = true;
  }

  public async syncFromServer(force = false): Promise<void> {
    if (this.synced && !force) return;
    try {
      const { modules } = await kbApi.modules.list();
      this.applyServerManifests(modules);
    } catch {
      /* 无法拉取模块清单时保持默认启用态，避免阻断离线渲染或组件单测。 */
    }
  }

  public readonly enabledModules = computed(() =>
    this.modules.filter((mod) => this.isEnabled(mod.id)),
  );

  public readonly workspaceNavItems = computed<ModuleNavItem[]>(() =>
    this.enabledModules.value
      .flatMap((mod) => mod.navItems ?? [])
      .filter((item) => item.group === "workspace")
      .sort((a, b) => a.order - b.order),
  );

  public readonly projectNavItems = computed<ModuleNavItem[]>(() =>
    this.enabledModules.value
      .flatMap((mod) => mod.navItems ?? [])
      .filter((item) => item.group === "project")
      .sort((a, b) => a.order - b.order),
  );

  public readonly projectSuffixes = computed<Set<string>>(
    () =>
      new Set(
        this.projectNavItems.value
          .map((item) => item.suffix)
          .filter((suffix): suffix is string => Boolean(suffix)),
      ),
  );

  public readonly workspaceCommands = computed<ModuleCommand[]>(() =>
    this.enabledModules.value
      .flatMap((mod) => mod.commands ?? [])
      .filter((item) => item.scope === "workspace")
      .sort((a, b) => a.order - b.order),
  );

  public readonly projectCommands = computed<ModuleCommand[]>(() =>
    this.enabledModules.value
      .flatMap((mod) => mod.commands ?? [])
      .filter((item) => item.scope === "project")
      .sort((a, b) => a.order - b.order),
  );

  public buildRoutes(fallbackRoute: RouteRecordRaw): RouteRecordRaw[] {
    const collected: RouteRecordRaw[] = [];
    for (const mod of this.modules) {
      for (const route of mod.routes ?? []) {
        collected.push({
          ...route,
          meta: { ...(route.meta ?? {}), moduleId: mod.id },
        });
      }
    }
    collected.push(fallbackRoute);
    return collected;
  }
}
