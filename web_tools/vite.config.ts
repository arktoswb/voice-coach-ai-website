import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// The web tools' own server and build, apart from the website's: root is this folder,
// so the website's dev server and build never see these pages. Host, port and the list
// of tools come from configs/web_tools/web_tools.json. This file runs in Node, so it reads
// the JSON itself; pages read configs only through src/core/config.ts.
const webTools = JSON.parse(readFileSync(new URL("../configs/web_tools/web_tools.json", import.meta.url), "utf8")) as {
  host: string;
  port: number;
  tools: string[];
};
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("."),
  // The website's public files, such as the fonts the themes name.
  publicDir: here("../public"),
  plugins: [react()],
  server: { host: webTools.host, port: webTools.port, strictPort: true },
  preview: { host: webTools.host, port: webTools.port, strictPort: true },
  build: {
    outDir: here("../dist-web-tools"),
    emptyOutDir: true,
    rollupOptions: {
      input: Object.fromEntries([
        ["index", here("index.html")],
        ...webTools.tools.map((tool) => [tool, here(`${tool}/index.html`)]),
      ]),
    },
  },
});
