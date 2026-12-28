# Roadmap

Each milestone ends at a gate. Nothing in the next milestone starts until the gate passes (or
the director records an explicit waiver in `06_release/output/status.md`).

## M0 — Studio setup (this stage)
**Scope:** git repo, ICM workspace, all stage docs, Blood workspace skeleton, branch/worktree
setup, toolchain spikes (native `ui` build, web wasm + host boot, headless Chrome screenshot).
**Exit gate:** `_tools/studio_check.sh` passes (docs links resolve, workspace checks/tests on the
skeleton); a hello-world `ui` frame renders in headless Chrome and matches a screenshot; native
`ui` app compiles; spikes recorded in `06_release/output/status.md`.

## M1 — Vertical slice: one playable night (browser + native)
**Scope:** `lh.core` sim (movement, click-to-move, pistol, walkers, Hearth, scrap, crates, one
wave director, day/night/dawn/defeat), `lh.render` world mesh (terrain, units, structures, fx
basics), `lh.client` with Title (static or minimal) → Game screen (HUD, prompts, build panel,
dawn/defeat overlays) on Ashgrove night 1, solo only; `web/` host serving the wasm; audio hooks
stubbed; unit + sim tests; automated browser smoke.
**Exit gate:** headless Chrome loads the game, starts night 1, plays to Dawn via scripted input
(or documented autoplay) with zero console errors; screenshots show title + in-game HUD/world;
`blood check`, `blood test` green; native client builds; perf notes recorded.

## M2 — Full solo game
**Scope:** all classes + abilities, 9 weapons + tiers/affixes/armory, 5 enemy kinds + 3 bosses,
6 structures + power/overclock/repair, 28 cards + level-ups, day crates + stragglers, 3 maps,
12-night campaign + modifiers + unlocks, Long Night endless, full menu set (Campaign, Lobby-solo,
Briefing, Dawn, Defeat, How to Play, Settings, Pause), save/load + rollback, audio bake + browser
playback (+ native shim if vendored), menu/UI tests.
**Exit gate:** balance-bot test clears nights 1–4 solo with the real sim (or documented tuning
loop); browser scripted run completes night 1 into Dawn and a second night with the same save;
saves reload; `blood test` green; every screen reachable in playtest screenshots.

## M3 — Polish and feel
**Scope:** full art direction pass (palette, lighting, shadows, all FX, title diorama, card
art-emblems), adaptive audio layers, screen shake settings, onboarding hints, death/defeat
feedback, balance tuning across nights 1–12, performance budgets measured (500-zombie stress),
accessibility basics (focus order, contrast, reduced motion respected by disabling shake).
**Exit gate:** playtest report set: solo human-like scripted campaign to night 4+; peak-night
stress ≥ 60 fps target in headless Chrome (reported honestly); bug log has no open P1; quality
bar checklist ticked in `06_release/output/status.md`.

## M4 — Co-op
**Scope:** `lh.server` (crew save files, `/api/action`, `/api/sync`, static serving), client
Co-op screens (create/join lobby, slots, ready, start, reconnect), remote-mode game loop
(snapshots → render, input upload), crew persistence, 2-client automated test in headless
Chrome, failure-mode tests.
**Exit gate:** two headless browsers create/join a crew, start night 1, both receive snapshots,
finish at Dawn, crew save persists; server API tests green; native server binary built; solo
unaffected.

## M5 — Release candidate (desktop + browser)
**Scope:** Linux native build verified (tests; window if libs available), macOS/Windows build
instructions, `_tools/build_*` scripts, README with run instructions, release notes, final docs
sync, version tag `v0.1.0`.
**Exit gate:** `ci_local.sh` full matrix passes; `06_release/output/status.md` records exact
commands + results; tag created; open bugs triaged.

## Post-v1 (gated, not in this run)
- Android (`ui.android`), iOS (`ui.ios`), gamepad, WebSocket transport, bsqlite-backed crews,
  online leaderboards, localization. Start only after M5 gate and a fresh design pass.

## Out of scope for v1 (explicit)
Open world, PvP, voice chat, matchmaking, accounts, procedural 3D terrain, mod support, console.
