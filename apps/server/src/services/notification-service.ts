import type {
  NotificationDto,
  NotificationListQuery,
  NotificationReadAllInput,
  NotificationScanResultDto,
  NotificationsResponseDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { DomainEvent, EventBus } from "../infra/event-bus.js";
import type { NotificationRepo } from "../repos/notification-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

const SLA_WARN_WINDOW_MS = 4 * 60 * 60 * 1000;

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 通知中心服务（L2）：到期/超期/SLA 扫描、EventBus 实时事件转换与工作区 WS 广播。 */
export class NotificationService {
  private unsubscribe: (() => void) | undefined;

  public constructor(
    private readonly repo: NotificationRepo,
    private readonly registry: RegistryRepo,
    private readonly clock: Clock,
    private readonly bus?: EventBus,
    private readonly logger?: { warn(fields: object, message: string): void },
  ) {}

  public startListening(): void {
    if (this.unsubscribe || !this.bus) return;
    this.unsubscribe = this.bus.subscribe((event) => {
      try {
        this.handleDomainEvent(event);
      } catch (error: unknown) {
        this.logger?.warn({ err: error, kind: event.kind }, "notification event handler failed");
      }
    });
  }

  public stopListening(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  public list(query: Partial<NotificationListQuery> = {}): NotificationsResponseDto {
    return this.repo.list(query);
  }

  public markRead(id: string): NotificationDto {
    const updated = this.repo.markRead(id, this.clock.now().toISOString());
    this.bus?.publish({
      projectId: "*",
      kind: "notification.updated",
      entityId: updated.id,
      data: { action: "read" },
    });
    return updated;
  }

  public markAllRead(filter: NotificationReadAllInput = {}): { updated: number } {
    const updated = this.repo.markAllRead(this.clock.now().toISOString(), filter);
    if (updated > 0) {
      this.bus?.publish({
        projectId: "*",
        kind: "notification.updated",
        entityId: "*",
        data: { action: "read_all", updated },
      });
    }
    return { updated };
  }

  public remove(id: string): void {
    this.repo.remove(id);
    this.bus?.publish({
      projectId: "*",
      kind: "notification.updated",
      entityId: id,
      data: { action: "deleted" },
    });
  }

  public clearRead(): { deleted: number } {
    const deleted = this.repo.clearRead();
    if (deleted > 0) {
      this.bus?.publish({
        projectId: "*",
        kind: "notification.updated",
        entityId: "*",
        data: { action: "clear_read", deleted },
      });
    }
    return { deleted };
  }

  public scanDueAndSla(): NotificationScanResultDto {
    const nowDate = this.clock.now();
    const nowIso = nowDate.toISOString();
    const nowMs = nowDate.getTime();
    const todayStr = formatLocalDate(nowDate);
    const tomorrowStr = formatLocalDate(
      new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1),
    );

    const activeProjects = this.registry.list("active");
    let created = 0;

    for (const project of activeProjects) {
      let candidates;
      try {
        candidates = this.repo.scanProjectCandidates(project.id);
      } catch (error: unknown) {
        this.logger?.warn({ projectId: project.id, err: error }, "notification project scan skipped");
        continue;
      }

      for (const item of candidates) {
        if (item.dueDate) {
          const dueDay = item.dueDate.slice(0, 10);
          if (dueDay < todayStr) {
            const inserted = this.emitNotification({
              category: "overdue",
              severity: "error",
              projectId: project.id,
              projectName: project.name,
              itemKey: item.key,
              title: `条目已超期：${item.key} ${item.title}`,
              body: `截止日期 ${dueDay} 已超过当前日期`,
              dedupeKey: `overdue:${project.id}:${item.key}:${dueDay}`,
              createdAt: nowIso,
            });
            if (inserted) created += 1;
          } else if (dueDay === todayStr || dueDay === tomorrowStr) {
            const label = dueDay === todayStr ? "今日到期" : "明日到期";
            const inserted = this.emitNotification({
              category: "due_soon",
              severity: "warning",
              projectId: project.id,
              projectName: project.name,
              itemKey: item.key,
              title: `${label}：${item.key} ${item.title}`,
              body: `截止日期为 ${dueDay}，请留意交付节奏`,
              dedupeKey: `due_soon:${project.id}:${item.key}:${dueDay}`,
              createdAt: nowIso,
            });
            if (inserted) created += 1;
          }
        }

        if (item.kind === "bug" && item.slaResolveDue) {
          const resolveMs = Date.parse(item.slaResolveDue);
          if (Number.isFinite(resolveMs)) {
            if (resolveMs <= nowMs) {
              const inserted = this.emitNotification({
                category: "sla",
                severity: "error",
                projectId: project.id,
                projectName: project.name,
                itemKey: item.key,
                title: `SLA 已违约：${item.key} ${item.title}`,
                body: `缺陷解决截止时间已超时`,
                dedupeKey: `sla:breached:${project.id}:${item.key}:${item.slaResolveDue}`,
                createdAt: nowIso,
              });
              if (inserted) created += 1;
            } else if (resolveMs - nowMs <= SLA_WARN_WINDOW_MS) {
              const inserted = this.emitNotification({
                category: "sla",
                severity: "warning",
                projectId: project.id,
                projectName: project.name,
                itemKey: item.key,
                title: `SLA 即将超期：${item.key} ${item.title}`,
                body: `缺陷距离解决 SLA 截止不足 4 小时`,
                dedupeKey: `sla:at_risk:${project.id}:${item.key}:${item.slaResolveDue}`,
                createdAt: nowIso,
              });
              if (inserted) created += 1;
            }
          }
        }
      }
    }

    return { created, scannedProjects: activeProjects.length };
  }

  private handleDomainEvent(event: DomainEvent): void {
    if (
      event.kind !== "item.created" &&
      event.kind !== "item.updated" &&
      event.kind !== "item.moved"
    ) {
      return;
    }
    const project = this.registry.get(event.projectId);
    if (!project) return;
    const nowIso = this.clock.now().toISOString();
    const itemKey = typeof event.data.key === "string" ? event.data.key : null;
    const itemTitle = typeof event.data.title === "string" ? event.data.title : "";

    if (event.data.actorType === "agent" && itemKey) {
      const actorName = typeof event.data.actorId === "string" && event.data.actorId ? event.data.actorId : "MCP Agent";
      const verbLabel =
        event.kind === "item.created"
          ? "创建了条目"
          : event.kind === "item.moved"
            ? "移动了条目"
            : "更新了条目";
      this.emitNotification({
        category: "agent",
        severity: "info",
        projectId: project.id,
        projectName: project.name,
        itemKey,
        title: `Agent ${verbLabel}：${itemKey}${itemTitle ? ` ${itemTitle}` : ""}`,
        body: `由 ${actorName} 通过 MCP 写入，可在 Agent 审阅抽屉中查看或回滚`,
        createdAt: nowIso,
      });
    }

    if (event.kind === "item.moved" && event.data.completed === true) {
      const unblocked = this.repo.findNewlyUnblocked(project.id, event.entityId);
      for (const downstream of unblocked) {
        this.emitNotification({
          category: "blocker",
          severity: "success",
          projectId: project.id,
          projectName: project.name,
          itemKey: downstream.key,
          title: `阻塞已解除：${downstream.key} ${downstream.title}`,
          body: `前置条目 ${itemKey ?? event.entityId} 已完成，该任务现可推进`,
          dedupeKey: `unblocked:${project.id}:${downstream.key}:by:${event.entityId}:${nowIso.slice(0, 10)}`,
          createdAt: nowIso,
        });
      }
    }
  }

  private emitNotification(
    input: Parameters<NotificationRepo["insert"]>[0],
  ): NotificationDto | null {
    const inserted = this.repo.insert(input);
    if (!inserted) return null;
    this.bus?.publish({
      projectId: "*",
      kind: "notification.created",
      entityId: inserted.id,
      data: {
        category: inserted.category,
        severity: inserted.severity,
        projectId: inserted.projectId,
        itemKey: inserted.itemKey,
        title: inserted.title,
      },
    });
    return inserted;
  }
}
