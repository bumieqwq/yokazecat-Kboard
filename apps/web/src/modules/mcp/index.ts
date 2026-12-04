import type { WebModule } from "../../kernel";

export const mcpWebModule: WebModule = {
  id: "mod.mcp",
  name: "MCP 令牌管理",
  routes: [
    {
      path: "/settings/mcp",
      name: "mcp-settings",
      component: () => import("../../views/McpTokensView.vue"),
    },
  ],
  routeTitles: {
    "mcp-settings": { scope: "workspace", title: "MCP 令牌" },
  },
  navItems: [
    {
      group: "workspace",
      key: "workspace-settings",
      label: "设置",
      icon: "iconoven:settings",
      testid: "nav-settings",
      path: "/settings/mcp",
      order: 40,
    },
  ],
  commands: [
    {
      scope: "workspace",
      label: "前往 MCP 令牌设置",
      icon: "iconoven:settings",
      path: "/settings/mcp",
      order: 40,
    },
  ],
};
