import type { RecurringService } from "./recurring-service.js";

const CHECK_INTERVAL_MS = 60 * 1000;

export class RecurringScheduler {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  public constructor(private readonly service: RecurringService) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.checkOnce();
    }, CHECK_INTERVAL_MS);
    this.timer.unref();
    this.checkOnce();
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  public checkOnce(): void {
    if (this.running) return;
    this.running = true;
    try {
      this.service.runDueAll();
    } finally {
      this.running = false;
    }
  }
}
