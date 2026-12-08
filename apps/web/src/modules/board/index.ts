import type { WebModule } from "../../kernel";

/**
 * 看板兼容重定向模块：独立主看板已移除，能力完整继承至看板型路线图；
 * 保留 /projects/:pid/board 路由以兼容历史书签与深链，带 ?item=KEY 时自动跳列表页弹抽屉，否则跳路线图页。
 */
export const boardWebModule: WebModule = {
  id: "core.board",
  name: "状态列与看板兼容",
  required: true,
  routes: [
    {
      path: "/projects/:pid/board",
      name: "board",
      redirect: (to) => {
        const pid = String(to.params.pid ?? "");
        if (typeof to.query.item === "string" && to.query.item.trim()) {
          return { path: `/projects/${pid}/list`, query: to.query };
        }
        return { path: `/projects/${pid}/roadmaps` };
      },
    },
  ],
  routeTitles: {
    board: { scope: "project", title: "路线图" },
  },
};
