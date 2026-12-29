# LAST HEARTH

_Hold the last light._

A tilted top-down, **pre-rendered 3D (Diablo-style)** co-op zombie survival RPG with base defense, built entirely in
[Blood](https://github.com/anomalyco/blood). Scavenge by day. Hold the Hearth by night.

## Play it

### Browser (recommended, needs Node or Python for a static server)

```sh
source ~/.zshrc
bash _tools/build_web.sh                    # builds web/last-hearth.wasm (~1.9 MB raw / 0.65 MB gzip)
python3 -m http.server -d web 8080          # open http://127.0.0.1:8080
```

`web/assets` is a symlink to `game/assets` so the synthesized audio (`game/assets/audio/*.wav`,
57 WAVs, 3.48 MB at 12 kHz music / 14 kHz SFX) is served alongside the client. Use Chrome/Firefox/Safari with pointer + keyboard.

### Desktop (Linux/macOS/Windows; native UI runtime libs required, see platforms.md)

```sh
cd game && blood build lh.client.main -o ../build/last-hearth
../build/last-hearth
```

Save/settings live in `~/.local/share/last-hearth/`. On Linux the native window needs
`wgpu-native` v29 in `/usr/local` plus Wayland/XCB/xkbcommon, libpng and libpulse-simple dev
headers: run `bash _tools/setup_linux_ui.sh` (prints any missing apt packages) and verify with
`bash _tools/playtest_native.sh` (Xvfb smoke, 6 screenshots) and
`bash _tools/playtest_native_coop.sh` (native co-op against the real crew server, 5 shots).
The native Linux build has full parity: pre-rendered 3D sprite world (`client/native/lh_world.c`
over the baked `game/assets/native/native_world.bin`), PulseAudio audio host, and direct HTTP
co-op (`LH_SERVER_URL` overrides `http://127.0.0.1:8080`). macOS/Windows are source-compatible
only (untested). Re-bake the native world pack after changing `web/models.js`:
`node _tools/bake_native_world.mjs`.

### Co-op (crew server)

```sh
cd game && blood build lh.server.main -o ../build/last-hearth-server
PORT=8080 DATA_DIR=../data WEB_DIR=../web ASSET_DIR=./assets ../build/last-hearth-server
# open http://127.0.0.1:8080 in two tabs -> Co-op -> Create crew / Join with code
```

The server hosts the web client and runs the authoritative crew sim (`POST /api/action`,
`POST /api/sync`), persisting crews under `DATA_DIR`. Two-client automated playtest:
`node _tools/playtest_coop.mjs` (38 checks: create/join → lobby → night 1 → Dawn cards →
Next Night → leave/rejoin). Details in `03_engineering/output/coop.md`.

## Controls

| Input | Action |
|---|---|
| Hold LMB on ground | Walk toward cursor |
| Hold LMB on a zombie | Fire / swing at it |
| Q | Class ability (Bulwark / Deadeye / Overclock / Field Kit) |
| E | Interact: open crate, open build panel on a pad, toggle repair, revive |
| 1 – 6 | Pick a structure while the build panel is open |
| Space | Dodge step |
| H | Use medkit |
| F | Swap gun / melee |
| R | Ready up / end the day |
| Esc | Pause / close build panel |

## Repo map (ICM workspace)

| Path | What |
|---|---|
| [AGENTS.md](AGENTS.md) | entry file and routing for people and agents |
| [01_design/](01_design/) | GDD, systems rules, campaign/save schema |
| [02_direction/](02_direction/) | art direction, audio direction, UX spec |
| [03_engineering/](03_engineering/) | architecture, rendering, netcode, platforms, conventions |
| [04_plan/](04_plan/) | roadmap + backlog |
| [05_playtest/](05_playtest/) | playtest plan, reports, bug log, screenshots |
| [06_release/](06_release/) | live status + changelog |
| `game/` | Blood workspace: `core`, `render`, `audio`, `bake`, `client`, `server` |
| `web/` | browser shell (HTML + patched `ui.web` host JS + bridge) |
| `_tools/` | check / build / playtest scripts |
| `.worktrees/` | per-workstream git worktrees (ignored) |

## Checks & playtests

```sh
source ~/.zshrc
bash _tools/studio_check.sh                                # docs links + blood check/test
bash _tools/ci_local.sh --quick                            # + web/native builds + browser smoke
node _tools/playtest_web.mjs --flow night1                 # full scripted night in headless Chrome
node _tools/playtest_web.mjs --flow title|save|codex|fail
```

Live status, test counts, evidence and known limits: [06_release/output/status.md](06_release/output/status.md).
Playtest reports: [05_playtest/output/reports/](05_playtest/output/reports/).

## Credits

Built by the LAST HEARTH studio: a director plus specialist seats (design, art, sound, simulation,
renderer, UI/client, netcode, QA). See [_shared/team_roles.md](_shared/team_roles.md).
