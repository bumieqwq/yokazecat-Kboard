import { resolve } from "node:path";

export interface WorkspacePaths {
  root: string;
  projectsRoot: string;
  registryPath: string;
}

export function resolveWorkspace(workspaceDir: string = "./workspace"): WorkspacePaths {
  const root = resolve(workspaceDir);
  return {
    root,
    projectsRoot: resolve(root, "projects"),
    registryPath: resolve(root, "registry.db"),
  };
}
