import { describe, expect, it } from "vitest";
import { buildItemAiContextMarkdown } from "./aiContext";
import type { ItemDetail } from "../api/types";

describe("buildItemAiContextMarkdown", () => {
  it("将条目完整元数据、描述、子任务、清单与提交整理为可读 Markdown", () => {
    const detail: ItemDetail = {
      id: "item-1",
      seq: 12,
      key: "KB-12",
      kind: "feature",
      title: "支持周期任务自动生成",
      body: "需要按周触发并重置检查清单。",
      statusId: "started",
      priority: 2,
      dueDate: "2026-12-10",
      rank: "a0",
      version: 3,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-04T08:00:00.000Z",
      closedAt: null,
      severity: null,
      slaResponseDue: null,
      slaResolveDue: null,
      firstResponseAt: null,
      sprintId: "sp-1",
      releaseId: null,
      labels: [{ id: "l-1", name: "后端", color: "#39C5BB" }],
      checklistProgress: { total: 2, done: 1 },
      commentCount: 1,
      sprint: { id: "sp-1", name: "Sprint 4" },
      release: null,
      sla: {
        severity: null,
        responseDue: null,
        resolveDue: null,
        firstResponseAt: null,
        responseState: null,
        resolveState: null,
        state: null,
      },
      children: [
        {
          id: "child-1",
          key: "KB-13",
          title: "实现调度器",
          kind: "task",
          statusId: "completed",
          statusName: "已完成",
          statusCategory: "completed",
          priority: 2,
        },
      ],
      subtaskProgress: { total: 1, done: 1 },
    };

    const md = buildItemAiContextMarkdown({
      detail,
      statusName: "进行中",
      checklist: [
        { id: "c1", content: "编写迁移脚本", done: true, position: 0 },
        { id: "c2", content: "补齐 E2E 用例", done: false, position: 1 },
      ],
      comments: [{ id: "cm1", body: "优先保证幂等性", createdAt: "2026-12-04T09:30:00.000Z" }],
      commits: [
        {
          sha: "abcdef1234567",
          title: "feat: add recurring repo",
          author: "dev",
          committedAt: "2026-12-04T10:00:00.000Z",
        },
      ],
    });

    expect(md).toContain("# [KB-12] 支持周期任务自动生成");
    expect(md).toContain("- 状态：进行中（started）");
    expect(md).toContain("- 标签：后端");
    expect(md).toContain("- [x] 编写迁移脚本");
    expect(md).toContain("- [ ] 补齐 E2E 用例");
    expect(md).toContain("- [x] #KB-13 实现调度器（已完成）");
    expect(md).toContain("优先保证幂等性");
    expect(md).toContain("abcdef1 feat: add recurring repo");
  });
});
