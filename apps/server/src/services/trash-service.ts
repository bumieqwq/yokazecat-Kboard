import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { TrashedItemDto } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import { EventBus } from "../infra/event-bus.js";
import type { ActivityRepo } from "../repos/activity-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { TrashRepo } from "../repos/trash-repo.js";
import type { ItemRecord } from "../repos/item-repo.js";
import { activityActor, type Actor } from "../types/actor.js";

export class TrashService {
  public constructor(
    private readonly trash: TrashRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly activities: ActivityRepo,
    private readonly clock: Clock,
    private readonly bus: EventBus = new EventBus(),
  ) {}

  public list(projectId: string): TrashedItemDto[] {
    return this.trash.list(projectId);
  }

  public restore(
    projectId: string,
    key: string,
    actor: Actor = { type: "user" },
  ): ItemRecord {
    const now = this.clock.now().toISOString();
    const record = this.trash.restore(projectId, key, now, (database, item) => {
      this.activities.append(database, {
        projectId,
        itemId: item.id,
        ...activityActor(actor),
        verb: "item.restored",
        data: { key: item.key },
        createdAt: now,
      });
    });
    this.bus.publish({
      projectId,
      kind: "item.restored",
      entityId: record.id,
      data: { key: record.key, statusId: record.statusId },
    });
    return record;
  }

  public async purge(projectId: string, key: string): Promise<void> {
    const { itemId, attachments } = this.trash.purge(projectId, key);
    await this.cleanupAttachments(projectId, attachments);
    this.bus.publish({
      projectId,
      kind: "item.purged",
      entityId: itemId,
      data: { key },
    });
  }

  public async empty(projectId: string): Promise<{ deletedCount: number }> {
    const { deletedCount, attachments } = this.trash.empty(projectId);
    await this.cleanupAttachments(projectId, attachments);
    if (deletedCount > 0) {
      this.bus.publish({
        projectId,
        kind: "item.purged",
        entityId: projectId,
        data: { deletedCount },
      });
    }
    return { deletedCount };
  }

  private async cleanupAttachments(
    projectId: string,
    attachments: ReadonlyArray<{ id: string; name: string }>,
  ): Promise<void> {
    if (attachments.length === 0) return;
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") return;
    const opened = this.store.openByPathSync(project.path);
    const dir = join(opened.absolutePath, "attachments");
    await Promise.all(
      attachments.map((entry) =>
        rm(join(dir, `${entry.id}-${entry.name}`), { force: true }).catch(() => undefined),
      ),
    );
  }
}
