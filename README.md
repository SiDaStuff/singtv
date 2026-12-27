# Sing TV (Fire TV / Android)

Sing TV is a movie, TV and live-sports app for **Amazon Fire TV** (Fire OS 7/8, Android 9+), built as a thin native Android WebView shell hosting a shared **React + TypeScript + Vite** frontend. App ID `com.singtv.app`, single-source version from `package.json`.

## Architecture

```
src/                    Shared web frontend (all app logic lives here)
  lib/spatialNav.ts     Deterministic D-pad focus engine (stable ids, history,
                        remembered focus, cached rects)
  lib/keys.ts           Shared Back / Activate / text-field helpers
  lib/omdb.ts           OMDb metadata service (+ optional proxy mode, filters, caches)
  lib/tmdb.ts           Optional TMDB details
  lib/embed.ts          Playback state, seeking and episode helpers
  lib/services.ts       Provider settings, embed URLs and origin-checked player messages
  lib/progress.ts       Watch history + resume positions (localStorage 'progress')
  lib/prefs.ts          Playback/accessibility prefs (autoplay, subtitles, reduced motion)
  lib/searchRecents.ts  Recent search queries
  lib/platform.ts       Host-shell adapter (window.AndroidShell bridge)
  components/           Home, Search, Details, Player, Sports, Settings, ErrorBoundary
android/                Native Fire TV Android app (Gradle/Java WebView shell)
  app/src/main/java/com/singtv/app/MainActivity.java
                        WebView host, remote-key bridge, fullscreen ChromeClient,
                        window.AndroidShell (dismissKeyboard/showKeyboard/reload)
  app/src/main/assets/  Staged web build (gitignored, from scripts/package-android.mjs)
scripts/package-android.mjs  Copies dist/ into android/app/src/main/assets/
server/omdb-proxy/      Tiny dependency-free Node proxy so the OMDb key stays server-side
```

The frontend is the single source of truth: the same components, styling, state and spatial-navigation engine run in the browser and inside the Android WebView.

### How the APK hosts the web app

`npm run build` produces `dist/` (relative asset paths, `base: "./"`). `node scripts/package-android.mjs` copies it into `android/app/src/main/assets/`. `MainActivity` serves those files through `WebViewAssetLoader` at `https://sidastuff.com/singtv-app/index.html` — **no dev server and no network dependency for the app itself** (only metadata, sports API and embeds go out over HTTPS). The owner-controlled domain is configured in `AppOrigin.java` with `setDomain`. Reserve `/singtv-app/` for APK files; this does not upload files or change the live website. Missing local assets do not fall through to website content, and only the bundled index can be a top-level app page.

On the first launch after this origin change, two local bootstrap documents copy watch history, preferences, player selection and recent searches from the old `appassets.androidplatform.net` storage. Existing values at the new origin are preserved, and the old storage is retained. No storage is uploaded. Settings → About → App origin shows the actual active origin.

- Remote D-pad/Enter/Back are consumed in `MainActivity.dispatchKeyEvent` and forwarded to the web app as `keydown` events (Back => keyCode 27 / Escape). Media Play-Pause / Next keys become `singtv:mediaplaypause` / `singtv:medianext` CustomEvents handled by the player.
- Top-level navigation away from the asset host is blocked; cleartext HTTP is disabled (`usesCleartextTraffic="false"`).
- HTML5 fullscreen from embeds is handled by `WebChromeClient` (custom view). The first navigation/Back key restores the app view and controls; subsequent keys operate the overlay. Held Select/Back presses do not activate multiple controls.
- WebView uses its default user agent, JavaScript/DOM storage and persistent first-/third-party session cookies for embedded players. It does not spoof another browser or bypass provider challenges.
- `window.AndroidShell` exposes `dismissKeyboard()`, `showKeyboard()` (system soft keyboard for native text entry) and `reload()`.

## Prerequisites

- **Frontend:** Node.js 20+.
- **Android APK:** JDK 17+ (Java 21 works), Android SDK with platform `android-35` and build-tools `36.0.0`, and `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) pointing at it. The Gradle wrapper (Gradle 8.9, AGP 8.7.3) is checked in.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install frontend deps |
| `npm run dev` | Browser preview at http://localhost:1420 (arrows = D-pad, Enter = Select, Esc = Back) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint over `src/` |
| `npm test` | Vitest suite (navigation, OMDb, embed/messages, progress, prefs, recents, keys, services, restart combo) |
| `npm run build` | Type-check + production web build |
| `npm run android:stage` | Copy `dist/` into Android assets |
| `npm run android:build` | Web build → stage → `gradlew assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk` |
| `npm run android:release` | Same for an unsigned release APK |
| `npm run android:install` | `adb install -r` the debug APK |
| `npm run android:run` | Launch `com.singtv.app/.MainActivity` on the connected device |

On Windows use `.\gradlew.bat` inside `android/` if invoking Gradle directly; the npm scripts call the wrapper.

## Configuration

Copy `.env.example` to `.env` (gitignored) and set what you need:

| Variable | Purpose |
|---|---|
| `VITE_OMDB_API_KEY` | OMDb key embedded in the build (direct mode; extractable from the APK — treat as public) |
| `VITE_OMDB_PROXY_URL` | URL of an OMDb proxy (e.g. `https://proxy.example.com/omdb`); when set, the key is not sent from the client |
| `VITE_TMDB_API_KEY` | Optional TMDB key for richer details |

Without any OMDb configuration the app runs in **demo mode** (branding, Settings, Sports, and a Search hint explaining what to set). See `server/omdb-proxy/README.md` for running the proxy.

## Features

### Search
- Live search begins at two trimmed characters, 400 ms after the last edit. Stale requests are canceled, and results update without moving keyboard focus.
- Search remains an optional button: Down reaches it from the keyboard actions; selecting it closes entry and focuses results. Paginated **Load more** preserves current results on an error.
- Three filters: All / Movies / TV shows.
- **Recent searches** sit to the left of the keyboard with explicit Left/Right routes. Queries are saved when submitted or when a result is selected, so partial typing does not fill history.
- Compact six-column alphabetical keyboard beside results; Fire TV does not open a second system keyboard. Physical keyboards also work.
- Search dismisses the keyboard and focuses the first result; Edit search preserves the query.
- Back hides the keyboard first, then leaves Search. Search stays mounted behind Details so results/focus survive Back.

### Playback
- Details shows **Play/Resume** when the item has a playable id (TMDB preferred, OMDb `?imdb=` fallback). For series a D-pad season/episode picker precedes playback; Back returns to Details.
- Player is a fullscreen iframe (no reliance on browser fullscreen for the player itself). Overlay controls are D-pad focusable: Back / Play-Pause / Mute / scrubber (∓10 s) / Next Episode (series).
- Native keys dispatched on `window` are handled safely. Player focus is reclaimed on iframe focus, window focus changes and native fullscreen exit; the last selected overlay control is preserved. A key first reveals hidden controls before activating them. From the seek bar, Down moves to the next control while Left/Right seek.
- Commands use `postMessage` with the **player's exact origin** (never `"*"`); incoming player messages must come from a known non-empty origin.
- Prefs from Settings flow into the embed: subtitle language and autoplay-next (`autonext` handled by the app; when off, an overlay offers Next Episode at the end).
- Robust states: 15 s load timeout with Retry/Back, missing-id and unavailable states with focus restored, error actions reachable by remote.
- Native iframe network/TLS failures show the failed host and offer another player. Failed ads/images do not interrupt playback. TLS certificates remain validated.
- Progress writes are throttled (8 s trailing) and flushed on pause/seek/exit/ended/unmount; finished items are marked `completed` and remain in Recently watched.
- Hardware media keys: Play/Pause toggles playback, Next advances episodes.
- Home shows **Recently watched**, newest first, including finished movies and the most recent episode per show. Selecting an unfinished title resumes it; completed titles restart. Removing a show removes its older episode history too. Featured/curated discovery rows are not displayed or fetched.

### Live sports
- Category pills, searchable list of live events, fullscreen embed playback with source switching.
- Fetches are cached briefly, use an `AbortController` + 10 s timeout, and retry in place (no page reload). Back leaves playback first; D-pad focus is confined to the player overlay while watching.

### Settings
- Play service switch (KeepFast / VidFast / VidUp), persisted immediately.
- Playback & accessibility: Autoplay next episode, subtitle language, Reduce motion (applies `.reduce-motion`; OS `prefers-reduced-motion` is also honored).
- Data: Clear watch history; Reload app (uses the Android shell reload when available).
- About & diagnostics: version (`__APP_VERSION__` from `package.json`), runtime, metadata API mode (proxy/direct/none), TMDB status, recently watched count.

### Resilience
- Top-level `ErrorBoundary` with a Reload action.
- Offline banner driven by `online`/`offline` events.
- Hidden kept-alive screens use `[hidden]`; spatial nav skips hidden elements and remembers per-screen focus.
- Spatial nav caches element rects between resize/scroll/registration invalidations.
- Shared key helpers (`isBackKey`, `isActivateKey`, `isTextField`) keep Back/Enter behavior consistent across the global handler, Player and Sports.

## Verification

**Verified in repo (TypeScript + Vitest + lint + builds):**
- `npx tsc -b`, `npm run lint` and `npm test`; regression coverage includes remote search submission/focus and native connection errors.
- `npm run build` and the Fire TV debug APK build (`gradlew assembleDebug`) succeed locally. APK: `android/app/build/outputs/apk/debug/app-debug.apk`.
- Browser checks cover navigation, search states, details/player logic, and pure helpers for embeds, progress, prefs, recents, keys and origin security.

**Pending — requires a physical Fire TV / ADB device:**
- Further device verification requires an attached Fire TV: compact keyboard/navigation, KeepFast/VidFast/VidUp autoplay and postMessage inside the Android WebView, HTML5 fullscreen custom-view Back handling, streaming/CDN reachability from the device network, and 10-foot UI legibility.
- Integration/device checklist: D-pad navigation across all screens; Select activation; Back chain Player → Details → Home and Sports player → Sports; live search and keyboard/results/recent navigation; overlay reveal/hide/seek/mute; Next Episode and episodechange auto-advance; subtitle + autoplay prefs; Recently watched replay/remove/clear and resume; Reload app; network loss/recovery; hardware Play/Pause and Next keys.

### VidUp on Fire OS

Choose **Settings → Player → VidUp**. During playback, select **Player controls**
to send remote input to VidUp for playback, seeking and audio. Press **Back**
to return to SingTV. VidUp documents playback events but does not specify a
command format for these actions.

SingTV uses `PLAYER_EVENT` and the matching entry from `MEDIA_DATA` to save
progress in the same watch history as the other players. SingTV manages Next
Episode and autoplay so each episode resumes at its own saved position.

### VidFast controls on Fire OS

VidFast embeds now load directly from `https://player.vidfast.vc`. Saved settings
using the previous VidFast domains are normalized when building an embed URL.
The app uses `remote=true` for VidFast's TV navigation and preserves the referrer.

The integration follows the provider's [command reference](https://docs.vidfast.vc/cmds)
and [player events](https://docs.vidfast.vc/events): the message listener is registered
before the iframe navigates. Each iframe has its own `playerId`, echoed in commands
and validated on events. The bridge-ready event triggers one public status request;
playback controls wait for media readiness. After an interaction prompt clears,
the app requests a fresh status without replaying rejected commands. Commands use unique request IDs,
incoming messages must match the direct iframe window and final origin, and the
overlay updates from media snapshots or successful acknowledgements. Unmute also
restores the last audible volume if the provider's volume is zero. Rejected or
unanswered commands do not flip the Play/Mute labels or move the timeline. There
is no recurring status polling or automatic retry of rejected controls.

**Provider requirement:** external playback/seek/audio commands require a
DNS-verified HTTPS embedding website with VidFast's external-controls switch
enabled. The current Fire OS shell uses the owner's `https://sidastuff.com`
origin through Android's custom-domain asset loader. Older APKs used
`appassets.androidplatform.net`, which the app owner cannot verify.
Changing the origin does not grant website permission by itself: complete the
dashboard/DNS steps below. VidFast may also require a real viewer action inside its player.
The API integration is enabled for ready sessions; the app does not infer a denial
from the device type or origin. It reports the actual code/message only when the
provider rejects a command, and does not imply the control succeeded.

#### Authorize sidastuff.com

1. In VidFast Dashboard → Websites, add `sidastuff.com` (no path).
2. On its Verification tab, copy the TXT record VidFast generates. In the
   `sidastuff.com` DNS zone, the host/name will normally be `_vidfast-verification`
   (full name `_vidfast-verification.sidastuff.com`). Use the **exact value from
   your VidFast dashboard**; it is account-specific and cannot be supplied by the app.
   Keep this TXT record after verification. Do not replace existing A/CNAME records.
3. Click Check verification and wait for Ownership verified.
4. Open Player → External Player Controls / Watch Party API, turn on Allow
   external player controls, and confirm API active.
5. Install the rebuilt APK with `adb install -r` and reopen the title to create
   a fresh iframe. Settings → About should show App origin `https://sidastuff.com`.

If an OMDb proxy has a restrictive CORS allowlist, allow `https://sidastuff.com`.
Native origin routing tests run with `cd android && ./gradlew testDebugUnitTest`.
Device validation is still needed for the one-time storage transfer and the
referrer/command authorization actually observed by VidFast.

When VidFast rejects a control or does not confirm it within ten seconds, the app
automatically switches to its built-in TV controls. Interaction/ad prompts also
hand the remote to the player. **Player controls** can still be chosen manually.
This mode focuses the iframe and forwards subsequent real Android key-down/key-up
events to WebView. The rejected action is not replayed: use the remote on the
visible player controls. **Back** always returns to app controls; normal app mode
keeps its focus guard. The app stops API control attempts for a rejected session,
suppresses duplicate transport/audio commands while awaiting a reply, and treats
matching media events as confirmation even if an acknowledgement is missing.
The return/help strip sits below the iframe so provider buttons remain accessible.
Settings still lets you select the other provider. This fallback
needs verification on a physical Fire TV; desktop/jsdom tests cannot validate
the device WebView's native key delivery.

### Diagnose a movie connection failure

Try Settings → Player → the other player. An SSL error alone does not establish that an ISP is blocking a host. Compare the same movie on the Fire TV using a phone hotspot. Check the device clock and system updates as well.

After installing a build with native connection diagnostics, reproduce the error and run on Ubuntu:

```bash
adb logcat -d -s SingTV.Network:W '*:S'
```

This logs failed hosts/error codes; failures from ads are logged too, but only a failure of the current iframe document raises the app's player error screen. Nested player/CDN failures may need WebView inspection. Debug APKs enable remote WebView inspection.

A VPN is separate device/router software, not an iframe option. WARP compatibility must be checked for the exact device/OS before installing it; a VPN cannot repair a provider's broken TLS configuration.

## CI

`.github/workflows/android.yml` runs two jobs:
1. **Frontend checks and tests** — `npm ci`, `npm run build`, `npm test` with optional `OMDB_API_KEY` / `TMDB_API_KEY` secrets and `OMDB_PROXY_URL` variable.
2. **Fire TV APK** — installs JDK 17 and Android SDK packages (`platforms;android-35`, `build-tools;36.0.0`), builds the web app, stages assets, runs `./gradlew assembleDebug`, and uploads the debug APK as the **Sing-TV-apk** artifact.

Commits are not pushed by this project's automation — push `main` yourself to trigger a run.
