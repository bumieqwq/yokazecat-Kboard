import { createKboardClient } from "@kboard/api-client";

const envBase =
  typeof import.meta !== "undefined" &&
  typeof (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL === "string"
    ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL
    : "";

export const kbApi = createKboardClient({
  ...(envBase ? { baseUrl: envBase } : {}),
});

export { KboardError, mapProblem } from "@kboard/api-client";
