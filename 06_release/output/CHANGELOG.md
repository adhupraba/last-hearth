# Changelog

## [v0.1.6] — 2026-12-29 (native Linux window bring-up verified)

### Added / changed
- **Native Linux window runs:** with `libxkbcommon-dev`, `libxkbcommon-x11-dev`, `libxcb-xkb-dev`,
  `libx11-xcb-dev` and **wgpu-native v29.0.1.1 in `/usr/local`**, `lh.client.main` builds with
  the real Wayland/XCB/wgpu backend and opens a window. Verified end-to-end under Xvfb +
  Mesa lavapipe: Title → Story → Create Warden → Campaign → Enter Night → Briefing →
  Start Night → day → `R` → night wave.
- **`_tools/setup_linux_ui.sh`:** checks pkg-config deps (prints the apt command if missing),
  downloads wgpu-native v29.0.1.1 (`wgpu-linux-x86_64-release.zip`) and installs
  `include/webgpu/*` + `libwgpu_native.so/.a` into `/usr/local` (uses sudo only for the copy).
- **`_tools/playtest_native.sh`:** headless native smoke playtest — starts Xvfb 1280×720, runs
  `build/last-hearth`, drives it with synthetic X11 clicks/keys (small XSendEvent helper compiled
  on the fly), captures 6 screenshots with ffmpeg and asserts the screens changed. Skips cleanly
  when the native backend/Xvfb/ffmpeg are unavailable. Wired into `ci_local.sh` after the native
  build. Evidence: `05_playtest/output/screenshots/native/` (`01-title` … `06-night`).
- **Still native gaps (documented in `status.md`/`platforms.md`):** the native window still
  renders the legacy vector `build_frame` world (the pre-rendered 3D sprite pipeline is
  browser-only), native audio is silent (no device host), native co-op transport is not wired
  (browser-first), macOS/Windows binaries are not verified here.

## [v0.1.5] — 2026-12-29 (compact snapshots, trimmed audio, night 8 boss + Long Night flows)

### Added / changed
- **Compact co-op snapshot wire format** (`core/protocol_codec.blood`): quantised fixed-point
  records — positions in cm (i16), normals/lean/knock speeds in i8, timers in tenths (u8) or
  milliseconds (u16), weapon stats and build mods in i16 fixed point. A snapshot now starts at
  **1,039 B** (was 1,835 B) and each zombie adds **66 B** (was 158 B): a 75-zombie horde is
  **≤ 6 KB** (was ~13.7 KB) and 100 zombies ~7.6 KB (was 17.6 KB). New test pins the 75-zombie
  size + byte-identical decode/encode round trip.
- **Audio payload trim:** music stems 32 kHz → **16 kHz** (seam-preserving 3:1 resample from the
  48 kHz render) and SFX 44.1 kHz → **24 kHz**, deterministically re-baked: committed audio
  drops **9.52 MB → 4.83 MB** (−49%; 57 WAVs unchanged in count/duration).
- **New browser flows in `ci_local.sh` (12 total):**
  - `boss8` — night 8 boss on Old Rail (Breaker), 3 Autoguns + Generator + Thumper to Dawn
    (76 kills), card picks, advance to night 9 Quarantine Ring briefing.
  - `endless` — campaign-cleared save (night 13, Long Night unlocked): Campaign → Long Night →
    briefing → night 13 on the Quarantine Ring with base built, first wave fought (71 kills in
    26 s) — 7 checks.
- **12-night campaign bot (`core/campaign_bot_tests.blood`):** four rifle Rangers with greedy
  card picks and a Generator + 3 Autoguns (built each day) clear **all 12 nights** to Dawn —
  campaign_night reaches 13, Long Night unlocks, `nights_cleared == 12`. Locks in campaign
  balance/end-to-end progression at the sim level.
- Tests: **231 Blood tests** green (bake tests updated for the new sample rates/frame counts).

## [v0.1.4] — 2026-12-29 (gore pass: body tear, gib chunks, blood pools)

### Added / changed
- **Body tear / dismemberment-flavoured gibs:** `damage_zombie` marks an overkill death (`gib`)
  when damage past lethal is ≥ 16 or a single hit deals ≥ 150% of the zombie's max HP — never
  for bosses. `on_zombie_death` then emits `Event.ZombieGibbed` (protocol tag 29) instead of a
  ragdoll launch.
- **Gib FX (`FxState.gibs`):** each gibbed body bursts into 7 meat/skin/bone/dark-flesh chunks
  that fly ballistically (g = 26), tumble (up to 14 rad/s), bounce (restitution 0.38), slide,
  stamp small blood splats on landing, and fade after ~3 s; plus a 16-particle blood burst,
  skin shards, a large persistent blood pool (up to 18 s) and directional splatter pools along
  the blast vector. `world_ops` exports `gibs`; `web/world.js` draws shaded, rotating 3D chunks
  with ground shadows, depth-sorted with sprites and night-lit.
- `Zombie.gib` travels in snapshots; `Event.ZombieGibbed` is validated in the event codec.
- **Tests:** 2 new (overkill gibs vs. boss immunity + non-overkill control; FX gib flight,
  landing splats and expiry) → **229 Blood tests green**. The `physics` browser flow now also
  verifies gib chunks (max 28 alive at once, screenshots `04-gore-gib-*.png`), 7 checks.

## [v0.1.3] — 2026-12-29 (physics: blasts, shockwave, spring wobble, ragdolls)

### Added / changed (Blood core `lh.core`, FX `lh.render`, browser renderer)
- **Radial blast physics** (`core/combat.blood`): `blast_zombies(cx, cz, radius, power, stagger,
  killer)` shoves every body in range outward with linear falloff, mass resistance (walker 1.0,
  runner 0.85, spitter 0.9, brute 0.5, boss 0.16), stagger and spring excitation. Wired into:
  - **Thumper grenade explosion** — 16 m/s core impulse over the blast radius (+ gun knock),
    0.5 s stagger.
  - **Frag Rounds** radial splash — 3.2 m/s pop over 1.2 m.
  - **Shock Coil pulse** — a real 4.2 m shockwave (5.6 m/s impulse, 0.3 s stagger) plus a new
    `Event.Shockwave` that draws an expanding violet ring + sparks + screen shake.
- **Knockback while staggered**: staggered zombies can no longer steer, but keep sliding with
  their blast momentum through collision (`move_zombie` in the stagger branch).
- **Spring lean wobble**: per-zombie and per-player underdamped spring (`LEAN_K 140`,
  `LEAN_C 10.5`) excited by knockback and blasts; integrated every tick, carried in snapshots
  and ops (`lx/lz`); `web/world.js` tilts the 3D sprites around their feet as they rock and
  settle.
- **Ragdoll-ish launches**: deaths with knock speed > 3.6 m/s emit `Event.ZombieLaunched`;
  `FxState.ragdolls` simulate ballistic arcs (gravity 24 m/s², restitution 0.34, ground
  friction, spin up to 13 rad/s, landing blood decals, 1.8 s fade). `world_ops` exports
  `ragdolls` and the browser draws tumbling baked 3D bodies depth-sorted into the scene with
  shrinking shadows and night lift.
- **New browser flow `physics`** (10 flows total in `ci_local.sh`): night 3 with the grenade
  launcher, a Shock Coil + Generator + Autogun; verifies tumbling ragdolls appear during the
  fight (max 4 at once) and kills occur; screenshots under `screenshots/physics/`.
- `Event` protocol gained tags 27 (`Shockwave`) and 28 (`ZombieLaunched`) with validation;
  snapshot codec carries the new spring fields. 6 new tests → **227 Blood tests green**.

## [v0.1.2] — 2026-12-29 (district visuals, Quarantine Ring flow, background-tab notice)

### Added / changed
- **Old Rail visuals:** wide railway corridors now render as real tracks — wooden sleepers with
  edges and twin steel rails with highlights — instead of lane dashes; the rail map hides road
  dashes on rail corridors.
- **Quarantine Ring browser flow (`quarantine`):** seeds night 9, enters the Quarantine Ring
  map (`map=2`), builds 3 Autoguns + Generator, readies up and fights the first Blood Moon wave;
  added to `ci_local.sh` (now 9 browser flows). Screenshots: `screenshots/quarantine/`.
- **Co-op background-tab notice:** when a co-op tab is hidden (browsers throttle it to ~1 Hz),
  `#bgnotice` explains that crew sync slows until the player returns.
- Browser flows now cover all three districts: Ashgrove (`night1`, `boss`), Old Rail (`rail`),
  Quarantine Ring (`quarantine`).

## [v0.1.1] — 2026-12-29 (campaign breadth, co-op hardening, animated 3D sprites)

### Added / changed
- **Browser campaign flows:** `boss` plays night 4 (Ashgrove) through the Butcher boss to Dawn and
  advances the save to night 5; `rail` starts night 5 on the Old Rail map and fights wave 1 at
  night. Both run in `ci_local.sh` (7 browser flows + co-op).
- **Co-op auto-reconnect:** after a server restart, clients detect `401 / bad token`, rejoin by
  crew code + member name, receive a fresh token and return to the lobby with the crew reloaded
  from disk (`ACT_REJOIN`). Verified in `playtest_coop.mjs` by killing and respawning the server
  mid-session (42 checks total).
- **Server hardening:** corrupt crew files are moved to `<CODE>.corrupt` instead of being retried
  forever; idle rooms (all members gone, 10 min without contact) are swept from memory while crew
  files stay on disk; 4-player start/sync covered by a server test (218 Blood tests).
- **Animated 3D sprites:** 4-frame stride cycles for all four Warden classes (gun + melee), the
  four zombie kinds and three bosses (sim `Player.walk_phase`, snapshot encode/decode, ops `wp`).
- **Weathering pass** in the model baker: grain speckle, rain/rust streaks, base grime and top
  sheen on houses, containers, walls, structures, cars, tents and crates.
- **Co-op sync fixes:** `pick_card` reply now sends offers as `{a,b,c}` (clients previously failed
  to decode the array form and relied on idle syncs, causing duplicate picks / `412`); every
  crew-changing reply carries a `rev` and clients drop stale ones; sync inputs merge one-shot
  edges across step boundaries so ready/ability/dodge/build are never lost; co-op Dawn ignores
  pick input for ~0.8 s so combat clicks at the Dawn transition can't pick cards.
- `test_hooks` fixes: negative number formatting (valid JSON on all maps), `map`, `crew_rev`,
  `dl` (dawn lock) fields.
- Client version string bumped to `v0.1.1`.

### Known limits
See `06_release/output/status.md` (native parity, co-op background-tab sync, snapshot size,
audio payload, Android/iOS gated).

## [v0.1.0] — 2026-12-29 (solo + co-op; pre-rendered 3D browser renderer)

### The game
- **LAST HEARTH**: tilted top-down (55° pitch / 28° yaw) pre-rendered 3D co-op zombie survival
  RPG with base defense. Solo campaign: 3 districts × 4 nights (Ashgrove → Old Rail → Quarantine Ring),
  bosses on nights 4/8/12, Long Night endless scaling, 3 difficulties.
- **Content:** 4 survivor classes (Vanguard, Ranger, Engineer, Medic) with abilities + passives;
  9 weapons (6 guns, 3 melee) with 4 rarity tiers and 8 affixes; shared Armory; 6 structures
  (Barricade, Autogun, Flame Vent, Shock Coil, Generator, Med Bay) on 14 pads with power,
  repair and Overclock; 5 enemy kinds + 3 bosses (Butcher, Breaker, Patient Zero); 28 upgrade
  cards; 5 night modifiers; crates, stragglers, weapon drops, level-ups, dawn healing.

### Engine & architecture (all Blood 0.0.25, zero game code outside Blood except the web host)
- `lh.core`: deterministic 30 Hz sim (130 tests) — flow-field zombie AI, hitscan/pellet/flame/
  grenade/melee combat, statuses, abilities, wave director, loot, progression, snapshot
  encode/decode, stress tests.
- `lh.render`: 2.5D camera, terrain/prop cache, depth-sorted triangle mesh (peak 5,692 tris),
  lighting/fog/night grade, FX state + draw pass; `world_ops.blood` emits the per-tick world op
  list (`build_world_ops`) + UI FX overlay frame (`build_overlay`) for the browser renderer.
- **Browser renderer (pre-rendered 3D / "Diablo pipeline")**: `web/models.js` software-bakes
  real 3D meshes (boxes, ellipsoids, limbs, gabled roofs; key/fill/bounce lighting, 2x
  supersampling) into 8-direction lit sprites for 4 Warden classes, 4 zombie kinds + 3 bosses
  and static 3D sprites for the Hearth, structures and all props; `web/world.js` composites
  them over procedural ground textures with soft shadows, a rotated 3D autogun barrel, animated
  Hearth fire, additive lights, moonlit night grade, fog and vignette. Native keeps `build_frame`.
- `lh.audio` + `lh.bake`: 57 synthesized WAV assets (8 music stems/one-shots, 49 SFX);
  deterministic bake; adaptive music targets.
- `lh.client`: Blood `ui` app on native + wasm — menus (Title diorama, Create, Campaign,
  Briefing, Game HUD, Dawn card picks, Defeat, How to Play, Settings, Lobby), click-to-move
  input, build panel, prompts, save/settings, browser bridge (store/http/audio), test hooks.
- `lh.server` + co-op client: `http.App` crew server (rooms, action/sync API, lazy 30 Hz sim
  stepping, shared event log, crew JSON persistence, static serving; 26 new tests) and client
  net layer (lobby with 4 slots/classes/ready, 25 Hz snapshot sync, remote game loop, co-op
  dawn/defeat, solo save backup). Details in `03_engineering/output/coop.md`.
- `web/`: HTML shell (`<canvas id="world">` behind the transparent `ui` surface) + vendored
  patched `ui.web` JS host (Canvas 2D triangle pass, label slack, imports/exports handle) +
  `app.js` bridge (HTTP, localStorage, WebAudio, `lh_world_ops` rAF painter) + `world.js` +
  `models.js`.
- Tooling: `_tools/playtest_web.mjs` automated headless-Chrome playtest flows (`smoke`, `title`,
  `night1`, `save`, `codex`, `fail`), `_tools/playtest_coop.mjs` two-client co-op flow (38
  checks), `build_web.sh`, `studio_check.sh`, `ci_local.sh` (full matrix incl. co-op).

### Fixed during playtests
- Canvas 2D text clipping (metrics under-run), browser save/settings persistence, label clip
  edge case, HUD/prompt/How-to/Briefing layout defects, hidden probe status bar.

### Known limits
- Android/iOS deferred post-gates; native audio silent (no device host yet); browser paints via
  Canvas 2D (WebGPU unused; upstream lacks a triangle pass); audio payload 9.52 MB; native
  windows not runnable on the build machine (no Wayland/XKB dev libs or wgpu-native); co-op
  background tabs sync at ~1 Hz until focused; co-op state is in-memory + JSON on disk (no TLS).
