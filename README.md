# Sing TV (Vega OS)

Sing TV is a minimal movie and TV discovery app for **Amazon Vega OS** (Fire TV Stick devices running OS 2.0), built as a thin React Native shell that hosts the existing **React + TypeScript + Vite** web frontend inside the **Vega WebView** (`@amazon-devices/webview`, Chromium-based). App ID `com.singtv.app`. Discovery only — no playback or streaming.

## Architecture

```
src/               The shared web frontend (all app logic lives here)
  lib/spatialNav.ts    Deterministic D-pad focus engine (stable ids, history, back)
  lib/omdb.ts          OMDb data service (search s/page, details i&plot=full)
  lib/embed.ts         keepfast.st embed URL builder + player message/scrubber logic
  lib/progress.ts      Continue-watching persistence (localStorage 'progress')
  lib/platform.ts      Tiny platform adapter (Vega WebView detection)
  components/PlayerScreen.tsx  Fullscreen player + D-pad overlay + episode picker
vega/              The Vega OS shell
  index.js             RN entry point
  src/App.tsx          WebView host (loads file:///pkg/assets/index.html)
  manifest.toml        Vega manifest (package id, webview module, keyboard service)
  assets/              Copied from ../dist by scripts/package-vega.mjs (gitignored)
scripts/package-vega.mjs  Stages the web build into vega/assets
```

The frontend is the single source of truth: the same components, styling, state, data models and spatial-navigation engine run in the browser and inside the Vega WebView. The shell is ~50 lines.

## How the .vpkg bundles the web app

`npm run build` produces `dist/` (relative asset paths, `base: "./"`). `node scripts/package-vega.mjs` copies it into `vega/assets/`. `react-native build-vega` then packages the RN shell plus `assets/` into the `.vpkg`; the WebView loads `file:///pkg/assets/index.html` — **no dev server, no network dependency for the app itself** (only OMDb calls go out over HTTPS).

## Prerequisites

- **Frontend / browser:** Node.js 20+.
- **Vega builds and device runs:** the Vega SDK toolchain, which Amazon supports on **macOS and Linux** (Windows is not a supported host). On an Ubuntu VM:

  ```bash
  curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash && source ~/vega/env
  vega --version        # verify CLI + active SDK
  ```

  The SDK ships React Native 0.83 tooling; the shell pins `@amazon-devices/webview ^4.0.2` per the Vega 2.0 WebView docs. Run `vega project doctor` inside `vega/` after `npm install` to validate version compatibility against your installed SDK.

## Commands

| Command | What it does | Verified here |
|---|---|---|
| `npm install` | Install frontend deps | ✅ |
| `npm run dev` | Browser preview at http://localhost:1420 (arrows = D-pad, Enter = Select, Esc = Back) | ✅ |
| `npm run build` | Type-check + production web build (relative base) | ✅ |
| `npm test` | Vitest: spatial navigation, OMDb parsing, embed builder, player messages, scrubber math, progress store | ✅ 41/41 |
| `npm run vega:build` | Build web → stage into `vega/assets` → `react-native build-vega` → `.vpkg` | ❌ needs Vega SDK (Linux/macOS) |
| `npm run vega:run` | `vega run-app <vpkg> com.singtv.app -d VirtualDevice` | ❌ needs Vega SDK + VVD |

### Building and running on the Ubuntu VM

```bash
# one-time
curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash && source ~/vega/env

# every build
npm install
npm run vega:build          # produces vega/build/<arch>-debug/singtv_<arch>.vpkg
vega virtual-device start   # boot the Vega Virtual Device
npm run vega:run            # install + launch (x86_64 vpkg; use aarch64 vpkg on M-series Macs)
```

`armv7` vpkg targets real Fire TV Stick hardware; `vega run-app <vpkg> com.singtv.app -d <deviceSerial>` installs on device.

## Search and OMDb

- **An API key is required for search.** Without one, Home shows branding, Settings and Search with an empty-state hint; the Search screen explains how to configure the key.
- Search submits explicitly (Enter; never per keystroke) over HTTPS with `s` + `page`; details use `i` + `plot=full`; Load more pages results.
- Press **down/up inside the search field** to leave it and navigate results/Back. Escape dismisses the keyboard, then goes back.
- Set the key at build time via gitignored `.env`: `VITE_OMDB_API_KEY=...`, or via the `OMDB_API_KEY` repository secret for GitHub Actions builds (see CI below). **A build-time key is extractable** from the JS bundle inside the `.vpkg` — treat it as public; production would use a backend proxy.
- Errors, HTTP failures, malformed JSON, `N/A` fields, and missing/insecure posters have fallbacks covered by tests. OMDb CORS was verified (`Access-Control-Allow-Origin: *`); the Vega WebView is Chromium and makes the same direct requests.

## Playback (keepfast.st embeds)

- Details shows a primary **▶ Play** action when the item has a playable id (TMDB preferred, OMDb `?imdb=` fallback). For series, a D-pad **season → episode picker** (spatial nav, stable ids) precedes playback; Back from the picker returns to Details.
- The player is an **always-fullscreen** viewport-hosted iframe (`allow="autoplay; fullscreen; picture-in-picture; encrypted-media"`, `allowfullscreen`). The browser fullscreen API is never called — the player simply fills the viewport.
- **Overlay** (all controls D-pad focusable via the spatial-nav engine): appears on any key, auto-hides after 3.5 s, re-shows on any key. Back / Play-Pause / scrubber (left/right = ∓10 s with key-repeat) / Mute. Commands go to the embed with `postMessage({type:'KF_CMD',...})`; state syncs from `PLAYER_EVENT` messages. First Back shows the overlay; with the overlay visible, Back exits to Details with focus restored.
- **Continue watching:** `MEDIA_DATA` and a fallback `PLAYER_EVENT` tracker persist to localStorage under `progress` (`{id,type,title,watched,duration,last_updated}`), including an episode identity for series. Partially watched titles show in a **Continue Watching** row on Home (and a Progress line on Details); resuming opens the embed with `?t=<watched>`.
- States: spinner while the frame loads; clean error state with Back if the embed fails.

## Play services (settings screen)

The embed provider is switchable **in the app**: Home → ⚙ Settings → Play service → Enter activates KeepFast or VidFast. The choice persists in localStorage (`singtv:service-config`) and applies immediately and on every future launch. Built-in providers:
- **KeepFast** — `/movie/{tmdbId}|?imdb=` · `/tv/{tmdbId}/{s}/{e}|?imdb=&season=&episode=`, resume via `t`, commands `{type:'KF_CMD'}`
- **VidFast** — `/movie/{id}?autoPlay=true` · `/tv/{id}/{s}/{e}?nextButton=true&autoNext=true`, resume via `startAt`, theme mint, commands `{command, time|level|muted}`

Both report `PLAYER_EVENT`/`MEDIA_DATA`; progress tracking and the D-pad overlay work identically with either.

## TV shows

- The episode picker's season count comes from OMDb `totalSeasons` (fallback 1 when absent); each season's episode list (with titles, fallback "Episode N") is fetched from OMDb's season endpoint (`i=ID&Season=N`) and cached in memory for the session. Unknown seasons resolve to an empty row with an "unavailable" note, not an error.
- Progress is keyed **per episode** (`{itemId}:s{N}e{N}`), so each episode of a show keeps its own position; Continue Watching labels series as "Show title / S1E3 — 20 min left" and resumes that episode with its own `?t=`.
- Back chain: Player → Details → Home (the picker sits between Details and the Player and Back from it returns to Details).

## Vega specifics (why the shell is thin)

- D-pad arrows (keyCodes 37–40), Enter (13) are delivered to web content by default; Back (27) reaches the web app because the shell sets `allowSystemKeyEvents={true}` — the frontend's Escape handling therefore works identically on-device and in-browser.
- `hasTVPreferredFocus={true}` gives the WebView initial focus so the first arrow key press navigates the web UI.
- Spatial navigation is implemented in the web layer (`src/lib/spatialNav.ts`); Vega's native spatial nav is not used, avoiding any double-handling.
- Manifest declares the Kepler WebView module and the input-method (soft keyboard) service; cleartext HTTP is blocked by default (WebView 4.0.2+), and the app only talks HTTPS to OMDb.

## Vega device testing checklist

Manual verification required on a physical Fire TV Stick 4K Select (OS 2.0) — none of this is covered by browser testing:

1. **Autoplay starts** — open a search result, confirm playback begins without pressing anything (shell sets `mediaPlaybackRequiresUserAction={false}`; embed carries `autoplay=1` + the `allow` attribute).
2. **D-pad reveals overlay** — press any arrow while playing; the overlay must appear, then auto-hide after ~3.5 s.
3. **Focus moves** — arrows move focus Back → Play/Pause → Scrubber → Mute; Enter on Play/Pause toggles playback.
4. **Left/right seeks** — with the scrubber focused, left/right seek ∓10 s and the time labels update (key-repeat held down).
5. **Back exits** — with the overlay hidden, Back shows it; with it visible, Back exits to Details with focus restored. (Back must be delivered as keyCode 27 to web content — `allowSystemKeyEvents={true}`; the WebView consumes Back regardless, so exit must run in web JS.)
6. **Continue watching persists** — watch ≥30 s, exit, restart the app; the Continue Watching row shows the title and resume passes `?t=<watched>`.
7. **Overlay keeps focus** — click into the video / let the embed autofocus; focus must snap back to the overlay controls (Play/Pause) within ~1 s, so the remote never gets lost inside the embed.
8. **Restart combo** — press Enter ×3 then Back ×3 (each phase within 4 s, no arrow keys in between): the app reloads to the splash screen. Any arrow press cancels the sequence.

## What is verified vs pending

**Verified in this repo (browser, Chromium desktop):**
- Type-check clean, **57/57 vitest tests** (spatial nav, OMDb parsing + season endpoint, embed URL builder, player message handling, scrubber math, progress store + per-episode keying, season-count logic, episode labels), production build with relative paths.
- Playwright end-to-end with screenshots at 1280×720: Home (hero zone + real poster images, `naturalWidth > 0` asserted on all 3), Details (movie AND series layouts), episode picker driven by OMDb `totalSeasons` (5 season rows for Breaking Bad, 62 titled episode pills, first episode "Pilot"), Player overlay (play/pause state, scrubber fill, times), Back chain Player → Details → Home, Continue Watching with per-episode keys and `?t=` resume, search states.

**Pending — blocked without the Vega SDK / device:**
- The `.vpkg` build itself (`npm run vega:build`) — requires the Vega SDK on macOS/Linux.
- On-device verification: keepfast embed autoplay inside the Vega WebView, D-pad/Back key delivery, overlay timing, soft keyboard, real streaming, and CDN reachability of poster images from the device network. See the checklist above. Nothing here claims device testing.

## CI

`.github/workflows/vega.yml` runs frontend build + tests on every push/PR, then builds the `.vpkg` on `ubuntu-latest` after installing the Vega SDK (run with `NONINTERACTIVE=true` and piped default answers so the installer doesn't hang on prompts in CI), uploading **Sing-TV-vpkg**.

**OMDb key in CI:** add a repository secret named `OMDB_API_KEY` (GitHub repo → Settings → Secrets and variables → Actions → New repository secret) with your key from [omdbapi.com/apikey.aspx](https://www.omdbapi.com/apikey.aspx). The workflow passes it to both builds as `VITE_OMDB_API_KEY: ${{ secrets.OMDB_API_KEY }}`, so pushed builds have working search. On fork pull requests secrets are unavailable and the build falls back to an empty key (search returns nothing, app still runs). As with any build-time key, it is extractable from the shipped bundle — treat it as public; a production app would proxy through a backend.

Commits are not pushed by this project's automation — push `main` yourself to trigger a run.
