import { describe, expect, it } from "vitest";
import type { BoardColumn, CustomField, Item } from "../api/types";
import {
  buildProjectedColumns,
  buildSwimlanes,
  createDefaultBoardFilters,
} from "./useBoardProjection";

function makeItem(overrides: Partial<Item> & { key: string; title: string }): Item {
  return {
    id: overrides.key,
    seq: 1,
    kind: "task",
    body: "",
    statusId: "backlog",
    priority: 3,
    dueDate: null,
    rank: "a",
    version: 1,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    closedAt: null,
    severity: null,
    slaResponseDue: null,
    slaResolveDue: null,
    firstResponseAt: null,
    sprintId: null,
    releaseId: null,
    labels: [],
    customFieldValues: {},
    ...overrides,
  };
}

const columns: BoardColumn[] = [
  {
    id: "backlog",
    name: "待排期",
    category: "backlog",
    color: "#8A8F98",
    position: 0,
    wipLimit: null,
    isDefault: true,
    count: 2,
    items: [
      makeItem({
        key: "KB-1",
        title: "登录超时修复",
        kind: "bug",
        priority: 1,
        dueDate: "2026-12-01",
        sprintId: "sp-1",
        labels: [{ id: "lb-1", name: "后端", color: "#39C5BB" }],
        customFieldValues: { team: "平台" },
      }),
      makeItem({
        key: "KB-2",
        title: "看板美化",
        kind: "feature",
        priority: 3,
        dueDate: "2026-12-20",
        releaseId: "rel-1",
        customFieldValues: { team: "前端" },
      }),
    ],
  },
];

const selectFields: CustomField[] = [
  { id: "f1", key: "team", name: "团队", type: "select", options: ["平台", "前端"], required: false, position: 0 },
];

const meta = {
  sprints: [{ id: "sp-1", name: "Sprint 1" }],
  releases: [{ id: "rel-1", name: "v2.1" }],
  labels: [{ id: "lb-1", name: "后端", color: "#39C5BB" }],
  selectFields,
  nowMs: Date.parse("2026-12-04T12:00:00Z"),
};

describe("useBoardProjection", () => {
  it("filters by keyword, label, and overdue flag", () => {
    const filters = { ...createDefaultBoardFilters(), overdueOnly: true };
    const projected = buildProjectedColumns(columns, "status", filters, "manual", meta);
    expect(projected[0]?.items.map((i) => i.key)).toEqual(["KB-1"]);
  });

  it("re-groups columns by priority, sprint, and select custom field", () => {
    const byPriority = buildProjectedColumns(columns, "priority", createDefaultBoardFilters(), "manual", meta);
    expect(byPriority.find((c) => c.id === "priority:1")?.items.map((i) => i.key)).toEqual(["KB-1"]);
    expect(byPriority.find((c) => c.id === "priority:3")?.items.map((i) => i.key)).toEqual(["KB-2"]);

    const byField = buildProjectedColumns(columns, "field:team", createDefaultBoardFilters(), "manual", meta);
    expect(byField.find((c) => c.id === "field:team:前端")?.items.map((i) => i.key)).toEqual(["KB-2"]);
  });

  it("builds swimlanes by priority and label", () => {
    const cols = buildProjectedColumns(columns, "status", createDefaultBoardFilters(), "manual", meta);
    const lanes = buildSwimlanes(cols, "label", meta);
    expect(lanes.map((l) => l.id)).toEqual(["label:lb-1", "label:__none__"]);
    expect(lanes[0]?.count).toBe(1);
    expect(lanes[1]?.count).toBe(1);
  });
});
