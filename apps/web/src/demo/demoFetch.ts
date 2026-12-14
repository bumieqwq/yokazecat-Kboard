import { APP_VERSION, type Priority, type ItemKind, type DocCategory, type RoadmapType } from "@kboard/shared";
import type { FetchLike } from "@kboard/api-client";
import { defaultStatuses, isoDay, type DemoItem, type DemoProjectData, type DemoRoadmap } from "./demoSeed";
import {
  buildBoardColumns,
  buildCalendarResponse,
  buildDashboardToday,
  buildDocDetail,
  buildDocsResponse,
  buildGraphResponse,
  buildInboxResponse,
  buildItemDetail,
  buildItemRelations,
  buildModulesResponse,
  buildProjectReports,
  buildRoadmapDetail,
  buildRoadmapSummary,
  buildSlaReport,
  buildSprintBurndown,
  buildWorkspaceRoadmap,
  buildWorkspaceSearch,
  getDemoState,
  listDemoModules,
  projectItemDto,
  saveDemoState,
} from "./demoStore";

function jsonResponse(data: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function problemResponse(status: number, code: string, detail: string): Response {
  return jsonResponse({ type: "about:blank", title: code, status, code, detail }, status);
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (!init?.body || typeof init.body !== "string") return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDemoFetcher(): FetchLike {
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? "GET").toUpperCase();
    const url = new URL(input, "http://demo.local");
    const rawPath = url.pathname;
    const query = url.searchParams;
    const state = getDemoState();

    // 1. Health & Modules
    if (rawPath === "/health" && method === "GET") {
      return jsonResponse({ status: "ok", version: APP_VERSION, uptime: 120 });
    }
    const path = rawPath.replace(/^\/api\/v\d+/, "");
    if (path === "/modules" && method === "GET") {
      return jsonResponse({ modules: listDemoModules() });
    }

    // 2. Workspace-level endpoints
    if (path === "/projects" && method === "GET") {
      const projects = Object.values(state.projects).map((p) => p.project);
      return jsonResponse({ projects });
    }
    if (path === "/projects" && method === "POST") {
      const body = parseBody(init);
      const name = String(body.name ?? "新示例项目").trim() || "新示例项目";
      const slug = String(body.slug ?? `demo-${Date.now().toString(36)}`).trim();
      const keyPrefix = String(body.keyPrefix ?? "DM").trim().toUpperCase().slice(0, 6) || "DM";
      const color = String(body.color ?? "#39C5BB");
      const id = uid("p_demo");
      const now = new Date().toISOString();
      const created: DemoProjectData = {
        project: { id, path: `/demo/${slug}`, name, keyPrefix, color, state: "active", createdAt: now, lastOpenedAt: now },
        nextSeq: 1,
        statuses: defaultStatuses(),
        labels: [],
        modules: [],
        sprints: [],
        releases: [],
        milestones: [],
        items: [],
        relations: [],
        roadmaps: [
          {
            id: uid("rm"),
            name: "默认迭代看板",
            type: "board",
            category: "迭代执行",
            description: "新建项目的默认看板型路线图",
            config: { groupBy: "status", defaultView: "board" },
            autoRule: { enabled: true, includeChildModules: true, priorities: [0, 1, 2, 3, 4] },
            rank: 1,
            manualKeys: [],
            createdAt: now,
            updatedAt: now,
          },
        ],
        docs: [],
        views: [],
        fields: [],
        templates: [],
        automation: [],
        recurring: [],
      };
      state.projects[id] = created;
      saveDemoState();
      return jsonResponse({ project: created.project }, 201);
    }

    if (path === "/dashboard/today" && method === "GET") {
      return jsonResponse(buildDashboardToday(state));
    }
    if (path === "/inbox/bugs" && method === "GET") {
      return jsonResponse(buildInboxResponse(state, query.get("state") ?? "open", query.get("severity"), query.get("projectId")));
    }
    if (path === "/reports/sla" && method === "GET") {
      return jsonResponse(buildSlaReport(state, query.get("from") ?? isoDay(-30), query.get("to") ?? isoDay(0)));
    }
    if (path === "/graph" && method === "GET") {
      return jsonResponse(buildGraphResponse(state, query.get("scope") ?? "workspace", query.get("projectId")));
    }
    if (path === "/graph/links" && method === "GET") {
      return jsonResponse({ links: state.workspaceLinks });
    }
    if (path === "/graph/links" && method === "POST") {
      const body = parseBody(init);
      const link = {
        id: uid("wl"),
        sourceType: (body.sourceType as "project" | "item" | "doc") ?? "item",
        sourceProjectId: String(body.sourceProjectId ?? ""),
        sourceItemKey: typeof body.sourceItemKey === "string" ? body.sourceItemKey : null,
        targetType: (body.targetType as "project" | "item" | "doc") ?? "item",
        targetProjectId: String(body.targetProjectId ?? ""),
        targetItemKey: typeof body.targetItemKey === "string" ? body.targetItemKey : null,
        kind: (body.kind as "blocks" | "relates_to" | "duplicates") ?? "relates_to",
        note: String(body.note ?? ""),
        createdAt: new Date().toISOString(),
      };
      state.workspaceLinks.push(link);
      saveDemoState();
      return jsonResponse({ link }, 201);
    }
    if (path.startsWith("/graph/links/") && method === "DELETE") {
      const linkId = decodeURIComponent(path.slice("/graph/links/".length));
      state.workspaceLinks = state.workspaceLinks.filter((l) => l.id !== linkId);
      saveDemoState();
      return jsonResponse(null, 204);
    }
    if (path === "/calendar" && method === "GET") {
      return jsonResponse(buildCalendarResponse(state, query.get("from") ?? isoDay(-14), query.get("to") ?? isoDay(21), query.get("projectId")));
    }
    if (path === "/roadmaps/workspace" && method === "GET") {
      return jsonResponse(buildWorkspaceRoadmap(state));
    }
    if (path === "/search" && method === "GET") {
      return jsonResponse(buildWorkspaceSearch(state, query.get("q") ?? "", query.get("projectId")));
    }
    if (path === "/notifications" && method === "GET") {
      const unreadCount = state.notifications.filter((n) => !n.readAt).length;
      return jsonResponse({ notifications: state.notifications, unreadCount, total: state.notifications.length });
    }
    if (path === "/notifications/scan" && method === "POST") {
      return jsonResponse({ created: 0, scannedProjects: Object.keys(state.projects).length });
    }
    if (path === "/notifications/read-all" && method === "POST") {
      const now = new Date().toISOString();
      let updated = 0;
      for (const n of state.notifications) {
        if (!n.readAt) {
          n.readAt = now;
          updated += 1;
        }
      }
      saveDemoState();
      return jsonResponse({ updated });
    }
    if (path === "/notifications/clear-read" && method === "POST") {
      const before = state.notifications.length;
      state.notifications = state.notifications.filter((n) => !n.readAt);
      saveDemoState();
      return jsonResponse({ deleted: before - state.notifications.length });
    }
    const ntfRead = /^\/notifications\/([^/]+)\/read$/.exec(path);
    if (ntfRead && method === "POST") {
      const n = state.notifications.find((x) => x.id === decodeURIComponent(ntfRead[1] ?? ""));
      if (n) n.readAt = new Date().toISOString();
      saveDemoState();
      return jsonResponse({ notification: n });
    }
    const ntfDel = /^\/notifications\/([^/]+)$/.exec(path);
    if (ntfDel && method === "DELETE") {
      state.notifications = state.notifications.filter((x) => x.id !== decodeURIComponent(ntfDel[1] ?? ""));
      saveDemoState();
      return jsonResponse(null, 204);
    }

    // MCP / Backups / Vault (read-only showcase or friendly demo notice)
    if (path === "/mcp/tokens" && method === "GET") {
      return jsonResponse({ tokens: [] });
    }
    if (path === "/mcp/changes" && method === "GET") {
      return jsonResponse({ changes: state.agentChanges });
    }
    if (path === "/mcp/audit" && method === "GET") {
      return jsonResponse({
        entries: state.mcpAudit,
        total: state.mcpAudit.length,
        summary: { total: state.mcpAudit.length, okCount: state.mcpAudit.length, errorCount: 0, avgDurationMs: 18 },
      });
    }
    if (path === "/backups/workspace" && method === "GET") {
      return jsonResponse({ backups: [] });
    }
    if (path === "/vault/backups" && method === "GET") {
      return jsonResponse({ backups: [] });
    }
    if (path.startsWith("/backups/") || path.startsWith("/vault/") || path.startsWith("/mcp/tokens")) {
      return problemResponse(400, "DEMO_LOCAL_ONLY", "在线演示模式不支持本地磁盘备份或 MCP 令牌写入，请本地部署体验完整功能");
    }

    // 3. Project-scoped endpoints
    const projMatch = /^\/projects\/([^/]+)(\/.*)?$/.exec(path);
    if (!projMatch) {
      return problemResponse(404, "NOT_FOUND", `演示模式未匹配接口：${method} ${path}`);
    }
    const pid = decodeURIComponent(projMatch[1] ?? "");
    const sub = projMatch[2] ?? "";
    const proj = state.projects[pid];
    if (!proj) {
      return problemResponse(404, "PROJECT_NOT_FOUND", "项目不存在");
    }

    if (sub === "" && method === "GET") {
      return jsonResponse({ project: proj.project });
    }
    if (sub === "" && method === "PATCH") {
      const body = parseBody(init);
      if (typeof body.name === "string") proj.project.name = body.name;
      if (typeof body.color === "string") proj.project.color = body.color;
      saveDemoState();
      return jsonResponse({ project: proj.project });
    }
    if (sub === "/archive" && method === "POST") {
      proj.project.state = proj.project.state === "archived" ? "active" : "archived";
      saveDemoState();
      return jsonResponse({ archived: proj.project.state === "archived" });
    }
    if (sub === "" && method === "DELETE") {
      delete state.projects[pid];
      saveDemoState();
      return jsonResponse({ deleted: true, projectId: pid, vaultBackupName: null });
    }

    // Board & Status Columns
    if (sub === "/board" && method === "GET") {
      return jsonResponse({ columns: buildBoardColumns(proj) });
    }
    if (sub === "/board/columns" && method === "POST") {
      const body = parseBody(init);
      const col = {
        id: uid("st"),
        name: String(body.name ?? "新状态列"),
        category: (body.category as DemoProjectData["statuses"][number]["category"]) ?? "unstarted",
        color: String(body.color ?? "#39C5BB"),
        position: proj.statuses.length,
        wipLimit: typeof body.wipLimit === "number" ? body.wipLimit : null,
        isDefault: false,
      };
      proj.statuses.push(col);
      saveDemoState();
      return jsonResponse({ column: col }, 201);
    }

    // Modules
    if (sub === "/modules" && method === "GET") {
      return jsonResponse(buildModulesResponse(proj));
    }
    if (sub === "/modules" && method === "POST") {
      const body = parseBody(init);
      const now = new Date().toISOString();
      const mod = {
        id: uid("mod"),
        name: String(body.name ?? "新模块"),
        parentId: typeof body.parentId === "string" ? body.parentId : null,
        description: String(body.description ?? ""),
        rank: String(proj.modules.length),
        directItemCount: 0,
        totalItemCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      proj.modules.push(mod);
      saveDemoState();
      return jsonResponse({ module: mod }, 201);
    }
    const modIdMatch = /^\/modules\/([^/]+)$/.exec(sub);
    if (modIdMatch) {
      const modId = decodeURIComponent(modIdMatch[1] ?? "");
      if (method === "PATCH") {
        const mod = proj.modules.find((m) => m.id === modId);
        const body = parseBody(init);
        if (mod) {
          if (typeof body.name === "string") mod.name = body.name;
          if (typeof body.description === "string") mod.description = body.description;
          mod.updatedAt = new Date().toISOString();
          saveDemoState();
        }
        return jsonResponse({ module: mod });
      }
      if (method === "DELETE") {
        proj.modules = proj.modules.filter((m) => m.id !== modId);
        for (const it of proj.items) {
          if (it.moduleId === modId) it.moduleId = null;
        }
        saveDemoState();
        return jsonResponse(null, 204);
      }
    }

    // Items list / search / create / bulk
    if ((sub === "/items" || sub === "/items/search") && method === "GET") {
      const q = (query.get("q") ?? "").trim().toLowerCase();
      const statusId = query.get("statusId");
      const kind = query.get("kind");
      const priority = query.get("priority");
      const moduleId = query.get("moduleId");
      const sprintId = query.get("sprintId");
      const releaseId = query.get("releaseId");
      const includeArchived = query.get("includeArchived") === "true";

      const filtered = proj.items
        .filter((i) => (includeArchived ? true : !i.archivedAt))
        .filter((i) => (!statusId ? true : i.statusId === statusId))
        .filter((i) => (!kind ? true : i.kind === kind))
        .filter((i) => (!priority ? true : String(i.priority) === priority))
        .filter((i) => (!moduleId ? true : i.moduleId === moduleId))
        .filter((i) => (!sprintId ? true : i.sprintId === sprintId))
        .filter((i) => (!releaseId ? true : i.releaseId === releaseId))
        .filter((i) => (!q ? true : i.key.toLowerCase().includes(q) || i.title.toLowerCase().includes(q) || i.body.toLowerCase().includes(q)))
        .map((i) => projectItemDto(proj, i));
      return jsonResponse({ items: filtered, total: filtered.length });
    }

    if (sub === "/items" && method === "POST") {
      const body = parseBody(init);
      const now = new Date().toISOString();
      const key = `${proj.project.keyPrefix}-${proj.nextSeq++}`;
      const newItem: DemoItem = {
        id: uid("it"),
        key,
        title: String(body.title ?? "新条目").trim() || "新条目",
        kind: (body.kind as ItemKind) ?? "task",
        statusId: typeof body.statusId === "string" ? body.statusId : "backlog",
        priority: (typeof body.priority === "number" ? body.priority : 2) as Priority,
        severity: typeof body.severity === "number" ? body.severity : (body.kind === "bug" ? 2 : null),
        body: typeof body.body === "string" ? body.body : "",
        rank: (proj.items.length + 1) * 100,
        version: 1,
        estimatePts: typeof body.estimatePts === "number" ? body.estimatePts : null,
        moduleId: typeof body.moduleId === "string" ? body.moduleId : null,
        sprintId: typeof body.sprintId === "string" ? body.sprintId : null,
        releaseId: typeof body.releaseId === "string" ? body.releaseId : null,
        parentKey: typeof body.parentKey === "string" ? body.parentKey : null,
        labelIds: Array.isArray(body.labelIds) ? body.labelIds.map(String) : [],
        startDate: typeof body.startDate === "string" ? body.startDate : null,
        dueDate: typeof body.dueDate === "string" ? body.dueDate : null,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        modifiedByAgent: false,
        lastAgentActor: null,
        recurringRuleId: null,
        customFieldValues: {},
        comments: [],
        checklist: [],
      };
      proj.items.unshift(newItem);
      saveDemoState();
      return jsonResponse({ item: projectItemDto(proj, newItem) }, 201);
    }

    if (sub === "/items/bulk" && method === "POST") {
      const body = parseBody(init);
      const keys = Array.isArray(body.keys) ? body.keys.map(String) : [];
      const dryRun = body.dryRun !== false;
      const action = String(body.action ?? "");
      const planned = keys.map((k) => {
        const it = proj.items.find((x) => x.key === k);
        return { key: k, before: it?.statusId ?? null, after: body.statusId ?? body.priority ?? action };
      });
      if (!dryRun) {
        for (const k of keys) {
          const it = proj.items.find((x) => x.key === k);
          if (!it) continue;
          if (typeof body.statusId === "string") it.statusId = body.statusId;
          if (typeof body.priority === "number") it.priority = body.priority as Priority;
          if (typeof body.sprintId === "string" || body.sprintId === null) it.sprintId = body.sprintId as string | null;
          if (typeof body.releaseId === "string" || body.releaseId === null) it.releaseId = body.releaseId as string | null;
          if (action === "archive") it.archivedAt = new Date().toISOString();
          it.version += 1;
          it.updatedAt = new Date().toISOString();
        }
        saveDemoState();
      }
      return jsonResponse({ planned, failures: [], updated: dryRun ? 0 : keys.length });
    }

    // Single Item CRUD & sub-resources
    const itemMatch = /^\/items\/([^/]+)(\/.*)?$/.exec(sub);
    if (itemMatch) {
      const key = decodeURIComponent(itemMatch[1] ?? "");
      const itemSub = itemMatch[2] ?? "";
      const item = proj.items.find((i) => i.key === key);
      if (!item) return problemResponse(404, "ITEM_NOT_FOUND", `未找到条目 ${key}`);

      if (itemSub === "" && method === "GET") {
        return jsonResponse({ item: buildItemDetail(proj, item) });
      }
      if (itemSub === "" && method === "PATCH") {
        const body = parseBody(init);
        if (typeof body.title === "string") item.title = body.title;
        if (typeof body.body === "string") item.body = body.body;
        if (typeof body.kind === "string") item.kind = body.kind as ItemKind;
        if (typeof body.statusId === "string") item.statusId = body.statusId;
        if (typeof body.priority === "number") item.priority = body.priority as Priority;
        if (typeof body.severity === "number" || body.severity === null) item.severity = body.severity as number | null;
        if (typeof body.estimatePts === "number" || body.estimatePts === null) item.estimatePts = body.estimatePts as number | null;
        if (typeof body.moduleId === "string" || body.moduleId === null) item.moduleId = body.moduleId as string | null;
        if (typeof body.sprintId === "string" || body.sprintId === null) item.sprintId = body.sprintId as string | null;
        if (typeof body.releaseId === "string" || body.releaseId === null) item.releaseId = body.releaseId as string | null;
        if (typeof body.startDate === "string" || body.startDate === null) item.startDate = body.startDate as string | null;
        if (typeof body.dueDate === "string" || body.dueDate === null) item.dueDate = body.dueDate as string | null;
        if (body.fields && typeof body.fields === "object") {
          item.customFieldValues = { ...item.customFieldValues, ...(body.fields as Record<string, string>) };
        }
        item.version += 1;
        item.updatedAt = new Date().toISOString();
        saveDemoState();
        return jsonResponse({ item: buildItemDetail(proj, item) });
      }
      if (itemSub === "/move" && method === "POST") {
        const body = parseBody(init);
        if (typeof body.statusId === "string") item.statusId = body.statusId;
        if (typeof body.rank === "number") item.rank = body.rank;
        item.version += 1;
        item.updatedAt = new Date().toISOString();
        saveDemoState();
        return jsonResponse({ item: projectItemDto(proj, item) });
      }
      if ((itemSub === "/archive" && method === "POST") || (itemSub === "" && method === "DELETE")) {
        item.archivedAt = new Date().toISOString();
        item.updatedAt = item.archivedAt;
        saveDemoState();
        return jsonResponse({ archived: true });
      }
      if (itemSub === "/comments" && method === "GET") {
        return jsonResponse({ comments: item.comments });
      }
      if (itemSub === "/comments" && method === "POST") {
        const body = parseBody(init);
        const now = new Date().toISOString();
        const comment = { id: uid("cm"), body: String(body.body ?? ""), createdAt: now, updatedAt: now };
        item.comments.push(comment);
        saveDemoState();
        return jsonResponse({ comment }, 201);
      }
      if (itemSub === "/checklist" && method === "GET") {
        return jsonResponse({ checklist: item.checklist });
      }
      if (itemSub === "/checklist" && method === "POST") {
        const body = parseBody(init);
        const entry = { id: uid("ck"), content: String(body.content ?? body.text ?? ""), done: false, position: item.checklist.length };
        item.checklist.push(entry);
        saveDemoState();
        return jsonResponse({ entry }, 201);
      }
      const ckMatch = /^\/checklist\/([^/]+)$/.exec(itemSub);
      if (ckMatch) {
        const entryId = decodeURIComponent(ckMatch[1] ?? "");
        if (method === "PATCH") {
          const entry = item.checklist.find((c) => c.id === entryId);
          const body = parseBody(init);
          if (entry) {
            if (typeof body.done === "boolean") entry.done = body.done;
            if (typeof body.content === "string") entry.content = body.content;
            saveDemoState();
          }
          return jsonResponse({ entry });
        }
        if (method === "DELETE") {
          item.checklist = item.checklist.filter((c) => c.id !== entryId);
          saveDemoState();
          return jsonResponse(null, 204);
        }
      }
      if (itemSub === "/labels" && method === "POST") {
        const body = parseBody(init);
        const name = String(body.name ?? "").trim();
        let label = proj.labels.find((l) => l.name === name);
        if (!label && name) {
          label = { id: uid("lbl"), name, color: String(body.color ?? "#39C5BB") };
          proj.labels.push(label);
        }
        if (label && !item.labelIds.includes(label.id)) item.labelIds.push(label.id);
        saveDemoState();
        return jsonResponse({ labels: proj.labels.filter((l) => item.labelIds.includes(l.id)) });
      }
      if (itemSub === "/relations" && method === "GET") {
        return jsonResponse({ relations: buildItemRelations(proj, item) });
      }
      if (itemSub === "/relations" && method === "POST") {
        const body = parseBody(init);
        const targetKey = String(body.targetKey ?? "");
        const rel = {
          id: uid("rel"),
          kind: (body.kind as "blocks" | "relates_to" | "duplicates") ?? "relates_to",
          sourceKey: item.key,
          targetKey,
          note: String(body.note ?? ""),
          createdAt: new Date().toISOString(),
        };
        proj.relations.push(rel);
        saveDemoState();
        return jsonResponse({ relation: rel }, 201);
      }
      const relDel = /^\/relations\/([^/]+)$/.exec(itemSub);
      if (relDel && method === "DELETE") {
        proj.relations = proj.relations.filter((r) => r.id !== decodeURIComponent(relDel[1] ?? ""));
        saveDemoState();
        return jsonResponse(null, 204);
      }
      if (itemSub === "/activity" && method === "GET") {
        return jsonResponse({ activities: [] });
      }
      if (itemSub === "/references" && method === "GET") {
        return jsonResponse({ outgoing: [], incoming: [] });
      }
      if (itemSub === "/commits" && method === "GET") {
        return jsonResponse({ commits: [] });
      }
      if (itemSub === "/attachments" && method === "GET") {
        return jsonResponse({ attachments: [] });
      }
    }

    // Roadmaps
    if (sub === "/roadmaps" && method === "GET") {
      const roadmaps = proj.roadmaps.map((r) => buildRoadmapSummary(proj, r));
      const catCounts = new Map<string, number>();
      for (const r of roadmaps) catCounts.set(r.category, (catCounts.get(r.category) ?? 0) + 1);
      return jsonResponse({
        roadmaps,
        total: roadmaps.length,
        categories: Array.from(catCounts.entries()).map(([name, count]) => ({ name, count })),
      });
    }
    if (sub === "/roadmaps" && method === "POST") {
      const body = parseBody(init);
      const now = new Date().toISOString();
      const rm: DemoRoadmap = {
        id: uid("rm"),
        name: String(body.name ?? "新路线图"),
        type: (body.type as RoadmapType) ?? "board",
        category: String(body.category ?? "默认"),
        description: String(body.description ?? ""),
        config: (body.type === "timeline" ? { zoom: "month", showMilestones: true, showBlockers: true } : { groupBy: "status", defaultView: "board" }),
        autoRule: (body.autoRule as DemoRoadmap["autoRule"]) ?? null,
        rank: proj.roadmaps.length + 1,
        manualKeys: [],
        createdAt: now,
        updatedAt: now,
      };
      proj.roadmaps.push(rm);
      saveDemoState();
      return jsonResponse({ roadmap: buildRoadmapSummary(proj, rm) }, 201);
    }
    const rmMatch = /^\/roadmaps\/([^/]+)(\/.*)?$/.exec(sub);
    if (rmMatch) {
      const rmId = decodeURIComponent(rmMatch[1] ?? "");
      const rmSub = rmMatch[2] ?? "";
      const rm = proj.roadmaps.find((r) => r.id === rmId);
      if (!rm) return problemResponse(404, "NOT_FOUND", "路线图不存在");
      if (rmSub === "" && method === "GET") return jsonResponse(buildRoadmapDetail(proj, rm));
      if (rmSub === "" && method === "PATCH") {
        const body = parseBody(init);
        if (typeof body.name === "string") rm.name = body.name;
        if (typeof body.category === "string") rm.category = body.category;
        if (typeof body.description === "string") rm.description = body.description;
        if (body.config && typeof body.config === "object") rm.config = { ...rm.config, ...(body.config as Record<string, unknown>) };
        if (body.autoRule !== undefined) rm.autoRule = body.autoRule as DemoRoadmap["autoRule"];
        rm.updatedAt = new Date().toISOString();
        saveDemoState();
        return jsonResponse({ roadmap: buildRoadmapSummary(proj, rm) });
      }
      if (rmSub === "" && method === "DELETE") {
        proj.roadmaps = proj.roadmaps.filter((r) => r.id !== rmId);
        saveDemoState();
        return jsonResponse(null, 204);
      }
      if (rmSub === "/items" && method === "POST") {
        const body = parseBody(init);
        const keys = Array.isArray(body.keys) ? body.keys.map(String) : [];
        let added = 0;
        for (const k of keys) {
          if (!rm.manualKeys.includes(k)) {
            rm.manualKeys.push(k);
            added += 1;
          }
        }
        saveDemoState();
        return jsonResponse({ added, skipped: keys.length - added });
      }
      const rmItemDel = /^\/items\/([^/]+)$/.exec(rmSub);
      if (rmItemDel && method === "DELETE") {
        const k = decodeURIComponent(rmItemDel[1] ?? "");
        rm.manualKeys = rm.manualKeys.filter((x) => x !== k);
        saveDemoState();
        return jsonResponse(null, 204);
      }
    }

    // Docs
    if (sub === "/docs" && method === "GET") {
      return jsonResponse(buildDocsResponse(proj, query.get("q"), query.get("category"), query.get("moduleId")));
    }
    if (sub === "/docs" && method === "POST") {
      const body = parseBody(init);
      const now = new Date().toISOString();
      const doc = {
        id: uid("doc"),
        title: String(body.title ?? "未命名文档"),
        category: (body.category as DocCategory) ?? "note",
        moduleId: typeof body.moduleId === "string" ? body.moduleId : null,
        body: String(body.body ?? ""),
        pinned: Boolean(body.pinned),
        version: 1,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
      proj.docs.unshift(doc);
      saveDemoState();
      return jsonResponse({ doc: buildDocDetail(proj, doc) }, 201);
    }
    const docMatch = /^\/docs\/([^/]+)(\/.*)?$/.exec(sub);
    if (docMatch) {
      const docId = decodeURIComponent(docMatch[1] ?? "");
      const docSub = docMatch[2] ?? "";
      const doc = proj.docs.find((d) => d.id === docId);
      if (!doc) return problemResponse(404, "NOT_FOUND", "文档不存在");
      if (docSub === "" && method === "GET") return jsonResponse({ doc: buildDocDetail(proj, doc) });
      if (docSub === "" && method === "PATCH") {
        const body = parseBody(init);
        if (typeof body.title === "string") doc.title = body.title;
        if (typeof body.body === "string") doc.body = body.body;
        if (typeof body.category === "string") doc.category = body.category as DocCategory;
        if (typeof body.moduleId === "string" || body.moduleId === null) doc.moduleId = body.moduleId as string | null;
        if (typeof body.pinned === "boolean") doc.pinned = body.pinned;
        doc.version += 1;
        doc.updatedAt = new Date().toISOString();
        saveDemoState();
        return jsonResponse({ doc: buildDocDetail(proj, doc) });
      }
      if (docSub === "" && method === "DELETE") {
        proj.docs = proj.docs.filter((d) => d.id !== docId);
        saveDemoState();
        return jsonResponse(null, 204);
      }
    }

    // Sprints, Releases, Milestones, Calendar, Reports, Trash, Labels, Views, Settings
    if (sub === "/calendar" && method === "GET") {
      return jsonResponse(buildCalendarResponse(state, query.get("from") ?? isoDay(-14), query.get("to") ?? isoDay(21), pid));
    }
    if (sub === "/sprints" && method === "GET") {
      return jsonResponse({ sprints: proj.sprints });
    }
    const burndownMatch = /^\/sprints\/([^/]+)\/burndown$/.exec(sub);
    if (burndownMatch && method === "GET") {
      return jsonResponse(buildSprintBurndown(proj, decodeURIComponent(burndownMatch[1] ?? "")));
    }
    if (sub === "/releases" && method === "GET") {
      return jsonResponse({ releases: proj.releases });
    }
    const changelogMatch = /^\/releases\/([^/]+)\/changelog$/.exec(sub);
    if (changelogMatch && method === "GET") {
      const relId = decodeURIComponent(changelogMatch[1] ?? "");
      const relItems = proj.items.filter((i) => !i.archivedAt && i.releaseId === relId).map((i) => projectItemDto(proj, i));
      return jsonResponse({
        groups: {
          features: relItems.filter((i) => i.kind === "feature" || i.kind === "story"),
          fixes: relItems.filter((i) => i.kind === "bug"),
          others: relItems.filter((i) => i.kind !== "feature" && i.kind !== "story" && i.kind !== "bug"),
        },
      });
    }
    if (sub === "/milestones" && method === "GET") {
      return jsonResponse({ milestones: proj.milestones });
    }
    if (sub === "/reports/velocity" && method === "GET") {
      return jsonResponse({ sprints: buildProjectReports(proj).velocity });
    }
    if (sub === "/reports/throughput" && method === "GET") {
      return jsonResponse({ weeks: buildProjectReports(proj).throughput });
    }
    if (sub === "/reports/distribution" && method === "GET") {
      return jsonResponse({ rows: buildProjectReports(proj).distribution });
    }
    if (sub === "/trash" && method === "GET") {
      const trashed = proj.items
        .filter((i) => Boolean(i.archivedAt))
        .map((i) => ({
          ...projectItemDto(proj, i),
          archivedAt: i.archivedAt ?? i.updatedAt,
        }));
      return jsonResponse({ items: trashed });
    }
    const trashRestore = /^\/trash\/([^/]+)\/restore$/.exec(sub);
    if (trashRestore && method === "POST") {
      const it = proj.items.find((x) => x.key === decodeURIComponent(trashRestore[1] ?? ""));
      if (it) {
        it.archivedAt = null;
        it.updatedAt = new Date().toISOString();
        saveDemoState();
      }
      return jsonResponse({ item: it ? projectItemDto(proj, it) : null });
    }
    if (sub === "/labels" && method === "GET") return jsonResponse({ labels: proj.labels });
    if (sub === "/views" && method === "GET") return jsonResponse({ views: proj.views });
    if (sub === "/views" && method === "POST") {
      const body = parseBody(init);
      const view = { id: uid("vw"), name: String(body.name ?? "新视图"), query: (body.query as Record<string, unknown>) ?? {}, createdAt: new Date().toISOString() };
      proj.views.push(view);
      saveDemoState();
      return jsonResponse({ view }, 201);
    }
    const vwDel = /^\/views\/([^/]+)$/.exec(sub);
    if (vwDel && method === "DELETE") {
      proj.views = proj.views.filter((v) => v.id !== decodeURIComponent(vwDel[1] ?? ""));
      saveDemoState();
      return jsonResponse(null, 204);
    }
    if (sub === "/fields" && method === "GET") return jsonResponse({ fields: proj.fields });
    if (sub === "/templates" && method === "GET") return jsonResponse({ templates: proj.templates });
    if (sub === "/automation" && method === "GET") return jsonResponse({ rules: proj.automation });
    if (sub === "/recurring" && method === "GET") return jsonResponse({ rules: proj.recurring });
    if (sub === "/backups" && method === "GET") return jsonResponse({ backups: [] });
    if (sub === "/github/config" && method === "GET") {
      return jsonResponse({ config: { enabled: false, repo: "", hasToken: false, lastSyncAt: null } });
    }
    if (sub === "/github/logs" && method === "GET") return jsonResponse({ logs: [] });
    if (sub === "/git/status" && method === "GET") return jsonResponse({ connected: false, repoPath: null, commitsCount: 0 });

    if (method !== "GET") {
      return problemResponse(400, "DEMO_LOCAL_ONLY", "在线演示模式暂不支持该本地管理操作，请本地部署体验完整功能");
    }
    return jsonResponse({});
  };
}
