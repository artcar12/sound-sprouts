import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// `make dev` runs uvicorn on API_PORT (default 8000); the dev server proxies /api to it.
const apiPort = process.env.API_PORT ?? "8000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": `http://127.0.0.1:${apiPort}`,
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
  },
});
