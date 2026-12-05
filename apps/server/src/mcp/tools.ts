export const MCP_TOOLS = [
  ["kb_context", "项目速览与枚举；不确定状态名或枚举时先调用"],
  ["kb_schema", "字段与枚举自省"], ["kb_project", "项目 list/get/create/update/archive/delete/rescan"],
  ["kb_item", "条目 create/get/update/move/archive/set_labels/set_sprint/set_release/set_parent"],
  ["kb_search", "项目内全文与结构化搜索"], ["kb_comment", "评论 create/list/update/delete"],
  ["kb_checklist", "清单 add/toggle/remove/list"], ["kb_link", "条目与项目显式关联 list/create/delete（支持 blocks/relates_to/duplicates/project_depends）"],
  ["kb_sprint", "迭代 create/list/get/start/complete/burndown"], ["kb_release", "版本 create/list/get/update/release/changelog"],
  ["kb_planning", "里程碑 milestone.*；模块动作尚未实现"], ["kb_taxonomy", "标签 label.* 与字段 field.*"],
  ["kb_view", "保存视图 list/create/update/delete"], ["kb_time", "工时记录（尚未实现）"],
  ["kb_metrics", "burndown/velocity/throughput/distribution/sla；CFD 等未实现动作会返回说明"], ["kb_attachment", "附件 list/upload/delete"],
  ["kb_backup", "备份 list/export/verify/restore 及工作区全量 workspace.list/export/verify/delete"], ["kb_git", "Git sync/commits/status；链接管理尚未实现"],
  ["kb_activity", "活动 list；撤销尚未实现"], ["kb_bulk", "受控批量更新，默认 dry_run=true"],
] as const;
export type McpToolName = typeof MCP_TOOLS[number][0];
export const MCP_AVAILABLE_ACTIONS: Record<McpToolName, readonly string[]> = {
  kb_context: ["get"], kb_schema: ["get"], kb_project: ["list", "get", "create", "update", "archive", "delete", "rescan"],
  kb_item: ["create", "get", "list", "update", "move", "archive", "set_labels", "set_sprint", "set_release", "set_parent"],
  kb_search: ["search"], kb_comment: ["create", "list", "update", "delete"], kb_checklist: ["add", "list", "toggle", "remove"],
  kb_link: ["list", "create", "delete"], kb_sprint: ["create", "list", "get", "start", "complete", "burndown"],
  kb_release: ["create", "list", "get", "update", "release", "changelog"], kb_planning: ["milestone.list", "milestone.create", "milestone.update", "milestone.delete"],
  kb_taxonomy: ["label.list", "label.create", "label.update", "label.delete", "field.list", "field.create", "field.update", "field.delete"], kb_view: ["list", "create", "update", "delete"], kb_time: [],
  kb_metrics: ["velocity", "distribution", "throughput", "burndown", "sla"], kb_attachment: ["list", "upload", "delete"],
  kb_backup: ["list", "export", "verify", "restore", "workspace.list", "workspace.export", "workspace.verify", "workspace.delete"], kb_git: ["sync", "commits", "status"], kb_activity: ["list"], kb_bulk: ["bulk_update"],
};
