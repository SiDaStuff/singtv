#!/usr/bin/env node
/**
 * Prepares the vega/ shell for `react-native build-vega`:
 * 1. Verifies the production web build exists (../dist from `npm run build`).
 * 2. Copies dist/* into vega/assets/ so the .vpkg serves them at
 *    file:///pkg/assets/index.html (the WebView shell's source URI).
 *
 * Usage: node scripts/package-vega.mjs   (run from the repo root)
 */
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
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

// The app icon must live at vega/assets/image/<name>.png (Vega [package]
// manifest spec: 512x512 PNG, referenced as @image/<name>.png).
const iconSrc = resolve(root, "vega", "singtv_icon.png");
const iconDir = resolve(assets, "image");
if (!existsSync(iconSrc)) {
  console.error("vega/singtv_icon.png not found — referenced by manifest.toml.");
  process.exit(1);
}
mkdirSync(iconDir, { recursive: true });
cpSync(iconSrc, resolve(iconDir, "singtv_icon.png"));

const size = statSync(resolve(assets, "index.html")).size;
console.log(`Copied web build to vega/assets (${size} bytes index.html).`);
console.log("Next: cd vega && npm install && npx react-native build-vega");
