/// <reference types="vitest/config" />
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { defineConfig, type UserConfig } from "vite";

// Host and port come from configs/system/dev_server.json. This file runs in Node, so it
// reads the JSON itself; the app reads configs only through src/core/config.ts.
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
const devServer = read<{
  host: string;
  port: number;
  phone: { host: string; port: number; service_path: string };
}>("./configs/system/dev_server.json");

/** npm run dev:phone: the website for a phone on the same network, as dev_server.json says. */
function forPhone(): UserConfig {
  const { host, port, service_path } = devServer.phone;
  const service = read<{ base_url: string }>("./configs/system/service.json").base_url;
  return {
    plugins: [react(), basicSsl()],
    define: { "import.meta.env.VITE_SERVICE_URL": JSON.stringify(service_path) },
    server: {
      host,
      port,
      strictPort: true,
      proxy: { [service_path]: { target: service, rewrite: (path) => path.slice(service_path.length) } },
    },
  };
}

export default defineConfig(({ mode }) =>
  mode === "phone"
    ? forPhone()
    : {
        plugins: [react()],
        server: { host: devServer.host, port: devServer.port, strictPort: true },
        preview: { host: devServer.host, port: devServer.port, strictPort: true },
        test: {
          environment: "jsdom",
          include: ["tests/**/*.test.{ts,tsx}"],
        },
      },
);
