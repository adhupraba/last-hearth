# Backlog

Status: `todo · wip · review · done · cut`. Owner = studio seat (`_shared/team_roles.md`).
Dependencies by id. Items are atomic enough for one worktree/branch.

## M0 — Setup & spikes
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M0-1 | director | Git repo, ICM tree, docs, `.worktrees/` | — | links resolve; `main` committed | done |
| M0-2 | director | `game/` Blood workspace skeleton (core/render/audio/bake/client/server) | M0-1 | `blood check` ok | done |
| M0-3 | netcode | Spike S2: wasm `ui.web` app boots in headless Chrome with vendored JS | M0-2 | screenshot + no console errors | wip |
| M0-4 | renderer | Spike S1: native `ui` build compiles; headless render/Xvfb screenshot path documented | M0-2 | findings in status.md | todo |
| M0-5 | sound | Spike: bake one WAV with `pkg/audio` from Blood | M0-2 | deterministic wav committed | wip |

## M1 — Core sim + vertical slice
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M1-1 | sim | `core/math` + `rng` (splitmix64, vec, clamp, geometry) | M0-2 | unit tests; `@budget` clean | done (director foundation) |
| M1-2 | sim | `core/content` tables: classes, weapons, structures, zombies, cards, modifiers (all rows from systems.md) | M1-1 | tests: row counts, ids stable, formulas (T(n), xp thresholds) | done (director foundation) |
| M1-3 | sim | `core/maps`: 3 district MapDefs + validation (pads ≥3.5 m apart, in bounds, lanes walkable) | M1-1 | map tests | done (director foundation) |
| M1-4 | sim | `core/state` + `new_night` + flow-field Dijkstra + grid walkability | M1-2, M1-3 | flow tests (path length, structure penalty) | wip (state.blood done; sim seat on core branch) |
| M1-5 | sim | Players: movement, click-to-move, dodge, collision, separation | M1-4 | sim movement tests | wip |
| M1-6 | sim | Combat: hitscan/pellet/melee hit tests, damage, crit, knockback, reload, weapon switch, ammo | M1-5 | combat tests incl. pierce/falloff | wip |
| M1-7 | sim | Zombies: walker steering on flow field, aggro, attack, death, XP + scrap events | M1-4 | AI tests | wip |
| M1-8 | sim | Day/night phases, day timer, ready, crates + loot rolls, wave director (3 waves), dawn/defeat | M1-6, M1-7 | lifecycle tests + determinism | wip |
| M1-9 | sim | Structures: build/power/cost, repair, barricade flow penalty, autogun; Hearth HP | M1-6 | structure tests | wip |
| M1-10 | sim | `encode_snapshot`/`decode_snapshot` + events buffer | M1-8 | round-trip + byte determinism tests | wip |
| M1-11 | render | `camera` projection/unprojection + `frame`/`Tri` types + colour pack helpers | M1-1 | projection round-trip tests | wip (render seat on render branch) |
| M1-12 | render | `terrain` static cache + decals + pads | M1-11, M1-3 | tri counts, tests | wip |
| M1-13 | render | Standing sort + box emitter + unit billboards (`emit_player`, `emit_zombie` walker) + shadows | M1-12, M1-4 | frame tests, budget | wip |
| M1-14 | render | `fx` basics: tracers, muzzle, hit bursts, blood decals, Hearth pulse, shake | M1-13 | fx tests | wip |
| M1-15 | client | App shell: Screen enum, tick loop (`Cmds.after`), store stub, theme tokens, world↔`ui.TriInst` conversion + `v.tris` | M0-3, M1-11 | headless UI tests | wip (theme, store, app, menus done on client branch) |
| M1-16 | client | Input: viewport `on_input`, pointer state → `core.Input`, click-to-move vs fire-target pick, hotkeys | M1-15, M1-5 | input state tests | todo |
| M1-17 | client | Game screen: world view + HUD (Hearth, scrap, phase, player card, ability, weapon/ammo, medkits, prompt, build panel), Dawn/Defeat overlays | M1-16, M1-14 | headless render + Chrome screenshot | wip |
| M1-18 | client | Solo driver: fixed-step accumulator, sim→events→fx/audio stub, save of RunSave stub | M1-17, M1-10 | scripted night test | todo |
| M1-19 | web | `web/index.html`, `app.js`, vendored `ui.web` JS patch, build script `_tools/build_web.sh` | M0-3 | wasm boots, game visible | todo |
| M1-20 | qa | `_tools/playtest_web.mjs`: headless Chrome launch, screenshots, click/key injection, console error capture | M1-19 | smoke run passes | todo |

## M2 — Full solo game
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M2-1 | sim | Class abilities (Bulwark, Deadeye, Overclock, Field Kit) + passives + dodge/medkit/revive/downed | M1-8 | per-class ability tests | todo |
| M2-2 | sim | Weapons: shotgun pellets/falloff, flamer cone+burn, launcher projectile/AoE, sledge; affixes & rarity | M1-6 | weapon tests | todo |
| M2-3 | sim | Enemies: runner, spitter (acid globs/pools), brute, boss trio (slam, summons, enrage, spits); statuses (burn/chill/slow/stagger) | M1-7 | enemy tests | todo |
| M2-4 | sim | Structures: flame vent, shock coil, generator power, med bay, overclock | M1-9 | structure tests | todo |
| M2-5 | sim | Wave formulas full (T(n), boss nights, modifiers, endless), elite rolls | M1-8 | formula tests vs systems.md | todo |
| M2-6 | sim | Progress: XP/level/cards/offers/apply, stat aggregation from cards, RunSave apply-dawn/unlocks/rollback | M1-2 | progress tests | todo |
| M2-7 | render | Full shape language: houses, containers, trees, cars, tents, poles, all structures, all enemy/boss billboards, crates/opened | M1-13 | frame tests + screenshots | todo |
| M2-8 | render | Full FX set + fog modifier + night grade + day diorama + embers | M1-14 | fx tests | todo |
| M2-9 | client | Screens: Title (live diorama), Campaign, Briefing, Dawn card picker, Defeat, How to Play/Codex, Settings, Pause | M1-17 | UI tests per screen | wip (menus done; game screen + title diorama pending) |
| M2-10 | client | Save/settings store (native file + web localStorage), corrupt-save recovery | M2-9 | store tests | todo |
| M2-11 | client | Game HUD completeness: build panel w/ costs+power, prompts incl. revive/repair, wave banner, boss bar, low-hearth alarms, toasts, co-op roster placeholder | M2-1, M2-4 | UI tests | todo |
| M2-12 | audio | `lh.audio` ids/state logic + `lh.bake` score: all loops + SFX from audio_direction | M0-5 | bake deterministic; QA tests | wip (sound seat on audio branch) |
| M2-13 | web | `app.js` audio bridge (WebAudio loops/gains/sfx), preload after gesture | M1-19, M2-12 | Chrome audio no errors; commands tested | todo |
| M2-14 | qa | Balance bot: headless autoplayer for nights 1–4; campaign tests; report | M2-6 | test passes / tuning notes | todo |
| M2-15 | qa | Browser scripted playthrough: new save → night 1 → Dawn → card pick → night 2; screenshots of every screen | M2-9 | report in playtests | todo |

## M3 — Polish
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M3-1 | art | Title diorama + logo + class emblems; palette audit | M2-9 | screenshot review | todo |
| M3-2 | sound | Adaptive music mapping + mix polish; native audio shim (miniaudio) if vendored | M2-13 | no clipping; layers switch | todo |
| M3-3 | qa | Performance stress (500 zombies) + budget report; fix hotspots | M2-8 | budget table updated | todo |
| M3-4 | qa | Full campaign bot run (12 nights, Warden) + difficulty results | M2-14 | report | todo |
| M3-5 | client | Onboarding hints, settings shake/fps, focus order, reduced motion | M2-9 | checklist | todo |
| M3-6 | qa | Bug bash round 2 → bug_log, fix P1/P2 | M3-1..5 | no open P1 | todo |

## M4 — Co-op
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M4-1 | netcode | `lh.server`: crew store + `/api/action` + `/api/sync` + static serving + room tick | M1-10 | API tests via `http.Call.Loopback` (or live) | todo |
| M4-2 | netcode | Client net + Co-op screens (create/join, lobby sync, ready, start, reconnect) | M2-9 | UI tests + live server test | todo |
| M4-3 | netcode | Remote-mode game loop (sync poll, snapshot decode, input upload, event handling) | M4-1, M4-2 | 2-client browser test | todo |
| M4-4 | netcode | Client HTTP transport (web fetch bridge; native host) | M4-2 | tested both | todo |
| M4-5 | qa | 2-client headless Chrome co-op playtest through Dawn; crew save reload | M4-3 | report | todo |

## M5 — Release candidate
| Id | Owner | Item | Depends | Acceptance | Status |
|---|---|---|---|---|---|
| M5-1 | director | `_tools/ci_local.sh` full matrix + `README.md` + run scripts | M3, M4 | green | todo |
| M5-2 | director | Final docs sync + CHANGELOG + status.md + tag v0.1.0 | M5-1 | tag exists | todo |
| M5-3 | qa | Final solo + co-op playtest reports; triage bug log | M5-1 | report | todo |

## Status roll-up — 2026-12-28

**Done (on `main`):** M0-1, M0-2, M0-3, M0-4, M0-5 · M1-1 … M1-20 (core sim, renderer, client shell,
web host, solo playtest) · M2-1 … M2-15 except browser-campaign breadth (full rules sim + audio
bake + all solo screens + playtest flows done; nights 2–12 not yet browser-playtested) ·
M3-1 (title diorama + palette), M3-2 partially (browser audio wired; native shim not).
**In progress:** M4-1 … M4-5 on the `coop` branch (Netcode seat).
**Pending:** M3-4/M3-6 (campaign bot browser run + bug bash round 2), M5-1 … M5-3 (full matrix,
final docs, tag `v0.1.0`).
**Not started (gated):** Android/iOS (post-v1), native audio shim (miniaudio), WebGPU triangle port.

Test counts: 196 workspace tests green on `main` (core 130, render 40, audio 14 + bake 7, client 6,
webprobe 2, misc). Browser flows green: `smoke`, `title`, `night1`, `save`, `codex`, `fail`.
