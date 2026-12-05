import {
  DomainError,
  type ProjectDeleteInput,
  type ProjectDeleteResultDto,
  type ProjectManifest,
  type ProjectRecord,
} from "@kboard/shared";
import { createProjectId } from "../infra/id.js";
import type { EventBus } from "../infra/event-bus.js";
import type { ProjectInput, ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import { randomUUID } from "node:crypto";
import {
  rescanProjects,
  type ProjectScanLogger,
  type ScanResult,
} from "./project-scanner.js";

export interface ProjectDeleteHooks {
  backupBeforeDelete?(projectId: string): Promise<string>;
  purgeVault?(projectId: string): Promise<boolean>;
}

export class ProjectService {
  private deleteHooks: ProjectDeleteHooks = {};

  public constructor(
    private readonly registry: RegistryRepo,
    private readonly store: ProjectStore,
    private readonly projectDb: ProjectDbRepo,
    private readonly logger?: ProjectScanLogger,
    private readonly bus?: EventBus,
  ) {}

  public setDeleteHooks(hooks: ProjectDeleteHooks): void {
    this.deleteHooks = { ...this.deleteHooks, ...hooks };
  }

  public async initialize(): Promise<void> {
    await this.store.createWorkspaceFiles();
  }

  public list(state?: ProjectRecord["state"]): ProjectRecord[] {
    return this.registry.list(state);
  }

  public listWithMeta(
    state?: ProjectRecord["state"],
  ): Array<ProjectRecord & { color: string; keyPrefix: string }> {
    return this.registry.list(state).map((project) => {
      if (project.state === "missing") {
        return { ...project, color: "#39C5BB", keyPrefix: "KB" };
      }
      try {
        const opened = this.store.openByPathSync(project.path);
        return {
          ...project,
          color: opened.manifest.color ?? "#39C5BB",
          keyPrefix: opened.manifest.keyPrefix ?? "KB",
        };
      } catch {
        return { ...project, color: "#39C5BB", keyPrefix: "KB" };
      }
    });
  }

  public assertActive(id: string): ProjectRecord {
    const project = this.registry.get(id);
    if (!project || project.state === "missing") {
      throw notFound();
    }
    return project;
  }

  public async suggestAvailableSlug(base: string): Promise<string> {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const suffix = attempt + 1;
      const candidate = attempt === 0
        ? base
        : `${base.slice(0, 64 - String(suffix).length - 1)}-${suffix}`;
      if (!(await this.store.exists(candidate)) && !this.registry.getByPath(`projects/${candidate}`))
        return candidate;
    }
    throw new DomainError("PROJECT_SLUG_TAKEN", "项目 slug 已被使用", { field: "slug" });
  }

  public async assertSlugAvailable(slug: string): Promise<void> {
    if (await this.store.exists(slug) || this.registry.getByPath(`projects/${slug}`)) {
      throw new DomainError("PROJECT_SLUG_TAKEN", "项目 slug 已被使用", { field: "slug" });
    }
  }

  public async create(
    input: ProjectInput,
  ): Promise<{ project: ProjectRecord; manifest: ProjectManifest }> {
    if (input.templateProjectId) {
      this.projectDb.withConnection(input.templateProjectId, () => undefined);
    }
    const registered = this.registry.getByPath(`projects/${input.slug}`);
    if (registered || (await this.store.exists(input.slug))) {
      throw new DomainError("PROJECT_SLUG_TAKEN", "该项目 slug 已被使用", {
        field: "slug",
      });
    }

    const id = createProjectId();
    const manifest = await this.store.create(
      id,
      input,
      new Date().toISOString(),
    );
    const project: ProjectRecord = {
      id,
      path: `projects/${input.slug}`,
      name: input.name,
      state: "active",
      createdAt: manifest.createdAt,
      lastOpenedAt: null,
    };
    this.registry.upsert(project);
    if(input.templateProjectId) this.copyTemplate(input.templateProjectId,id);
    return { project, manifest };
  }

  private copyTemplate(sourceId: string, targetId: string): void {
    this.projectDb.withConnection(sourceId, (source) => {
      this.projectDb.transaction(targetId, (target) => {
        const fields = source.prepare("SELECT * FROM custom_fields ORDER BY position").all() as Array<{id:string;name:string;key:string;type:string;options:string;required:number;position:number;created_at:string}>;
        for (const f of fields) target.prepare("INSERT INTO custom_fields(id,name,key,type,options,required,position,created_at) VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),f.name,f.key,f.type,f.options,f.required,f.position,f.created_at);
        const rules = source.prepare("SELECT * FROM automation_rules ORDER BY position").all() as Array<{name:string;enabled:number;trigger:string;condition:string;actions:string;position:number;created_at:string;updated_at:string}>;
        for (const r of rules) target.prepare("INSERT INTO automation_rules(id,name,enabled,trigger,condition,actions,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run(randomUUID(),r.name,r.enabled,r.trigger,r.condition,r.actions,r.position,r.created_at,r.updated_at);
        const templates = source.prepare("SELECT * FROM item_templates ORDER BY name").all() as Array<{name:string;kind:string;title_pattern:string;body:string;field_values:string;label_names:string;created_at:string}>;
        for (const t of templates) target.prepare("INSERT INTO item_templates(id,name,kind,title_pattern,body,field_values,label_names,created_at) VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),t.name,t.kind,t.title_pattern,t.body,t.field_values,t.label_names,t.created_at);
      });
    });
  }

  public async get(
    id: string,
  ): Promise<{ project: ProjectRecord; manifest: ProjectManifest }> {
    const project = this.assertActive(id);
    const opened = await this.store.openByPath(project.path);
    this.projectDb.withConnection(id, () => undefined);
    return { project, manifest: opened.manifest };
  }

  public async patch(
    id: string,
    changes: {
      name?: string | undefined;
      icon?: string | undefined;
      color?: string | undefined;
      keyPrefix?: string | undefined;
      git?: ProjectManifest["git"] | undefined;
    },
  ): Promise<{ project: ProjectRecord; manifest: ProjectManifest }> {
    const current = await this.get(id);
    const manifest: ProjectManifest = {
      ...current.manifest,
      name: changes.name ?? current.manifest.name,
      icon: changes.icon ?? current.manifest.icon,
      color: changes.color ?? current.manifest.color,
      keyPrefix: changes.keyPrefix ?? current.manifest.keyPrefix,
      git: changes.git ?? current.manifest.git,
    };
    await this.store.writeByPath(current.project.path, manifest);
    this.registry.updateName(id, manifest.name);
    if (changes.keyPrefix !== undefined && changes.keyPrefix !== current.manifest.keyPrefix) {
      this.projectDb.evict(id);
    }
    return { project: { ...current.project, name: manifest.name }, manifest };
  }

  public async archive(id: string): Promise<void> {
    this.projectDb.assertAvailable(id);
    if (!this.registry.get(id)) {
      throw notFound();
    }
    this.projectDb.evict(id);
    this.registry.setState(id, "archived");
  }

  public async delete(
    id: string,
    input: ProjectDeleteInput,
  ): Promise<ProjectDeleteResultDto> {
    const project = this.registry.get(id);
    if (!project) {
      throw notFound();
    }
    if (input.confirmName.trim() !== project.name) {
      throw new DomainError(
        "PROJECT_DELETE_CONFIRM_MISMATCH",
        "输入的项目名称与当前项目不一致，未执行删除",
        { field: "confirmName" },
      );
    }
    if (input.backupBeforeDelete && input.deleteVaultBackups) {
      throw new DomainError(
        "VALIDATION_FAILED",
        "删除前留存保险库备份与同时清理保险库备份不能同时启用",
        { field: "deleteVaultBackups" },
      );
    }

    this.projectDb.assertAvailable(id);

    let backupName: string | null = null;
    if (input.backupBeforeDelete && project.state !== "missing") {
      if (!this.deleteHooks.backupBeforeDelete) {
        throw new DomainError(
          "MODULE_DISABLED",
          "备份模块未启用，无法执行删除前自动备份",
          { field: "backupBeforeDelete" },
        );
      }
      backupName = await this.deleteHooks.backupBeforeDelete(id);
    }

    const releaseLock = this.projectDb.lockForRestore(id);
    try {
      if (project.state !== "missing") {
        await this.store.removeByPath(project.path);
      }
      this.registry.deleteProjectCascade(id);
      let vaultDeleted = false;
      if (input.deleteVaultBackups && this.deleteHooks.purgeVault) {
        vaultDeleted = await this.deleteHooks.purgeVault(id);
      }
      const slug = project.path.split(/[\\/]/).at(-1) ?? "";
      this.bus?.publish({
        projectId: id,
        kind: "project.deleted",
        entityId: id,
        data: { name: project.name, slug, backupName, vaultDeleted },
      });
      return {
        deleted: true,
        projectId: id,
        backupName,
        vaultDeleted,
      };
    } finally {
      releaseLock();
    }
  }

  public async rescan(): Promise<ScanResult> {
    return rescanProjects(this.registry, this.store, this.logger);
  }
}

function notFound(): DomainError {
  return new DomainError("PROJECT_NOT_FOUND", "项目不存在", { field: "id" });
}
