import { describe, expect, it } from "vitest";
import type { Clock } from "../infra/clock.js";
import { calculateDueDates, projectSla } from "./sla-service.js";

const createdAt = "2026-01-01T00:00:00.000Z";
function clock(now: string): Clock { return { now: () => new Date(now) }; }
function fields(overrides: Partial<Parameters<typeof projectSla>[0]> = {}) {
  return { severity: 1, createdAt, closedAt: null, firstResponseAt: null, responseDue: "2026-01-01T04:00:00.000Z", resolveDue: "2026-01-02T00:00:00.000Z", ...overrides };
}

describe("SLA 计算", () => {
  it("按阻断策略从创建时刻计算四小时和二十四小时截止", () => {
    expect(calculateDueDates(createdAt, { severity: 1, responseMinutes: 240, resolveMinutes: 1440 })).toEqual({ responseDue: "2026-01-01T04:00:00.000Z", resolveDue: "2026-01-02T00:00:00.000Z" });
  });
  it("按一般策略计算自然小时截止", () => {
    expect(calculateDueDates(createdAt, { severity: 3, responseMinutes: 1440, resolveMinutes: 10080 }).responseDue).toBe("2026-01-02T00:00:00.000Z");
  });
  it("未设置严重度时整个投影为空", () => {
    expect(projectSla(fields({ severity: null }), clock(createdAt)).state).toBeNull();
  });
  it("缺少截止时间时整个投影为空", () => {
    expect(projectSla(fields({ responseDue: null }), clock(createdAt)).resolveState).toBeNull();
  });
  it("截止前大于四分之一剩余时间保持正常", () => {
    expect(projectSla(fields(), clock("2026-01-01T02:00:00.000Z")).responseState).toBe("on_track");
  });
  it("剩余时间恰为四分之一时进入风险", () => {
    expect(projectSla(fields(), clock("2026-01-01T03:00:00.000Z")).responseState).toBe("at_risk");
  });
  it("响应截止后未响应判为超期", () => {
    expect(projectSla(fields(), clock("2026-01-01T04:00:00.001Z")).responseState).toBe("breached");
  });
  it("恰好到截止时尚未超期且不计入正剩余风险区间", () => {
    expect(projectSla(fields(), clock("2026-01-01T04:00:00.000Z")).responseState).toBe("on_track");
  });
  it("在响应截止前响应判为达成", () => {
    expect(projectSla(fields({ firstResponseAt: "2026-01-01T03:59:00.000Z" }), clock("2026-01-01T05:00:00.000Z")).responseState).toBe("met");
  });
  it("在响应截止后响应仍判为超期", () => {
    expect(projectSla(fields({ firstResponseAt: "2026-01-01T04:01:00.000Z" }), clock("2026-01-01T05:00:00.000Z")).responseState).toBe("breached");
  });
  it("完成时间不晚于解决截止时判为达成", () => {
    expect(projectSla(fields({ closedAt: "2026-01-01T23:59:00.000Z" }), clock("2026-01-03T00:00:00.000Z")).resolveState).toBe("met");
  });
  it("完成时间晚于解决截止时判为超期", () => {
    expect(projectSla(fields({ closedAt: "2026-01-02T00:01:00.000Z" }), clock("2026-01-03T00:00:00.000Z")).resolveState).toBe("breached");
  });
  it("恰好在截止时完成不算在截止前达成", () => {
    expect(projectSla(fields({ closedAt: "2026-01-02T00:00:00.000Z" }), clock("2026-01-03T00:00:00.000Z")).resolveState).toBe("breached");
  });
  it("聚合状态取响应和解决中更严重的一项", () => {
    expect(projectSla(fields({ firstResponseAt: "2026-01-01T04:01:00.000Z" }), clock("2026-01-01T04:30:00.000Z")).state).toBe("breached");
  });
});
