import { effectScope } from "vue";
import { describe, expect, it } from "vitest";
import { graphSession } from "../../composables/graphSession";
import { useGraph } from "../../composables/useGraph";
import { createDefaultGraphPrefs, GRAPH_PREFS_STORAGE_KEY, parseGraphPrefs } from "./graphStorage";

describe("graphStorage 偏好持久化与容错解析", () => {
  it("空值或损坏 JSON 均安全回退到默认偏好", () => {
    expect(parseGraphPrefs(null)).toEqual(createDefaultGraphPrefs());
    expect(parseGraphPrefs("{bad json")).toEqual(createDefaultGraphPrefs());
    expect(parseGraphPrefs("[]")).toEqual(createDefaultGraphPrefs());
  });

  it("合法字段原样保留，非法枚举与重复边类型自动过滤净化", () => {
    const parsed = parseGraphPrefs(
      JSON.stringify({
        viewMode: "2d",
        colorBy: "invalid_color",
        layoutMode: "td",
        highlightMode: "neighbors",
        bloomEnabled: false,
        showItemLabels: true,
        animateMotion: false,
        includeArchived: true,
        hideIsolated: true,
        edgeKindsVersion: 2,
        edgeKinds: ["parent_child", "reference", "blocks", "parent_child", "unknown_edge"],
      }),
    );

    expect(parsed.viewMode).toBe("2d");
    expect(parsed.colorBy).toBe("project");
    expect(parsed.layoutMode).toBe("td");
    expect(parsed.highlightMode).toBe("neighbors");
    expect(parsed.bloomEnabled).toBe(false);
    expect(parsed.showItemLabels).toBe(true);
    expect(parsed.animateMotion).toBe(false);
    expect(parsed.includeArchived).toBe(true);
    expect(parsed.hideIsolated).toBe(true);
    expect(parsed.edgeKinds).toEqual(["parent_child", "reference", "blocks"]);
  });

  it("旧版 v1 偏好升级时自动并入新增显式关系边类型", () => {
    const migrated = parseGraphPrefs(
      JSON.stringify({
        viewMode: "2d",
        edgeKinds: ["belongs_to", "parent_child"],
      }),
    );
    expect(migrated.viewMode).toBe("2d");
    expect(migrated.edgeKinds).toContain("blocks");
    expect(migrated.edgeKinds).toContain("project_depends");
  });

  it("useGraph 偏好持久化使用独立 effectScope，组件卸载后切换 2D/3D 仍持续写入 localStorage", () => {
    window.localStorage.removeItem(GRAPH_PREFS_STORAGE_KEY);
    const callerScope = effectScope();
    callerScope.run(() => {
      useGraph();
    });
    // 模拟用户离开星图页面导致组件作用域销毁
    callerScope.stop();

    graphSession.viewMode.value = "2d";
    const after2d = parseGraphPrefs(window.localStorage.getItem(GRAPH_PREFS_STORAGE_KEY));
    expect(after2d.viewMode).toBe("2d");

    graphSession.viewMode.value = "3d";
    const after3d = parseGraphPrefs(window.localStorage.getItem(GRAPH_PREFS_STORAGE_KEY));
    expect(after3d.viewMode).toBe("3d");
  });
});
