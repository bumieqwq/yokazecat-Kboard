import { describe, expect, it, vi } from "vitest";
import { EventBus, type DomainEvent } from "./event-bus.js";

const event: DomainEvent = {
  projectId: "project-1",
  kind: "item.created",
  entityId: "item-1",
  data: {},
};

describe("EventBus", () => {
  it("订阅者抛错时继续分发并报告错误", () => {
    const onError = vi.fn();
    const bus = new EventBus(onError);
    const laterHandler = vi.fn();
    bus.subscribe(() => {
      throw new TypeError("subscriber failed");
    });
    bus.subscribe(laterHandler);

    expect(() => bus.publish(event)).not.toThrow();
    expect(laterHandler).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "subscriber failed" }),
      event,
    );
  });
});
