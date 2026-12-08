import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  DomainError,
  type DocAttachmentDto,
  type DocCreateInput,
  type DocListQuery,
  type DocPatchInput,
  type ProjectDocDetailDto,
  type ProjectDocsResponseDto,
  type ProjectDocSummaryDto,
} from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { EventBus } from "../infra/event-bus.js";
import type { DocRepo } from "../repos/doc-repo.js";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

const MAX_BYTES = 10 * 1024 * 1024;

export interface DocAttachmentUploadInput {
  name: string;
  mime: string;
  data: Buffer;
}

/** 项目级轻量知识库 / ADR 笔记服务（L2）。 */
export class DocService {
  public constructor(
    private readonly repo: DocRepo,
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly clock: Clock,
    private readonly bus?: EventBus,
  ) {}

  public list(projectId: string, query: Partial<DocListQuery> = {}): ProjectDocsResponseDto {
    return this.repo.list(projectId, query);
  }

  public get(projectId: string, docId: string): ProjectDocDetailDto {
    return this.repo.get(projectId, docId);
  }

  public create(projectId: string, input: DocCreateInput): ProjectDocDetailDto {
    const created = this.repo.create(projectId, input, this.clock.now().toISOString());
    this.bus?.publish({
      projectId,
      kind: "doc.updated",
      entityId: created.id,
      data: { action: "created", title: created.title, category: created.category },
    });
    return created;
  }

  public patch(projectId: string, docId: string, input: DocPatchInput): ProjectDocDetailDto {
    const updated = this.repo.patch(projectId, docId, input, this.clock.now().toISOString());
    this.bus?.publish({
      projectId,
      kind: "doc.updated",
      entityId: updated.id,
      data: { action: "updated", title: updated.title, version: updated.version },
    });
    return updated;
  }

  public archive(projectId: string, docId: string): ProjectDocDetailDto {
    const archived = this.repo.archive(projectId, docId, this.clock.now().toISOString());
    this.bus?.publish({
      projectId,
      kind: "doc.updated",
      entityId: archived.id,
      data: { action: "archived" },
    });
    return archived;
  }

  public restore(projectId: string, docId: string): ProjectDocDetailDto {
    const restored = this.repo.restore(projectId, docId, this.clock.now().toISOString());
    this.bus?.publish({
      projectId,
      kind: "doc.updated",
      entityId: restored.id,
      data: { action: "restored" },
    });
    return restored;
  }

  public async remove(projectId: string, docId: string): Promise<void> {
    const { attachments } = this.repo.remove(projectId, docId);
    for (const attachment of attachments) {
      const path = this.filePath(projectId, attachment);
      try {
        await unlink(path);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
          throw error;
        }
      }
    }
    this.bus?.publish({
      projectId,
      kind: "doc.updated",
      entityId: docId,
      data: { action: "deleted" },
    });
  }

  public listForItem(projectId: string, itemId: string): ProjectDocSummaryDto[] {
    return this.repo.listForItem(projectId, itemId);
  }

  public async uploadAttachment(
    projectId: string,
    docId: string,
    input: DocAttachmentUploadInput,
  ): Promise<DocAttachmentDto> {
    if (!this.repo.exists(projectId, docId)) {
      throw new DomainError("DOC_NOT_FOUND", "文档不存在", { field: "id" });
    }
    if (!Buffer.isBuffer(input?.data)) {
      throw new DomainError("VALIDATION_FAILED", "附件数据无效", { field: "data" });
    }
    if (input.data.length > MAX_BYTES) {
      throw new DomainError("ATTACHMENT_TOO_LARGE", "单个附件不能超过 10 MB", { field: "data" });
    }
    if (typeof input.name !== "string" || typeof input.mime !== "string" || !input.mime.trim()) {
      throw new DomainError("VALIDATION_FAILED", "附件名称或类型无效", { field: "name" });
    }
    const name = sanitizeName(input.name);
    if (!name) {
      throw new DomainError("VALIDATION_FAILED", "附件名称无效", { field: "name" });
    }

    const directory = this.docsAttachmentsDir(projectId);
    await mkdir(directory, { recursive: true });
    const id = randomUUID();
    const path = join(directory, `${id}-${name}`);
    const temporary = `${path}.tmp`;
    try {
      await writeFile(temporary, input.data, { flag: "wx" });
      await rename(temporary, path);
      const record: DocAttachmentDto = {
        id,
        docId,
        name,
        mime: input.mime.trim().slice(0, 255),
        size: input.data.length,
        createdAt: this.clock.now().toISOString(),
      };
      this.repo.createAttachment(projectId, record);
      return record;
    } catch (error) {
      await Promise.all([rm(temporary, { force: true }), rm(path, { force: true })]);
      throw error;
    }
  }

  public readAttachment(
    projectId: string,
    attachmentId: string,
  ): { path: string; name: string; mime: string; size: number } {
    const record = this.repo.getAttachment(projectId, attachmentId);
    if (!record) {
      throw new DomainError("ATTACHMENT_NOT_FOUND", "文档附件不存在", { field: "aid" });
    }
    return {
      path: this.filePath(projectId, record),
      name: record.name,
      mime: record.mime,
      size: record.size,
    };
  }

  private docsAttachmentsDir(projectId: string): string {
    const project = this.registry.get(projectId);
    if (!project || project.state === "missing") {
      throw new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "projectId" });
    }
    return join(this.store.openByPathSync(project.path).absolutePath, "attachments", "docs");
  }

  private filePath(projectId: string, record: DocAttachmentDto): string {
    return join(this.docsAttachmentsDir(projectId), `${record.id}-${record.name}`);
  }
}

function sanitizeName(input: string): string {
  return basename(input.replace(/[\\/\u0000-\u001f\u007f]/g, ""))
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, 120)
    .trim();
}
