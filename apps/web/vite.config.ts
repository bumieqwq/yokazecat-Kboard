import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:3100";
const wsTarget = apiTarget.replace(/^http/i, "ws");

export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [vue()],
  server: {
    host: process.env.VITE_HOST ?? "127.0.0.1",
    port: Number(process.env.VITE_PORT ?? "5173"),
    ...(process.env.VITE_USE_POLLING === "true"
      ? { watch: { usePolling: true, interval: 300 } }
      : {}),
    proxy: {
      "/api": apiTarget,
      "/ws": { target: wsTarget, ws: true },
      "/health": apiTarget,
      "/mcp": apiTarget,
    },
  },
});
