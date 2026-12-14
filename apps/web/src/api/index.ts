import { createKboardClient } from "@kboard/api-client";
import { createDemoFetcher } from "../demo/demoFetch";

export const IS_DEMO_MODE =
  typeof import.meta !== "undefined" &&
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_DEMO_MODE === "true";

const envBase =
  typeof import.meta !== "undefined" &&
  typeof (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL === "string"
    ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
    : "";

export const kbApi = createKboardClient({
  ...(envBase ? { baseUrl: envBase } : {}),
  ...(IS_DEMO_MODE ? { fetcher: createDemoFetcher() } : {}),
});

export { KboardError, mapProblem } from "@kboard/api-client";
