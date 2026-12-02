import type { LoggerOptions } from "pino";

export function createLogger(): LoggerOptions {
  return {
    level: process.env.LOG_LEVEL ?? "info",
    base: { service: "kanban-server" },
  };
}
