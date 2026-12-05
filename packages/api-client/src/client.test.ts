import { describe, expect, it } from "vitest";
import { createKboardClient, KboardError, mapProblem, resolveWebSocketUrl } from "./index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: status === 204 ? {} : { "content-type": "application/json" },
  });
}

describe("@kboard/api-client", () => {
  it("builds typed resource requests with baseUrl and query encoding", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const client = createKboardClient({
      baseUrl: "http://127.0.0.1:3100/",
      fetcher: async (url, init) => {
        calls.push({
          url,
          method: init?.method ?? "GET",
          ...(typeof init?.body === "string" ? { body: init.body } : {}),
        });
        if (url.endsWith("/api/v1/modules")) return jsonResponse({ modules: [] });
        if (url.includes("/items/search")) return jsonResponse({ items: [] });
        return jsonResponse({}, 204);
      },
    });

    await client.modules.list();
    await client.items.search("proj-1", { q: "登录", priority: 1, limit: 20 });
    await client.views.delete("proj-1", "view/1");

    expect(calls).toEqual([
      { url: "http://127.0.0.1:3100/api/v1/modules", method: "GET" },
      {
        url: "http://127.0.0.1:3100/api/v1/projects/proj-1/items/search?q=%E7%99%BB%E5%BD%95&priority=1&limit=20",
        method: "GET",
      },
      { url: "http://127.0.0.1:3100/api/v1/projects/proj-1/views/view%2F1", method: "DELETE" },
    ]);
  });

  it("maps ProblemDetails codes including MODULE_DISABLED", () => {
    const disabled = mapProblem(404, { code: "MODULE_DISABLED", detail: "disabled" });
    expect(disabled).toBeInstanceOf(KboardError);
    expect(disabled.code).toBe("MODULE_DISABLED");
    expect(disabled.message).toBe("当前功能模块未启用");

    const fallback = mapProblem(500, { code: "UNKNOWN_CODE", detail: "自定义详情" });
    expect(fallback.message).toBe("自定义详情");
  });

  it("resolves WebSocket url from baseUrl or fallback origin", () => {
    const client = createKboardClient({ baseUrl: "https://kboard.local:8443" });
    expect(resolveWebSocketUrl(client.transport, "p1")).toBe("wss://kboard.local:8443/ws?projectId=p1");

    const relative = createKboardClient();
    expect(resolveWebSocketUrl(relative.transport, "p1", { protocol: "http:", host: "127.0.0.1:5173" })).toBe(
      "ws://127.0.0.1:5173/ws?projectId=p1",
    );
  });

  it("supports project delete body, workspace backups, vault, and download URLs", async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const client = createKboardClient({
      baseUrl: "http://127.0.0.1:3100",
      fetcher: async (url, init) => {
        calls.push({
          url,
          method: init?.method ?? "GET",
          ...(typeof init?.body === "string" ? { body: init.body } : {}),
        });
        return jsonResponse({ ok: true });
      },
    });

    await client.projects.delete("p1", {
      confirmName: "Alpha",
      backupBeforeDelete: true,
      deleteVaultBackups: false,
    });
    await client.workspaceBackups.export(true);
    await client.workspaceBackups.list();
    await client.vault.list();

    expect(calls[0]).toEqual({
      url: "http://127.0.0.1:3100/api/v1/projects/p1",
      method: "DELETE",
      body: JSON.stringify({
        confirmName: "Alpha",
        backupBeforeDelete: true,
        deleteVaultBackups: false,
      }),
    });
    expect(calls[1]).toEqual({
      url: "http://127.0.0.1:3100/api/v1/backups/workspace",
      method: "POST",
      body: JSON.stringify({ includeAttachments: true }),
    });
    expect(client.workspaceBackups.downloadUrl("kboard-full-20261205-120000-12345678.kbwkp.zip")).toBe(
      "http://127.0.0.1:3100/api/v1/backups/workspace/kboard-full-20261205-120000-12345678.kbwkp.zip/download",
    );
    expect(client.backups.downloadUrl("p1", "alpha.kbkp.zip")).toBe(
      "http://127.0.0.1:3100/api/v1/projects/p1/backups/alpha.kbkp.zip/download",
    );

    const mismatch = mapProblem(400, { code: "PROJECT_DELETE_CONFIRM_MISMATCH" });
    expect(mismatch.message).toContain("名称");
  });
});
