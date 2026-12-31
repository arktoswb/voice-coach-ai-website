/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Host and port come from configs/system/dev_server.json. This file runs in Node, so it
// reads the JSON itself; the app reads configs only through src/core/config.ts.
const devServer = JSON.parse(readFileSync(new URL("./configs/system/dev_server.json", import.meta.url), "utf8")) as {
  host: string;
  port: number;
};

export default defineConfig({
  plugins: [react()],
  server: { host: devServer.host, port: devServer.port, strictPort: true },
  preview: { host: devServer.host, port: devServer.port, strictPort: true },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
  },
});
