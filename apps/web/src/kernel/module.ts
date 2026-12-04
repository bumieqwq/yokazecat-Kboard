import type { RouteRecordRaw } from "vue-router";

export type IconName = `${string}:${string}`;

export interface ModuleNavItem {
  readonly group: "workspace" | "project";
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly testid: string;
  readonly path?: string;
  readonly suffix?: string;
  readonly order: number;
  readonly badge?: "inbox";
}

export interface ModuleCommand {
  readonly scope: "workspace" | "project";
  readonly label: string;
  readonly icon: IconName;
  readonly path?: string;
  readonly suffix?: string;
  readonly order: number;
}

export interface ModuleRouteTitle {
  readonly scope: "workspace" | "project";
  readonly title: string;
}

/**
 * 前端插件化业务模块契约。
 * id 需与后端 ServerModule.id 对齐，以便根据 GET /api/v1/modules 动态启停。
 */
export interface WebModule {
  readonly id: string;
  readonly name: string;
  readonly required?: boolean;
  readonly routes?: readonly RouteRecordRaw[];
  readonly routeTitles?: Readonly<Record<string, ModuleRouteTitle>>;
  readonly navItems?: readonly ModuleNavItem[];
  readonly commands?: readonly ModuleCommand[];
}
