import type Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import { ActivityRepo } from "../repos/activity-repo.js";
import { CommentRepo } from "../repos/comment-repo.js";
import { LabelRepo } from "../repos/label-repo.js";
import { ChecklistRepo } from "../repos/checklist-repo.js";
import { removeCommentReferences, syncCommentReferences } from "../repos/reference-repo.js";
import { EventBus, type DomainEventKind } from "../infra/event-bus.js";
import type { SlaRepo } from "../repos/sla-repo.js";
import { activityActor, type Actor } from "../types/actor.js";

export class CollaborationService {
  public constructor(
    private readonly projects: ProjectDbRepo,
    private readonly comments: CommentRepo,
    private readonly labels: LabelRepo,
    private readonly checklist: ChecklistRepo,
    private readonly activities: ActivityRepo,
    private readonly clock: Clock,
    private readonly bus: EventBus = new EventBus(),
    private sla?: SlaRepo,
  ) {}

  /** 供可插拔 SLA 模块在启用时反向挂载首响记录能力。 */
  public attachSla(sla: SlaRepo): void {
    this.sla = sla;
  }
  public commentsFor(projectId: string, key: string, includeDeleted = false) {
    return this.projects.transaction(projectId, (db) =>
      this.comments.list(db, this.itemId(db, key), includeDeleted),
    );
  }
  public createComment(projectId: string, key: string, body: string, actor: Actor = { type: "user" }) {
    const comment = this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      const now = this.now();
      const comment = this.comments.create(db, itemId, body, now);
      syncCommentReferences(db, itemId, comment.id, body, now);
      this.sla?.markFirstResponse(db, itemId, now);
      this.activity(db, projectId, itemId, "comment.created", {
        commentId: comment.id,
      }, actor);
      return comment;
    });
    this.publish(projectId, "comment.created", comment.id, { itemKey: key });
    return comment;
  }
  public patchComment(
    projectId: string,
    key: string,
    id: string,
    body: string,
    actor: Actor = { type: "user" },
  ) {
    const comment = this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      const now = this.now();
      const comment = this.comments.patch(db, itemId, id, body, now);
      if (!comment)
        throw new DomainError("COMMENT_NOT_FOUND", "评论不存在", {
          field: "id",
        });
      syncCommentReferences(db, itemId, id, body, now);
      this.activity(db, projectId, itemId, "comment.updated", {
        commentId: id,
      }, actor);
      return comment;
    });
    this.publish(projectId, "comment.updated", id, { itemKey: key });
    return comment;
  }
  public deleteComment(projectId: string, key: string, id: string, actor: Actor = { type: "user" }): void {
    this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      if (!this.comments.softDelete(db, itemId, id, this.now()))
        throw new DomainError("COMMENT_NOT_FOUND", "评论不存在", {
          field: "id",
        });
      removeCommentReferences(db, itemId, id);
      this.activity(db, projectId, itemId, "comment.deleted", {
        commentId: id,
      }, actor);
    });
    this.publish(projectId, "comment.deleted", id, { itemKey: key });
  }
  public listLabels(projectId: string) {
    return this.projects.transaction(projectId, (db) => this.labels.list(db));
  }
  public createLabel(projectId: string, name: string, color: string, _actor: Actor = { type: "user" }) {
    return this.projects.transaction(projectId, (db) => {
      try {
        return this.labels.create(db, name, color, this.now());
      } catch (error: unknown) {
        if (isUnique(error))
          throw new DomainError("LABEL_NAME_TAKEN", "标签名称已存在", {
            field: "name",
          });
        throw error;
      }
    });
  }
  public patchLabel(
    projectId: string,
    id: string,
    changes: { name?: string | undefined; color?: string | undefined },
    _actor: Actor = { type: "user" },
  ) {
    return this.projects.transaction(projectId, (db) => {
      try {
        if (!this.labels.patch(db, id, changes))
          throw new DomainError("LABEL_NOT_FOUND", "标签不存在", {
            field: "id",
          });
        return this.labels.list(db).find((label) => label.id === id);
      } catch (error: unknown) {
        if (isUnique(error))
          throw new DomainError("LABEL_NAME_TAKEN", "标签名称已存在", {
            field: "name",
          });
        throw error;
      }
    });
  }
  public deleteLabel(projectId: string, id: string, _actor: Actor = { type: "user" }): void {
    this.projects.transaction(projectId, (db) => {
      if (!this.labels.remove(db, id))
        throw new DomainError("LABEL_NOT_FOUND", "标签不存在", { field: "id" });
    });
  }
  public attachLabel(
    projectId: string,
    key: string,
    labelId: string,
    action: "attach" | "detach",
    actor: Actor = { type: "user" },
  ): void {
    this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      if (!this.labels.exists(db, labelId))
        throw new DomainError("LABEL_NOT_FOUND", "标签不存在", {
          field: "labelId",
        });
      if (action === "attach") this.labels.attach(db, itemId, labelId);
      else this.labels.detach(db, itemId, labelId);
      this.activity(
        db,
        projectId,
        itemId,
        action === "attach" ? "label.attached" : "label.detached",
        { labelId }, actor,
      );
    });
    this.publish(
      projectId,
      action === "attach" ? "label.attached" : "label.detached",
      labelId,
      { itemKey: key },
    );
  }
  public checklistFor(projectId: string, key: string) {
    return this.projects.transaction(projectId, (db) =>
      this.checklist.list(db, this.itemId(db, key)),
    );
  }
  public addChecklist(projectId: string, key: string, content: string, actor: Actor = { type: "user" }) {
    const entry = this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      const entry = this.checklist.create(db, itemId, content);
      this.activity(db, projectId, itemId, "checklist.added", {
        checklistItemId: entry.id,
      }, actor);
      return entry;
    });
    this.publish(projectId, "checklist.added", entry.id, { itemKey: key });
    return entry;
  }
  public patchChecklist(
    projectId: string,
    key: string,
    id: string,
    input: {
      done?: boolean | undefined;
      content?: string | undefined;
      position?: number | undefined;
    },
    actor: Actor = { type: "user" },
  ) {
    const entry = this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      if (!this.checklist.patch(db, itemId, id, input))
        throw new DomainError("CHECKLIST_ITEM_NOT_FOUND", "清单项不存在", {
          field: "id",
        });
      if (input.done !== undefined)
        this.activity(db, projectId, itemId, "checklist.toggled", {
          checklistItemId: id,
          done: input.done,
        }, actor);
      const entry = this.checklist.get(db, itemId, id);
      if (!entry)
        throw new DomainError("CHECKLIST_ITEM_NOT_FOUND", "清单项不存在", {
          field: "id",
        });
      return entry;
    });
    if (input.done !== undefined)
      this.publish(projectId, "checklist.toggled", id, {
        itemKey: key,
        done: input.done,
      });
    return entry;
  }
  public removeChecklist(projectId: string, key: string, id: string, actor: Actor = { type: "user" }): void {
    this.projects.transaction(projectId, (db) => {
      const itemId = this.itemId(db, key);
      if (!this.checklist.remove(db, itemId, id))
        throw new DomainError("CHECKLIST_ITEM_NOT_FOUND", "清单项不存在", {
          field: "id",
        });
      this.activity(db, projectId, itemId, "checklist.removed", {
        checklistItemId: id,
      }, actor);
    });
    this.publish(projectId, "checklist.removed", id, { itemKey: key });
  }
  public itemActivity(projectId: string, key: string, limit: number) {
    return this.projects.transaction(projectId, (db) =>
      this.activities.list(db, projectId, this.itemId(db, key), limit),
    );
  }
  public projectActivity(projectId: string, limit: number) {
    return this.projects.transaction(projectId, (db) =>
      this.activities.list(db, projectId, null, limit),
    );
  }
  private itemId(db: Database.Database, key: string): string {
    const row = db
      .prepare("SELECT id FROM items WHERE key=? AND archived_at IS NULL")
      .get(key) as { id: string } | undefined;
    if (!row)
      throw new DomainError("ITEM_NOT_FOUND", "条目不存在", { field: "key" });
    return row.id;
  }
  private activity(
    db: Database.Database,
    projectId: string,
    itemId: string,
    verb: string,
    data: Record<string, unknown>,
    actor: Actor = { type: "user" },
  ): void {
    this.activities.append(db, {
      projectId,
      itemId,
      ...activityActor(actor),
      verb,
      data,
      createdAt: this.now(),
    });
  }
  private now(): string {
    return this.clock.now().toISOString();
  }
  private publish(
    projectId: string,
    kind: DomainEventKind,
    entityId: string,
    data: Record<string, unknown>,
  ): void {
    this.bus.publish({ projectId, kind, entityId, data });
  }
}
function isUnique(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.includes("CONSTRAINT_UNIQUE")
  );
}
