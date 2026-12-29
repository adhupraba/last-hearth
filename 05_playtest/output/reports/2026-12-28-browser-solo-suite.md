# Playtest report — browser solo suite

- **Build:** `main` @ `e6d600f` (game code) + playtest flow additions in the same commit as this report
- **Flow file:** `_tools/playtest_web.mjs` (puppeteer-core, `/usr/bin/google-chrome` 159 headless, 1280×720)
- **Server:** built-in Node static server in the script; `/assets/*` mapped to `game/assets`
- **Evidence:** `05_playtest/output/screenshots/<flow>/` (committed)

| Flow | Command | Result | Evidence |
|---|---|---|---|
| smoke | `node _tools/playtest_web.mjs --flow smoke` | **pass** (4 checks) | title diorama + menu, How to Play, Settings; `mus_title` requested over the audio bridge, 0 audio errors, 0 console/page errors |
| title | `node _tools/playtest_web.mjs --flow title` | **pass** (4 checks) | Title → Create Warden → Campaign (save written) → Briefing → Game day with 1000 HP Hearth |
| night1 | `node _tools/playtest_web.mjs --flow night1` | **pass** (8 checks) | scavenged 2 crates, built Autogun(pad 9) → Generator(pad 10) → Autogun(pad 3) within 1/3 power, kited & shot all 3 waves (43 kills), reached **Dawn** (level 3, 2 picks, +106 XP, bank 22), resolved both card picks with keys 1–3, advanced to Briefing for Night 2 |
| save | `node _tools/playtest_web.mjs --flow save` | **pass** (6 checks) | save reloaded after `page.reload()`; Story skips Create; settings (+10 SFX) persisted in localStorage and restored |
| codex | `node _tools/playtest_web.mjs --flow codex` | **pass** (2 checks) | Controls / Enemies / Structures / Surviving tabs + Settings toggles render, Back returns to Title |
| fail | `node _tools/playtest_web.mjs --flow fail` | **pass** (4 checks) | skipped day, stood still → **Defeat** ("The crew fell.", Night 1, Wave 2/3) → Retry Night → Briefing with campaign_night 1 and 80 scrap restored (rollback verified) |

## Observations / tuning notes
- Bot build log: second Autogun attempt on a fresh base shows `No power` in the build panel — intended rule (base power 1;
  Generators add +2), UI explains it.
- Day crates: the bot reaches a crate at ~1.2–1.4 m; one crate per walk often falls short in the 75 s day if the route zig-zags —
  that is bot pathing, not a game bug (day timer is visible in the HUD).
- Title menu hover/diorama: live Ashgrove scene renders behind a 50% ink scrim; ticks advance ~60/s in game, 33 ms cadence
  on the title, 200 ms cadence on other menus (web).

## Bugs found during these runs (all fixed)
LH-001 … LH-005 — see `05_playtest/output/bug_log.md`.

---

## Addendum — 2026-12-29: pre-rendered 3D renderer + co-op merge (v0.1.0)

The browser world renderer was replaced after this report: `web/models.js` now software-bakes
real 3D meshes into lit 8-direction sprites (Diablo-style pipeline) and `web/world.js`
composites them over procedural ground textures with soft shadows, rotated 3D autogun barrel,
animated Hearth fire, additive lights, moonlit night grade, fog and vignette. Blood's `ui`
layer still draws HUD/menus and all vector FX (`build_overlay`).

- **Re-run:** full `bash _tools/ci_local.sh` on the merged `main` (3D renderer + `coop` branch)
  → **CI: PASS**. Steps: docs links, `blood check`, `blood test` (214 passed, 0 failed), web
  wasm build (~1.9 MB raw / 0.65 MB gzip), native client build, server build, browser flows
  `smoke` (4), `title` (4), `save` (6), `codex` (2), `fail` (4), `night1` (8: 43 kills, Dawn,
  level 3, 2 picks, Night 2 briefing), `coop` (38 checks, 19 shots). 0 console/page errors in
  every flow.
- **Evidence refreshed:** `05_playtest/output/screenshots/<flow>/` for `smoke`, `title`, `save`,
  `codex`, `fail`, `night1`, plus `screenshots/coop/` from the two-client run.
- **Performance:** night 1 bot run reported 53–60 fps (headless Chrome, software canvas) with
  the 3D sprite atlas (boot bake ≈ 0.7 s, 48 baked keys).
- **Observations:** night grade now applies a cool moonlit lift and a self-illumination lift to
  units so zombies read against dark ground; crates carry kind-coloured rings/beacons; rotated
  car/container footprints use dedicated baked variants.
- **Known limits unchanged:** co-op background tabs sync at ~1 Hz until focused; native window
  and native audio are unverifiable on this box; Android/iOS deferred past v0.1.0.

---

## Addendum — v0.1.1: campaign breadth, co-op hardening, animated 3D sprites

- **New flows in `_tools/playtest_web.mjs`:**
  - `boss` — seeds a night-4 save (Ranger, level 12, 650 scrap, maxed card build), enters night 4,
    builds 3 Autoguns + Generator, fights through the Butcher boss (boss bar + spawn seen) to
    **Dawn** (50 kills, Hearth 1000), resolves card picks, briefs night 5 (Old Rail).
  - `rail` — seeds night 5, verifies the Old Rail map (`map=1`) renders with container stacks,
    readies up, fights wave 1 at night (max 7 zombies on screen) and captures day/night shots.
- **Co-op flow (`playtest_coop.mjs`)** extended to **42 checks / 20 shots**: after leave → rejoin,
  the test kills and respawns the server binary; both tabs auto-reconnect via `ACT_REJOIN`
  (same seats, same crew code, `campaign_night=2`, saved class preserved, lobby reconnected).
- **Renderer:** 4-frame walk cycles for all Wardens (gun/melee), 4 zombie kinds and 3 bosses
  (`Player.walk_phase` added to sim/snapshot/ops); weathering pass on static sprites; atlas boot
  bake ≈ 1.8 s.
- **Server:** corrupt crew files quarantined to `<CODE>.corrupt`; idle rooms swept after 10 min
  with no connections; 4-player crew start/sync test; one-shot input edges merged across step
  boundaries; monotonic crew `rev` on crew-changing replies.
- **Root cause of the flaky co-op 412:** the `pick_card` reply sent offers as an array while the
  client decoded an object, so every pick reply was dropped and clients relied on the slower
  idle sync (pressing again in between). Fixed the wire format; added crew-rev stale guards and a
  co-op Dawn pick lock (~0.8 s) so combat clicks at the Dawn transition can't pick cards. Co-op
  flow passed **3 consecutive runs** (42 checks, 20 shots, 0 console/page errors). Blood tests
  now **221** green.
- **CI:** full `bash _tools/ci_local.sh` incl. `boss` + `rail` + `coop` — see result in
  `06_release/output/status.md` (updated with this run).

### v0.1.1 CI result

`bash _tools/ci_local.sh` on the committed tree → **CI: PASS** (full log:
`05_playtest/output/verify.log`): docs links, `blood check`, `blood test` (**221 passed, 0
failed**), web wasm (~1.9 MB raw / 0.66 MB gzip), native client, server, browser flows `smoke`
(4), `title` (4), `save` (6), `codex` (2), `fail` (4), `night1` (8), `boss` (9), `rail` (5),
`coop` (42 checks, 20 shots) — 0 console/page errors in every flow. Screenshots refreshed under
`05_playtest/output/screenshots/<flow>/` including the new `boss/` and `rail/` folders and
`coop/20-reconnected.png`.

### v0.1.2 addendum

- **New flow `quarantine`** (night 9, Quarantine Ring, `map=2`): seeds a night-9 save, checks the
  briefing, builds 3 Autoguns + Generator on the concrete yard, readies up and fights the first
  Blood Moon wave for 26 s (36 kills, max 13 zombies on screen, still in night phase) — 6 checks,
  4 screenshots under `screenshots/quarantine/`. Wired into `ci_local.sh` (9 browser flows).
- **Old Rail tracks:** `web/world.js` ground cache draws wooden sleepers + twin steel rails on
  the wide rail corridors instead of lane dashes (`screenshots/rail/02-rail-day.png`).
- **Co-op background-tab notice:** `#bgnotice` appears only while a co-op tab is hidden, then
  hides again on return. All flows still report 0 console/page errors.
- **CI:** full `ci_local.sh` run → **CI: PASS** (docs, check, 221 tests, web/native/server builds, 9 browser flows incl. `quarantine` and `coop`) — log in `05_playtest/output/verify.log`; screenshots refreshed under `05_playtest/output/screenshots/<flow>/`.

### v0.1.3 addendum — physics pass

- **New flow `physics`** (night 3, seeded Ranger with the Thumper grenade launcher, 700 scrap):
  builds Generator + **Shock Coil** + Autogun (power 3/3), then fights the night firing the
  launcher into the horde for 34 s. Asserts tumbling ragdoll bodies appear in the world ops
  (`max 4` at once) and kills increase — 6 checks, screenshots in `screenshots/physics/`
  (`03-blast-ragdoll-*.png` show the blast scorch, flying/tumbling bodies and the shock coil).
- **CI:** `bash _tools/ci_local.sh` → **CI: PASS** (docs, `blood check`, 227 tests, web/native/
  server builds, 10 browser flows incl. `physics` + `coop`) — `05_playtest/output/verify.log`.
- **Core physics tests (6 new, 227 total):** radial blast falloff + mass resistance; staggered
  zombies sliding with knockback; underdamped lean spring overshoot and settle; launcher impact
  emitting Explosion → ZombieDied → ZombieLaunched; snapshot round-trip of `Shockwave` /
  `ZombieLaunched` events; FX ragdoll arc/bounce/settle/expiry.

### v0.1.4 addendum — gore pass

- **Body tear:** overkill hits (launcher blasts, sledge blows, pile-on damage) burst zombies into
  7 tumbling meat/skin/bone chunks with bounces, landing blood splats and long-lasting blood
  pools; bosses never gib. Covered by 2 new tests (229 Blood tests green).
- **`physics` flow** now also tracks gib chunks in the live world ops: **max 28 chunks alive at
  once** alongside ragdolls (max 2) — 7 checks, screenshots `04-gore-gib-*.png`.
- **CI:** full `ci_local.sh` run (10 browser flows + coop) → **CI: PASS** (docs, check, 229 tests, web/native/server builds, `smoke`/`title`/`save`/`codex`/`fail`/`night1`/`boss`/`rail`/`quarantine`/`physics` + `coop`), 0 console/page errors; screenshots refreshed under `05_playtest/output/screenshots/`.

### v0.1.5 addendum — snapshots, audio trim, boss8 + endless flows

- **Compact snapshots:** fixed-point zombie/player wire records cut a snapshot from 1,835 B base
  + 158 B/zombie to **1,039 B + 66 B/zombie** → 75-zombie horde ≤ 6 KB (was ~13.7 KB), 100 zombies
  7.6 KB; round-trip stays byte identical (new size test, 230 Blood tests green). Co-op flow
  re-verified on the compact codec (42 checks).
- **Audio trim:** music 16 kHz / SFX 24 kHz re-baked deterministically — committed audio
  9.52 MB → **4.83 MB** (57 WAVs, same durations, seam-preserving loop resample at 3:1).
- **New flows:** `boss8` (night 8 Old Rail boss → Dawn, 76 kills → night 9 briefing, 9 checks)
  and `endless` (Long Night night 13 on Quarantine Ring, 71 kills in 26 s, 7 checks) — 12
  browser flows in `ci_local.sh`.
- **Campaign bot:** `core/campaign_bot_tests.blood` — four rifle Rangers with greedy card picks
  and a Generator + 3 Autoguns cleared **all 12 nights** (campaign_night 13, Long Night
  unlocked, nights_cleared 12); **231 Blood tests green**.
- **CI:** full `ci_local.sh` run (12 browser flows + coop) → **CI: PASS**; screenshots refreshed
  under `05_playtest/output/screenshots/` including new `boss8/` and `endless/` folders.

### v0.1.6 addendum — native Linux window verified

- With `libxkbcommon-dev libxkbcommon-x11-dev libxcb-xkb-dev libx11-xcb-dev` installed and
  wgpu-native v29.0.1.1 in `/usr/local` (`_tools/setup_linux_ui.sh`), `build/last-hearth`
  builds with the real Wayland/XCB/wgpu backend (2.46 MB, was a stub).
- **`_tools/playtest_native.sh`** (Xvfb :97 1280×720 + Mesa lavapipe): synthetic X11 clicks/keys
  drive Title → Story → Create Warden → Campaign → Enter Night → Briefing → Start Night → day →
  `R` → night. Six screenshots saved in `05_playtest/output/screenshots/native/`; pixel-diff
  checks confirm the screens changed (title/campaign 652k, campaign/day 704k, day/night 612k
  differing pixels). PASS; wired into `ci_local.sh`.
- Native still renders the legacy vector `build_frame` world; audio is silent; co-op is
  browser-first.

### v0.1.7 addendum — native desktop parity + audio under 3.5 MB

- **Native 3D world renderer:** `_tools/bake_native_world.mjs` bakes `web/models.js` into
  `game/assets/native/native_world.bin` (551 PNG images, 48 sprites, 2.63 MiB);
  `client/native/lh_world.c` composites the same `build_world_ops` JSON as `web/world.js`
  (ground affine + 2×2 upsample, pads, shadows, depth-sorted sprites, ragdolls, gibs, Hearth
  fire, night grade, fog, lights, vignette). Reference frame diff vs browser `WorldView`:
  mean abs per channel **2.73 / 3.15 / 2.46** of 255 (1280×720 day frame); draw ~16 ms/frame
  in isolation (native repaint tick 33 ms). Native title/game/co-op screenshots refreshed
  (`05_playtest/output/screenshots/native/01..06`).
- **Native audio host:** `client/native/lh_audio.c` (PulseAudio simple sink, works on
  pipewire-pulse) mixes the 57 WAVs on a worker thread; PipeWire reports an active
  `LAST HEARTH` playback stream (FL/FR) while running. No audio server → logs once and stays
  silent without blocking.
- **Native co-op:** `_tools/playtest_native_coop.sh` PASS — native client creates a crew on the
  real `lh.server` (ephemeral port via `LH_SERVER_URL`), an HTTP peer joins + readies
  (`members=2` verified in crew file), host readies/starts, `R` + peer ready sync steps into
  the night wave. 5 screenshots committed (`native/coop-01-title` … `coop-05-night`), pixel
  diffs title/lobby 872k, lobby/crew 58k, crew/game 893k, day/night 709k. Wired into
  `ci_local.sh` after the server build.
- **Audio payload under 3.5 MB:** deterministic re-bake with music 12 kHz (4:1 cyclic seam
  resample) and SFX 14 kHz → **3,477,148 bytes** (3.48 MB; was 4.83 MB, original 9.52 MB).
  Bake tests updated (231 tests green); seam deltas max 0.021 at the loop wrap (local slopes
  0.07–0.14).
- **Browser regression:** `smoke` and `coop` flows re-run green with no console/page errors;
  `coop_game_tick` now also builds `world_ops`, so browser co-op gets the painted 3D world.
- **Still open:** macOS/Windows native binaries untested; human balance tuning beyond the
  12-night bot clear; Android/iOS gated.
