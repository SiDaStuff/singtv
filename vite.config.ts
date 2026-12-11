import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
