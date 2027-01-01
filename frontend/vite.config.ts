import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Where the built site sends its requests. The browser tests point this at a closed port (playwright.config.ts): with the
// default, a test that changes a setting would change it in the OpenTerm the developer has open on port 8000.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const previewApi = env.OPENTERM_PREVIEW_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: { allow: [".", "../docs"] }, // the help page reads its list of functions from docs/GUIDE.md
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
  preview: {
    proxy: {
      "/api": previewApi,
      "/ws": { target: previewApi.replace("http", "ws"), ws: true },
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
    reportCompressedSize: true,
    // Vite lists every lazy chunk's JS dependencies (hashed file names, which do not compress) inside the entry file
    // so it can fetch them in parallel. Keep only the CSS entries: the JS imports still load (the browser follows the
    // import graph, and idle preload warms the chunks anyway) but the startup file is ~2 KB gzip smaller.
    modulePreload: { resolveDependencies: (_file, deps) => deps.filter((d) => d.endsWith(".css")) },
    // Join files below 4 KB with a neighbour. The browser fetches six at a time, and GUI mode's first screen waited for about 30 of them.
    rollupOptions: { output: { experimentalMinChunkSize: 4_000 } },
  },
  test: { include: ["src/**/*.test.ts"], environment: "node", pool: "threads" }, // threads start faster than forks here
});
