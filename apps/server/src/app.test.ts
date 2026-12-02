import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { APP_VERSION } from "@kboard/shared";
import { createApp } from "./app.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("GET /health", () => {
  it("返回状态、版本与运行时长", async () => {
    const directory = await mkdtemp(join(tmpdir(), "kanban-health-"));
    temporaryDirectories.push(directory);
    const database = new Database(join(directory, "health.db"));
    const app = createApp({ registry: database, workspaceRoot: directory, logger: false });

    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      version: APP_VERSION,
      uptime: 0,
    });
    await app.ready();
    await app.close();
    database.close();
  });
});
