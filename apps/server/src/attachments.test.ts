import { readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DomainError } from "@kboard/shared";
import { closeFixtures, createFixture } from "./backup-test-support.js";
import { RegistryRepo } from "./repos/registry-repo.js";
import { ProjectStore } from "./repos/project-store.js";
import { resolveWorkspace } from "./infra/workspace.js";
import { EventBus, type DomainEvent } from "./infra/event-bus.js";
import { AttachmentRepo } from "./repos/attachment-repo.js";
import { AttachmentService } from "./services/attachment-service.js";

afterEach(closeFixtures);

describe("AttachmentService", () => {
  it("上传、列表、读取及删除附件，并清理穿越文件名", async () => {
    const f = await createFixture("kanban-attachment-service-");
    const events: DomainEvent[] = [];
    const bus = new EventBus();
    bus.subscribe((event) => events.push(event));
    const service = new AttachmentService(new AttachmentRepo(f.projects), new RegistryRepo(f.registry), new ProjectStore(resolveWorkspace(f.root)), { now: f.now }, bus);
    const result = await service.upload(f.projectId, "KB-1", { name: "../秘密\\note.txt", mime: "text/plain", data: Buffer.from("hello") });
    expect(result.name).toBe("..秘密note.txt");
    expect(service.list(f.projectId, "KB-1")).toEqual([result]);
    const file = service.read(f.projectId, result.id);
    expect(await readFile(file.path, "utf8")).toBe("hello");
    expect(file).toMatchObject({ name: result.name, mime: "text/plain", size: 5 });
    await service.delete(f.projectId, result.id);
    expect(service.list(f.projectId, "KB-1")).toEqual([]);
    await expect(stat(file.path)).rejects.toMatchObject({ code: "ENOENT" });
    expect((f.database.prepare("SELECT actor_type FROM activities WHERE verb='attachment.created'").get() as { actor_type: string }).actor_type).toBe("user");
    expect(events.map((event) => event.kind)).toEqual(["attachment.created", "attachment.deleted"]);
  });

  it("拒绝超过 10 MB 的 Buffer 和不存在附件", async () => {
    const f = await createFixture("kanban-attachment-invalid-");
    const service = new AttachmentService(new AttachmentRepo(f.projects), new RegistryRepo(f.registry), new ProjectStore(resolveWorkspace(f.root)), { now: f.now });
    await expect(service.upload(f.projectId, "KB-1", { name: "big.bin", mime: "application/octet-stream", data: Buffer.alloc(10 * 1024 * 1024 + 1) })).rejects.toMatchObject({ code: "ATTACHMENT_TOO_LARGE", message: "单个附件不能超过 10 MB" });
    await expect(service.delete(f.projectId, "missing")).rejects.toBeInstanceOf(DomainError);
  });
});

describe("attachment HTTP flow", () => {
  function multipart(boundary: string, filename: string, mime: string, data: Buffer): Buffer {
    return Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
  }

  it("app.inject 上传、列表、下载和删除全链路", async () => {
    const f = await createFixture("kanban-attachment-http-");
    const base = `/api/v1/projects/${f.projectId}`;
    const boundary = "kboard-test-boundary";
    const upload = await f.app.inject({ method: "POST", url: `${base}/items/KB-1/attachments`, headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, payload: multipart(boundary, "hello world.txt", "text/plain", Buffer.from("attachment body")) });
    expect(upload.statusCode).toBe(201);
    const attachment = upload.json().attachment as { id: string; name: string; size: number };
    const list = await f.app.inject({ method: "GET", url: `${base}/items/KB-1/attachments` });
    expect(list.json().attachments).toContainEqual(expect.objectContaining({ id: attachment.id, name: attachment.name, size: 15 }));
    const download = await f.app.inject({ method: "GET", url: `${base}/attachments/${attachment.id}` });
    expect(download.statusCode).toBe(200);
    expect(download.headers["x-content-type-options"]).toBe("nosniff");
    expect(download.headers["content-disposition"]).toContain("filename*=UTF-8''hello%20world.txt");
    expect(download.body).toBe("attachment body");
    await rm(join(f.root, "projects", "alpha", "attachments", `${attachment.id}-${attachment.name}`));
    const missingFile = await f.app.inject({ method: "GET", url: `${base}/attachments/${attachment.id}` });
    expect(missingFile.statusCode).toBe(404);
    expect(missingFile.json()).toMatchObject({ code: "ATTACHMENT_NOT_FOUND" });
    const deleted = await f.app.inject({ method: "DELETE", url: `${base}/attachments/${attachment.id}` });
    expect(deleted.statusCode).toBe(204);
    expect((await f.app.inject({ method: "GET", url: `${base}/items/KB-1/attachments` })).json().attachments).toEqual([]);
  });

  it("multipart 文件超过 10 MB 返回 413", async () => {
    const f = await createFixture("kanban-attachment-http-large-");
    const boundary = "kboard-large-boundary";
    const response = await f.app.inject({
      method: "POST",
      url: `/api/v1/projects/${f.projectId}/items/KB-1/attachments`,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: multipart(boundary, "large.bin", "application/octet-stream", Buffer.alloc(10 * 1024 * 1024 + 1)),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ code: "ATTACHMENT_TOO_LARGE" });
  });
});
