import {
  APP_VERSION,
  type BoardColumnDto,
  type BurndownResponseDto,
  type CalendarItemDto,
  type CalendarMilestoneDto,
  type CalendarResponseDto,
  type DashboardItemDto,
  type DashboardTodayDto,
  type DistributionRowDto,
  type ExplicitRelationDto,
  type GraphEdgeDto,
  type GraphNodeDto,
  type GraphProjectSummaryDto,
  type GraphResponseDto,
  type InboxBugDto,
  type InboxResponseDto,
  type ItemDetailDto,
  type ItemDto,
  type ModuleManifestDto,
  type ProjectDocDetailDto,
  type ProjectDocsResponseDto,
  type ProjectModulesResponseDto,
  type RoadmapBlockerEdgeDto,
  type RoadmapDetailDto,
  type RoadmapDto,
  type RoadmapMemberItemDto,
  type SlaReportDto,
  type ThroughputRowDto,
  type VelocityRowDto,
  type WorkspaceRoadmapItemDto,
  type WorkspaceRoadmapProjectSummaryDto,
  type WorkspaceRoadmapResponseDto,
  type WorkspaceSearchResponseDto,
} from "@kboard/shared";
import { createDemoSeed, isoDay, type DemoItem, type DemoProjectData, type DemoRoadmap, type DemoState } from "./demoSeed";

const STORAGE_KEY = "kb.demo.state.v1";

let cachedState: DemoState | null = null;

export function getDemoState(): DemoState {
  if (cachedState) return cachedState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed && typeof parsed === "object" && parsed.projects && Object.keys(parsed.projects).length > 0) {
        cachedState = parsed;
        return cachedState;
      }
    }
  } catch {
    // ignore corrupted localStorage and re-seed
  }
  cachedState = createDemoSeed();
  saveDemoState();
  return cachedState;
}

export function saveDemoState(): void {
  if (!cachedState) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
  } catch {
    // ignore quota errors
  }
}

export function listDemoModules(): ModuleManifestDto[] {
  const ids: Array<[string, string, "core" | "feature" | "integration", boolean]> = [
    ["core.projects", "项目管理", "core", true],
    ["core.items", "工作项与详情", "core", true],
    ["core.board", "状态列与看板兼容", "core", true],
    ["core.views", "列表与保存视图", "core", true],
    ["core.search", "全文检索", "core", true],
    ["core.realtime", "实时通道", "core", true],
    ["mod.roadmaps", "双模式多路线图", "feature", false],
    ["mod.calendar", "月周日历", "feature", false],
    ["mod.docs", "项目知识库", "feature", false],
    ["mod.graph", "全景星图", "feature", false],
    ["mod.dashboard", "今日聚焦", "feature", false],
    ["mod.inbox", "缺陷收件箱", "feature", false],
    ["mod.sprints", "迭代与燃尽", "feature", false],
    ["mod.releases", "版本与发布日志", "feature", false],
    ["mod.reports", "统计报表与 SLA", "feature", false],
    ["mod.notifications", "通知中心", "feature", false],
    ["mod.trash", "回收站", "feature", false],
    ["mod.bulk", "批量操作", "feature", false],
    ["mod.fields", "自定义字段", "feature", false],
    ["mod.automation", "自动化规则", "feature", false],
    ["mod.recurring", "周期性任务", "feature", false],
    ["mod.attachments", "附件管理", "feature", false],
    ["mod.export", "导入导出", "integration", false],
    ["mod.backups", "备份与恢复", "feature", false],
    ["mod.mcp", "MCP 与 Agent 协同", "integration", false],
    ["mod.git", "Git 关联", "integration", false],
    ["mod.github-sync", "GitHub 同步", "integration", false],
  ];
  return ids.map(([id, name, category, required]) => ({
    id,
    name,
    version: APP_VERSION,
    category,
    enabled: true,
    required,
    dependsOn: [],
    mcpTools: [],
  }));
}

export function projectItemDto(proj: DemoProjectData, item: DemoItem): ItemDto {
  const labels = proj.labels.filter((l) => item.labelIds.includes(l.id));
  const children = proj.items.filter((c) => !c.archivedAt && c.parentKey === item.key);
  const doneChildren = children.filter((c) => proj.statuses.find((s) => s.id === c.statusId)?.category === "completed");
  const blockedByCount = proj.relations.filter((r) => {
    if (r.kind !== "blocks" || r.targetKey !== item.key) return false;
    const src = proj.items.find((x) => !x.archivedAt && x.key === r.sourceKey);
    if (!src) return false;
    const st = proj.statuses.find((s) => s.id === src.statusId);
    return st?.category !== "completed" && st?.category !== "canceled";
  }).length;

  return {
    id: item.id,
    seq: Number(item.key.split("-")[1] ?? 1),
    key: item.key,
    title: item.title,
    kind: item.kind,
    statusId: item.statusId,
    priority: item.priority,
    severity: item.severity,
    body: item.body,
    rank: String(item.rank),
    version: item.version,
    estimatePts: item.estimatePts,
    moduleId: item.moduleId,
    sprintId: item.sprintId,
    releaseId: item.releaseId,
    parentId: item.parentKey ? (proj.items.find((p) => p.key === item.parentKey)?.id ?? null) : null,
    parentKey: item.parentKey,
    labels,
    commentCount: item.comments.length,
    ...(children.length > 0 ? { subtaskProgress: { total: children.length, done: doneChildren.length } } : {}),
    blockedByCount,
    modifiedByAgent: item.modifiedByAgent,
    lastAgentActor: item.lastAgentActor,
    recurringRuleId: item.recurringRuleId,
    customFieldValues: item.customFieldValues,
    startDate: item.startDate,
    dueDate: item.dueDate,
    closedAt: item.statusId === "completed" ? item.updatedAt : null,
    slaResponseDue: item.kind === "bug" && item.dueDate ? `${item.dueDate}T18:00:00.000Z` : null,
    slaResolveDue: item.kind === "bug" && item.dueDate ? `${item.dueDate}T18:00:00.000Z` : null,
    firstResponseAt: item.kind === "bug" && (item.statusId === "started" || item.statusId === "completed") ? item.updatedAt : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function buildItemRelations(proj: DemoProjectData, item: DemoItem): ExplicitRelationDto[] {
  const projColor = proj.project.color ?? "#39C5BB";
  return [
    ...proj.relations
      .filter((r) => r.sourceKey === item.key)
      .map((r) => {
        const t = proj.items.find((x) => x.key === r.targetKey);
        const st = proj.statuses.find((s) => s.id === t?.statusId);
        return {
          id: r.id,
          scope: "project" as const,
          kind: r.kind,
          direction: "outgoing" as const,
          note: r.note,
          createdAt: r.createdAt,
          peer: {
            projectId: proj.project.id,
            projectName: proj.project.name,
            projectColor: projColor,
            key: r.targetKey,
            title: t?.title ?? r.targetKey,
            kind: t?.kind ?? "task",
            statusId: t?.statusId ?? "backlog",
            statusName: st?.name ?? "待排期",
            statusCategory: st?.category ?? "backlog",
            archived: Boolean(t?.archivedAt),
          },
        };
      }),
    ...proj.relations
      .filter((r) => r.targetKey === item.key)
      .map((r) => {
        const src = proj.items.find((x) => x.key === r.sourceKey);
        const st = proj.statuses.find((s) => s.id === src?.statusId);
        return {
          id: r.id,
          scope: "project" as const,
          kind: r.kind,
          direction: "incoming" as const,
          note: r.note,
          createdAt: r.createdAt,
          peer: {
            projectId: proj.project.id,
            projectName: proj.project.name,
            projectColor: projColor,
            key: r.sourceKey,
            title: src?.title ?? r.sourceKey,
            kind: src?.kind ?? "task",
            statusId: src?.statusId ?? "backlog",
            statusName: st?.name ?? "待排期",
            statusCategory: st?.category ?? "backlog",
            archived: Boolean(src?.archivedAt),
          },
        };
      }),
  ];
}

export function buildItemDetail(proj: DemoProjectData, item: DemoItem): ItemDetailDto {
  const base = projectItemDto(proj, item);
  const projColor = proj.project.color ?? "#39C5BB";
  const children = proj.items
    .filter((c) => !c.archivedAt && c.parentKey === item.key)
    .map((c) => {
      const cst = proj.statuses.find((s) => s.id === c.statusId);
      return {
        id: c.id,
        key: c.key,
        title: c.title,
        kind: c.kind,
        statusId: c.statusId,
        statusName: cst?.name ?? c.statusId,
        statusCategory: cst?.category ?? "unstarted",
        priority: c.priority,
      };
    });

  const relations: ExplicitRelationDto[] = [
    ...proj.relations
      .filter((r) => r.sourceKey === item.key)
      .map((r) => {
        const t = proj.items.find((x) => x.key === r.targetKey);
        const st = proj.statuses.find((s) => s.id === t?.statusId);
        return {
          id: r.id,
          scope: "project" as const,
          kind: r.kind,
          direction: "outgoing" as const,
          note: r.note,
          createdAt: r.createdAt,
          peer: {
            projectId: proj.project.id,
            projectName: proj.project.name,
            projectColor: projColor,
            key: r.targetKey,
            title: t?.title ?? r.targetKey,
            kind: t?.kind ?? "task",
            statusId: t?.statusId ?? "backlog",
            statusName: st?.name ?? "待排期",
            statusCategory: st?.category ?? "backlog",
            archived: Boolean(t?.archivedAt),
          },
        };
      }),
    ...proj.relations
      .filter((r) => r.targetKey === item.key)
      .map((r) => {
        const s = proj.items.find((x) => x.key === r.sourceKey);
        const st = proj.statuses.find((x) => x.id === s?.statusId);
        return {
          id: r.id,
          scope: "project" as const,
          kind: r.kind,
          direction: "incoming" as const,
          note: r.note,
          createdAt: r.createdAt,
          peer: {
            projectId: proj.project.id,
            projectName: proj.project.name,
            projectColor: projColor,
            key: r.sourceKey,
            title: s?.title ?? r.sourceKey,
            kind: s?.kind ?? "task",
            statusId: s?.statusId ?? "backlog",
            statusName: st?.name ?? "待排期",
            statusCategory: st?.category ?? "backlog",
            archived: Boolean(s?.archivedAt),
          },
        };
      }),
  ];

  const slaDue = item.kind === "bug" && item.dueDate ? `${item.dueDate}T18:00:00.000Z` : null;
  const slaState = item.statusId === "completed" ? "met" : item.severity === 1 ? "at_risk" : "on_track";
  const sp = item.sprintId ? proj.sprints.find((x) => x.id === item.sprintId) ?? null : null;
  const rel = item.releaseId ? proj.releases.find((x) => x.id === item.releaseId) ?? null : null;
  return {
    ...base,
    labels: base.labels ?? [],
    commentCount: item.comments.length,
    checklistProgress: {
      done: item.checklist.filter((c) => c.done).length,
      total: item.checklist.length,
    },
    sprint: sp ? { id: sp.id, name: sp.name } : null,
    release: rel ? { id: rel.id, name: rel.name } : null,
    fields: Object.entries(item.customFieldValues).map(([key, value]) => {
      const def = proj.fields.find((f) => f.key === key);
      return {
        id: def?.id ?? key,
        key,
        name: def?.name ?? key,
        type: def?.type ?? "text",
        value,
      };
    }),
    githubLinks: [],
    children,
    subtaskProgress: {
      total: children.length,
      done: children.filter((c) => proj.statuses.find((s) => s.id === c.statusId)?.category === "completed").length,
    },
    references: { outgoing: [], incoming: [] },
    sla: item.kind === "bug"
      ? {
          severity: item.severity ?? 2,
          state: slaState,
          responseState: "met",
          resolveState: slaState,
          responseDue: slaDue,
          resolveDue: slaDue,
          firstResponseAt: item.statusId === "started" || item.statusId === "completed" ? item.updatedAt : null,
        }
      : {
          severity: null,
          state: null,
          responseState: null,
          resolveState: null,
          responseDue: null,
          resolveDue: null,
          firstResponseAt: null,
        },
  };
}

export function buildBoardColumns(proj: DemoProjectData): BoardColumnDto[] {
  const activeItems = proj.items.filter((i) => !i.archivedAt);
  return [...proj.statuses]
    .sort((a, b) => a.position - b.position)
    .map((st) => {
      const colItems = activeItems
        .filter((i) => i.statusId === st.id)
        .sort((a, b) => a.rank - b.rank)
        .map((i) => projectItemDto(proj, i));
      return {
        id: st.id,
        name: st.name,
        category: st.category,
        color: st.color,
        position: st.position,
        wipLimit: st.wipLimit,
        isDefault: st.isDefault,
        count: colItems.length,
        items: colItems,
      };
    });
}

export function buildModulesResponse(proj: DemoProjectData): ProjectModulesResponseDto {
  const active = proj.items.filter((i) => !i.archivedAt);
  const modules = proj.modules.map((m) => {
    const direct = active.filter((i) => i.moduleId === m.id).length;
    const childIds = new Set(proj.modules.filter((c) => c.parentId === m.id).map((c) => c.id));
    const total = direct + active.filter((i) => i.moduleId && childIds.has(i.moduleId)).length;
    return { ...m, directItemCount: direct, totalItemCount: total };
  });
  return {
    modules,
    totalCount: active.length,
    unassignedCount: active.filter((i) => !i.moduleId).length,
  };
}

function resolveRoadmapItems(proj: DemoProjectData, rm: DemoRoadmap): Array<{ item: DemoItem; source: "manual" | "auto" | "both" }> {
  const active = proj.items.filter((i) => !i.archivedAt);
  const manualSet = new Set(rm.manualKeys);
  const autoSet = new Set<string>();
  const rule = rm.autoRule;
  if (rule && rule.enabled !== false) {
    const hasCond = Boolean(
      rule.moduleId || rule.releaseId || rule.sprintId ||
      (rule.priorities && rule.priorities.length > 0) ||
      (rule.kinds && rule.kinds.length > 0),
    );
    if (hasCond) {
      for (const it of active) {
        if (rule.sprintId && it.sprintId !== rule.sprintId) continue;
        if (rule.releaseId && it.releaseId !== rule.releaseId) continue;
        if (rule.moduleId && it.moduleId !== rule.moduleId) continue;
        if (rule.priorities?.length && !rule.priorities.includes(it.priority)) continue;
        if (rule.kinds?.length && !rule.kinds.includes(it.kind)) continue;
        autoSet.add(it.key);
      }
    }
  }
  const result: Array<{ item: DemoItem; source: "manual" | "auto" | "both" }> = [];
  for (const it of active) {
    const inM = manualSet.has(it.key);
    const inA = autoSet.has(it.key);
    if (!inM && !inA) continue;
    result.push({ item: it, source: inM && inA ? "both" : inM ? "manual" : "auto" });
  }
  return result;
}

export function buildRoadmapSummary(proj: DemoProjectData, rm: DemoRoadmap): RoadmapDto {
  const entries = resolveRoadmapItems(proj, rm);
  const completedCount = entries.filter((e) => proj.statuses.find((s) => s.id === e.item.statusId)?.category === "completed").length;
  return {
    id: rm.id,
    name: rm.name,
    type: rm.type,
    category: rm.category,
    description: rm.description,
    config: rm.config,
    autoRule: rm.autoRule,
    autoRuleActive: Boolean(rm.autoRule && rm.autoRule.enabled !== false),
    rank: rm.rank,
    itemCount: entries.length,
    completedCount,
    manualCount: entries.filter((e) => e.source === "manual" || e.source === "both").length,
    autoCount: entries.filter((e) => e.source === "auto" || e.source === "both").length,
    createdAt: rm.createdAt,
    updatedAt: rm.updatedAt,
    archivedAt: null,
  };
}

export function buildRoadmapDetail(proj: DemoProjectData, rm: DemoRoadmap): RoadmapDetailDto {
  const entries = resolveRoadmapItems(proj, rm);
  const keySet = new Set(entries.map((e) => e.item.key));
  const items: RoadmapMemberItemDto[] = entries.map((e, idx) => {
    const dto = projectItemDto(proj, e.item);
    const st = proj.statuses.find((s) => s.id === e.item.statusId);
    return {
      ...dto,
      inclusionSource: e.source,
      position: idx,
      statusName: st?.name ?? e.item.statusId,
      statusCategory: st?.category ?? "unstarted",
      statusColor: st?.color ?? "#39C5BB",
    };
  });
  const blockers: RoadmapBlockerEdgeDto[] = proj.relations
    .filter((r) => keySet.has(r.sourceKey) && keySet.has(r.targetKey))
    .map((r) => ({ sourceKey: r.sourceKey, targetKey: r.targetKey, kind: r.kind }));
  const columns = buildBoardColumns(proj).map((c) => ({
    ...c,
    items: items.filter((i) => i.statusId === c.id),
    count: items.filter((i) => i.statusId === c.id).length,
  }));
  return {
    roadmap: buildRoadmapSummary(proj, rm),
    items,
    milestones: proj.milestones,
    blockers,
    columns,
  };
}

export function buildGraphResponse(state: DemoState, scope: string, projectId?: string | null): GraphResponseDto {
  const nodes: GraphNodeDto[] = [];
  const edges: GraphEdgeDto[] = [];
  const projects: GraphProjectSummaryDto[] = [];
  const targetProjects =
    scope === "project" && projectId && state.projects[projectId]
      ? [state.projects[projectId]]
      : Object.values(state.projects).filter((p) => p.project.state === "active");

  const nodeIdByProjKey = new Map<string, string>();
  let docCount = 0;

  for (const pData of targetProjects) {
    const p = pData.project;
    const pColor = p.color ?? "#39C5BB";
    const pKeyPrefix = p.keyPrefix ?? "KB";
    const activeItems = pData.items.filter((i) => !i.archivedAt);
    const doneItems = activeItems.filter((i) => pData.statuses.find((s) => s.id === i.statusId)?.category === "completed");
    const activeDocs = pData.docs.filter((d) => !d.archivedAt);
    docCount += activeDocs.length;

    const pNodeId = `project:${p.id}`;
    nodes.push({
      id: pNodeId,
      nodeType: "project",
      projectId: p.id,
      name: p.name,
      keyPrefix: pKeyPrefix,
      color: pColor,
      state: p.state === "archived" ? "archived" : "active",
      archived: p.state === "archived",
      itemCount: activeItems.length,
      openCount: activeItems.length - doneItems.length,
      completedCount: doneItems.length,
      archivedItemCount: pData.items.length - activeItems.length,
    });

    projects.push({
      id: p.id,
      name: p.name,
      keyPrefix: pKeyPrefix,
      color: pColor,
      state: p.state === "archived" ? "archived" : "active",
      archived: p.state === "archived",
      itemCount: activeItems.length,
      openCount: activeItems.length - doneItems.length,
      completedCount: doneItems.length,
      statuses: pData.statuses.map((s) => ({ id: s.id, name: s.name, category: s.category, color: s.color })),
      sprints: pData.sprints.map((s) => ({ id: s.id, name: s.name, status: s.status })),
      releases: pData.releases.map((r) => ({ id: r.id, name: r.name, status: r.status })),
      labels: pData.labels,
      modules: pData.modules.map((m) => ({ id: m.id, name: m.name, parentId: m.parentId })),
      roadmaps: pData.roadmaps.map((r) => ({ id: r.id, name: r.name, type: r.type })),
      docCount: activeDocs.length,
    });

    for (const it of activeItems) {
      const st = pData.statuses.find((s) => s.id === it.statusId);
      const mod = it.moduleId ? pData.modules.find((m) => m.id === it.moduleId) : null;
      const iNodeId = `item:${p.id}:${it.key}`;
      nodeIdByProjKey.set(`${p.id}:${it.key}`, iNodeId);
      nodes.push({
        id: iNodeId,
        nodeType: "item",
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        itemId: it.id,
        key: it.key,
        title: it.title,
        kind: it.kind,
        statusId: it.statusId,
        statusName: st?.name ?? it.statusId,
        statusCategory: st?.category ?? "unstarted",
        priority: it.priority,
        sprintId: it.sprintId,
        releaseId: it.releaseId,
        moduleId: it.moduleId,
        moduleName: mod?.name ?? null,
        labelIds: it.labelIds,
        parentKey: it.parentKey,
        startDate: it.startDate,
        dueDate: it.dueDate,
        archived: false,
        updatedAt: it.updatedAt,
      });
      edges.push({
        id: `edge:${p.id}:c:${it.key}`,
        source: pNodeId,
        target: iNodeId,
        kind: "belongs_to",
        projectId: p.id,
        archived: false,
        label: "属于",
      });
      if (it.parentKey) {
        edges.push({
          id: `edge:${p.id}:p:${it.parentKey}:${it.key}`,
          source: `item:${p.id}:${it.parentKey}`,
          target: iNodeId,
          kind: "parent_child",
          projectId: p.id,
          archived: false,
          label: "子任务",
        });
      }
    }

    for (const rel of pData.relations) {
      const sId = nodeIdByProjKey.get(`${p.id}:${rel.sourceKey}`);
      const tId = nodeIdByProjKey.get(`${p.id}:${rel.targetKey}`);
      if (sId && tId) {
        edges.push({
          id: `edge:${rel.id}`,
          source: sId,
          target: tId,
          kind: rel.kind,
          projectId: p.id,
          archived: false,
          label: rel.kind === "blocks" ? "阻塞" : "关联",
          explicit: true,
          relationId: rel.id,
          relationScope: "project",
          note: rel.note,
        });
      }
    }

    for (const doc of activeDocs) {
      const mod = doc.moduleId ? pData.modules.find((m) => m.id === doc.moduleId) : null;
      const refs = Array.from(new Set(Array.from(doc.body.matchAll(/#([A-Z][A-Z0-9]+-\d+)/g), (m) => m[1])));
      const dNodeId = `doc:${p.id}:${doc.id}`;
      nodes.push({
        id: dNodeId,
        nodeType: "doc",
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        docId: doc.id,
        title: doc.title,
        category: doc.category,
        moduleId: doc.moduleId,
        moduleName: mod?.name ?? null,
        pinned: doc.pinned,
        linkedItemCount: refs.length,
        archived: false,
        updatedAt: doc.updatedAt,
      });
      edges.push({
        id: `edge:${p.id}:dc:${doc.id}`,
        source: pNodeId,
        target: dNodeId,
        kind: "belongs_to",
        projectId: p.id,
        archived: false,
        label: "文档",
      });
      for (const refKey of refs) {
        const tId = nodeIdByProjKey.get(`${p.id}:${refKey}`);
        if (tId) {
          edges.push({
            id: `edge:doclink:${doc.id}:${refKey}`,
            source: dNodeId,
            target: tId,
            kind: "doc_link",
            projectId: p.id,
            archived: false,
            label: "文档引用",
          });
        }
      }
    }
  }

  for (const wl of state.workspaceLinks) {
    const sId = wl.sourceItemKey ? nodeIdByProjKey.get(`${wl.sourceProjectId}:${wl.sourceItemKey}`) : `project:${wl.sourceProjectId}`;
    const tId = wl.targetItemKey ? nodeIdByProjKey.get(`${wl.targetProjectId}:${wl.targetItemKey}`) : `project:${wl.targetProjectId}`;
    if (sId && tId) {
      edges.push({
        id: `edge:wl:${wl.id}`,
        source: sId,
        target: tId,
        kind: wl.kind,
        projectId: null,
        archived: false,
        label: "跨项目关联",
        explicit: true,
        relationId: wl.id,
        relationScope: "workspace",
        note: wl.note,
      });
    }
  }

  return {
    scope: scope === "project" ? "project" : "workspace",
    projects,
    nodes,
    edges,
    stats: {
      projectCount: targetProjects.length,
      itemCount: nodes.filter((n) => n.nodeType === "item").length,
      docCount,
      edgeCount: edges.length,
      archivedProjectCount: 0,
      archivedItemCount: 0,
    },
    truncated: false,
    warnings: [],
  };
}

export function buildCalendarResponse(state: DemoState, from: string, to: string, projectId?: string | null): CalendarResponseDto {
  const projects = projectId && state.projects[projectId] ? [state.projects[projectId]] : Object.values(state.projects);
  const items: CalendarItemDto[] = [];
  const unscheduled: CalendarItemDto[] = [];
  const milestones: CalendarMilestoneDto[] = [];

  for (const pData of projects) {
    const p = pData.project;
    const pColor = p.color ?? "#39C5BB";
    for (const it of pData.items.filter((i) => !i.archivedAt)) {
      const st = pData.statuses.find((s) => s.id === it.statusId);
      const entry: CalendarItemDto = {
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        id: it.id,
        key: it.key,
        title: it.title,
        kind: it.kind,
        statusId: it.statusId,
        statusName: st?.name ?? it.statusId,
        statusCategory: st?.category ?? "unstarted",
        priority: it.priority,
        startDate: it.startDate,
        dueDate: it.dueDate,
        version: it.version,
      };
      if (it.startDate || it.dueDate) items.push(entry);
      else unscheduled.push(entry);
    }
    for (const ms of pData.milestones) {
      if (!ms.dueDate) continue;
      milestones.push({
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        id: ms.id,
        name: ms.name,
        targetDate: ms.dueDate,
        done: ms.status === "reached",
      });
    }
  }

  return {
    scope: projectId ? "project" : "workspace",
    range: { from, to },
    items,
    milestones,
    unscheduled,
    unscheduledCount: unscheduled.length,
    warnings: [],
  };
}

export function buildWorkspaceRoadmap(state: DemoState): WorkspaceRoadmapResponseDto {
  const projects = Object.values(state.projects).filter((p) => p.project.state === "active");
  const items: WorkspaceRoadmapItemDto[] = [];
  const milestones: CalendarMilestoneDto[] = [];
  const summaries: WorkspaceRoadmapProjectSummaryDto[] = projects.map((pData) => {
    const p = pData.project;
    const pColor = p.color ?? "#39C5BB";
    const pKeyPrefix = p.keyPrefix ?? "KB";
    const active = pData.items.filter((i) => !i.archivedAt);
    const done = active.filter((i) => pData.statuses.find((s) => s.id === i.statusId)?.category === "completed");
    for (const it of active) {
      const st = pData.statuses.find((s) => s.id === it.statusId);
      items.push({
        projectId: p.id,
        projectName: p.name,
        projectKeyPrefix: pKeyPrefix,
        projectColor: pColor,
        id: it.id,
        key: it.key,
        title: it.title,
        kind: it.kind,
        statusId: it.statusId,
        statusName: st?.name ?? it.statusId,
        statusCategory: st?.category ?? "unstarted",
        statusColor: st?.color ?? pColor,
        priority: it.priority,
        startDate: it.startDate,
        dueDate: it.dueDate,
        version: it.version,
        updatedAt: it.updatedAt,
      });
    }
    for (const ms of pData.milestones) {
      if (!ms.dueDate) continue;
      milestones.push({
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        id: ms.id,
        name: ms.name,
        targetDate: ms.dueDate,
        done: ms.status === "reached",
      });
    }
    return {
      id: p.id,
      name: p.name,
      keyPrefix: pKeyPrefix,
      color: pColor,
      itemCount: active.length,
      scheduledCount: active.filter((i) => Boolean(i.startDate || i.dueDate)).length,
      completedCount: done.length,
      statuses: pData.statuses.map((s) => ({ id: s.id, name: s.name, category: s.category, color: s.color })),
    };
  });

  return { projects: summaries, items, milestones, warnings: [] };
}

export function buildDashboardToday(state: DemoState): DashboardTodayDto {
  const today = isoDay(0);
  const weekEnd = isoDay(7);
  const overdue: DashboardItemDto[] = [];
  const dueToday: DashboardItemDto[] = [];
  const dueThisWeek: DashboardItemDto[] = [];
  const inProgress: DashboardItemDto[] = [];
  const highPriority: DashboardItemDto[] = [];
  const activeProjects = Object.values(state.projects).filter((p) => p.project.state === "active");

  for (const pData of activeProjects) {
    const p = pData.project;
    const pColor = p.color ?? "#39C5BB";
    for (const it of pData.items.filter((i) => !i.archivedAt)) {
      const st = pData.statuses.find((s) => s.id === it.statusId);
      if (st?.category === "completed" || st?.category === "canceled") continue;
      const entry: DashboardItemDto = {
        projectId: p.id,
        projectName: p.name,
        projectColor: pColor,
        key: it.key,
        title: it.title,
        kind: it.kind,
        statusId: it.statusId,
        statusName: st?.name ?? it.statusId,
        statusCategory: st?.category ?? "unstarted",
        priority: it.priority,
        dueDate: it.dueDate,
        updatedAt: it.updatedAt,
      };
      if (it.dueDate && it.dueDate < today) overdue.push(entry);
      else if (it.dueDate === today) dueToday.push(entry);
      else if (it.dueDate && it.dueDate <= weekEnd) dueThisWeek.push(entry);
      if (st?.category === "started") inProgress.push(entry);
      if (it.priority <= 1) highPriority.push(entry);
    }
  }

  const projectStatuses: DashboardTodayDto["projectStatuses"] = {};
  for (const pData of activeProjects) {
    projectStatuses[pData.project.id] = pData.statuses.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      color: s.color,
    }));
  }

  return {
    date: today,
    summary: {
      activeProjects: activeProjects.length,
      overdueCount: overdue.length,
      dueTodayCount: dueToday.length,
      dueWeekCount: dueThisWeek.length,
      inProgressCount: inProgress.length,
      highPriorityCount: highPriority.length,
    },
    groups: {
      overdue,
      dueToday,
      dueThisWeek,
      inProgress,
      highPriority,
    },
    projectStatuses,
    warnings: [],
  };
}

export function buildInboxResponse(state: DemoState, filterState: string, severity?: string | null, projectId?: string | null): InboxResponseDto {
  const items: InboxBugDto[] = [];
  for (const pData of Object.values(state.projects)) {
    if (projectId && pData.project.id !== projectId) continue;
    for (const it of pData.items.filter((i) => !i.archivedAt && i.kind === "bug")) {
      const st = pData.statuses.find((s) => s.id === it.statusId);
      const isClosed = st?.category === "completed" || st?.category === "canceled";
      const slaState = isClosed ? "met" : it.severity === 1 ? "at_risk" : "on_track";
      if (filterState === "open" && isClosed) continue;
      if (filterState === "overdue" && slaState !== "at_risk") continue;
      if (severity && String(it.severity ?? 2) !== severity) continue;
      const dueIso = it.dueDate ? `${it.dueDate}T18:00:00.000Z` : null;
      items.push({
        projectId: pData.project.id,
        projectName: pData.project.name,
        key: it.key,
        title: it.title,
        severity: it.severity ?? 2,
        statusId: it.statusId,
        statusName: st?.name ?? it.statusId,
        responseState: "met",
        resolveState: slaState,
        state: slaState,
        responseDue: dueIso,
        resolveDue: dueIso,
        updatedAt: it.updatedAt,
      });
    }
  }
  return { items, warnings: [] };
}

export function buildSlaReport(state: DemoState, from: string, to: string): SlaReportDto {
  const byProject: SlaReportDto["byProject"] = [];
  const sevMap = new Map<number, { bugs: number; responseMet: number; responseBreached: number; resolveMet: number; resolveBreached: number }>();

  let totalBugs = 0;
  let totalRespMet = 0;
  let totalResMet = 0;
  let totalResBreach = 0;

  for (const pData of Object.values(state.projects)) {
    const bugs = pData.items.filter((i) => !i.archivedAt && i.kind === "bug");
    if (!bugs.length) continue;
    let pRespMet = 0;
    let pResMet = 0;
    let pResBreach = 0;
    for (const b of bugs) {
      const sev = b.severity ?? 2;
      const bucket = sevMap.get(sev) ?? { bugs: 0, responseMet: 0, responseBreached: 0, resolveMet: 0, resolveBreached: 0 };
      bucket.bugs += 1;
      bucket.responseMet += 1;
      pRespMet += 1;
      const done = pData.statuses.find((s) => s.id === b.statusId)?.category === "completed";
      if (done) {
        bucket.resolveMet += 1;
        pResMet += 1;
      } else if (sev === 1) {
        bucket.resolveBreached += 1;
        pResBreach += 1;
      }
      sevMap.set(sev, bucket);
    }
    totalBugs += bugs.length;
    totalRespMet += pRespMet;
    totalResMet += pResMet;
    totalResBreach += pResBreach;
    byProject.push({
      projectId: pData.project.id,
      projectName: pData.project.name,
      bugs: bugs.length,
      responseMet: pRespMet,
      responseBreached: 0,
      resolveMet: pResMet,
      resolveBreached: pResBreach,
    });
  }

  return {
    range: { from, to },
    totals: {
      bugs: totalBugs,
      responseMet: totalRespMet,
      responseBreached: 0,
      resolveMet: totalResMet,
      resolveBreached: totalResBreach,
      responded: totalRespMet,
      resolved: totalResMet,
      avgResponseMinutes: totalBugs > 0 ? 42 : null,
    },
    byProject,
    bySeverity: Array.from(sevMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([severity, counts]) => ({ severity, ...counts })),
  };
}

export function buildSprintBurndown(proj: DemoProjectData, sprintId: string): BurndownResponseDto {
  const members = proj.items.filter((i) => !i.archivedAt && i.sprintId === sprintId);
  const totalItems = members.length;
  const totalPoints = members.reduce((sum, i) => sum + (i.estimatePts ?? 0), 0);
  const doneItems = members.filter((i) => proj.statuses.find((s) => s.id === i.statusId)?.category === "completed").length;
  const donePoints = members
    .filter((i) => proj.statuses.find((s) => s.id === i.statusId)?.category === "completed")
    .reduce((sum, i) => sum + (i.estimatePts ?? 0), 0);

  const days = Array.from({ length: 8 }, (_, idx) => {
    const ratio = idx / 7;
    const remCount = Math.max(totalItems - doneItems, Math.round(totalItems * (1 - ratio * 0.65)));
    const remPts = Math.max(totalPoints - donePoints, Math.round(totalPoints * (1 - ratio * 0.65)));
    return {
      date: isoDay(idx - 4),
      remainingCount: idx === 7 ? totalItems - doneItems : remCount,
      remainingPoints: idx === 7 ? totalPoints - donePoints : remPts,
      idealCount: Number((totalItems * (1 - ratio)).toFixed(1)),
      idealPoints: Number((totalPoints * (1 - ratio)).toFixed(1)),
    };
  });

  return {
    days,
    totals: {
      count: totalItems,
      points: totalPoints,
      missingEstimate: members.filter((i) => i.estimatePts === null).length,
    },
  };
}

export function buildProjectReports(proj: DemoProjectData): {
  velocity: VelocityRowDto[];
  throughput: ThroughputRowDto[];
  distribution: DistributionRowDto[];
} {
  const velocity: VelocityRowDto[] = proj.sprints.map((sp) => {
    const members = proj.items.filter((i) => !i.archivedAt && i.sprintId === sp.id);
    const done = members.filter((i) => proj.statuses.find((s) => s.id === i.statusId)?.category === "completed");
    return {
      sprintId: sp.id,
      committedCount: members.length,
      committedPoints: members.reduce((s, i) => s + (i.estimatePts ?? 0), 0),
      completedCount: done.length,
      completedPoints: done.reduce((s, i) => s + (i.estimatePts ?? 0), 0),
      carriedCount: members.length - done.length,
      missingEstimate: members.filter((i) => i.estimatePts === null).length,
    };
  });

  const throughput: ThroughputRowDto[] = [
    { week: isoDay(-21), completedCount: 3, completedPoints: 11, missingEstimate: 0 },
    { week: isoDay(-14), completedCount: 4, completedPoints: 16, missingEstimate: 0 },
    { week: isoDay(-7), completedCount: 5, completedPoints: 21, missingEstimate: 0 },
    { week: isoDay(0), completedCount: 3, completedPoints: 13, missingEstimate: 0 },
  ];

  const active = proj.items.filter((i) => !i.archivedAt);
  const distribution: DistributionRowDto[] = proj.statuses.map((st) => {
    const bucket = active.filter((i) => i.statusId === st.id);
    return {
      name: st.name,
      count: bucket.length,
      points: bucket.reduce((sum, i) => sum + (i.estimatePts ?? 0), 0),
      missingEstimate: bucket.filter((i) => i.estimatePts === null).length,
    };
  });

  return { velocity, throughput, distribution };
}

export function buildDocsResponse(proj: DemoProjectData, q?: string | null, category?: string | null, moduleId?: string | null): ProjectDocsResponseDto {
  const list = proj.docs
    .filter((d) => !d.archivedAt)
    .filter((d) => (!category ? true : d.category === category))
    .filter((d) => (!moduleId ? true : d.moduleId === moduleId))
    .filter((d) => {
      if (!q?.trim()) return true;
      const needle = q.trim().toLowerCase();
      return d.title.toLowerCase().includes(needle) || d.body.toLowerCase().includes(needle);
    })
    .map((d) => {
      const mod = d.moduleId ? proj.modules.find((m) => m.id === d.moduleId) : null;
      const refs = new Set(Array.from(d.body.matchAll(/#([A-Z][A-Z0-9]+-\d+)/g), (m) => m[1]));
      return {
        id: d.id,
        title: d.title,
        category: d.category,
        moduleId: d.moduleId,
        moduleName: mod?.name ?? null,
        pinned: d.pinned,
        version: d.version,
        excerpt: d.body.replace(/[#>*`\n]+/g, " ").trim().slice(0, 120),
        linkedItemCount: refs.size,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        archivedAt: d.archivedAt,
      };
    });
  return { docs: list, total: list.length };
}

export function buildDocDetail(proj: DemoProjectData, doc: DemoProjectData["docs"][number]): ProjectDocDetailDto {
  const mod = doc.moduleId ? proj.modules.find((m) => m.id === doc.moduleId) : null;
  const refs = Array.from(new Set(Array.from(doc.body.matchAll(/#([A-Z][A-Z0-9]+-\d+)/g), (m) => m[1])));
  const linkedItems = refs
    .map((key) => proj.items.find((i) => i.key === key && !i.archivedAt))
    .filter((i): i is DemoItem => Boolean(i))
    .map((i) => {
      const st = proj.statuses.find((s) => s.id === i.statusId);
      return {
        id: i.id,
        key: i.key,
        title: i.title,
        statusId: i.statusId,
        statusName: st?.name ?? i.statusId,
        kind: i.kind,
        sourceKind: "body" as const,
      };
    });
  return {
    id: doc.id,
    title: doc.title,
    category: doc.category,
    moduleId: doc.moduleId,
    moduleName: mod?.name ?? null,
    module: mod ? { id: mod.id, name: mod.name } : null,
    body: doc.body,
    pinned: doc.pinned,
    version: doc.version,
    excerpt: doc.body.replace(/[#>*`\n]+/g, " ").trim().slice(0, 120),
    linkedItemCount: linkedItems.length,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    archivedAt: doc.archivedAt,
    linkedItems,
    attachments: [],
  };
}

export function buildWorkspaceSearch(state: DemoState, q: string, projectId?: string | null): WorkspaceSearchResponseDto {
  const needle = q.trim().toLowerCase();
  const hits: WorkspaceSearchResponseDto["items"] = [];
  const projects = Object.values(state.projects).filter((p) => (!projectId ? true : p.project.id === projectId));
  for (const pData of projects) {
    const pColor = pData.project.color ?? "#39C5BB";
    for (const it of pData.items.filter((i) => !i.archivedAt)) {
      if (needle && !it.key.toLowerCase().includes(needle) && !it.title.toLowerCase().includes(needle) && !it.body.toLowerCase().includes(needle)) {
        continue;
      }
      hits.push({
        ...projectItemDto(pData, it),
        projectId: pData.project.id,
        projectName: pData.project.name,
        projectColor: pColor,
      });
    }
  }
  return {
    scope: "workspace",
    items: hits.slice(0, 40),
    searchedProjects: projects.length,
    warnings: [],
  };
}
