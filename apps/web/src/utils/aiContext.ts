import type { ChecklistEntry, Comment, Commit, ItemDetail } from "../api/types";

const KIND_LABELS: Record<string, string> = {
  bug: "缺陷",
  task: "任务",
  feature: "功能",
  story: "用户故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};

const PRIORITY_LABELS: Record<number, string> = {
  0: "无",
  1: "紧急",
  2: "高",
  3: "中",
  4: "低",
};

export interface AiContextInput {
  detail: ItemDetail;
  statusName: string;
  checklist: ChecklistEntry[];
  comments: Comment[];
  commits: Commit[];
}

export function buildItemAiContextMarkdown(input: AiContextInput): string {
  const { detail, statusName, checklist, comments, commits } = input;
  const lines: string[] = [];
  lines.push(`# [${detail.key}] ${detail.title}`);
  lines.push("");
  lines.push("## 基本信息");
  lines.push(`- 编号：${detail.key}`);
  lines.push(`- 状态：${statusName}（${detail.statusId}）`);
  lines.push(`- 类型：${KIND_LABELS[detail.kind] ?? detail.kind}`);
  lines.push(`- 优先级：${PRIORITY_LABELS[detail.priority] ?? String(detail.priority)}`);
  if (detail.severity !== null) lines.push(`- 严重度：S${detail.severity}`);
  if (detail.dueDate) lines.push(`- 截止日期：${detail.dueDate}`);
  if (detail.sprint) lines.push(`- 所属迭代：${detail.sprint.name}`);
  if (detail.release) lines.push(`- 所属版本：${detail.release.name}`);
  if (detail.labels.length > 0) {
    lines.push(`- 标签：${detail.labels.map((label) => label.name).join("、")}`);
  }
  if (detail.fields && detail.fields.length > 0) {
    const filled = detail.fields.filter((f) => f.value !== null && f.value !== "");
    for (const field of filled) {
      lines.push(`- ${field.name}：${field.value}`);
    }
  }

  lines.push("");
  lines.push("## 描述");
  lines.push(detail.body.trim() ? detail.body.trim() : "（无描述）");

  if (detail.parent || (detail.children && detail.children.length > 0)) {
    lines.push("");
    lines.push("## 父子层级");
    if (detail.parent) {
      lines.push(`- 父条目：#${detail.parent.key} ${detail.parent.title}（${detail.parent.statusName}）`);
    }
    if (detail.children && detail.children.length > 0) {
      const done = detail.subtaskProgress?.done ?? 0;
      const total = detail.subtaskProgress?.total ?? detail.children.length;
      lines.push(`- 子任务进度：${done}/${total}`);
      for (const child of detail.children) {
        const mark = child.statusCategory === "completed" ? "x" : " ";
        lines.push(`  - [${mark}] #${child.key} ${child.title}（${child.statusName}）`);
      }
    }
  }

  if (checklist.length > 0) {
    lines.push("");
    lines.push("## 检查清单");
    for (const entry of checklist) {
      lines.push(`- [${entry.done ? "x" : " "}] ${entry.content}`);
    }
  }

  if (
    detail.references &&
    (detail.references.outgoing.length > 0 || detail.references.incoming.length > 0)
  ) {
    lines.push("");
    lines.push("## 引用关系");
    for (const ref of detail.references.outgoing) {
      lines.push(`- 引用了 #${ref.key} ${ref.title}（${ref.statusName}）`);
    }
    for (const ref of detail.references.incoming) {
      lines.push(`- 被引用自 #${ref.key} ${ref.title}（${ref.statusName}）`);
    }
  }

  if (comments.length > 0) {
    lines.push("");
    lines.push("## 评论记录");
    for (const comment of comments.slice(-10)) {
      lines.push(`- [${comment.createdAt.slice(0, 16).replace("T", " ")}] ${comment.body}`);
    }
  }

  if (commits.length > 0) {
    lines.push("");
    lines.push("## 关联提交");
    for (const commit of commits.slice(0, 10)) {
      lines.push(`- ${commit.sha.slice(0, 7)} ${commit.title}（${commit.author}）`);
    }
  }

  return lines.join("\n");
}
