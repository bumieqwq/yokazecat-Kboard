export const EVENT_KINDS = [
  "item.created",
  "item.updated",
  "item.moved",
  "item.archived",
  "item.restored",
  "item.purged",
  "board.updated",
  "module.updated",
  "doc.updated",
  "roadmap.updated",
  "comment.created",
  "comment.updated",
  "comment.deleted",
  "label.attached",
  "label.detached",
  "checklist.added",
  "checklist.toggled",
  "checklist.removed",
  "attachment.created",
  "attachment.deleted",
  "project.deleted",
  "workspace.restored",
  "notification.created",
  "notification.updated",
] as const;

export type DomainEventKind = (typeof EVENT_KINDS)[number];

export interface DomainEvent {
  projectId: string;
  kind: DomainEventKind;
  entityId: string;
  data: Record<string, unknown>;
}

type EventHandler = (event: DomainEvent) => void;

/** 进程内的同步事件分发器。 */
export class EventBus {
  private readonly handlers = new Set<EventHandler>();

  public constructor(
    private readonly onError?: (error: unknown, event: DomainEvent) => void,
  ) {}

  public publish(event: DomainEvent): void {
    for (const handler of this.handlers) {
      try {
        handler(event);
      } catch (error: unknown) {
        this.onError?.(error, event);
      }
    }
  }

  public subscribe(handler: EventHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
}
