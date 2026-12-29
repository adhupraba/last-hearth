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

## Status roll-up — 2026-12-29

**Done (v0.1.0, tagged):** M0-1 … M0-5 · M1-1 … M1-20 · M2-1 … M2-15 (full solo game, audio bake,
all solo screens, solo playtest flows) · M3-1, M3-2 (browser audio; native shim not vendored),
M3-3 (perf notes; 500-zombie stress in core tests) · M3-4 (campaign bot + boss nights in core
tests) · M4-1 … M4-5 (crew server, net client, remote loop, 2-client Chrome flow) · M5-1 … M5-3
(full `ci_local.sh` matrix, docs sync, tag `v0.1.0`) · browser renderer pivot to pre-rendered 3D
sprites (`web/models.js` + `web/world.js`, `lh.render.build_world_ops`).

## Post-v0.1.0 hardening (v0.1.1)

| Id | Owner | Item | Acceptance | Status |
|---|---|---|---|---|
| H1 | qa | Browser campaign breadth: `boss` flow (night 4 + Butcher boss to Dawn, advance to 5) and `rail` flow (Old Rail map, night 5, wave 1 fight) | both flows green in `ci_local.sh`; screenshots committed | done |
| H2 | qa | `test_hooks` fixes: negative `f2` coords (invalid JSON on Old Rail), expose `map` | rail/co-op flows parse state on all maps | done |
| H3 | netcode | Server hardening: corrupt crew file quarantined to `<CODE>.corrupt`; idle rooms swept after 10 min without connections; crew files reload lazily | 3 new server tests; http tests green | done |
| H4 | netcode | Client auto-reconnect after server restart (401/"bad token" → rejoin by crew code + name, back to lobby, fresh token) | client unit test + coop flow kills/restarts server and both tabs rejoin | done |
| H5 | qa | 4-player crew start/sync API test; coop flow now 42 checks | `blood test` 218 green; `playtest_coop.mjs` green | done |
| H6 | art | 4-frame walk cycles for Wardens (gun/melee), 4 zombie kinds and 3 bosses (player `walk_phase` in sim/protocol/snapshot); weathering pass on static sprites (grain, rain/rust streaks, base grime, top sheen) | atlas bake ~1.8 s; night1/boss/rail/coop flows green | done |
| H7 | director | Full CI matrix incl. `boss` + `rail` + `coop`; docs/screenshots refreshed; tag `v0.1.1` | `ci_local.sh` PASS; tag pushed | done |
| H8 | qa | Quarantine Ring browser flow (`quarantine`, night 9, map 2): builds base, fights first Blood Moon wave | flow green in `ci_local.sh`; screenshots committed | done |
| H9 | art | Old Rail railway tracks (sleepers + twin steel rails on wide corridors); rail map hides road lane dashes | `rail` flow screenshots show tracks | done |
| H10 | client | Background-tab co-op notice (`#bgnotice` when `document.hidden` during co-op) | shown only while hidden in co-op; no errors in flows | done |
| H11 | director | Full CI matrix incl. `quarantine`; docs/screenshots refreshed; tag `v0.1.2` | `ci_local.sh` PASS; tag pushed | done |
| P1 | sim | Radial blast physics: `blast_zombies` with falloff + mass; launcher explosion, Frag splash, Shock Coil shockwave; staggered zombies slide with momentum | physics tests; 227 Blood tests green | done |
| P2 | sim | Spring lean wobble for zombies + players (underdamped spring, snapshot fields, ops `lx/lz`) | wobble test; sprites tilt in browser | done |
| P3 | sim/fx | Ragdoll-ish launches: `Event.ZombieLaunched` on fast deaths, `FxState.ragdolls` ballistic arc/bounce/friction/spin/decals; 3D tumbling bodies in `web/world.js`; `Event.Shockwave` ring FX | FX test + `physics` browser flow | done |
| P4 | director | Full CI matrix incl. `physics` flow; docs/screenshots refreshed; tag `v0.1.3` | `ci_local.sh` PASS; tag pushed | done |
| G1 | sim/fx | Gore pass: overkill → `ZombieGibbed` (never bosses, `gib` snapshot field, tag 29); 7-chunk gib physics (arc/bounce/slide/splats/expiry), blood bursts, large pools + directional splatter, `world_ops.gibs` + 3D chunk rendering | gore tests; `physics` flow sees gibs | done |
| G2 | director | Full CI matrix incl. gore checks; docs/screenshots refreshed; tag `v0.1.4` | `ci_local.sh` PASS; tag pushed | done |
| B1 | netcode | Compact snapshot wire format: fixed-point zombie/player/WStats/BuildMods records; 75-zombie horde ≤ 6 KB target + size/round-trip test | 230 tests; coop flow green | done |
| B2 | sound | Audio payload trim: music 16 kHz, SFX 24 kHz, deterministic re-bake (9.52 → 4.83 MB) | bake tests updated, assets re-baked | done |
| B3 | qa | Browser breadth: `boss8` (night 8 Old Rail boss → Dawn → night 9) and `endless` (Long Night night 13) flows | flows green in `ci_local.sh` (12 total) | done |
| B5 | qa | 12-night campaign bot test: 4 rifle Rangers, greedy card picks, Generator + 3 Autoguns; clears nights 1–12 → night 13 + Long Night unlocked | test green in `blood test` | done |
| B4 | director | Full CI matrix incl. boss8/endless; docs/screenshots refreshed; tag `v0.1.5` | `ci_local.sh` PASS; tag pushed | done |
| N1 | renderer | Linux native window bring-up: wgpu-native v29 + xkb/xcb dev deps; `_tools/setup_linux_ui.sh`; real window builds & runs | `playtest_native.sh` PASS under Xvfb/lavapipe | done |
| N2 | qa | `_tools/playtest_native.sh`: Xvfb + XSendEvent click/key driving + ffmpeg screenshots + diff checks; wired into `ci_local.sh` | 6 native screenshots committed | done |
| N3 | director | v0.1.6 docs/screenshots/tag | `ci_local.sh` PASS; tag pushed | done |
| N4 | renderer | Native 3D world renderer: bake web/models.js atlas to `native_world.bin` (`_tools/bake_native_world.mjs`); C software canvas + world_ops compositor (`client/native/lh_world.c`); ui image upload in `ui.app.Runner` loop; title/game/co-op parity (mean diff ~2.7/255 vs world.js) | native screenshots show 3D world; 16 ms/frame draw | done |
| N5 | sound | Native audio device host: `client/native/lh_audio.c` PulseAudio/pipewire-pulse sink + 48 kHz mixer for the same 57 WAVs; `NativeAudio` commands from `audio_out.blood` | PipeWire active stream; no-device fallback silent | done |
| N6 | netcode | Native co-op HTTP transport: `http.Client.Reactor` (allow HTTP + private IPs), same action/sync wire, `LH_SERVER_URL`, coop `world_ops`, lobby/game polling; `_tools/playtest_native_coop.sh` (5 shots) wired into CI | native coop flow PASS (crew JBAD test run) | done |
| B6 | sound | Audio payload under 3.5 MB: music 12 kHz (4:1 cyclic seam resample), SFX 14 kHz, deterministic re-bake 4.83 → **3.48 MB**; bake tests updated | 231 tests green; audio 3,477,148 bytes | done |
| N7 | qa | Shared `_tools/native_xsend.c`; native smoke/co-op screenshots refreshed; docs/CHANGELOG/status/platforms/README updated; version v0.1.7 | full `ci_local.sh` PASS; tag pushed | done |

**Still open / next:** macOS/Windows native binaries untested (Linux verified); human balance
tuning beyond the 12-night bot clear; native lobby join-by-code field not driven by an
automated native flow (host path + HTTP peer covered); Android/iOS (gated). Audio payload now
3.48 MB (< 3.5 MB target).
