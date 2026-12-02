import { describe, expect, it } from "vitest";
import { getHealthStatus } from "./health-service.js";

describe("getHealthStatus", () => {
  it("使用注入的时钟计算运行时长", () => {
    const clock = { now: () => new Date("2026-12-02T00:00:05.000Z") };

    expect(
      getHealthStatus(Date.parse("2026-12-02T00:00:00.000Z"), clock, "0.1.0"),
    ).toEqual({
      status: "ok",
      version: "0.1.0",
      uptime: 5,
    });
  });
});
