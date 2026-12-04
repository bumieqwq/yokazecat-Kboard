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
