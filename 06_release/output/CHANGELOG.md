# Changelog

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
