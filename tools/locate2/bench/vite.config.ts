// Builds the dev-only acoustic benchmark like production (same worker + wasm bundling as the app).
// npx vite build --config tools/locate2/bench/vite.config.ts && npx vite preview --config tools/locate2/bench/vite.config.ts
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root: here,
  base: "/",
  publicDir: fileURLToPath(new URL("../../../public", import.meta.url)),
  build: { outDir: "/tmp/bench-dist", emptyOutDir: true },
  preview: { port: 4180 },
});
