# OMDb proxy

A tiny dependency-free Node server that keeps the OMDb API key off the client.

## Run

```powershell
$env:OMDB_API_KEY = "your-omdb-key"
node server/omdb-proxy/index.mjs
```

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OMDB_API_KEY` | — (required) | OMDb key used server-side |
| `PORT` | `8787` | Listen port |
| `ALLOWED_ORIGINS` | `*` | Comma-separated origin allowlist for CORS |

Endpoints:

- `GET /omdb?<OMDb query params>` — proxies to `https://www.omdbapi.com/` with the server key (any `apikey` param from the client is stripped).
- `GET /health` — `{ "ok": true }`.

## Build the app against it

```powershell
$env:VITE_OMDB_PROXY_URL = "https://your-proxy.example.com/omdb"
npm run android:build
```

The proxy is read-only and uses no cookies/credentials, so `Access-Control-Allow-Origin: *` is safe for a public deployment. If you host it behind a custom domain, narrow `ALLOWED_ORIGINS` as needed (the Android WebView origin is `https://sidastuff.com`; older APKs used `https://appassets.androidplatform.net`).
