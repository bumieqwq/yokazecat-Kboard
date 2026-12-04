import type { WebModule } from "../../kernel";

export const attachmentsWebModule: WebModule = {
  id: "mod.attachments",
  name: "附件扩展",
};

export const gitWebModule: WebModule = {
  id: "mod.git",
  name: "Git 提交关联扩展",
};

export const slaWebModule: WebModule = {
  id: "mod.sla",
  name: "缺陷 SLA 扩展",
};

export const recurringWebModule: WebModule = {
  id: "mod.recurring",
  name: "周期性任务",
};

export const exportWebModule: WebModule = {
  id: "mod.export",
  name: "数据导入与导出",
};

export const githubSyncWebModule: WebModule = {
  id: "mod.github-sync",
  name: "GitHub 轻量同步",
};
