import { describe, expect, it } from "vitest";
import { createDefaultGraphPrefs, parseGraphPrefs } from "./graphStorage";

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
        edgeKinds: ["parent_child", "reference", "parent_child", "unknown_edge"],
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
    expect(parsed.edgeKinds).toEqual(["parent_child", "reference"]);
  });
});
