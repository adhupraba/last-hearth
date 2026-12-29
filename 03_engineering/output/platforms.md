# Platforms, Builds and Host Glue

Toolchain: **Blood 0.0.25** (`source ~/.zshrc`; binary at `~/.blood/bin/blood`). Clang 16+,
`wasm-ld`, Node 26 / Bun for JS checks, Chrome for browser playtests. All package versions are
pinned by `game/package.lock` (committed).

## 1. Target matrix

| Target | Phase | Build | Status in this repo |
|---|---|---|---|
| Browser (wasm32-unknown-unknown) | **v1** | `blood build lh.client.web_export --target wasm32-unknown-unknown --emit cdylib -o web/last-hearth.wasm` | primary playtest target (headless Chrome) |
| Linux x64 native | **v1** | `blood build lh.client.main -o build/last-hearth` | build + headless tests required; window needs Linux UI libs (below) |
| macOS arm64 native | v1 | same command on a Mac (Xcode CLT 16.3+) | source-compatible; verified by CI/docs only here |
| Windows x64 native | v1 | same command (experimental in Blood) | source-compatible; not verified here |
| Android arm64 | **post-v1 gates** | `ui.android` cdylib + NDK/APK | designed for, not built yet |
| iOS arm64 | **post-v1 gates** | `ui.ios` staticlib + Xcode app | designed for, not built yet |

Gate for starting Android/iOS: desktop + browser playtests pass the 12-night campaign solo and
in 4-player co-op with no open P1 bugs (`05_playtest/output/`).

## 2. Browser build & run

```
game/  ->  blood build lh.client.web_export --target wasm32-unknown-unknown --emit cdylib -o ../web/last-hearth.wasm
web/   ->  index.html, app.js, vendor/blood-ui/{abi,window,render,host,editor,trap}.js (patched per netcode §5)
serve  ->  python3 -m http.server (dev)  or  build/last-hearth-server (game server, serves web/ + game/assets/)
```

- `lh.client.web_export` is a package of `@export` functions wrapping `ui.web.Surface` for the
  window ABI (the names `window.js` calls: `open_surface`, `close_surface`, `step_surface`,
  `edit_surface`, `read_surface_*`) plus the bridge exports (`lh_outbox_take`, `lh_inbox_push`)
  and the per-frame game logic (sim/snapshot handling happens inside `step_surface`).
- `index.html` needs the elements the stock host expects: `#surface` (plus `#back`, `#labels`,
  `#access`), load scripts as ES modules. `app.js` boots via `start({ wasmUrl, imports, onWindow })`
  from the patched host and runs the bridge.
- Audio assets served at `/assets/audio/*.wav`; the server maps `game/assets/` → `/assets/`.
- Browser requirements: WebGPU when available, Canvas 2D fallback automatically; WebAudio after
  first gesture. No service worker, no PWA in v1.

## 3. Native build & run

```
cd game && blood build lh.client.main -o ../build/last-hearth
```

- Linux runtime needs `wgpu-native` v29 in `/usr/local`, a Vulkan driver (Mesa lavapipe works
  under Xvfb), and dev headers for Wayland/XCB/xkbcommon/FreeType/HarfBuzz/Fontconfig
  (`_tools/setup_linux_ui.sh` checks pkg-config and installs wgpu-native v29.0.1.1; the four
  packages usually missing on Ubuntu are `libxkbcommon-dev libxkbcommon-x11-dev libxcb-xkb-dev
  libx11-xcb-dev`). On a machine without them the binary still builds a stub whose window host
  reports unavailable.
- Verified 2026-12-29: real window under Xvfb + lavapipe via `_tools/playtest_native.sh`
  (Title → Create → Campaign → Briefing → Game day → Night; screenshots in
  `05_playtest/output/screenshots/native/`). The native window still draws the legacy vector
  `build_frame` renderer, has no audio device host and no native co-op HTTP transport.
- macOS: Xcode CLT 16.3+; Metal renderer; app bundle optional (plain binary for v1).
- Windows: experimental (Win32, D3D12, DirectWrite); not a release gate in this repo run.
- Native client has the same screens and sim. Storage: `~/.local/share/last-hearth/` (or
  `$XDG_DATA_HOME/last-hearth/`): `save.json`, `settings.json`. Audio via the miniaudio shim
  when vendored (`_tools/fetch_vendor.sh`); otherwise silent build.
- Co-op on desktop uses the same HTTP API through the native host (`std.sys.Net` or a thin
  `pkg/http` client call).

## 4. Server build & deployment

```
cd game && blood build lh.server.main -o ../build/last-hearth-server
PORT=8080 DATA_DIR=./data WEB_DIR=../web ASSET_DIR=./assets ./build/last-hearth-server
```

- Binds `0.0.0.0:8080` (`http.serve_with(port, ServeOptions { addr: http.ANY_ADDR }, ...)`).
- Friends open `http://<host>:8080` in a browser; desktop clients can point at `http://<host>:8080`
  via the Co-op screen's server field (default `http://127.0.0.1:8080`).
- For the open internet, put Caddy/nginx in front for TLS (Blood's TLS is pre-alpha/unaudited:
  never expose it directly to untrusted networks). No accounts; crew codes are the only secret.
- Data: `DATA_DIR/crews/<CODE>.json`; atomic writes; corrupt files quarantined as `.corrupt`.

## 5. Assets and generated files

- `game/assets/audio/*.wav` — committed outputs of `blood run lh.bake.main` (deterministic).
- `web/last-hearth.wasm` — build artifact (git-ignored); built by `_tools/build_web.sh`.
- `build/` — native/server binaries (git-ignored).
- Nothing else is generated into the repo.

## 6. Automated verification matrix (`_tools/ci_local.sh`)

| Check | Command | Gate |
|---|---|---|
| Docs links | `python3 -I _tools/links.py` | must pass |
| Blood check + lint | `cd game && blood check && blood lint` | must pass |
| Blood tests | `cd game && blood test` | must pass |
| Audio bake + QA | `blood run lh.bake.main` then `blood test -k audio` | deterministic + passes |
| Native build | `blood build lh.client.main` | must succeed |
| Web build | `blood build lh.client.web_export --target wasm32-unknown-unknown --emit cdylib` | must succeed |
| Server build | `blood build lh.server.main` | must succeed |
| Browser boot smoke | `node _tools/playtest_web.mjs --smoke` (Chrome headless) | screenshot + zero console errors |
| Scripted night | `node _tools/playtest_web.mjs --night 1` | reaches Dawn / documented result |

## 7. Mobile readiness (deferred, designed for)

- **Android:** add `Dep { name: "ui.android", source: .Blood, allow_ffi: true }`; entry exports
  `blood_android_open/close/event/snapshot` wrapping `ui.android.Surface<Msg>`; host C sources
  copied from `pkg/ui/android/host` per its README; build `cdylib` for `android-arm64`; APK
  packaging script. Input: touch (drag to move, tap enemies to fire, ability buttons as HUD
  controls). Store/audio/net host services map to Android APIs. The renderer, sim, content and
  screens are reused unchanged.
- **iOS:** `lh.core`/`lh.render`/`lh.client` compile to `ios-arm64` staticlib via `ui.ios.Surface`
  and `BloodViewController`; Xcode project, touch controls as Android; audio via AVAudioEngine.
- Both require the desktop/browser parity gates first; no mobile work starts before then.

## 8. Known environment limits (recorded, not blockers)

- This build machine has no Wayland/XKB dev headers or wgpu-native, so the native window cannot
  open here; Linux native verification = compile + headless tests + (optional post-M1) vendor
  setup with Xvfb. Browser (Chrome) is the visual playtest target.
- macOS/Windows builds are not runnable in this environment; only source compatibility is kept.
