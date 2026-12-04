import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { openDatabase } from "./infra/database.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function setup(disabledModules?: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "kboard-v25-"));
  const registry = openDatabase(join(dir, "registry.db"));
  const app = createApp({
    registry,
    workspaceRoot: dir,
    logger: false,
    ...(disabledModules ? { disabledModules } : {}),
  });
  await app.ready();
  cleanups.push(async () => {
    await app.close();
    registry.close();
    await rm(dir, { recursive: true, force: true });
  });

  const projectRes = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    payload: { name: "导出同步项目", slug: "v25-demo", keyPrefix: "EXP", color: "#39C5BB" },
  });
  expect(projectRes.statusCode).toBe(201);
  const projectId = (projectRes.json() as { project: { id: string } }).project.id;
  return { app, projectId };
}

describe("数据导入与导出插件 mod.export", () => {
  it("支持 Markdown / CSV(带 BOM) / JSON 导出以及 Markdown 清单预览与批量导入建卡", async () => {
    const { app, projectId } = await setup();

    // 空清单或无列表项返回 400 EXPORT_IMPORT_EMPTY
    const emptyRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/import/markdown`,
      payload: { markdown: "# 只有标题没有任务行", dryRun: true },
    });
    expect(emptyRes.statusCode).toBe(400);
    expect((emptyRes.json() as { code: string }).code).toBe("EXPORT_IMPORT_EMPTY");

    // 预览 Markdown 任务清单
    const sampleMd = [
      "## 本周计划",
      "- [ ] [feature] [P2] 支持 CSV 导出 #后端 #效率",
      "  需要带 UTF-8 BOM 防止 Excel 中文乱码",
      "- [x] [bug] [P1] 修复移动端顶栏溢出 #前端",
      "- [ ]   ",
    ].join("\n");

    const previewRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/import/markdown`,
      payload: { markdown: sampleMd, dryRun: true },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json() as {
      items: Array<{ title: string; kind: string; priority: number; done: boolean; labels: string[]; body: string }>;
      warnings: string[];
      createdKeys?: string[];
    };
    expect(preview.items).toHaveLength(2);
    expect(preview.items[0]).toMatchObject({
      title: "支持 CSV 导出",
      kind: "feature",
      priority: 2,
      done: false,
      labels: ["后端", "效率"],
      body: "需要带 UTF-8 BOM 防止 Excel 中文乱码",
    });
    expect(preview.items[1]).toMatchObject({
      title: "修复移动端顶栏溢出",
      kind: "bug",
      priority: 1,
      done: true,
      labels: ["前端"],
    });
    expect(preview.warnings.length).toBeGreaterThan(0);
    expect(preview.createdKeys).toBeUndefined();

    // 正式导入建卡
    const commitRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/import/markdown`,
      payload: { markdown: sampleMd, dryRun: false },
    });
    expect(commitRes.statusCode).toBe(200);
    const committed = commitRes.json() as { createdKeys: string[] };
    expect(committed.createdKeys).toEqual(["EXP-1", "EXP-2"]);

    // 导出 CSV（验证 UTF-8 BOM 与中文内容）
    const csvRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/export?format=csv`,
    });
    expect(csvRes.statusCode).toBe(200);
    const csv = csvRes.json() as { format: string; content: string; count: number; filename: string };
    expect(csv.count).toBe(2);
    expect(csv.filename.endsWith(".csv")).toBe(true);
    expect(csv.content.startsWith("\uFEFF")).toBe(true);
    expect(csv.content).toContain("支持 CSV 导出");
    expect(csv.content).toContain("后端 / 效率");

    // 导出 Markdown
    const mdRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/export?format=markdown`,
    });
    expect(mdRes.statusCode).toBe(200);
    const md = mdRes.json() as { content: string; count: number };
    expect(md.count).toBe(2);
    expect(md.content).toContain("# 导出同步项目 · 条目导出报告");
    expect(md.content).toContain("**EXP-1** 支持 CSV 导出");
    expect(md.content).toContain("- [x] **EXP-2** 修复移动端顶栏溢出");

    // 导出 JSON
    const jsonRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/export?format=json`,
    });
    expect(jsonRes.statusCode).toBe(200);
    const parsedJson = JSON.parse((jsonRes.json() as { content: string }).content) as {
      count: number;
      items: Array<{ key: string }>;
    };
    expect(parsedJson.count).toBe(2);
    expect(parsedJson.items.map((i) => i.key)).toContain("EXP-1");
  });

  it("禁用 mod.export 后返回 404 且核心功能正常", async () => {
    const { app, projectId } = await setup(["mod.export"]);
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/export?format=csv`,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("GitHub 轻量同步插件 mod.github-sync", () => {
  it("默认纯离线未配置报错；配置脱敏 PAT 后支持拉取、幂等增量更新、状态回推与网络失败降级", async () => {
    const { app, projectId } = await setup();

    // 默认未配置，直接同步应返回 400 GITHUB_NOT_CONFIGURED（不发任何网络请求）
    const unconfigured = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/github/sync`,
      payload: { direction: "full" },
    });
    expect(unconfigured.statusCode).toBe(400);
    expect((unconfigured.json() as { code: string }).code).toBe("GITHUB_NOT_CONFIGURED");

    // 启动本地 Mock GitHub API 服务器
    let failMode = false;
    const pushedStates: Array<{ number: number; state: string }> = [];
    const remoteIssues = [
      {
        number: 101,
        title: "登录按钮暗色模式对比度偏低",
        body: "请调整按钮文字颜色",
        state: "open",
        html_url: "https://github.com/acme/kboard/issues/101",
        updated_at: "2026-12-04T08:00:00Z",
        labels: [{ name: "bug" }],
      },
      {
        number: 102,
        title: "feat: support mobile board",
        body: "PR body",
        state: "closed",
        html_url: "https://github.com/acme/kboard/pull/102",
        updated_at: "2026-12-04T09:00:00Z",
        pull_request: { merged_at: "2026-12-04T09:00:00Z" },
      },
    ];

    const mockServer = createServer((req, res) => {
      if (failMode) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "Service Unavailable" }));
        return;
      }
      if (req.method === "GET" && req.url?.startsWith("/repos/acme/kboard/issues")) {
        expect(req.headers.authorization).toBe("Bearer ghp_mock0000000000abcd");
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(remoteIssues));
        return;
      }
      if (req.method === "PATCH" && req.url === "/repos/acme/kboard/issues/101") {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => {
          const parsed = JSON.parse(body) as { state: string };
          pushedStates.push({ number: 101, state: parsed.state });
          remoteIssues[0]!.state = parsed.state;
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify(remoteIssues[0]));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const address = mockServer.address();
    const port = typeof address === "object" && address ? address.port : 0;
    cleanups.push(async () => {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    });

    // 保存配置并校验 PAT 脱敏（绝不回传明文）
    const saveRes = await app.inject({
      method: "PUT",
      url: `/api/v1/projects/${projectId}/github/config`,
      payload: {
        enabled: true,
        owner: "acme",
        repo: "kboard",
        apiBaseUrl: `http://127.0.0.1:${port}`,
        token: "ghp_mock0000000000abcd",
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const savedConfig = (saveRes.json() as { config: { hasToken: boolean; tokenHint: string } }).config;
    expect(savedConfig.hasToken).toBe(true);
    expect(savedConfig.tokenHint).toBe("ghp_••••abcd");
    expect(JSON.stringify(saveRes.json())).not.toContain("ghp_mock0000000000abcd");

    // 首次拉取同步：新建 2 条目（1 bug issue + 1 merged PR）
    const sync1 = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/github/sync`,
      payload: { direction: "full" },
    });
    expect(sync1.statusCode).toBe(200);
    expect((sync1.json() as { result: { pulledCount: number; createdCount: number } }).result).toMatchObject({
      pulledCount: 2,
      createdCount: 2,
      updatedCount: 0,
      pushedCount: 0,
    });

    // 再次同步保持幂等（不重复建卡）
    const sync2 = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/github/sync`,
      payload: { direction: "full" },
    });
    expect(sync2.statusCode).toBe(200);
    expect((sync2.json() as { result: { createdCount: number; updatedCount: number } }).result).toMatchObject({
      createdCount: 0,
      updatedCount: 0,
    });

    // 验证条目详情挂载了 githubLinks
    const detail1 = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/items/EXP-1` })
    ).json() as { item: { kind: string; githubLinks: Array<{ githubNumber: number; githubKind: string; githubState: string }> } };
    expect(detail1.item.kind).toBe("bug");
    expect(detail1.item.githubLinks[0]).toMatchObject({
      githubNumber: 101,
      githubKind: "issue",
      githubState: "open",
    });

    // 在看板将 EXP-1 移至 completed，执行回推同步
    await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/items/EXP-1/move`,
      payload: { statusId: "completed" },
    });
    const syncPush = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/github/sync`,
      payload: { direction: "push" },
    });
    expect(syncPush.statusCode).toBe(200);
    expect((syncPush.json() as { result: { pushedCount: number } }).result.pushedCount).toBe(1);
    expect(pushedStates).toEqual([{ number: 101, state: "closed" }]);

    // 网络/上游异常时优雅降级并记录失败日志
    failMode = true;
    const syncFail = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/github/sync`,
      payload: { direction: "pull" },
    });
    expect(syncFail.statusCode).toBe(502);
    expect((syncFail.json() as { code: string }).code).toBe("GITHUB_API_FAILED");

    const cfgAfter = (
      await app.inject({ method: "GET", url: `/api/v1/projects/${projectId}/github/config` })
    ).json() as { config: { lastError: string | null }; logs: Array<{ status: string }> };
    expect(cfgAfter.config.lastError).toContain("503");
    expect(cfgAfter.logs[0]!.status).toBe("error");
  });

  it("禁用 mod.github-sync 后返回 404 且核心不受影响", async () => {
    const { app, projectId } = await setup(["mod.github-sync"]);
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/github/config`,
    });
    expect(res.statusCode).toBe(404);
  });
});
