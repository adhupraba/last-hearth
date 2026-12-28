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
