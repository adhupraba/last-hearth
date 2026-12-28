# Changelog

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
