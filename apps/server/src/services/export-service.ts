import {
  DomainError,
  PRIORITY_LABELS,
  type ExportFormat,
  type ExportResultDto,
  type ImportPreviewDto,
  type ImportPreviewItemDto,
  type ItemKind,
  type Priority,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { CollaborationService } from "./collaboration-service.js";
import type { ItemService } from "./item-service.js";

const KIND_LABELS: Record<ItemKind, string> = {
  bug: "缺陷",
  task: "任务",
  feature: "功能",
  story: "用户故事",
  chore: "维护",
  spike: "调研",
  doc: "文档",
};

interface ExportItemRow {
  id: string;
  key: string;
  title: string;
  body: string;
  kind: ItemKind;
  status_id: string;
  status_name: string;
  status_category: string;
  priority: Priority;
  severity: number | null;
  due_date: string | null;
  sprint_name: string | null;
  release_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExportOptions {
  format: ExportFormat;
  sprintId?: string | undefined;
  releaseId?: string | undefined;
  statusId?: string | undefined;
  includeArchived?: boolean | undefined;
}

export interface MarkdownImportOptions {
  markdown: string;
  defaultKind?: ItemKind | undefined;
  defaultStatusId?: string | undefined;
  sprintId?: string | null | undefined;
  releaseId?: string | null | undefined;
  dryRun: boolean;
}

export function parseMarkdownTasks(
  markdown: string,
  options: {
    defaultKind: ItemKind;
    defaultStatusId: string;
    completedStatusId: string;
  },
): { items: ImportPreviewItemDto[]; warnings: string[] } {
  const lines = markdown.split(/\r?\n/);
  const items: ImportPreviewItemDto[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    const lineNo = i + 1;

    // 缩进续行归入上一条正文
    if (/^(?:\s{2,}|\t)\S/.test(raw) && items.length > 0) {
      const prev = items[items.length - 1]!;
      const cleaned = raw.trim();
      prev.body = prev.body ? `${prev.body}\n${cleaned}` : cleaned;
      continue;
    }

    const checkboxMatch = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(raw);
    const bulletMatch = !checkboxMatch ? /^\s*[-*+]\s+(.+)$/.exec(raw) : null;
    if (!checkboxMatch && !bulletMatch) continue;

    const done = checkboxMatch ? checkboxMatch[1]!.toLowerCase() === "x" : false;
    let rest = (checkboxMatch ? checkboxMatch[2]! : bulletMatch![1]!).trim();
    if (!rest) {
      warnings.push(`第 ${lineNo} 行为空任务项，已跳过`);
      continue;
    }

    let kind: ItemKind = options.defaultKind;
    let priority: Priority = 0;
    const labels: string[] = [];

    // 提取类型标签 [bug]/[缺陷] 等
    rest = rest.replace(/\[(bug|task|feature|story|chore|spike|doc|缺陷|任务|功能|用户故事|维护|调研|文档)\]/gi, (_, token: string) => {
      const lower = token.toLowerCase();
      if (lower === "bug" || token === "缺陷") kind = "bug";
      else if (lower === "feature" || token === "功能") kind = "feature";
      else if (lower === "story" || token === "用户故事") kind = "story";
      else if (lower === "chore" || token === "维护") kind = "chore";
      else if (lower === "spike" || token === "调研") kind = "spike";
      else if (lower === "doc" || token === "文档") kind = "doc";
      else kind = "task";
      return "";
    });

    // 提取优先级标签 [P1]/[紧急] 等
    rest = rest.replace(/\[(P[1-4]|紧急|高|中|低)\]/gi, (_, token: string) => {
      const upper = token.toUpperCase();
      if (upper === "P1" || token === "紧急") priority = 1;
      else if (upper === "P2" || token === "高") priority = 2;
      else if (upper === "P3" || token === "中") priority = 3;
      else if (upper === "P4" || token === "低") priority = 4;
      return "";
    });

    // 提取 #标签（避开 #KEY-123 条目引用）
    rest = rest.replace(/(?:^|\s)#([^\s#]+)/g, (full, tag: string) => {
      if (/^[A-Z][A-Z0-9]*-\d+$/.test(tag)) return full;
      if (!labels.includes(tag) && labels.length < 5) labels.push(tag);
      return "";
    });

    const title = rest.replace(/\s+/g, " ").trim();
    if (!title) {
      warnings.push(`第 ${lineNo} 行去除标记后标题为空，已跳过`);
      continue;
    }
    if (title.length > 200) {
      warnings.push(`第 ${lineNo} 行标题超过 200 字，已自动截断`);
    }

    items.push({
      line: lineNo,
      title: title.slice(0, 200),
      kind,
      priority,
      statusId: done ? options.completedStatusId : options.defaultStatusId,
      done,
      labels,
      body: "",
    });
  }

  return { items, warnings };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export class ExportService {
  public constructor(
    private readonly projects: ProjectDbRepo,
    private readonly registry: RegistryRepo,
    private readonly items: ItemService,
    private readonly collaboration: CollaborationService,
    private readonly clock: Clock,
  ) {}

  public exportProject(projectId: string, options: ExportOptions): ExportResultDto {
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
    }

    const { rows, labelsByItem } = this.projects.withConnection(projectId, (database) => {
      const clauses = [options.includeArchived ? "1=1" : "i.archived_at IS NULL"];
      const params: Array<string> = [];
      if (options.sprintId) {
        clauses.push("i.sprint_id=?");
        params.push(options.sprintId);
      }
      if (options.releaseId) {
        clauses.push("i.release_id=?");
        params.push(options.releaseId);
      }
      if (options.statusId) {
        clauses.push("i.status_id=?");
        params.push(options.statusId);
      }

      const itemRows = database
        .prepare(
          `SELECT i.id, i.key, i.title, i.body, i.kind, i.status_id,
                  s.name AS status_name, s.category AS status_category,
                  i.priority, i.severity, i.due_date,
                  sp.name AS sprint_name, rl.name AS release_name,
                  i.created_at, i.updated_at
           FROM items i
           JOIN statuses s ON s.id = i.status_id
           LEFT JOIN sprints sp ON sp.id = i.sprint_id
           LEFT JOIN releases rl ON rl.id = i.release_id
           WHERE ${clauses.join(" AND ")}
           ORDER BY s.position ASC, i.rank ASC`,
        )
        .all(...params) as ExportItemRow[];

      const labelRows = database
        .prepare(
          `SELECT il.item_id, l.name
           FROM item_labels il
           JOIN labels l ON l.id = il.label_id
           ORDER BY l.name ASC`,
        )
        .all() as Array<{ item_id: string; name: string }>;

      const map = new Map<string, string[]>();
      for (const row of labelRows) {
        const list = map.get(row.item_id) ?? [];
        list.push(row.name);
        map.set(row.item_id, list);
      }
      return { rows: itemRows, labelsByItem: map };
    });

    const nowIso = this.clock.now().toISOString();
    const datePart = nowIso.slice(0, 10);
    const safeName = project.name.replace(/[\\/:*?"<>|\s]+/g, "-");

    if (options.format === "csv") {
      const header = [
        "编号",
        "标题",
        "类型",
        "状态",
        "优先级",
        "严重度",
        "截止日期",
        "迭代",
        "版本",
        "标签",
        "创建时间",
        "更新时间",
      ];
      const csvLines = [header.map(escapeCsvCell).join(",")];
      for (const row of rows) {
        const cells = [
          row.key,
          row.title,
          KIND_LABELS[row.kind] ?? row.kind,
          row.status_name,
          PRIORITY_LABELS[row.priority] ?? String(row.priority),
          row.severity !== null ? `S${row.severity}` : "",
          row.due_date ?? "",
          row.sprint_name ?? "",
          row.release_name ?? "",
          (labelsByItem.get(row.id) ?? []).join(" / "),
          row.created_at,
          row.updated_at,
        ];
        csvLines.push(cells.map(escapeCsvCell).join(","));
      }
      return {
        format: "csv",
        filename: `${safeName}-${datePart}.csv`,
        mime: "text/csv; charset=utf-8",
        content: `\uFEFF${csvLines.join("\r\n")}`,
        count: rows.length,
      };
    }

    if (options.format === "json") {
      const payload = {
        exportedAt: nowIso,
        project: { id: project.id, name: project.name },
        count: rows.length,
        items: rows.map((row) => ({
          key: row.key,
          title: row.title,
          kind: row.kind,
          statusId: row.status_id,
          statusName: row.status_name,
          priority: row.priority,
          severity: row.severity,
          dueDate: row.due_date,
          sprint: row.sprint_name,
          release: row.release_name,
          labels: labelsByItem.get(row.id) ?? [],
          body: row.body,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
      return {
        format: "json",
        filename: `${safeName}-${datePart}.json`,
        mime: "application/json; charset=utf-8",
        content: JSON.stringify(payload, null, 2),
        count: rows.length,
      };
    }

    // Markdown report
    const lines: string[] = [];
    lines.push(`# ${project.name} · 条目导出报告`);
    lines.push("");
    lines.push(`- 导出时间：${nowIso}`);
    lines.push(`- 条目总数：${rows.length} 条`);
    lines.push("");

    const grouped = new Map<string, ExportItemRow[]>();
    for (const row of rows) {
      const bucket = grouped.get(row.status_name) ?? [];
      bucket.push(row);
      grouped.set(row.status_name, bucket);
    }

    for (const [statusName, groupRows] of grouped) {
      lines.push(`## ${statusName}（${groupRows.length}）`);
      lines.push("");
      for (const row of groupRows) {
        const mark = row.status_category === "completed" ? "x" : " ";
        const meta: string[] = [KIND_LABELS[row.kind] ?? row.kind];
        if (row.priority > 0) meta.push(`P${row.priority}`);
        if (row.due_date) meta.push(`截止 ${row.due_date}`);
        if (row.sprint_name) meta.push(`迭代 ${row.sprint_name}`);
        if (row.release_name) meta.push(`版本 ${row.release_name}`);
        const tags = (labelsByItem.get(row.id) ?? []).map((name) => `#${name}`).join(" ");
        lines.push(
          `- [${mark}] **${row.key}** ${row.title}（${meta.join(" · ")}）${tags ? ` ${tags}` : ""}`,
        );
        if (row.body.trim()) {
          const snippet = row.body.trim().split(/\r?\n/)[0] ?? "";
          if (snippet) lines.push(`  ${snippet.slice(0, 160)}`);
        }
      }
      lines.push("");
    }

    return {
      format: "markdown",
      filename: `${safeName}-${datePart}.md`,
      mime: "text/markdown; charset=utf-8",
      content: lines.join("\n"),
      count: rows.length,
    };
  }

  public importMarkdown(projectId: string, options: MarkdownImportOptions): ImportPreviewDto {
    const { defaultStatusId, completedStatusId } = this.projects.withConnection(
      projectId,
      (database) => {
        const statuses = database
          .prepare("SELECT id, category FROM statuses ORDER BY position ASC")
          .all() as Array<{ id: string; category: string }>;
        const firstId = statuses[0]?.id ?? "backlog";
        const requested = options.defaultStatusId;
        const resolvedDefault =
          requested && statuses.some((s) => s.id === requested) ? requested : firstId;
        const completed =
          statuses.find((s) => s.category === "completed")?.id ?? resolvedDefault;
        return { defaultStatusId: resolvedDefault, completedStatusId: completed };
      },
    );

    const parsed = parseMarkdownTasks(options.markdown, {
      defaultKind: options.defaultKind ?? "task",
      defaultStatusId,
      completedStatusId,
    });

    if (parsed.items.length === 0) {
      throw new DomainError(
        "EXPORT_IMPORT_EMPTY",
        "未从 Markdown 中解析到可导入的任务条目，请使用 `- [ ] 任务标题` 或 `- 任务标题` 列表格式",
        { field: "markdown" },
      );
    }

    if (options.dryRun) {
      return parsed;
    }

    const existingLabels = new Map(
      this.collaboration.listLabels(projectId).map((label) => [label.name.toLowerCase(), label.id]),
    );
    const createdKeys: string[] = [];

    for (const entry of parsed.items) {
      const created = this.items.create(projectId, {
        title: entry.title,
        kind: entry.kind,
        statusId: entry.statusId,
        priority: entry.priority,
        body: entry.body,
        ...(options.sprintId !== undefined ? { sprintId: options.sprintId } : {}),
        ...(options.releaseId !== undefined ? { releaseId: options.releaseId } : {}),
      });
      createdKeys.push(created.key);

      for (const labelName of entry.labels) {
        const lower = labelName.toLowerCase();
        let labelId = existingLabels.get(lower);
        if (!labelId) {
          const createdLabel = this.collaboration.createLabel(projectId, labelName, "#39C5BB");
          labelId = createdLabel.id;
          existingLabels.set(lower, labelId);
        }
        this.collaboration.attachLabel(projectId, created.key, labelId, "attach");
      }
    }

    return {
      items: parsed.items,
      warnings: parsed.warnings,
      createdKeys,
    };
  }
}
