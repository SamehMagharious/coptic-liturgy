import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// `npm run build`        -> normal multi-file build in dist/ (used by Capacitor & web hosting)
// `npm run build:single` -> one self-contained index.html in dist-single/ (easy to share / preview)
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react(), ...(mode === "single" ? [viteSingleFile()] : [])],
  build: {
    outDir: mode === "single" ? "dist-single" : "dist",
    assetsInlineLimit: mode === "single" ? 100_000_000 : 4096,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
}));
