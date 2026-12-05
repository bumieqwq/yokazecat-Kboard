import { describe, expect, it } from "vitest";
import { ITEM_KINDS } from "@kboard/shared";
import type { GraphResponse } from "../../api/types";
import {
  buildVisibleGraph,
  computeDefaultExpandedProjects,
  computeHighlightState,
  createDefaultFilterState,
  isolateNodeSubgraph,
} from "./graphEngine";
import { ITEM_KIND_SHAPE_NAMES } from "./hologramNodes";
import { createCentripetalForce, resolveEdgeCurvature } from "./sceneHelpers";

function makeFixture(): GraphResponse {
  return {
    scope: "workspace",
    projects: [
      {
        id: "p1",
        name: "主项目",
        keyPrefix: "CORE",
        color: "#39C5BB",
        state: "active",
        archived: false,
        itemCount: 3,
        openCount: 2,
        completedCount: 1,
        statuses: [],
        sprints: [],
        releases: [],
        labels: [],
      },
      {
        id: "p2",
        name: "归档项目",
        keyPrefix: "OLD",
        color: "#8A8F98",
        state: "archived",
        archived: true,
        itemCount: 1,
        openCount: 0,
        completedCount: 0,
        statuses: [],
        sprints: [],
        releases: [],
        labels: [],
      },
    ],
    nodes: [
      {
        id: "project:p1",
        nodeType: "project",
        projectId: "p1",
        name: "主项目",
        keyPrefix: "CORE",
        color: "#39C5BB",
        state: "active",
        archived: false,
        itemCount: 3,
        openCount: 2,
        completedCount: 1,
        archivedItemCount: 1,
      },
      {
        id: "project:p2",
        nodeType: "project",
        projectId: "p2",
        name: "归档项目",
        keyPrefix: "OLD",
        color: "#8A8F98",
        state: "archived",
        archived: true,
        itemCount: 1,
        openCount: 0,
        completedCount: 0,
        archivedItemCount: 0,
      },
      {
        id: "item:p1:CORE-1",
        nodeType: "item",
        projectId: "p1",
        projectName: "主项目",
        projectColor: "#39C5BB",
        itemId: "i1",
        key: "CORE-1",
        title: "父任务",
        kind: "feature",
        statusId: "started",
        statusName: "进行中",
        statusCategory: "started",
        priority: 2,
        sprintId: "sp1",
        releaseId: null,
        labelIds: ["lb1"],
        parentKey: null,
        dueDate: null,
        archived: false,
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "item:p1:CORE-2",
        nodeType: "item",
        projectId: "p1",
        projectName: "主项目",
        projectColor: "#39C5BB",
        itemId: "i2",
        key: "CORE-2",
        title: "子任务",
        kind: "task",
        statusId: "unstarted",
        statusName: "待开始",
        statusCategory: "unstarted",
        priority: 3,
        sprintId: "sp1",
        releaseId: null,
        labelIds: [],
        parentKey: "CORE-1",
        dueDate: null,
        archived: false,
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "item:p1:CORE-3",
        nodeType: "item",
        projectId: "p1",
        projectName: "主项目",
        projectColor: "#39C5BB",
        itemId: "i3",
        key: "CORE-3",
        title: "独立无关任务",
        kind: "bug",
        statusId: "backlog",
        statusName: "待排期",
        statusCategory: "backlog",
        priority: 1,
        sprintId: null,
        releaseId: null,
        labelIds: [],
        parentKey: null,
        dueDate: null,
        archived: false,
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "item:p1:CORE-4",
        nodeType: "item",
        projectId: "p1",
        projectName: "主项目",
        projectColor: "#39C5BB",
        itemId: "i4",
        key: "CORE-4",
        title: "已归档任务",
        kind: "doc",
        statusId: "completed",
        statusName: "已完成",
        statusCategory: "completed",
        priority: 4,
        sprintId: null,
        releaseId: null,
        labelIds: [],
        parentKey: null,
        dueDate: null,
        archived: true,
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ],
    edges: [
      {
        id: "belongs:project:p1->item:p1:CORE-1",
        source: "project:p1",
        target: "item:p1:CORE-1",
        kind: "belongs_to",
        projectId: "p1",
        archived: false,
        label: "所属项目",
      },
      {
        id: "parent:item:p1:CORE-1->item:p1:CORE-2",
        source: "item:p1:CORE-1",
        target: "item:p1:CORE-2",
        kind: "parent_child",
        projectId: "p1",
        archived: false,
        label: "父子任务",
      },
      {
        id: "belongs:project:p1->item:p1:CORE-3",
        source: "project:p1",
        target: "item:p1:CORE-3",
        kind: "belongs_to",
        projectId: "p1",
        archived: false,
        label: "所属项目",
      },
      {
        id: "belongs:project:p1->item:p1:CORE-4",
        source: "project:p1",
        target: "item:p1:CORE-4",
        kind: "belongs_to",
        projectId: "p1",
        archived: true,
        label: "所属项目",
      },
    ],
    stats: {
      projectCount: 2,
      itemCount: 4,
      edgeCount: 4,
      archivedProjectCount: 1,
      archivedItemCount: 1,
    },
    truncated: false,
    warnings: [],
  };
}

describe("graphEngine 纯 TS 星图筛选与链路高亮", () => {
  it("按阈值自动决定默认展开，并支持项目折叠/展开分支与归档统一开关", () => {
    const data = makeFixture();
    const expanded = computeDefaultExpandedProjects(data);
    expect(expanded.has("p1")).toBe(true);

    const filters = createDefaultFilterState();
    const visibleDefault = buildVisibleGraph(data, filters, expanded);
    const idsDefault = new Set(visibleDefault.nodes.map((n) => n.id));
    expect(idsDefault.has("project:p1")).toBe(true);
    expect(idsDefault.has("project:p2")).toBe(false);
    expect(idsDefault.has("item:p1:CORE-4")).toBe(false);
    expect(idsDefault.has("item:p1:CORE-2")).toBe(true);

    // 收起 p1 后仅展示项目主星
    const collapsed = buildVisibleGraph(data, filters, new Set());
    expect(collapsed.nodes.map((n) => n.id)).toEqual(["project:p1"]);

    // 开启「显示已归档」同时显示归档项目与归档任务
    const withArchived = buildVisibleGraph(
      data,
      { ...filters, includeArchived: true },
      new Set(["p1", "p2"]),
    );
    const idsArchived = new Set(withArchived.nodes.map((n) => n.id));
    expect(idsArchived.has("project:p2")).toBe(true);
    expect(idsArchived.has("item:p1:CORE-4")).toBe(true);
  });

  it("点击任务高亮整条链路时仅点亮上下游与项目锚点，不误点亮同项目无关任务", () => {
    const data = makeFixture();
    const visible = buildVisibleGraph(data, createDefaultFilterState(), new Set(["p1"]));
    const chain = computeHighlightState(
      visible.nodes,
      visible.edges,
      { nodeId: "item:p1:CORE-2", edgeId: null },
      "chain",
    );
    expect(chain.active).toBe(true);
    expect(chain.nodeIds.has("item:p1:CORE-2")).toBe(true);
    expect(chain.nodeIds.has("item:p1:CORE-1")).toBe(true);
    expect(chain.nodeIds.has("project:p1")).toBe(true);
    expect(chain.nodeIds.has("item:p1:CORE-3")).toBe(false);

    // 点击单条连线仅高亮该连线与两端节点
    const edgeHighlight = computeHighlightState(
      visible.nodes,
      visible.edges,
      { nodeId: null, edgeId: "parent:item:p1:CORE-1->item:p1:CORE-2" },
      "chain",
    );
    expect([...edgeHighlight.nodeIds].sort()).toEqual(["item:p1:CORE-1", "item:p1:CORE-2"]);
    expect([...edgeHighlight.edgeIds]).toEqual(["parent:item:p1:CORE-1->item:p1:CORE-2"]);
  });

  it("筛选隐藏父任务时自动将可见子任务重挂到所属项目主星，并支持隐藏孤立任务", () => {
    const data = makeFixture();
    const onlyTasks = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), kinds: ["task"] },
      new Set(["p1"]),
    );
    expect(onlyTasks.nodes.map((n) => n.id)).toEqual(["project:p1", "item:p1:CORE-2"]);
    expect(
      onlyTasks.edges.some(
        (e) => e.kind === "belongs_to" && e.source === "project:p1" && e.target === "item:p1:CORE-2",
      ),
    ).toBe(true);

    const noIsolated = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), hideIsolated: true },
      new Set(["p1"]),
    );
    const ids = new Set(noIsolated.nodes.map((n) => n.id));
    expect(ids.has("item:p1:CORE-1")).toBe(true);
    expect(ids.has("item:p1:CORE-2")).toBe(true);
    expect(ids.has("item:p1:CORE-3")).toBe(false);
  });

  it("所有条目类型均映射到全息晶体造型且连线曲率按关系分级", () => {
    for (const kind of ITEM_KINDS) {
      expect(ITEM_KIND_SHAPE_NAMES[kind]).toBeTruthy();
    }
    const baseEdge = { id: "e1", source: "a", target: "b", projectId: "p1", archived: false, label: "" };
    expect(resolveEdgeCurvature({ ...baseEdge, kind: "belongs_to" })).toBe(0);
    expect(resolveEdgeCurvature({ ...baseEdge, kind: "parent_child" })).toBeGreaterThan(0);
    expect(resolveEdgeCurvature({ ...baseEdge, kind: "reference" })).toBeGreaterThan(
      resolveEdgeCurvature({ ...baseEdge, kind: "parent_child" }),
    );
  });

  it("子图隔离模式仅保留目标节点上下游链路并重算度数，节点缺失时安全回退", () => {
    const data = makeFixture();
    const visible = buildVisibleGraph(data, createDefaultFilterState(), new Set(["p1"]));

    const isolated = isolateNodeSubgraph(visible, "item:p1:CORE-2");
    expect(isolated.active).toBe(true);
    const ids = new Set(isolated.result.nodes.map((n) => n.id));
    expect(ids.has("item:p1:CORE-2")).toBe(true);
    expect(ids.has("item:p1:CORE-1")).toBe(true);
    expect(ids.has("project:p1")).toBe(true);
    expect(ids.has("item:p1:CORE-3")).toBe(false);
    expect(isolated.result.degreeById.get("item:p1:CORE-1")).toBe(2);

    const missing = isolateNodeSubgraph(visible, "item:p1:NOT-EXIST");
    expect(missing.active).toBe(false);
    expect(missing.result.nodes.length).toBe(visible.nodes.length);
  });

  it("显式 blocks 阻塞连线自动纳入链路高亮穿透与子图隔离", () => {
    const data = makeFixture();
    data.edges.push({
      id: "explicit:proj:rel-1",
      source: "item:p1:CORE-2",
      target: "item:p1:CORE-3",
      kind: "blocks",
      projectId: "p1",
      archived: false,
      label: "阻塞",
      explicit: true,
      relationId: "rel-1",
      relationScope: "project",
    });
    const visible = buildVisibleGraph(data, createDefaultFilterState(), new Set(["p1"]));
    const chain = computeHighlightState(
      visible.nodes,
      visible.edges,
      { nodeId: "item:p1:CORE-1", edgeId: null },
      "chain",
    );
    expect(chain.nodeIds.has("item:p1:CORE-3")).toBe(true);
    expect(chain.edgeIds.has("explicit:proj:rel-1")).toBe(true);
    expect(visible.blockedNodeIds.has("item:p1:CORE-3")).toBe(true);
    expect(visible.blockedNodeIds.has("item:p1:CORE-2")).toBe(false);
  });

  it("blockedNodeIds 仅标记未完成阻塞源的目标节点，onlyBlockedChain 仅保留阻塞链路", () => {
    const data = makeFixture();
    data.edges.push({
      id: "explicit:proj:rel-active",
      source: "item:p1:CORE-1",
      target: "item:p1:CORE-2",
      kind: "blocks",
      projectId: "p1",
      archived: false,
      label: "阻塞",
      explicit: true,
      relationId: "rel-active",
      relationScope: "project",
    });

    const filtered = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), onlyBlockedChain: true },
      new Set(["p1"]),
    );
    const ids = new Set(filtered.nodes.map((n) => n.id));
    expect(ids.has("project:p1")).toBe(true);
    expect(ids.has("item:p1:CORE-1")).toBe(true);
    expect(ids.has("item:p1:CORE-2")).toBe(true);
    expect(ids.has("item:p1:CORE-3")).toBe(false);
    expect(filtered.blockedNodeIds.has("item:p1:CORE-2")).toBe(true);

    // 阻塞源完成后，不再标记为被阻塞
    const blocker = data.nodes.find((n) => n.id === "item:p1:CORE-1");
    if (blocker && blocker.nodeType === "item") {
      blocker.statusCategory = "completed";
    }
    const resolved = buildVisibleGraph(data, createDefaultFilterState(), new Set(["p1"]));
    expect(resolved.blockedNodeIds.has("item:p1:CORE-2")).toBe(false);
  });

  it("向心引力在 3D/2D 下将远离原点的节点拉向中心且 strength=0 时不施力", () => {
    let strength = 0.05;
    const force3d = createCentripetalForce(true, () => strength);
    const nodes = [{ x: 200, y: -100, z: 50, vx: 0, vy: 0, vz: 0 }];
    force3d.initialize(nodes);
    force3d(1);
    expect(nodes[0]!.vx).toBeLessThan(0);
    expect(nodes[0]!.vy).toBeGreaterThan(0);
    expect(nodes[0]!.vz).toBeLessThan(0);

    strength = 0;
    const prevVx = nodes[0]!.vx;
    force3d(1);
    expect(nodes[0]!.vx).toBe(prevVx);
  });
});
