import { ref } from "vue";
import type { GraphProjectNode, Item } from "../api/types";
import { loadGraphPrefs, type GraphViewMode } from "../views/graph/graphStorage";

export type GraphPanelKind = "filter" | "project" | "item" | "edge";

export interface CachedPos3D {
  x: number;
  y: number;
  z: number;
  fx?: number;
  fy?: number;
  fz?: number;
}

export interface CameraSnapshot3D {
  pos: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
}

export interface CachedPos2D {
  x: number;
  y: number;
  fx?: number;
  fy?: number;
}

export interface CameraSnapshot2D {
  x: number;
  y: number;
  zoom: number;
}

const initialPrefs = loadGraphPrefs();

/**
 * 星图 SPA 会话级内存状态：
 * - 在单页路由切换（星图 <-> 看板/列表/首页）期间持久保留视图、侧栏、坐标与镜头；
 * - 刷新整个浏览器页面（F5）时模块重载，自动回到初始状态（长期偏好仍从 localStorage 读取）。
 */
export const graphSession = {
  hasLoadedOnce: ref(false),
  viewMode: ref<GraphViewMode>(initialPrefs.viewMode),
  activePanel: ref<GraphPanelKind | null>(null),
  activeProjectNode: ref<GraphProjectNode | null>(null),
  drawerProjectId: ref(""),
  drawerItem: ref<Item | null>(null),
  posCache3D: new Map<string, CachedPos3D>(),
  camera3D: ref<CameraSnapshot3D | null>(null),
  posCache2D: new Map<string, CachedPos2D>(),
  camera2D: ref<CameraSnapshot2D | null>(null),
};

export function clearSpatialSnapshot(
  mode: "3d" | "2d" | "all" = "all",
  clearPositions = false,
): void {
  if (mode === "3d" || mode === "all") {
    graphSession.camera3D.value = null;
    if (clearPositions) graphSession.posCache3D.clear();
  }
  if (mode === "2d" || mode === "all") {
    graphSession.camera2D.value = null;
    if (clearPositions) graphSession.posCache2D.clear();
  }
}
