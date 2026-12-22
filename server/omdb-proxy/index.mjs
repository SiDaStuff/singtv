#!/usr/bin/env node
/**
 * Minimal OMDb proxy for Sing TV.
 *
 * Keeps the OMDb API key server-side so it never ships inside the APK.
 * Uses only Node's built-in fetch (Node 18+); no dependencies.
 *
 *   OMDB_API_KEY=xxxx PORT=8787 node server/omdb-proxy/index.mjs
 *
 * Then build the web app with:
 *   VITE_OMDB_PROXY_URL=https://your-proxy.example.com/omdb
 *
 * The proxy accepts GET /omdb?<OMDb query params> (apikey is ignored), adds
 * the server-side key, and returns OMDb's JSON verbatim.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 8787);
const OMDB_API_KEY = (process.env.OMDB_API_KEY || "").trim();
// Comma-separated allowlist of browser origins. Default "*" is fine for a
// public read-only metadata proxy (no cookies/credentials are used).
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const TIMEOUT_MS = 10_000;

if (!OMDB_API_KEY) {
  console.error("OMDB_API_KEY is required (set it in the environment).");
  process.exit(1);
}

function corsHeaders(requestOrigin) {
  if (ALLOWED_ORIGINS.includes("*")) return { "Access-Control-Allow-Origin": "*" };
  if (requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin)) {
    return {
      "Access-Control-Allow-Origin": requestOrigin,
      Vary: "Origin",
    };
  }
  return {};
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=300",
    ...headers,
  });
  res.end(payload);
}

const server = createServer(async (req, res) => {
  const cors = corsHeaders(req.headers.origin);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      ...cors,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Accept, Content-Type",
      "Access-Control-Max-Age": "86400",
    });
    res.end();
    return;
  }

  if (req.method !== "GET") {
    send(res, 405, { Response: "False", Error: "Method not allowed" }, cors);
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname === "/health") {
    send(res, 200, { ok: true }, cors);
    return;
  }
  if (url.pathname !== "/omdb" && url.pathname !== "/") {
    send(res, 404, { Response: "False", Error: "Not found" }, cors);
    return;
  }

  const upstream = new URL("https://www.omdbapi.com/");
  for (const [key, value] of url.searchParams) {
    if (key.toLowerCase() === "apikey") continue;
    upstream.searchParams.set(key, value);
  }
  upstream.searchParams.set("apikey", OMDB_API_KEY);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(upstream, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    const text = await response.text();
    send(res, response.status, text, cors);
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    send(
      res,
      timedOut ? 504 : 502,
      {
        Response: "False",
        Error: timedOut ? "OMDb upstream timed out" : "OMDb upstream request failed",
      },
      cors
    );
  } finally {
    clearTimeout(timer);
  }
});

server.listen(PORT, () => {
  console.log(`OMDb proxy listening on http://localhost:${PORT}/omdb`);
});
