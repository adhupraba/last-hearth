# Status — LAST HEARTH

_Last updated: 2026-12-28 · solo game playable in the browser; co-op in final integration._

## Milestone

| Milestone | State | Gate evidence |
|---|---|---|
| M0 Studio setup | **done** (spikes passed) | `web/probe-shot.png`; headless Chrome boot of `lh.client` in `smoke` flow |
| M1 Vertical slice | **done** | `night1` flow reaches Dawn in headless Chrome with 0 console errors |
| M2 Full solo game | **done** (content + campaign + saves + audio) | 196 Blood tests green; flows `title`/`save`/`codex`/`fail` pass; audio 57 WAVs wired |
| M3 Polish & feel | **in progress** | title diorama, FX, adaptive music + SFX wired; remaining: balance tuning beyond night 1, codex polish |
| M4 Co-op | **in progress** (`coop` worktree) | server + lobby + remote loop + 2-client Chrome playtest |
| M5 Release candidate | **pending** | full `ci_local.sh` matrix + tag `v0.1.0` after co-op merge |

## What works right now (on `main`)

**Browser (headless-Chrome verified):**
- Title with live Ashgrove diorama (slow camera drift, embers, day lighting) and menu.
- Create Warden (3 difficulties) → Campaign (3 districts × 4 night nodes, loadout selectors: class,
  gun, melee, card list, scrap bank) → Briefing (modifier chip, wave preview, boss callout,
  ability tooltip, level-up card offers) → **Game** → Dawn / Defeat.
- Game: tilted 2.5D diorama rendered as Blood triangles by `lh.render` (55° pitch / 28° yaw):
  3 district maps with roads, lots, houses, trees, cars, containers, tents, poles, walls;
  extruded structures; billboard players/zombies/bosses; Hearth brazier with animated flame;
  lighting (day/night blend, Hearth point light, moon/sun), fog modifier, night grade; FX
  (tracers, muzzle flashes, slashes, flamethrower cones, explosions, acid pools, shock zaps,
  hit sparks, blood decals, Hearth pulses, embers, screen shake).
- Full sim (`lh.core`): 4 classes with abilities + passives, 9 weapons with tiers/affixes/armory,
  6 structures with power/repair/overclock, 5 zombie kinds + 3 bosses with summons/acid/enrage,
  28 cards, 5 modifiers, 3-wave director, day crates & stragglers, downed/revive (solo defeat
  on downed), dawn healing, defeat rollback, endless formulas. 130 core tests.
- Input: click/hold-to-move, click zombie to fire/melee, Q ability, E interact (open crate,
  build panel, repair toggle, revive), Space dodge, H medkit, F swap, R ready, 1–6 build pick,
  Esc pause (Resume / Settings / Abandon Night). Build panel shows costs, power draw and
  `No power` / `Not enough scrap` reasons.
- Save: localStorage (`last-hearth/save/v1`, `last-hearth/settings/v1`), written on create,
  loadout changes, card picks, dawn; defeat restores the pre-night snapshot. Reload tested.
- Audio: 57 synthesized WAVs (8 music stems/one-shots at 32 kHz mono, 49 SFX at 44.1 kHz) baked
  deterministically by `lh.bake`; client drives WebAudio via bridge frames: 6-stem adaptive
  music (`lh.audio.music_targets`: title/day/hush/pressure/horde/boss with crossfades), one-shots
  for dawn/defeat, and event-mapped SFX (guns, melee, hits, deaths, abilities, build, repair,
  crate, heal, wave horn, boss roar, Hearth hit/alarm triggers).
- Browser host: vendored patched `ui.web` JS (imports/exports/handle, Canvas 2D triangle pass,
  label-slack fix, manual auto-start), Blood `web_export` (window ABI + `lh_outbox_take`,
  `lh_inbox_push`, `lh_test_state`), `web/app.js` bridge (HTTP / localStorage / WebAudio).

**Desktop (native Linux build verified; window not runnable on this machine):**
- `blood build lh.client.main` succeeds (all local dirs, Cloud none; same code as web minus bridge).
- Native store to `~/.local/share/last-hearth/` (or `$XDG_DATA_HOME`), `ui.run` app loop.
- Native audio is silent (no device host yet; miniaudio shim is post-M4). Visual runtime needs
  Wayland/XKB headers + wgpu-native v29 which this box lacks → playtests are headless Chrome.

**Co-op (`coop` branch, in progress):** see the merge once the Netcode seat reports.

## Automated checks (last run on `main`)

| Check | Command | Result |
|---|---|---|
| docs links | `python3 -I _tools/links.py` | pass |
| Blood check | `cd game && blood check` | `ok: check` |
| Blood tests | `cd game && blood test` | `196 passed, 0 failed` |
| web build | `bash _tools/build_web.sh` | `web/last-hearth.wasm` 1.66 MB raw / 576 KB gzip |
| native build | `cd game && blood build lh.client.main -o ../build/last-hearth` | ok |
| browser flows | `node _tools/playtest_web.mjs --flow <name>` | `smoke`, `title`, `night1`, `save`, `codex`, `fail` all pass, 0 console/page errors; night 1 bot run reports 56–63 fps (client tick estimate) through all 3 waves |

## Known gaps / limitations (honest list)

- **Co-op** not yet on `main` (M4 in progress); until merged, the Co-op button shows an
  explanation and points to Solo.
- **Native audio** is silent; browser audio is live.
- **Native window** not verifiable here (missing wgpu-native/XKB dev packages; no sudo). The
  binary builds; macOS/Windows are source-compatible only (untested).
- **Renderer**: the browser now uses a **pre-rendered 3D sprite pipeline** (`web/models.js` +
  `web/world.js` + `lh.render.build_world_ops`): software-baked 3D meshes (8-direction lit
  sprites for units, 3D structures/props) composited over procedural ground textures, with soft
  shadows, rotated autogun barrel, animated Hearth fire, dynamic lights, moonlit night grade,
  fog and vignette; Blood's `ui` layer draws HUD/menus + vector FX via `build_overlay`. Native
  window builds keep the vector-triangle renderer (`build_frame`). Headless Chrome (software
  canvas) measured ~53–60 fps in night 1; WebGPU remains unproven (upstream lacks a triangle pass).
- **Audio payload** is 9.52 MB (vs 3.5 MB target): 123 s of music at 32 kHz mono 16-bit is
  7.87 MB; acceptable for local/browser, consider trimming loop lengths or compressing later.
- **Android/iOS** are designed for (`ui.android` / `ui.ios`, touch controls) but not built —
  gated on the desktop/browser playtests and release tag.
- **Content verification**: night 1 is bot-verified end-to-end in the browser; nights 2–12,
  bosses and endless are covered by core sim/bot tests (`core/bot_tests.blood`,
  `stress_tests.blood`) but not yet by browser playtests.
- **Snapshot size** for co-op is larger than the 6 KB stretch target (field-per-field encoding).
- `game/webprobe` remains in the workspace as the reference export ABI probe.

## Commands

```sh
source ~/.zshrc
bash _tools/studio_check.sh          # doc links + blood check/test
bash _tools/ci_local.sh              # full matrix (docs, check, test, web, native, smoke)
bash _tools/build_web.sh             # -> web/last-hearth.wasm
node _tools/playtest_web.mjs --flow night1
```
