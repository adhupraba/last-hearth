# Changelog

## [v0.1.0] — in development (solo complete; co-op integration in progress)

### The game
- **LAST HEARTH**: tilted top-down (55° pitch / 28° yaw) low-poly co-op zombie survival RPG with
  base defense. Solo campaign: 3 districts × 4 nights (Ashgrove → Old Rail → Quarantine Ring),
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
  lighting/fog/night grade, FX state + draw pass (40 tests, native bench 72 µs peak frame).
- `lh.audio` + `lh.bake`: 57 synthesized WAV assets (8 music stems/one-shots, 49 SFX);
  deterministic bake; adaptive music targets.
- `lh.client`: Blood `ui` app on native + wasm — menus (Title diorama, Create, Campaign,
  Briefing, Game HUD, Dawn card picks, Defeat, How to Play, Settings, Lobby), click-to-move
  input, build panel, prompts, save/settings, browser bridge (store/http/audio), test hooks.
- `web/`: HTML shell + vendored patched `ui.web` JS host (Canvas 2D triangle pass, label slack,
  imports/exports handle) + `app.js` bridge (HTTP, localStorage, WebAudio).
- Tooling: `_tools/playtest_web.mjs` automated headless-Chrome playtest flows (`smoke`, `title`,
  `night1`, `save`, `codex`, `fail`), `build_web.sh`, `studio_check.sh`, `ci_local.sh`.

### Fixed during playtests
- Canvas 2D text clipping (metrics under-run), browser save/settings persistence, label clip
  edge case, HUD/prompt/How-to/Briefing layout defects, hidden probe status bar.

### Known limits
- Co-op (server + lobby + remote loop) lands next; Android/iOS deferred post-gates; native audio
  silent (no device host yet); browser uses Canvas 2D fallback; audio payload 9.52 MB; native
  windows not runnable on the build machine (no Wayland/XKB dev libs or wgpu-native).
