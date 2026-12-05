# Kboard (`yokazecat-Kboard`)

本地优先的个人项目管理看板。每个项目独立存放在一个目录内（自带 SQLite 数据库与附件目录），支持整包备份恢复、多视图协作、项目星图可视化，以及面向 AI Agent 的标准 MCP 工具服务。

## 核心特性

- **本地优先与目录隔离**：单项目即单文件夹（SQLite + 附件 + 备份），支持一键全工作区完整备份/恢复、单项目保险库恢复与安全删除。
- **多视图管理**：看板（泳道/分列/批量操作）、表格列表、迭代/版本/里程碑、缺陷收件箱与统计报表。
- **2D/3D 项目星图**：跨项目与条目关系可视化，支持显式阻塞/依赖连线、防环校验、子图隔离与 PNG 导出。
- **自动化与效率工具**：自定义字段、定时/事件自动化规则、周期性任务、回收站与只读 Git 提交关联。
- **MCP Agent 集成**：内置 Streamable HTTP（`/mcp`）与 stdio 双传输、细粒度权限令牌、操作审计及 Agent 变更一键回滚。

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
