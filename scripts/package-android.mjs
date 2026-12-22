#!/usr/bin/env node
/**
 * Stages the production web build into the Android app's assets:
 * dist/* -> android/app/src/main/assets/, served by MainActivity through
 * WebViewAssetLoader at https://appassets.androidplatform.net/assets/.
 *
 * Usage: node scripts/package-android.mjs   (run from the repo root)
 */
import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const dist = resolve(root, "dist");
const assets = resolve(root, "android", "app", "src", "main", "assets");

if (!existsSync(dist) || !existsSync(resolve(dist, "index.html"))) {
  console.error("dist/index.html not found. Run `npm run build` first.");
  process.exit(1);
}

rmSync(assets, { recursive: true, force: true });
cpSync(dist, assets, { recursive: true });

const size = statSync(resolve(assets, "index.html")).size;
console.log(`Copied web build to android/app/src/main/assets (${size} bytes index.html).`);
console.log("Next: cd android && gradlew assembleDebug");
