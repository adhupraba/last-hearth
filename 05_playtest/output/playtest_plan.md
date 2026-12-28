# Playtest plan

Goal: prove that LAST HEARTH is correct, complete, smooth, and fun enough to recommend — solo
and with friends — on browser and desktop before touching mobile.

## 1. Automated verification (every change on `main`)

| Suite | Command | Pass means |
|---|---|---|
| docs | `python3 -I _tools/links.py` | every link/input path resolves |
| Blood check/lint/tests | `cd game && blood check && blood test` | zero failures |
| native build | `blood build lh.client.main` | binary produced |
| web build | `_tools/build_web.sh` | wasm produced, size recorded |
| server build | `blood build lh.server.main` | binary produced |
| browser boot | `node _tools/playtest_web.mjs --smoke` | page loads, canvas paints, 0 console errors |
| browser flow | `node _tools/playtest_web.mjs --flow <name>` | named scripted flow reaches expected state |

## 2. Scripted browser playtests (Chrome headless, 1280×720)

Run: `node _tools/playtest_web.mjs --flow <name> --shots <dir> --report <file>`.
The driver opens `web/index.html` over HTTP, waits for the bridge/wasm, injects input via DOM
events (pointer/keyboard) and/or a test hook the client exposes (debug autoplay/state query
gated behind `?test=1`), captures screenshots at named beats, and records console errors and
basic frame statistics.

| Flow | Script | Pass criteria |
|---|---|---|
| `smoke` | load → title visible | screenshot; 0 console errors |
| `night1` | Story → create Warden → Campaign → Briefing → Game → loot a crate, build 1 barricade, hold day, survive waves → Dawn | reaches Dawn; scrap/XP awarded; screenshots at Title, Briefing, Day, Night, Dawn |
| `card` | complete a level-up → pick a card | card applied in save; UI shows stack |
| `save` | reload page after Dawn | profile resumes with same night/level/scrap |
| `codex` | open How to Play / Settings / pause | each screen renders; back works |
| `fail` | let the Hearth fall (test hook) | Defeat screen; Retry restores pre-night bank |
| `campaign` | scripted bot nights 1–3 (test hook; real sim, synthetic inputs) | no trap; results logged |
| `coop2` (M4) | two pages/browsers create+join crew → start → finish night 1 | both reach Dawn; crew file saved |

If a flow needs a deterministic state, prefer the real UI and real sim; test hooks may only
*drive inputs* or *query state*, never mutate game results. The script fails on any console
error, any wasm trap, or a timeout.

## 3. Visual review (art director pass)

For each screenshot set: check palette conformance, silhouette legibility at 1280×720, HUD
hierarchy (Hearth > scrap/phase > player card > prompts), text contrast (bone on panel), no
overlapping/clipped strings, world diorama reads clearly (units distinguishable from terrain and
each other), title screen shows live diorama + menu. File visual defects as bugs with the
screenshot path.

## 4. Feel and balance checks

- **Time to first kill** ≤ 10 s after day start on night 1 (straggler near spawn).
- **Day pacing:** 8–12 meaningful actions in 75 s (crates + build + move); skip-day ready works.
- **Wave telegraph:** wave banner + sound 1.5 s before spawns; inter-wave gap has time to repair.
- **Defeat readability:** player can name the cause (Hearth vs crew) from HUD + defeat screen.
- **Balance bot (tests):** a simple autoplayer (move to crates in day, build/repair when rich,
  kite + fire in night) clears nights 1–4 on Warden without perfect play; report night-by-night
  Hearth HP and whether tuning is needed.
- **Co-op:** shared scrap visible to all, ready gate, card picks don't block others, revive.

## 5. Release gates (recorded in `06_release/output/status.md`)

- **Browser gate:** flows `smoke`, `night1`, `card`, `save`, `codex`, `fail` pass on the final
  build; screenshots reviewed; 0 open P1 bugs.
- **Desktop gate:** native build succeeds; headless UI tests pass; Linux binary smoke (with
  window if available, otherwise documented); source-compatible mac/win builds noted.
- **Co-op gate (M4):** `coop2` passes; server tests pass; crew save reloads.
- **Mobile start gate:** both gates above pass and no P1/P2 bugs in the last 7 days.
