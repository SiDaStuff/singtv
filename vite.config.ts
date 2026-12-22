import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // Relative base so the built index.html works from file:///pkg/assets/
  // inside the Vega .vpkg as well as from any web server.
  base: "./",
  // Tauri expects a fixed port, failing if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: false,
  },
  // Env variables starting with VITE_ are exposed to the frontend (incl. OMDb key in demo builds — see README)
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    // Tauri supports es2021; minify for smaller bundle
    target: "es2021",
    minify: "esbuild",
    sourcemap: false,
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    globals: true,
  },
});
