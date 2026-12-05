import type { GraphEdgeKind } from "../../api/types";
import {
  ALL_EDGE_KINDS,
  type GraphColorBy,
  type GraphHighlightMode,
  type GraphLayoutMode,
} from "./graphEngine";

export type GraphViewMode = "3d" | "2d" | "table";

export interface GraphStoredPrefs {
  viewMode: GraphViewMode;
  colorBy: GraphColorBy;
  layoutMode: GraphLayoutMode;
  highlightMode: GraphHighlightMode;
  bloomEnabled: boolean;
  showItemLabels: boolean;
  animateMotion: boolean;
  includeArchived: boolean;
  hideIsolated: boolean;
  edgeKinds: GraphEdgeKind[];
}

export const GRAPH_PREFS_STORAGE_KEY = "kb.graph.prefs.v1";

const VALID_VIEW_MODES = new Set<string>(["3d", "2d", "table"]);
const VALID_COLOR_BY = new Set<string>(["project", "status", "priority", "kind"]);
const VALID_LAYOUT_MODES = new Set<string>(["force", "radialout", "td"]);
const VALID_HIGHLIGHT_MODES = new Set<string>(["chain", "neighbors"]);
const VALID_EDGE_KINDS = new Set<string>(ALL_EDGE_KINDS);

export function createDefaultGraphPrefs(): GraphStoredPrefs {
  return {
    viewMode: "3d",
    colorBy: "project",
    layoutMode: "force",
    highlightMode: "chain",
    bloomEnabled: true,
    showItemLabels: false,
    animateMotion: true,
    includeArchived: false,
    hideIsolated: false,
    edgeKinds: [...ALL_EDGE_KINDS],
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

const NEW_V27_EDGE_KINDS: readonly GraphEdgeKind[] = [
  "blocks",
  "relates_to",
  "duplicates",
  "project_depends",
];

export function parseGraphPrefs(rawJson: string | null): GraphStoredPrefs {
  const defaults = createDefaultGraphPrefs();
  if (!rawJson) return defaults;
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return defaults;
    }
    const obj = parsed as Record<string, unknown>;
    const edgeKindsRaw = Array.isArray(obj.edgeKinds)
      ? obj.edgeKinds.filter(
          (item): item is GraphEdgeKind => typeof item === "string" && VALID_EDGE_KINDS.has(item),
        )
      : null;
    const isV27EdgeSchema = obj.edgeKindsVersion === 2;
    const normalizedEdgeKinds = edgeKindsRaw
      ? Array.from(new Set(isV27EdgeSchema ? edgeKindsRaw : [...edgeKindsRaw, ...NEW_V27_EDGE_KINDS]))
      : defaults.edgeKinds;

    return {
      viewMode:
        typeof obj.viewMode === "string" && VALID_VIEW_MODES.has(obj.viewMode)
          ? (obj.viewMode as GraphViewMode)
          : defaults.viewMode,
      colorBy:
        typeof obj.colorBy === "string" && VALID_COLOR_BY.has(obj.colorBy)
          ? (obj.colorBy as GraphColorBy)
          : defaults.colorBy,
      layoutMode:
        typeof obj.layoutMode === "string" && VALID_LAYOUT_MODES.has(obj.layoutMode)
          ? (obj.layoutMode as GraphLayoutMode)
          : defaults.layoutMode,
      highlightMode:
        typeof obj.highlightMode === "string" && VALID_HIGHLIGHT_MODES.has(obj.highlightMode)
          ? (obj.highlightMode as GraphHighlightMode)
          : defaults.highlightMode,
      bloomEnabled: typeof obj.bloomEnabled === "boolean" ? obj.bloomEnabled : defaults.bloomEnabled,
      showItemLabels:
        typeof obj.showItemLabels === "boolean" ? obj.showItemLabels : defaults.showItemLabels,
      animateMotion:
        typeof obj.animateMotion === "boolean" ? obj.animateMotion : defaults.animateMotion,
      includeArchived:
        typeof obj.includeArchived === "boolean" ? obj.includeArchived : defaults.includeArchived,
      hideIsolated:
        typeof obj.hideIsolated === "boolean" ? obj.hideIsolated : defaults.hideIsolated,
      edgeKinds: normalizedEdgeKinds,
    };
  } catch {
    return defaults;
  }
}

export function loadGraphPrefs(): GraphStoredPrefs {
  const storage = getStorage();
  if (!storage) return createDefaultGraphPrefs();
  try {
    return parseGraphPrefs(storage.getItem(GRAPH_PREFS_STORAGE_KEY));
  } catch {
    return createDefaultGraphPrefs();
  }
}

export function saveGraphPrefs(prefs: GraphStoredPrefs): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(GRAPH_PREFS_STORAGE_KEY, JSON.stringify({ ...prefs, edgeKindsVersion: 2 }));
  } catch {
    // 无痕模式或配额已满时静默忽略
  }
}
