import { describe, expect, it } from "vitest";
import { TicketStore } from "./tickets.js";

describe("TicketStore", () => {
  it("签发时清扫已过期票据", () => {
    const tickets = new TicketStore();
    tickets.issue("project-1", 1_000);
    expect(tickets.pendingCount()).toBe(1);

    tickets.issue("project-1", 61_001);
    expect(tickets.pendingCount()).toBe(1);
  });
});
