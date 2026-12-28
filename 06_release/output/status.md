# Status — LAST HEARTH

_Last updated: 2026-12-28 (M0 complete, M1 in progress)_

## Milestone

| Milestone | State | Gate |
|---|---|---|
| M0 Studio setup | in progress → gates pending spikes | docs, workspace skeleton, foundation core (18 tests), client menus done |
| M1 Vertical slice | wip | scripted night 1 reaches Dawn in browser |
| M2 Full solo game | todo | campaign/bot/browser flows |
| M3 Polish | todo | no P1; perf + audio + art audit |
| M4 Co-op | todo | two-client night through Dawn |
| M5 Release candidate | todo | full matrix + tag v0.1.0 |

## What works right now

- Studio ICM docs: design, direction, engineering, plan, playtest, release.
- `game/core` foundation (on `main`): rng, math, content tables (9 weapons, 4 classes, 6
  structures, 5 zombie kinds + 3 bosses, 28 cards, 5 modifiers), 3 validated maps, save/progress
  (XP, cards, offers, armory, unlocks, loadouts), state types. **18 tests green.**
- `game/client` shell (branch `client`): theme, native settings/save store, App state machine,
  Title / Create / Campaign / Briefing / Dawn / Defeat / How to Play / Settings / Lobby screens;
  native client builds (`blood build lh.client.main`).
- In flight in parallel worktrees: `core` (sim + protocol), `render` (2.5D mesh), `audio` (bake
  + assets), `web` (browser host spike + bridge). Client game screen waits on core+render merge.
- Blood 0.0.25 toolchain verified: workspace + `ui` native app compiles here; `ui.web` host
  requires a small vendor patch (web seat). Hello-world native probe built OK; native window
  cannot open on this machine (no Wayland/XKB dev headers or wgpu-native) → headless-only here.

## Environment facts

- Linux x86-64 (16 cores, 14 GB RAM), no `sudo`; Chrome 159, Node 26, Bun, Clang, wasm-ld present.
- Native window rendering on this box is blocked by missing wgpu-native + XKB dev headers; browser
  (headless Chrome) is the visual playtest target. Native = compile + headless tests.

## Commands

```sh
source ~/.zshrc
bash _tools/studio_check.sh          # doc links + Blood checks/tests (as they exist)
```

## Open bugs

See `05_playtest/output/bug_log.md` (none filed yet).
