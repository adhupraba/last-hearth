# Status — LAST HEARTH

_Last updated: 2026-12-28 (M0 in progress)_

## Milestone

| Milestone | State | Gate |
|---|---|---|
| M0 Studio setup | in progress | docs done; workspace skeleton + spikes + Chrome boot pending |
| M1 Vertical slice | todo | scripted night 1 reaches Dawn in browser |
| M2 Full solo game | todo | campaign/bot/browser flows |
| M3 Polish | todo | no P1; perf + audio + art audit |
| M4 Co-op | todo | two-client night through Dawn |
| M5 Release candidate | todo | full matrix + tag v0.1.0 |

## What works right now

- Studio ICM docs: design, direction, engineering, plan, playtest, release.
- Blood 0.0.25 toolchain verified: workspace + `ui` native app compiles here; `ui.web` host
  requires a small vendor patch (spike in progress).
- Hello-world `ui` probe: native build OK (`/tmp/opencode/probe-ui`), headless-only on this
  machine (no Wayland/XKB dev headers or wgpu-native → native window host unavailable).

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
