import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { GraphResponseDto } from "@kboard/shared";
import { openDatabase } from "./infra/database.js";
import { createApp } from "./app.js";

const dirs: string[] = [];

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), "kboard-graph-"));
  dirs.push(dir);
  const db = openDatabase(join(dir, "registry.db"));
  const app = createApp({ registry: db, workspaceRoot: dir, logger: false });
  return { dir, db, app };
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("mod.graph 跨项目 3D 星图聚合接口", () => {
  it("聚合项目节点、父子任务、同项目与跨项目 #KEY 引用，并默认隐藏归档项目与归档任务", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const p1 = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "星图核心", slug: "graph-core", keyPrefix: "CORE", color: "#39C5BB" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const p2 = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "星图扩展", slug: "graph-ext", keyPrefix: "EXT", color: "#5B8DEF" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const pArchived = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "历史归档项目", slug: "graph-old", keyPrefix: "OLD", color: "#8A8F98" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const parentKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p1}/items`,
          payload: { title: "构建星图聚合引擎", kind: "feature", statusId: "started", priority: 2 },
        })
      ).json<{ item: { key: string } }>().item.key;

      const childKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p1}/items`,
          payload: {
            title: "补齐引用边解析",
            kind: "task",
            statusId: "unstarted",
            parentKey,
          },
        })
      ).json<{ item: { key: string } }>().item.key;

      const archivedItemKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p1}/items`,
          payload: { title: "废弃方案草稿", kind: "doc", statusId: "backlog" },
        })
      ).json<{ item: { key: string } }>().item.key;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${p1}/items/${archivedItemKey}/archive`,
      });

      const extItemKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p2}/items`,
          payload: {
            title: "接入主干星图数据",
            kind: "story",
            statusId: "started",
            body: `强依赖主项目 #${parentKey} 与自身同级说明`,
          },
        })
      ).json<{ item: { key: string } }>().item.key;

      const extRefKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${p2}/items`,
          payload: {
            title: "联调验证",
            kind: "task",
            body: `关联 #${extItemKey}`,
          },
        })
      ).json<{ item: { key: string } }>().item.key;

      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pArchived}/items`,
        payload: { title: "旧任务", kind: "chore" },
      });
      await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pArchived}/archive`,
      });

      // 1. 默认全局总览：不含已归档项目与已归档任务
      const resDefault = await app.inject({ method: "GET", url: "/api/v1/graph?refresh=1" });
      expect(resDefault.statusCode).toBe(200);
      const bodyDefault = resDefault.json<GraphResponseDto>();
      expect(bodyDefault.scope).toBe("workspace");
      expect(bodyDefault.projects.map((p) => p.id)).toEqual([p1, p2]);
      expect(bodyDefault.stats.archivedProjectCount).toBe(1);
      expect(bodyDefault.stats.archivedItemCount).toBe(1);

      const nodeIdsDefault = new Set(bodyDefault.nodes.map((n) => n.id));
      expect(nodeIdsDefault.has(`project:${p1}`)).toBe(true);
      expect(nodeIdsDefault.has(`project:${p2}`)).toBe(true);
      expect(nodeIdsDefault.has(`project:${pArchived}`)).toBe(false);
      expect(nodeIdsDefault.has(`item:${p1}:${archivedItemKey}`)).toBe(false);

      // 校验隶属边、父子边、同项目引用边、跨项目引用边及项目关联边
      expect(
        bodyDefault.edges.some(
          (e) => e.kind === "belongs_to" && e.source === `project:${p1}` && e.target === `item:${p1}:${parentKey}`,
        ),
      ).toBe(true);
      expect(
        bodyDefault.edges.some(
          (e) => e.kind === "parent_child" && e.source === `item:${p1}:${parentKey}` && e.target === `item:${p1}:${childKey}`,
        ),
      ).toBe(true);
      expect(
        bodyDefault.edges.some(
          (e) => e.kind === "reference" && e.source === `item:${p2}:${extRefKey}` && e.target === `item:${p2}:${extItemKey}`,
        ),
      ).toBe(true);
      expect(
        bodyDefault.edges.some(
          (e) => e.kind === "reference" && e.source === `item:${p2}:${extItemKey}` && e.target === `item:${p1}:${parentKey}`,
        ),
      ).toBe(true);
      expect(bodyDefault.edges.some((e) => e.kind === "project_related")).toBe(true);

      // 2. 开启显示已归档：同时包含归档项目和归档任务
      const resArchived = await app.inject({
        method: "GET",
        url: "/api/v1/graph?includeArchived=1&refresh=1",
      });
      expect(resArchived.statusCode).toBe(200);
      const bodyArchived = resArchived.json<GraphResponseDto>();
      const nodeIdsArchived = new Set(bodyArchived.nodes.map((n) => n.id));
      expect(nodeIdsArchived.has(`project:${pArchived}`)).toBe(true);
      expect(nodeIdsArchived.has(`item:${p1}:${archivedItemKey}`)).toBe(true);
      const archivedItemNode = bodyArchived.nodes.find((n) => n.id === `item:${p1}:${archivedItemKey}`);
      expect(archivedItemNode?.archived).toBe(true);

      // 3. 单项目模式：仅返回指定项目节点与元数据
      const resSingle = await app.inject({
        method: "GET",
        url: `/api/v1/graph?projectId=${p1}&refresh=1`,
      });
      expect(resSingle.statusCode).toBe(200);
      const bodySingle = resSingle.json<GraphResponseDto>();
      expect(bodySingle.scope).toBe("project");
      expect(bodySingle.projects).toHaveLength(1);
      expect(bodySingle.projects[0]?.id).toBe(p1);
      expect(bodySingle.nodes.every((n) => n.projectId === p1)).toBe(true);
      expect(bodySingle.edges.every((e) => e.kind !== "project_related")).toBe(true);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("v3.1.0 星图快照聚合模块名、起止排期、路线图归属（含动态规则）与文档节点及 doc_link 边", async () => {
    const { db, app } = createFixture();
    await app.ready();
    try {
      const pid = (
        await app.inject({
          method: "POST",
          url: "/api/v1/projects",
          payload: { name: "全景拓扑", slug: "graph-v31", keyPrefix: "TOP", color: "#39C5BB" },
        })
      ).json<{ project: { id: string } }>().project.id;

      const modId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/modules`,
          payload: { name: "调度核心" },
        })
      ).json<{ module: { id: string } }>().module.id;

      const itemKey = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/items`,
          payload: {
            title: "实现跨项目甘特图",
            kind: "feature",
            statusId: "started",
            priority: 1,
            moduleId: modId,
            startDate: "2026-12-01",
            dueDate: "2026-12-10",
          },
        })
      ).json<{ item: { key: string } }>().item.key;

      // 创建手工路线图并加入该工作项
      const manualRmId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/roadmaps`,
          payload: { name: "手工排期路线图", type: "timeline" },
        })
      ).json<{ roadmap: { id: string } }>().roadmap.id;
      const addManualRes = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${pid}/roadmaps/${manualRmId}/items`,
        payload: { keys: [itemKey] },
      });
      expect(addManualRes.statusCode).toBe(200);

      // 创建动态规则路线图（匹配 priority=1）
      const autoRmId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/roadmaps`,
          payload: {
            name: "高优追踪看板",
            type: "board",
            autoRule: { enabled: true, priorities: [1] },
          },
        })
      ).json<{ roadmap: { id: string } }>().roadmap.id;

      // 创建引用 #itemKey 的 ADR 文档
      const docId = (
        await app.inject({
          method: "POST",
          url: `/api/v1/projects/${pid}/docs`,
          payload: {
            title: "ADR-010 路线图统一架构",
            category: "adr",
            moduleId: modId,
            body: `核心任务见 #${itemKey}`,
            pinned: true,
          },
        })
      ).json<{ doc: { id: string } }>().doc.id;

      const res = await app.inject({
        method: "GET",
        url: `/api/v1/graph?projectId=${pid}&refresh=1`,
      });
      expect(res.statusCode).toBe(200);
      const graph = res.json<GraphResponseDto>();

      expect(graph.stats.docCount).toBe(1);
      expect(graph.projects[0]?.docCount).toBe(1);
      expect(graph.projects[0]?.roadmaps?.map((r) => r.id).sort()).toEqual([autoRmId, manualRmId].sort());

      const itemNode = graph.nodes.find((n) => n.id === `item:${pid}:${itemKey}`);
      expect(itemNode?.nodeType).toBe("item");
      if (itemNode?.nodeType === "item") {
        expect(itemNode.startDate).toBe("2026-12-01");
        expect(itemNode.dueDate).toBe("2026-12-10");
        expect(itemNode.moduleId).toBe(modId);
        expect(itemNode.moduleName).toBe("调度核心");
        expect(itemNode.roadmapIds?.slice().sort()).toEqual([autoRmId, manualRmId].sort());
        expect(itemNode.linkedDocCount).toBe(1);
      }

      const docNode = graph.nodes.find((n) => n.id === `doc:${pid}:${docId}`);
      expect(docNode?.nodeType).toBe("doc");
      if (docNode?.nodeType === "doc") {
        expect(docNode.title).toBe("ADR-010 路线图统一架构");
        expect(docNode.category).toBe("adr");
        expect(docNode.moduleName).toBe("调度核心");
        expect(docNode.linkedItemCount).toBe(1);
      }

      expect(
        graph.edges.some(
          (e) => e.kind === "doc_link" && e.source === `doc:${pid}:${docId}` && e.target === `item:${pid}:${itemKey}`,
        ),
      ).toBe(true);
    } finally {
      await app.close();
      db.close();
    }
  });
});
