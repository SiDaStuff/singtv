# Sing TV — Fire TV Stick 4K Select launch failure diagnosis (Dec 16, 2026)

## Symptom
Tapping the Sing TV icon (or `vega device launch-app`) does nothing. No window,
no crash dialog, back to launcher instantly.

## What actually happens on-device (verified via live log stream)
1. LCM receives the launch request, adds the app record, spawns the process.
2. The app connects to system services (device-config, message-router, app-control).
3. Within ~100 ms: `Returned error -1 from LAUNCH callback` (lcm-server).
4. `acr_core_dump`: `Process 'com.singtv.app' (PID=xxxxx) crashed with signal 3` (SIGQUIT),
   custom reason **AppNotResponding**, stack is entirely Amazon framework code
   (libappfwkutils_async, liblifecycle-management-internal-component, liborpheus-app-interface,
   libstem_init). No app JS/Hermes/WebView frame ever runs.
5. Splash service shows/stops the splash in ~0.7 s.

## Key finding: it is NOT app-specific
The same instant-LAUNCH-failure SIGQUIT happens for **every sideloaded app on
the stick**:
- `com.singtv.app.main` (Sing TV, v0.3.0 freshly built & installed Dec 16)
- `com.silas.webviewtest.main` (clean RN template app)
- `com.silas.hwtest.main` (same failure logged Dec 11 in ~/hwtest-log.NMQlH4)

A fresh v0.3.0 build (`vega build --build-version 0.3.0`, uninstall + reinstall)
was installed successfully and still fails identically, as does a reboot.
Therefore the app bundle (including the WebView shell and the Vite web build)
is not the blocker — the device is refusing to run sideloaded packages.

## Environment facts
- Device: Fire TV Stick 4K Select ("callie"), OS 2.1 (TV Ship/534), armv7, devmode shows enabled.
- Host SDK: Vega SDK 2.0.15159 (main channel, LATEST available without restricted-repo auth; no 2.1 SDK published).
- Manifest auto-inserts `[[needs.module]]` for vega.os, keplerscript_4, webview_4 — matches template app.
- Install works fine; only *launch* is blocked (fresh "Package version decrease" error was
  resolved by uninstalling the newer on-device copy first).

## Most likely cause
Known platform behavior: AFTVnews ("Sideloading is truly dead on the Fire TV
Stick 4K Select with Vega OS", aftvnews.com) reports every sideloaded Vega app
eventually stops launching on this device; the launch gate appears tied to the
developer-mode session state, which can silently expire ("Authenticating"
state in Developer Options).

## Recommended fix (needs the TV screen + your Amazon developer account)
1. On the stick: Settings → My Fire TV → Developer Options → Developer Mode.
   If it shows anything other than a clean "Enabled", select Continue to get a
   fresh 6-digit validation code.
2. On the Linux host (10.0.0.49):
   - `~/vega/bin/vega devmode login` (browser sign-in with the Amazon developer account)
   - `~/vega/bin/vega devmode enable-device --code XXXXXX`
   - Let the stick reboot.
3. Verify:
   - `~/vega/bin/vega device launch-app -d 10.0.0.83:5555 -a com.singtv.app.main`
   - `~/vega/bin/vega device is-app-running -d 10.0.0.83:5555 -a com.singtv.app.main`

If re-activation does not restore launches, the remaining option is an OS
update check on the stick (OS 2.1 may have changed the sideload policy; SDK
2.0.15159 is the newest public SDK), and reporting to Amazon developer support
with an ACR (crash fingerprint `com_singtv_app_3_7b15f81b1886a2eb9790d0dc39fd1c44`).

## Note for later (once launches work again)
The packaged `index.html` uses `<script type="module" crossorigin>` from
`file:///pkg/assets/`. If the WebView enforces strict file-URL CORS, the page
may render black even when the shell launches. If that appears, switch Vite to
a legacy (non-module) build or strip the `crossorigin` attributes in
`scripts/package-vega.mjs`.

## Debugging aids on the Linux host
- `ssh-run.ps1` (Windows side) wraps SSH command execution to 10.0.0.49.
- Live device logs: `~/vega/bin/vega device start-log-stream -d 10.0.0.83:5555`
- Log pull: `~/vega/bin/vega device copy-logs -d 10.0.0.83:5555 -a system/var_log --directory /tmp/x`
- The Vega Virtual Device cannot boot on this host (i5-4590 passes AVX2/KVM checks but
  times out at 60 s — likely too little RAM), so on-device testing is the only path.
