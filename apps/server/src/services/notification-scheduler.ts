import type { NotificationService } from "./notification-service.js";

const SCAN_INTERVAL_MS = 5 * 60 * 1000;

export class NotificationScheduler {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  public constructor(private readonly service: NotificationService) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.checkOnce();
    }, SCAN_INTERVAL_MS);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  public checkOnce(): void {
    if (this.running) return;
    this.running = true;
    try {
      this.service.scanDueAndSla();
    } finally {
      this.running = false;
    }
  }
}
