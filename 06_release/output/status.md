# Status — LAST HEARTH

_Last updated: 2026-12-29 · solo + co-op playable on browser **and native Linux** (3D pre-rendered sprites, audio, HTTP co-op); physics + gore; compact snapshots; audio 3.48 MB; tagged `v0.1.7`._

## Milestone

| Milestone | State | Gate evidence |
|---|---|---|
| M0 Studio setup | **done** (spikes passed) | `web/probe-shot.png`; headless Chrome boot of `lh.client` in `smoke` flow |
| M1 Vertical slice | **done** | `night1` flow reaches Dawn in headless Chrome with 0 console errors |
| M2 Full solo game | **done** (content + campaign + saves + audio) | 214 Blood tests green; flows `title`/`save`/`codex`/`fail` pass; audio 57 WAVs wired |
| M3 Polish & feel | **in progress** | title diorama, FX, adaptive music + SFX wired; remaining: balance tuning beyond night 1, codex polish |
| M4 Co-op | **done** (merged from `coop`) | `_tools/playtest_coop.mjs`: 38 checks, 19 shots, 0 console/page errors |
| M5 Release candidate | **done** | full `ci_local.sh` matrix green (incl. co-op flow) + tag `v0.1.0` |
| Post-v0.1.1 hardening | **done** | campaign flows `boss`/`rail`/`quarantine`, co-op auto-reconnect + server hardening, 4-frame walk cycles, weathering, rail tracks |
| Physics pass (v0.1.3) | **done** | radial blasts (launcher/frag/shock coil), Shockwave + ZombieLaunched events, knockback while staggered, underdamped spring lean, ragdoll tumble/bounce/settle in FX + 3D sprites; `physics` browser flow |
| Gore pass (v0.1.4) | **done** | overkill body tear → `ZombieGibbed` (never bosses), 7-chunk meat/skin/bone gib sim with bounces + landing splats, large blood pools + directional splatter; `physics` flow checks gibs |
| Backlog pass (v0.1.5) | **done** | compact snapshot codec (75-zombie horde ≤ 6 KB), audio 9.52 → 4.83 MB, `boss8` + `endless` browser flows (12 total), 12-night campaign bot test |
| Native bring-up (v0.1.6) | **done** | real wgpu/XCB/ Wayland native window builds & runs; `setup_linux_ui.sh` + `playtest_native.sh` (Xvfb smoke, 6 screenshots) |
| Native parity (v0.1.7) | **done** | native 3D world renderer (baked 3D sprite pack + C compositor, ~2.7/255 mean diff vs world.js), PulseAudio native audio host, native HTTP co-op + `playtest_native_coop.sh`; audio 4.83 → 3.48 MB |

## What works right now (on `main`)

**Browser (headless-Chrome verified):**
- Title with live Ashgrove diorama (slow camera drift, embers, day lighting) and menu.
- Create Warden (3 difficulties) → Campaign (3 districts × 4 night nodes, loadout selectors: class,
  gun, melee, card list, scrap bank) → Briefing (modifier chip, wave preview, boss callout,
  ability tooltip, level-up card offers) → **Game** → Dawn / Defeat.
- Game: tilted 2.5D diorama (55° pitch / 28° yaw) painted in the browser by a **pre-rendered 3D
  sprite pipeline**: `web/models.js` bakes 3D meshes (houses, trees, cars, containers, tents,
  poles, walls, Hearth, 6 structures, crates, 4 Warden classes, 4 zombie kinds, 3 bosses) into
  lit anti-aliased sprites (8 directions for units, 2-frame attack cycle); `web/world.js`
  composites them over procedural ground textures with soft shadows, rotated autogun barrel,
  animated Hearth fire, additive lights, night grade, fog, vignette. Blood's `ui` layer adds
  HUD/menus and vector FX (tracers, slashes, flames, explosions, acid pools, zaps, hit sparks,
  blood decals, rings, HP bars). Native Linux composites the same ops through the C renderer
  (`client/native/lh_world.c`) over the baked 3D pack; `build_frame` stays as a fallback.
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
- Audio: 57 synthesized WAVs (8 music stems/one-shots at 12 kHz mono, 49 SFX at 14 kHz) baked
  deterministically by `lh.bake`; client drives WebAudio via bridge frames: 6-stem adaptive
  music (`lh.audio.music_targets`: title/day/hush/pressure/horde/boss with crossfades), one-shots
  for dawn/defeat, and event-mapped SFX (guns, melee, hits, deaths, abilities, build, repair,
  crate, heal, wave horn, boss roar, Hearth hit/alarm triggers).
- Browser host: vendored patched `ui.web` JS (imports/exports/handle, Canvas 2D triangle pass,
  label-slack fix, manual auto-start), Blood `web_export` (window ABI + `lh_outbox_take`,
  `lh_inbox_push`, `lh_test_state`), `web/app.js` bridge (HTTP / localStorage / WebAudio).

**Desktop (native Linux window verified with the real wgpu backend):**
- `blood build lh.client.main` succeeds (all local dirs, Cloud none; same code as web minus bridge).
  With `libxkbcommon-dev libxkbcommon-x11-dev libxcb-xkb-dev libx11-xcb-dev` + wgpu-native v29 in
  `/usr/local` (`_tools/setup_linux_ui.sh`) the binary opens a real window; **`_tools/playtest_native.sh`**
  drives it under Xvfb + lavapipe through Title → Create → Campaign → Briefing → Game day → Night
  (6 screenshots in `05_playtest/output/screenshots/native/`; wired into `ci_local.sh`).
- **Native 3D painted world:** the same `build_world_ops` JSON is composited by
  `game/client/native/lh_world.c` over `game/assets/native/native_world.bin` (baked from
  `web/models.js` by `_tools/bake_native_world.mjs`: 48 sprites / 551 images + 9 ground tiles
  + shadow). Software canvas → RGBA frame → uploaded as a ui image (replaced per frame);
  FX/overlay triangles stay on the ui layer. Native title/game/co-op screens match the browser
  3D look (mean per-channel diff ~2.7/255 on a reference frame); vector `build_frame` remains
  only as fallback when the pack is missing.
- **Native audio:** `client/native/lh_audio.c` (PulseAudio simple sink via `libpulse-simple`;
  works on PipeWire) mixes the same WAV loops/SFX on a worker thread; PipeWire shows the active
  LAST HEARTH stream. Silent-safe if no audio server is reachable.
- **Native co-op:** `http.Client.Reactor` (opened for plain HTTP + private addresses) speaks
  the same `/api/action` + binary `/api/sync` protocol; `LH_SERVER_URL` overrides the default
  `http://127.0.0.1:8080`. `_tools/playtest_native_coop.sh` drives Co-op → Create Crew → HTTP
  peer join/ready → host start → day → `R` → night (5 screenshots, `native/coop-01..05.png`;
  wired into `ci_local.sh`).
- Native store to `~/.local/share/last-hearth/` (or `$XDG_DATA_HOME`), `ui.app.Runner` loop.
- Native repaint cadence is 33 ms (30 fps); macOS/Windows are source-compatible only (untested
  here); the native join-by-code text field is not yet driven by an automated native flow
  (host path + HTTP peer is).

**Co-op (merged from `coop`):**
- `lh.server` (Blood `http.App`): rooms, `/api/action` (create/join/lobby/loadout/ready/start/
  pick_card/next/retry/leave), `/api/sync` (36-byte input, binary snapshot or JSON phase/crew),
  lazy 30 Hz sim stepping per room, shared event log with per-member cursors, crew store on disk
  (`DATA_DIR/crews/*.json`), static web+assets serving.
- Client: crew lobby (code, 4 slots, class cycle, ready, start, leave), 25 Hz snapshot sync,
  remote game loop (own member HUD, co-op tag, retry/leave, dawn picks per member, host Next),
  solo save backup on entering co-op, **auto-reconnect** after a server restart (`ACT_REJOIN`:
  401/bad token → join by crew code + name → fresh token → lobby). Two-client headless-Chrome
  flow passes (42 checks, 20 shots, incl. killing + respawning the server mid-session).
- Server hardening: corrupt crew files quarantined to `<CODE>.corrupt`; idle rooms (10 min with
  everyone gone) swept from memory (crew files stay on disk); 4-player crew start/sync tested.
- Co-op sync fixes: `pick_card` reply offers wire format (`{a,b,c}` — previously failed to decode,
  causing duplicate picks/412); crew `rev` guard against stale replies; `merge_pending_input`
  preserves one-shot input edges across step boundaries; 0.8 s Dawn pick lock in co-op.
- Limits: background tabs throttle sync to ~1 Hz (browser notice shows on hidden co-op tabs); no TLS; native build shows a server-required
  notice; native co-op now works via HTTP; snapshot ~66 B/zombie (75-zombie horde ≤ 6 KB, 100 zombies ~7.6 KB). Details: `coop.md`.

## Automated checks (last run on `main`)

| Check | Command | Result |
|---|---|---|
| docs links | `python3 -I _tools/links.py` | pass |
| Blood check | `cd game && blood check` | `ok: check` |
| Blood tests | `cd game && blood test` | `231 passed, 0 failed` |
| web build | `bash _tools/build_web.sh` | `web/last-hearth.wasm` ~1.9 MB raw / 0.65 MB gzip |
| native build | `cd game && blood build lh.client.main -o ../build/last-hearth` | ok (with real Wayland/XCB/wgpu backend on this box) |
| native smoke | `bash _tools/playtest_native.sh` | PASS — Xvfb + lavapipe, 6 screenshots (title → night), 3D world renderer, diff checks |
| native co-op smoke | `bash _tools/playtest_native_coop.sh` | PASS — real crew server, native create/start/sync, 5 screenshots, diff checks |
| browser flows | `node _tools/playtest_web.mjs --flow <name>` | 12 flows pass: `smoke`, `title`, `save`, `codex`, `fail`, `night1`, `boss` (night 4 Butcher → Dawn → night 5), `boss8` (night 8 Old Rail boss → Dawn → night 9), `rail`, `quarantine`, `physics` (launcher + Shock Coil + ragdolls + gibs), `endless` (Long Night night 13); 0 console/page errors |
| browser co-op flow | `node _tools/playtest_coop.mjs` | 42 checks, 20 shots, 0 console/page errors (incl. server restart → auto-reconnect) |

## Known gaps / limitations (honest list)

- **Native desktop (Linux verified):** 3D sprite world renderer, PulseAudio audio host and HTTP
  co-op are all live. Remaining: macOS/Windows binaries untested here; native co-op join-by-code
  field is covered by the HTTP peer in the automated test rather than synthetic typing;
  `LH_SERVER_URL` / `LH_AUDIO_DIR` / `LH_NATIVE_ASSET_DIR` env overrides exist for tests.
- **Physics (v0.1.3):** `blast_zombies` radial impulses with falloff + mass resistance drive
  Thumper explosions (16 m/s, 0.5 s stagger), Frag splash (3.2 m/s) and Shock Coil shockwaves
  (4.2 m radius, 5.6 m/s, `Event.Shockwave` violet ring). Staggered zombies keep sliding with
  momentum. Zombies and players carry an underdamped spring lean (`lean_x/z`, k=140, c=10.5)
  for hit wobble shown by tilting the 3D sprites. High-speed deaths emit `Event.ZombieLaunched`;
  `FxState.ragdolls` fly, spin, bounce, slide and leave blood decals (1.8 s), drawn as tumbling
  3D bodies in `web/world.js` with shadows and night lift.
- **Gore (v0.1.4):** overkill kills (≥16 past lethal or a hit ≥150% max HP; never bosses) tear
  the body apart: `Event.ZombieGibbed` spawns 7 tumbling meat/skin/bone chunks (`FxState.gibs`)
  with ballistic arcs, bounces, landing blood splats and ~3 s fade, plus a 16-particle blood
  burst, skin shards, a large blood pool (up to 18 s) and directional splatter pools. Rendered
  as shaded rotating chunks in `web/world.js`; blood pools/splats are `DK_BLOOD` decals on the
  FX overlay (both browser and native FX path).
- **Renderer** (browser): pre-rendered 3D sprite pipeline — `web/models.js` (software 3D mesh
  baker, ~1.8 s boot with 4-frame cycles, 48 sprite keys: 4 Warden classes × gun/melee × 8 dirs
  × 4 stride frames + downed, 4 zombie kinds + 3 bosses × 8 dirs × 4 stride frames,
  structures/props/houses/trees/cars/containers with a grain/streak weathering pass) and
  `web/world.js` (`WorldView`: affine procedural ground, soft shadows, painter-sorted sprites,
  rotated 3D autogun barrel, animated Hearth fire, additive lights, moonlit night grade, fog,
  vignette). Blood's `ui` layer draws HUD/menus + vector FX via `build_overlay`. Native Linux
  paints the same ops with the C software compositor over the baked `native_world.bin` pack;
  WebGPU remains unused (upstream lacks a textured/triangle pass).
- **Audio payload** trimmed to **3.48 MB** (from 9.52 MB, then 4.83 MB; 12 kHz music + 14 kHz
  SFX 16-bit PCM, 57 WAVs, same durations) — now under the 3.5 MB target. Native mixer and
  WebAudio both play the lower-rate WAVs unchanged.
- **Android/iOS** are designed for (`ui.android` / `ui.ios`, touch controls) but not built —
  gated on the desktop/browser playtests and release tag.
- **Balance:** the 12-night campaign bot (4 rifle Rangers, greedy picks, Generator + 3 Autoguns) clears nights 1–12; human tuning beyond that bot clear is still recommended (difficulty curve felt, not playtested by people).
- **Content verification**: browser flows now cover night 1 (full clear), night 4 (boss clear),
  night 5 and night 9 (first wave on Old Rail / Quarantine Ring); nights 2–3, 6–8, 10–12,
  endless and the remaining bosses are covered by core sim/bot tests (`core/bot_tests.blood`,
  `stress_tests.blood`) but not yet by browser playtests.
- **Snapshot size** for co-op is compacted: base 1,039 B + ~66 B per zombie, so a 75-zombie horde
  fits the 6 KB target; 100+ zombies reach ~7.6 KB (was 17.6 KB).
- `game/webprobe` remains in the workspace as the reference export ABI probe.

## Commands

```sh
source ~/.zshrc
bash _tools/studio_check.sh          # doc links + blood check/test
bash _tools/ci_local.sh              # full matrix (docs, check, test, web, native smoke, native coop, 12 browser flows, coop)
bash _tools/playtest_native.sh       # native window smoke under Xvfb (3D world renderer)
bash _tools/playtest_native_coop.sh  # native co-op vs real crew server (needs build/last-hearth-server)
node _tools/bake_native_world.mjs    # re-bake game/assets/native/native_world.bin from web/models.js
bash _tools/build_web.sh             # -> web/last-hearth.wasm
node _tools/playtest_web.mjs --flow night1
node _tools/playtest_web.mjs --flow boss   # night 4 boss night to Dawn
node _tools/playtest_web.mjs --flow rail   # night 5 Old Rail
node _tools/playtest_web.mjs --flow quarantine  # night 9 Quarantine Ring
node _tools/playtest_web.mjs --flow physics     # launcher blasts, shock coil, ragdolls
node _tools/playtest_web.mjs --flow boss8       # night 8 boss on Old Rail
node _tools/playtest_web.mjs --flow endless     # Long Night (night 13)
node _tools/playtest_coop.mjs        # two-tab co-op flow (builds server if missing)
```
