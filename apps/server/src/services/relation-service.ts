import {
  DomainError,
  type CreateItemRelationInput,
  type CreateWorkspaceLinkInput,
  type ExplicitItemRelationKind,
  type ExplicitRelationDto,
  type WorkspaceLinkDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { ActivityRepo } from "../repos/activity-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { RelationRepo } from "../repos/relation-repo.js";
import { activityActor, type Actor } from "../types/actor.js";

const DEFAULT_ACTOR: Actor = { type: "user" };

function isUnfinishedStatus(category: string): boolean {
  return category !== "completed" && category !== "canceled";
}

function itemNodeKey(projectId: string, key: string): string {
  return `${projectId}::${key}`;
}

/** 显式关系领域服务：统一校验防自环、去重、阻塞/项目依赖环路检测、活动审计与实时广播。 */
export class RelationService {
  public constructor(
    private readonly repo: RelationRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly activities: ActivityRepo,
    private readonly bus: EventBus,
    private readonly clock: Clock,
  ) {}

  private requireProjectMeta(projectId: string): {
    id: string;
    name: string;
    color: string;
    archived: boolean;
  } {
    const rec = this.registry.get(projectId);
    if (!rec || rec.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", `项目 ${projectId} 不存在`, { field: "projectId" });
    }
    const opened = this.store.openByPathSync(rec.path);
    return {
      id: rec.id,
      name: rec.name,
      color: opened.manifest.color || "#39C5BB",
      archived: rec.state === "archived",
    };
  }

  private assertNoItemBlockCycle(
    sourceProjectId: string,
    sourceKey: string,
    targetProjectId: string,
    targetKey: string,
  ): void {
    // 若添加 source -> target 后，存在从 target 出发可达 source 的 blocks 路径，则形成环路
    const start = itemNodeKey(targetProjectId, targetKey);
    const goal = itemNodeKey(sourceProjectId, sourceKey);
    if (start === goal) {
      throw new DomainError("RELATION_CYCLE", "不能将条目与自身建立阻塞关系", {
        field: "targetKey",
      });
    }

    const adj = new Map<string, string[]>();
    const pushEdge = (from: string, to: string): void => {
      const list = adj.get(from);
      if (list) list.push(to);
      else adj.set(from, [to]);
    };

    const wsLinks = this.repo.listWorkspaceLinks();
    const projectIdsToLoad = new Set<string>([sourceProjectId, targetProjectId]);
    for (const link of wsLinks) {
      if (link.kind !== "blocks" || link.sourceType !== "item" || link.targetType !== "item") continue;
      if (!link.sourceItemKey || !link.targetItemKey) continue;
      pushEdge(
        itemNodeKey(link.sourceProjectId, link.sourceItemKey),
        itemNodeKey(link.targetProjectId, link.targetItemKey),
      );
      projectIdsToLoad.add(link.sourceProjectId);
      projectIdsToLoad.add(link.targetProjectId);
    }

    for (const pid of projectIdsToLoad) {
      const rec = this.registry.get(pid);
      if (!rec || rec.state === "missing") continue;
      try {
        for (const pair of this.repo.listProjectBlockPairs(pid)) {
          pushEdge(itemNodeKey(pid, pair.sourceKey), itemNodeKey(pid, pair.targetKey));
        }
      } catch {
        // 忽略损坏或不可读项目库
      }
    }

    const queue: string[] = [start];
    const visited = new Set<string>([start]);
    while (queue.length > 0) {
      const curr = queue.shift();
      if (!curr) continue;
      for (const next of adj.get(curr) ?? []) {
        if (next === goal) {
          throw new DomainError("RELATION_CYCLE", "检测到循环阻塞关系，无法建立该阻塞连线", {
            field: "targetKey",
          });
        }
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
  }

  private assertNoProjectDependsCycle(sourceProjectId: string, targetProjectId: string): void {
    if (sourceProjectId === targetProjectId) {
      throw new DomainError("RELATION_CYCLE", "不能将项目与自身建立依赖关系", {
        field: "targetProjectId",
      });
    }
    const adj = new Map<string, string[]>();
    for (const link of this.repo.listWorkspaceLinks()) {
      if (link.kind !== "project_depends" || link.sourceType !== "project" || link.targetType !== "project") {
        continue;
      }
      const list = adj.get(link.sourceProjectId);
      if (list) list.push(link.targetProjectId);
      else adj.set(link.sourceProjectId, [link.targetProjectId]);
    }

    const queue: string[] = [targetProjectId];
    const visited = new Set<string>([targetProjectId]);
    while (queue.length > 0) {
      const curr = queue.shift();
      if (!curr) continue;
      for (const next of adj.get(curr) ?? []) {
        if (next === sourceProjectId) {
          throw new DomainError("RELATION_CYCLE", "检测到循环项目依赖，无法建立该连线", {
            field: "targetProjectId",
          });
        }
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
  }

  public listItemRelations(
    projectId: string,
    key: string,
  ): { relations: ExplicitRelationDto[]; blockedByCount: number } {
    const projectMeta = this.requireProjectMeta(projectId);
    const localRows = this.repo.listProjectItemRelationsForItem(projectId, key);
    const relations: ExplicitRelationDto[] = localRows.map((row) => ({
      id: row.id,
      scope: "project",
      kind: row.kind,
      direction: row.direction,
      note: row.note,
      createdAt: row.createdAt,
      peer: {
        projectId: projectMeta.id,
        projectName: projectMeta.name,
        projectColor: projectMeta.color,
        key: row.peerKey,
        title: row.peerTitle,
        kind: row.peerKind,
        statusId: row.peerStatusId,
        statusName: row.peerStatusName,
        statusCategory: row.peerStatusCategory,
        archived: projectMeta.archived || row.peerArchived,
      },
    }));

    const wsRows = this.repo.listWorkspaceLinksForItem(projectId, key);
    for (const link of wsRows) {
      if (link.kind === "project_depends") continue;
      const isOutgoing =
        link.sourceType === "item" &&
        link.sourceProjectId === projectId &&
        link.sourceItemKey === key;
      const peerProjectId = isOutgoing ? link.targetProjectId : link.sourceProjectId;
      const peerKey = isOutgoing ? link.targetItemKey : link.sourceItemKey;
      if (!peerKey) continue;
      try {
        const peerProject = this.requireProjectMeta(peerProjectId);
        const peerItem = this.repo.findItemByKey(peerProjectId, peerKey);
        if (!peerItem) continue;
        relations.push({
          id: link.id,
          scope: "workspace",
          kind: link.kind as ExplicitItemRelationKind,
          direction: isOutgoing ? "outgoing" : "incoming",
          note: link.note,
          createdAt: link.createdAt,
          peer: {
            projectId: peerProject.id,
            projectName: peerProject.name,
            projectColor: peerProject.color,
            key: peerItem.key,
            title: peerItem.title,
            kind: peerItem.kind,
            statusId: peerItem.statusId,
            statusName: peerItem.statusName,
            statusCategory: peerItem.statusCategory,
            archived: peerProject.archived || peerItem.archived,
          },
        });
      } catch {
        // 忽略已删除或损坏的对端项目
      }
    }

    let blockedByCount = 0;
    for (const rel of relations) {
      if (
        rel.kind === "blocks" &&
        rel.direction === "incoming" &&
        !rel.peer.archived &&
        isUnfinishedStatus(rel.peer.statusCategory)
      ) {
        blockedByCount += 1;
      }
    }

    return { relations, blockedByCount };
  }

  public createItemRelation(
    projectId: string,
    key: string,
    input: CreateItemRelationInput,
    actor: Actor = DEFAULT_ACTOR,
  ): ExplicitRelationDto {
    const targetProjectId = input.targetProjectId ?? projectId;
    const isIncoming = input.direction === "incoming";
    const sourcePid = isIncoming ? targetProjectId : projectId;
    const sourceKey = isIncoming ? input.targetKey : key;
    const targetPid = isIncoming ? projectId : targetProjectId;
    const targetKey = isIncoming ? key : input.targetKey;
    const note = input.note ?? "";
    const now = this.clock.now().toISOString();

    if (sourcePid === targetPid) {
      const projectMeta = this.requireProjectMeta(sourcePid);
      if (input.kind === "blocks") {
        this.assertNoItemBlockCycle(sourcePid, sourceKey, targetPid, targetKey);
      }
      const created = this.repo.createProjectItemRelation(
        sourcePid,
        { sourceKey, targetKey, kind: input.kind, note, now },
        (db, sourceItemId, _targetItemId, relationId) => {
          const act = activityActor(actor);
          this.activities.append(db, {
            projectId: sourcePid,
            itemId: sourceItemId,
            actorType: act.actorType,
            actorId: act.actorId,
            verb: "relation.created",
            data: { relationId, kind: input.kind, sourceKey, targetKey },
            createdAt: now,
          });
        },
      );
      this.bus.publish({
        projectId: sourcePid,
        kind: "item.updated",
        entityId: created.sourceItemId,
        data: { key: sourceKey, targetKey, relationId: created.id, action: "relation_created" },
      });

      const peerKey = isIncoming ? sourceKey : targetKey;
      const peerItem = this.repo.findItemByKey(sourcePid, peerKey);
      if (!peerItem) {
        throw new DomainError("ITEM_NOT_FOUND", `条目 ${peerKey} 不存在`, { field: "targetKey" });
      }
      return {
        id: created.id,
        scope: "project",
        kind: created.kind,
        direction: isIncoming ? "incoming" : "outgoing",
        note: created.note,
        createdAt: created.createdAt,
        peer: {
          projectId: projectMeta.id,
          projectName: projectMeta.name,
          projectColor: projectMeta.color,
          key: peerItem.key,
          title: peerItem.title,
          kind: peerItem.kind,
          statusId: peerItem.statusId,
          statusName: peerItem.statusName,
          statusCategory: peerItem.statusCategory,
          archived: projectMeta.archived || peerItem.archived,
        },
      };
    }

    // 跨项目条目显式关系
    const link = this.createWorkspaceLink(
      {
        sourceType: "item",
        sourceProjectId: sourcePid,
        sourceItemKey: sourceKey,
        targetType: "item",
        targetProjectId: targetPid,
        targetItemKey: targetKey,
        kind: input.kind,
        ...(note ? { note } : {}),
      },
      actor,
    );

    const peerPid = isIncoming ? sourcePid : targetPid;
    const peerKey = isIncoming ? sourceKey : targetKey;
    const peerProject = this.requireProjectMeta(peerPid);
    const peerItem = this.repo.findItemByKey(peerPid, peerKey);
    if (!peerItem) {
      throw new DomainError("ITEM_NOT_FOUND", `条目 ${peerKey} 不存在`, { field: "targetKey" });
    }
    return {
      id: link.id,
      scope: "workspace",
      kind: input.kind,
      direction: isIncoming ? "incoming" : "outgoing",
      note: link.note,
      createdAt: link.createdAt,
      peer: {
        projectId: peerProject.id,
        projectName: peerProject.name,
        projectColor: peerProject.color,
        key: peerItem.key,
        title: peerItem.title,
        kind: peerItem.kind,
        statusId: peerItem.statusId,
        statusName: peerItem.statusName,
        statusCategory: peerItem.statusCategory,
        archived: peerProject.archived || peerItem.archived,
      },
    };
  }

  public deleteProjectRelation(
    projectId: string,
    relationId: string,
    actor: Actor = DEFAULT_ACTOR,
  ): void {
    this.requireProjectMeta(projectId);
    const now = this.clock.now().toISOString();
    const deleted = this.repo.deleteProjectItemRelation(projectId, relationId, (db, row) => {
      const act = activityActor(actor);
      this.activities.append(db, {
        projectId,
        itemId: row.sourceItemId,
        actorType: act.actorType,
        actorId: act.actorId,
        verb: "relation.deleted",
        data: { relationId: row.id, kind: row.kind, sourceKey: row.sourceKey, targetKey: row.targetKey },
        createdAt: now,
      });
    });
    this.bus.publish({
      projectId,
      kind: "item.updated",
      entityId: deleted.sourceItemId,
      data: { key: deleted.sourceKey, relationId: deleted.id, action: "relation_deleted" },
    });
  }

  public listWorkspaceLinks(): WorkspaceLinkDto[] {
    return this.repo.listWorkspaceLinks();
  }

  public createWorkspaceLink(
    input: CreateWorkspaceLinkInput,
    _actor: Actor = DEFAULT_ACTOR,
  ): WorkspaceLinkDto {
    this.requireProjectMeta(input.sourceProjectId);
    this.requireProjectMeta(input.targetProjectId);

    if (input.sourceType !== input.targetType) {
      throw new DomainError("VALIDATION_FAILED", "仅支持项目与项目、或条目与条目之间建立显式关系", {
        field: "targetType",
      });
    }

    if (input.sourceType === "project") {
      if (input.kind !== "project_depends" && input.kind !== "relates_to") {
        throw new DomainError("VALIDATION_FAILED", "项目间仅支持 project_depends 或 relates_to 关系", {
          field: "kind",
        });
      }
      if (input.sourceProjectId === input.targetProjectId) {
        throw new DomainError("VALIDATION_FAILED", "不能将项目与自身建立关系", {
          field: "targetProjectId",
        });
      }
      if (input.kind === "project_depends") {
        this.assertNoProjectDependsCycle(input.sourceProjectId, input.targetProjectId);
      }
      const created = this.repo.createWorkspaceLink({
        sourceType: "project",
        sourceProjectId: input.sourceProjectId,
        sourceItemKey: null,
        targetType: "project",
        targetProjectId: input.targetProjectId,
        targetItemKey: null,
        kind: input.kind,
        note: input.note ?? "",
        now: this.clock.now().toISOString(),
      });
      this.bus.publish({
        projectId: input.sourceProjectId,
        kind: "board.updated",
        entityId: created.id,
        data: { action: "workspace_link_created", linkId: created.id },
      });
      this.bus.publish({
        projectId: input.targetProjectId,
        kind: "board.updated",
        entityId: created.id,
        data: { action: "workspace_link_created", linkId: created.id },
      });
      return created;
    }

    // 条目间跨项目关系
    if (input.kind === "project_depends") {
      throw new DomainError("VALIDATION_FAILED", "条目间不支持 project_depends 类型", {
        field: "kind",
      });
    }
    const sourceKey = input.sourceItemKey;
    const targetKey = input.targetItemKey;
    if (!sourceKey || !targetKey) {
      throw new DomainError("VALIDATION_FAILED", "条目间连线必须提供 sourceItemKey 与 targetItemKey", {
        field: "targetItemKey",
      });
    }
    if (input.sourceProjectId === input.targetProjectId && sourceKey === targetKey) {
      throw new DomainError("VALIDATION_FAILED", "不能将条目与自身建立关系", {
        field: "targetItemKey",
      });
    }
    const srcItem = this.repo.findItemByKey(input.sourceProjectId, sourceKey);
    if (!srcItem) {
      throw new DomainError("ITEM_NOT_FOUND", `源条目 ${sourceKey} 不存在`, {
        field: "sourceItemKey",
      });
    }
    const tgtItem = this.repo.findItemByKey(input.targetProjectId, targetKey);
    if (!tgtItem) {
      throw new DomainError("ITEM_NOT_FOUND", `目标条目 ${targetKey} 不存在`, {
        field: "targetItemKey",
      });
    }

    if (input.sourceProjectId === input.targetProjectId) {
      // 同项目调用 createWorkspaceLink 时自动落入项目库保持数据内聚
      const created = this.createItemRelation(
        input.sourceProjectId,
        sourceKey,
        {
          targetProjectId: input.targetProjectId,
          targetKey,
          kind: input.kind,
          direction: "outgoing",
          ...(input.note ? { note: input.note } : {}),
        },
        _actor,
      );
      return {
        id: created.id,
        sourceType: "item",
        sourceProjectId: input.sourceProjectId,
        sourceItemKey: sourceKey,
        targetType: "item",
        targetProjectId: input.targetProjectId,
        targetItemKey: targetKey,
        kind: input.kind,
        note: created.note,
        createdAt: created.createdAt,
      };
    }

    if (input.kind === "blocks") {
      this.assertNoItemBlockCycle(input.sourceProjectId, sourceKey, input.targetProjectId, targetKey);
    }

    const created = this.repo.createWorkspaceLink({
      sourceType: "item",
      sourceProjectId: input.sourceProjectId,
      sourceItemKey: sourceKey,
      targetType: "item",
      targetProjectId: input.targetProjectId,
      targetItemKey: targetKey,
      kind: input.kind,
      note: input.note ?? "",
      now: this.clock.now().toISOString(),
    });
    this.bus.publish({
      projectId: input.sourceProjectId,
      kind: "item.updated",
      entityId: srcItem.id,
      data: { key: sourceKey, linkId: created.id, action: "workspace_link_created" },
    });
    this.bus.publish({
      projectId: input.targetProjectId,
      kind: "item.updated",
      entityId: tgtItem.id,
      data: { key: targetKey, linkId: created.id, action: "workspace_link_created" },
    });
    return created;
  }

  public deleteWorkspaceLink(linkId: string): void {
    const deleted = this.repo.deleteWorkspaceLink(linkId);
    this.bus.publish({
      projectId: deleted.sourceProjectId,
      kind: "board.updated",
      entityId: deleted.id,
      data: { action: "workspace_link_deleted", linkId: deleted.id },
    });
    if (deleted.targetProjectId !== deleted.sourceProjectId) {
      this.bus.publish({
        projectId: deleted.targetProjectId,
        kind: "board.updated",
        entityId: deleted.id,
        data: { action: "workspace_link_deleted", linkId: deleted.id },
      });
    }
  }

  /** 统计指定项目内各条目被跨项目未完成条目阻塞的数量（键为条目 Key）。 */
  public countCrossProjectBlockers(projectId: string): Map<string, number> {
    const counts = new Map<string, number>();
    const incoming = this.repo.listWorkspaceIncomingItemBlockers(projectId);
    for (const link of incoming) {
      if (!link.sourceItemKey || !link.targetItemKey) continue;
      const srcProject = this.registry.get(link.sourceProjectId);
      if (!srcProject || srcProject.state !== "active") continue;
      try {
        const srcItem = this.repo.findItemByKey(link.sourceProjectId, link.sourceItemKey);
        if (!srcItem || srcItem.archived || !isUnfinishedStatus(srcItem.statusCategory)) continue;
        counts.set(link.targetItemKey, (counts.get(link.targetItemKey) ?? 0) + 1);
      } catch {
        // 忽略损坏对端项目
      }
    }
    return counts;
  }
}
