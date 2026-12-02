import type { ProjectRecord } from "@kboard/shared";
import type { ProjectStore } from "../repos/project-store.js";
import type { RegistryRepo } from "../repos/registry-repo.js";

export interface ScanResult {
  added: number;
  missing: number;
  restored: number;
}

export interface ProjectScanLogger {
  warn(details: { path: string; reason: string }, message: string): void;
}

export async function rescanProjects(registry: RegistryRepo, store: ProjectStore, logger?: ProjectScanLogger): Promise<ScanResult> {
  const scan = await store.scan(registry);
  for (const failure of scan.failures) logger?.warn(failure, "project directory ignored during scan");
  const found = scan.projects;
  const existing = registry.all();
  const seen = new Set<string>();
  const result: ScanResult = { added: 0, missing: 0, restored: 0 };
  for (const project of found) {
    const old = existing.find((entry) => entry.id === project.manifest.id);
    const record: ProjectRecord = {
      id: project.manifest.id, path: project.path, name: project.manifest.name,
      state: old?.state === "archived" ? "archived" : "active", createdAt: project.manifest.createdAt, lastOpenedAt: old?.lastOpenedAt ?? null,
    };
    registry.upsert(record);
    seen.add(record.id);
    if (!old) result.added += 1;
    else if (old.state === "missing") result.restored += 1;
  }
  for (const project of existing) {
    if (!seen.has(project.id) && project.state !== "missing") {
      registry.setState(project.id, "missing");
      result.missing += 1;
    }
  }
  return result;
}
