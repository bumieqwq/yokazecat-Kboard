import type { Clock } from "../infra/clock.js";

export interface HealthStatus {
  status: "ok";
  version: string;
  uptime: number;
}

export function getHealthStatus(
  startedAt: number,
  clock: Clock,
  version: string,
): HealthStatus {
  return {
    status: "ok",
    version,
    uptime: Math.max(0, Math.floor((clock.now().getTime() - startedAt) / 1000)),
  };
}
