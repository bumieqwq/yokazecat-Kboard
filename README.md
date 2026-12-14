# Kboard (`yokazecat-Kboard`)

本地优先的个人项目管理看板。每个项目独立存放在一个目录内（自带 SQLite 数据库与附件目录），支持整包备份恢复、多视图协作、项目星图可视化，以及面向 AI Agent 的标准 MCP 工具服务。

> **在线演示（无需安装）**：[https://bumieqwq.github.io/yokazecat-Kboard/](https://bumieqwq.github.io/yokazecat-Kboard/)  
> 纯静态交互体验站（内置虚构示例数据，所有编辑保存在当前浏览器本地存储，可随时点击顶栏「重置示例」恢复；本地备份、Git 关联与 MCP 服务请本地部署体验）。

## 核心特性

- **本地优先与目录隔离**：单项目即单文件夹（SQLite + 附件 + 备份），支持一键全工作区完整备份/恢复、单项目保险库恢复与安全删除。
- **双模式多路线图与月/周日历**：单项目支持多张「看板型 / 时间线型」路线图与模块子树智能收录；工作区级跨项目总路线图与月/周排期日历支持拖拽改期、里程碑与阻塞箭头。
- **多级模块树、双栏详情与项目知识库**：支持无限级功能模块树与分组清单、宽屏双栏工作项详情抽屉、项目级 Markdown 文档/ADR 笔记库（`#KEY` 双向互链与 FTS5 检索）。
- **2D/3D 全景项目星图**：跨项目、模块、文档节点与显式阻塞/依赖拓扑可视化，支持 `L`（仅 Key）/ `Shift+L`（Key+文字）常驻标签、子图隔离、PNG 导出与视角记忆。
- **跨项目提效与自动化**：任意路由 `Ctrl+K` 跨项目全文检索、`Alt+N` 全局快速捕获、站内通知提醒中心、自定义字段、周期任务、回收站与只读 Git 提交关联。
- **MCP Agent 协同**：内置 Streamable HTTP（`/mcp`）与 stdio 双传输、26 个资源型工具、细粒度权限令牌、可视化调用审计台与 Agent 变更真撤销。

## 技术栈

Vue 3 · Naive UI · Fastify · SQLite (`better-sqlite3`) · WebSocket · MCP SDK · Docker

## 快速开始

### 方式一：Docker 部署（推荐）

```bash
cp .env.prod.example .env.prod
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

启动后访问 `http://127.0.0.1:3100`。

### 方式二：本机运行

环境要求：Node.js ≥ 22、`pnpm` 12。

```bash
pnpm install
pnpm build
pnpm start
```

开发模式可使用 `pnpm dev`（前端 `http://127.0.0.1:5173`，服务端 `http://127.0.0.1:3100`）。

> 也可以直接前往 **Releases** 下载预构建压缩包（免编译运行包或容器化部署包）。

## MCP 接入简介

1. 在页面进入「设置 → MCP 令牌」创建访问令牌（支持 `read` / `write` / `admin` 与项目范围限定）。
2. **Streamable HTTP**：连接 `http://127.0.0.1:3100/mcp`，请求头携带 `Authorization: Bearer <token>`。
3. **stdio**：配置环境变量 `MCP_TOKEN=<token>`，运行 `pnpm mcp`（生产构建包可运行 `node apps/server/dist/mcp/stdio.js`）。

## 开源协议

本项目采用 [Apache License 2.0](LICENSE) 开源协议。
