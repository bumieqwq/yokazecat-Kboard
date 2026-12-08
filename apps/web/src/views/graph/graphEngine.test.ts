import { describe, expect, it } from "vitest";
import { ITEM_KINDS } from "@kboard/shared";
import type { GraphResponse } from "../../api/types";
import {
  buildModuleColorLegend,
  buildVisibleGraph,
  collectSearchableNodes,
  computeDefaultExpandedProjects,
  computeHighlightState,
  createDefaultFilterState,
  isolateNodeSubgraph,
} from "./graphEngine";
import { ITEM_KIND_SHAPE_NAMES } from "./hologramNodes";
import {
  applyClusterFollowDelta,
  captureTempChildAnchors,
  computeAdaptiveLinkHoverPrecision,
  createCentripetalForce,
  releaseTempChildAnchors,
  resolveEdgeCurvature,
  type SimNodeLike,
} from "./sceneHelpers";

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

  it("分层星团引力：拖离原点后子任务向所属项目球收敛，不被拉向世界原点", () => {
    const data = makeFixture();
    const projData = data.nodes.find((n) => n.id === "project:p1")!;
    const itemData = data.nodes.find((n) => n.id === "item:p1:CORE-1")!;

    // 项目主星被拖至 (300, 0, 0)，子任务位于项目右侧偏移处 (240, 0, 0)（位于项目与原点之间）
    const projSim: SimNodeLike = {
      id: projData.id,
      data: projData,
      x: 300,
      y: 0,
      z: 0,
      fx: 300,
      fy: 0,
      fz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    };
    const itemSim: SimNodeLike = {
      id: itemData.id,
      data: itemData,
      x: 240,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    };

    const force = createCentripetalForce(true, () => 0.04);
    force.initialize([projSim, itemSim]);
    force(1);

    // 关键断言：item 在 x=240、项目在 x=300，若被原点(0)拉则会 vx < 0；分层引力应将其拉向项目(300)，故 vx > 0
    expect(itemSim.vx).toBeGreaterThan(0);
  });

  it("整团跟随拖拽：默认同步平移未固定与已固定子任务（含 fx/fy/fz），且支持跳过已固定分支", () => {
    const data = makeFixture();
    const projData = data.nodes.find((n) => n.id === "project:p1")!;
    const freeItem = data.nodes.find((n) => n.id === "item:p1:CORE-1")!;
    const pinnedItem = data.nodes.find((n) => n.id === "item:p1:CORE-2")!;

    const nodes: SimNodeLike[] = [
      { id: projData.id, data: projData, x: 100, y: 50, z: 10 },
      { id: freeItem.id, data: freeItem, x: 120, y: 70, z: 15 },
      { id: pinnedItem.id, data: pinnedItem, x: 80, y: 40, z: 5, fx: 80, fy: 40, fz: 5 },
    ];

    // 默认 includePinned=true：已固定子分支也随项目大球同步平移并更新 fx/fy/fz
    const movedAll = applyClusterFollowDelta(nodes, nodes[0]!, { dx: 30, dy: -20, dz: 10 }, true);
    expect(movedAll).toBe(2);
    expect(nodes[1]!.x).toBe(150);
    expect(nodes[1]!.y).toBe(50);
    expect(nodes[1]!.z).toBe(25);
    expect(nodes[2]!.x).toBe(110);
    expect(nodes[2]!.y).toBe(20);
    expect(nodes[2]!.z).toBe(15);
    expect(nodes[2]!.fx).toBe(110);
    expect(nodes[2]!.fy).toBe(20);
    expect(nodes[2]!.fz).toBe(15);

    // 显式 includePinned=false：仅平移未固定子任务
    const movedFreeOnly = applyClusterFollowDelta(
      nodes,
      nodes[0]!,
      { dx: -10, dy: 5, dz: 0 },
      true,
      { includePinned: false },
    );
    expect(movedFreeOnly).toBe(1);
    expect(nodes[1]!.x).toBe(140);
    expect(nodes[2]!.fx).toBe(110);
  });

  it("Shift 单拖临时锚定：仅锚定原本未固定分支，释放后精准还原不破坏用户固定点", () => {
    const data = makeFixture();
    const projData = data.nodes.find((n) => n.id === "project:p1")!;
    const freeItem = data.nodes.find((n) => n.id === "item:p1:CORE-1")!;
    const pinnedItem = data.nodes.find((n) => n.id === "item:p1:CORE-2")!;

    const nodes: SimNodeLike[] = [
      { id: projData.id, data: projData, x: 100, y: 50, z: 10 },
      { id: freeItem.id, data: freeItem, x: 120, y: 70, z: 15 },
      { id: pinnedItem.id, data: pinnedItem, x: 80, y: 40, z: 5, fx: 80, fy: 40, fz: 5 },
    ];

    const tempMap = new Map<string, SimNodeLike>();
    const anchored = captureTempChildAnchors(nodes, "p1", true, tempMap);
    expect(anchored).toBe(1);
    expect(tempMap.has(freeItem.id)).toBe(true);
    expect(tempMap.has(pinnedItem.id)).toBe(false);
    expect(nodes[1]!.fx).toBe(120);
    expect(nodes[1]!.fy).toBe(70);
    expect(nodes[1]!.fz).toBe(15);

    const released = releaseTempChildAnchors(tempMap, true);
    expect(released).toBe(1);
    expect(tempMap.size).toBe(0);
    expect(nodes[1]!.fx).toBeUndefined();
    expect(nodes[1]!.fy).toBeUndefined();
    expect(nodes[1]!.fz).toBeUndefined();
    // 原已固定节点丝毫不受影响
    expect(nodes[2]!.fx).toBe(80);
    expect(nodes[2]!.fy).toBe(40);
    expect(nodes[2]!.fz).toBe(5);
  });

  it("3D 细线视距自适应拾取精度在近/中/远景平滑夹紧于 [1.2, 7.5]", () => {
    expect(computeAdaptiveLinkHoverPrecision(60)).toBe(1.2);
    expect(computeAdaptiveLinkHoverPrecision(300)).toBeCloseTo(3.3, 2);
    expect(computeAdaptiveLinkHoverPrecision(900)).toBe(7.5);
    expect(computeAdaptiveLinkHoverPrecision(Number.NaN)).toBe(2.8);
  });

  it("collectSearchableNodes 可检索已收起项目中的活跃任务并标记 collapsed，同时遵守归档筛选", () => {
    const data = makeFixture();
    const list = collectSearchableNodes(data, createDefaultFilterState(), new Set());
    const core2 = list.find((e) => e.node.id === "item:p1:CORE-2");
    const archivedItem = list.find((e) => e.node.id === "item:p1:CORE-4");
    const proj1 = list.find((e) => e.node.id === "project:p1");
    expect(proj1?.collapsed).toBe(false);
    expect(core2?.collapsed).toBe(true);
    expect(archivedItem).toBeUndefined();
  });

  it("v3.1.0 支持模块子树筛选、路线图筛选、文档节点 showDocs 开关及模块配色图例", () => {
    const data = makeFixture();
    data.projects[0]!.modules = [
      { id: "m-root", name: "引擎内核", parentId: null },
      { id: "m-sub", name: "渲染管线", parentId: "m-root" },
    ];
    data.projects[0]!.roadmaps = [{ id: "rm-1", name: "Q1 发布路线图", type: "timeline" }];

    const core1 = data.nodes.find((n) => n.id === "item:p1:CORE-1");
    const core2 = data.nodes.find((n) => n.id === "item:p1:CORE-2");
    if (core1 && core1.nodeType === "item") {
      core1.moduleId = "m-root";
      core1.moduleName = "引擎内核";
      core1.roadmapIds = ["rm-1"];
    }
    if (core2 && core2.nodeType === "item") {
      core2.moduleId = "m-sub";
      core2.moduleName = "渲染管线";
      core2.roadmapIds = [];
    }
    data.nodes.push({
      id: "doc:p1:d1",
      nodeType: "doc",
      projectId: "p1",
      projectName: "主项目",
      projectColor: "#39C5BB",
      docId: "d1",
      title: "ADR-001 渲染架构决策",
      category: "adr",
      moduleId: "m-root",
      moduleName: "引擎内核",
      pinned: true,
      linkedItemCount: 1,
      archived: false,
      updatedAt: "2026-12-07T00:00:00Z",
    });
    data.edges.push({
      id: "doc:p1:d1:CORE-1",
      source: "doc:p1:d1",
      target: "item:p1:CORE-1",
      kind: "doc_link",
      projectId: "p1",
      archived: false,
      label: "文档引用",
    });

    // 1. 默认 showDocs=false：隐藏文档节点与 doc_link 边
    const defaultVis = buildVisibleGraph(data, createDefaultFilterState(), new Set(["p1"]));
    expect(defaultVis.nodes.some((n) => n.nodeType === "doc")).toBe(false);
    expect(defaultVis.edges.some((e) => e.kind === "doc_link")).toBe(false);

    // 2. 开启 showDocs=true：显示文档节点与 doc_link 边
    const withDocs = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), showDocs: true },
      new Set(["p1"]),
    );
    expect(withDocs.nodes.some((n) => n.id === "doc:p1:d1")).toBe(true);
    expect(withDocs.edges.some((e) => e.kind === "doc_link")).toBe(true);

    // 3. 模块子树筛选 m-root：应命中 m-root 与子模块 m-sub，排除无模块的 CORE-3
    const byModule = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), moduleId: "m-root", showDocs: true },
      new Set(["p1"]),
    );
    const modNodeIds = new Set(byModule.nodes.map((n) => n.id));
    expect(modNodeIds.has("item:p1:CORE-1")).toBe(true);
    expect(modNodeIds.has("item:p1:CORE-2")).toBe(true);
    expect(modNodeIds.has("doc:p1:d1")).toBe(true);
    expect(modNodeIds.has("item:p1:CORE-3")).toBe(false);

    // 4. 路线图筛选 rm-1：仅命中属于该路线图的 CORE-1
    const byRoadmap = buildVisibleGraph(
      data,
      { ...createDefaultFilterState(), roadmapId: "rm-1" },
      new Set(["p1"]),
    );
    const rmNodeIds = new Set(byRoadmap.nodes.map((n) => n.id));
    expect(rmNodeIds.has("item:p1:CORE-1")).toBe(true);
    expect(rmNodeIds.has("item:p1:CORE-2")).toBe(false);

    // 5. 模块配色图例聚合
    const legend = buildModuleColorLegend(data.projects, withDocs.nodes, true);
    expect(legend.map((l) => l.name)).toContain("引擎内核");
    expect(legend.map((l) => l.name)).toContain("渲染管线");
  });
});
