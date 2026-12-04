import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { DomainError } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { AttachmentRepo, AttachmentRecord } from "../repos/attachment-repo.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectStore } from "../repos/project-store.js";

const MAX_BYTES = 10 * 1024 * 1024;
export type AttachmentUploadInput = { name: string; mime: string; data: Buffer };
type AttachmentMeta = Omit<AttachmentRecord, "itemId">;

export class AttachmentService {
  public constructor(
    private readonly repo: AttachmentRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly clock: Clock,
    private readonly bus?: EventBus,
  ) {}

  public list(projectId: string, itemKey: string): AttachmentMeta[] {
    const itemId = this.requireItem(projectId, itemKey);
    return this.repo.list(projectId, itemId).map(({ itemId: _itemId, ...meta }) => meta);
  }

  public async upload(projectId: string, itemKey: string, input: AttachmentUploadInput): Promise<AttachmentMeta> {
    const itemId = this.requireItem(projectId, itemKey);
    if (!Buffer.isBuffer(input?.data)) throw validation("data");
    if (input.data.length > MAX_BYTES) throw tooLarge();
    if (typeof input.name !== "string" || typeof input.mime !== "string" || !input.mime.trim()) throw validation("name");
    const name = sanitizeName(input.name);
    if (!name) throw validation("name");
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
    const opened = this.store.openByPathSync(project.path);
    const directory = join(opened.absolutePath, "attachments");
    await mkdir(directory, { recursive: true });
    const id = randomUUID();
    const path = join(directory, `${id}-${name}`);
    const temporary = `${path}.tmp`;
    try {
      await writeFile(temporary, input.data, { flag: "wx" });
      await rename(temporary, path);
      const record: AttachmentRecord = { id, itemId, name, mime: input.mime.trim().slice(0, 255), size: input.data.length, createdAt: this.clock.now().toISOString() };
      this.repo.create(projectId, record);
      this.bus?.publish({ projectId, kind: "attachment.created", entityId: id, data: { itemId, itemKey, name, size: record.size } });
      const { itemId: _itemId, ...meta } = record;
      return meta;
    } catch (error) {
      await Promise.all([rm(temporary, { force: true }), rm(path, { force: true })]);
      throw error;
    }
  }

  public async delete(projectId: string, attachmentId: string): Promise<{ name: string; size: number }> {
    const record = this.repo.get(projectId, attachmentId);
    if (!record) throw notFound();
    const path = this.filePath(projectId, record);
    try { await unlink(path); } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
    this.repo.delete(projectId, record, this.clock.now().toISOString());
    this.bus?.publish({ projectId, kind: "attachment.deleted", entityId: attachmentId, data: { itemId: record.itemId, name: record.name, size: record.size } });
    return { name: record.name, size: record.size };
  }

  public read(projectId: string, attachmentId: string): { path: string; name: string; mime: string; size: number } {
    const record = this.repo.get(projectId, attachmentId);
    if (!record) throw notFound();
    return { path: this.filePath(projectId, record), name: record.name, mime: record.mime, size: record.size };
  }

  private requireItem(projectId: string, key: string): string {
    const id = this.repo.itemId(projectId, key);
    if (!id) throw new DomainError("ITEM_NOT_FOUND", "条目不存在", { field: "key" });
    return id;
  }

  private filePath(projectId: string, record: AttachmentRecord): string {
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
    const directory = join(this.store.openByPathSync(project.path).absolutePath, "attachments");
    return join(directory, `${record.id}-${record.name}`);
  }
}

function sanitizeName(input: string): string { return basename(input.replace(/[\\/\u0000-\u001f\u007f]/g, "")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120).trim(); }
function tooLarge(): DomainError { return new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", { field: "data" }); }
function notFound(): DomainError { return new DomainError("ATTACHMENT_NOT_FOUND", "附件不存在", { field: "id" }); }
function validation(field: string): DomainError { return new DomainError("VALIDATION_FAILED", "附件参数无效", { field }); }
