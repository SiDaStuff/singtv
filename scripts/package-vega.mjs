#!/usr/bin/env node
/**
 * Prepares the vega/ shell for `react-native build-vega`:
 * 1. Verifies the production web build exists (../dist from `npm run build`).
 * 2. Copies dist/* into vega/assets/ so the .vpkg serves them at
 *    file:///pkg/assets/index.html (the WebView shell's source URI).
 *
 * Usage: node scripts/package-vega.mjs   (run from the repo root)
 */
import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const dist = resolve(root, "dist");
const assets = resolve(root, "vega", "assets");

if (!existsSync(dist) || !existsSync(resolve(dist, "index.html"))) {
  console.error("dist/index.html not found. Run `npm run build` first.");
  process.exit(1);
}

rmSync(assets, { recursive: true, force: true });
cpSync(dist, assets, { recursive: true });

const size = statSync(resolve(assets, "index.html")).size;
console.log(`Copied web build to vega/assets (${size} bytes index.html).`);
console.log("Next: cd vega && npm install && npx react-native build-vega");
