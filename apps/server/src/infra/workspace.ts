import { resolve } from "node:path";

export interface WorkspacePaths {
  root: string;
  projectsRoot: string;
  registryPath: string;
  workspaceBackupsRoot: string;
}

export function resolveWorkspace(workspaceDir: string = "./workspace"): WorkspacePaths {
  const root = resolve(workspaceDir);
  return {
    root,
    projectsRoot: resolve(root, "projects"),
    registryPath: resolve(root, "registry.db"),
    workspaceBackupsRoot: resolve(root, "_workspace_backups"),
  };
}
