# Studio team roles

The director (lead agent) owns the vision, the docs, integration and release. Subagents fill
the studio seats below, work in their own git worktree (`.worktrees/<branch>`), and return
branches/commits the director reviews and merges.

| Seat | Owns | Strong suit | Primary docs |
|---|---|---|---|
| **Game Designer** | rules, content tables, balance, progression, upgrades | numbers, loops, fairness | `01_design/output/*` |
| **Art Director** | palette, diorama look, mesh/sprite language, UI theme, screenshots review | visual cohesion, hierarchy | `02_direction/output/art_direction.md` |
| **Sound Designer** | score, SFX palette, adaptive music, audio bake + playback spec | mood, mix, feedback | `02_direction/output/audio_direction.md` |
| **Simulation Engineer** | deterministic sim, flow fields, collision, waves, loot, rules | correctness, zero-alloc hot paths | `03_engineering/output/architecture.md` |
| **Renderer Engineer** | camera, projection, mesh builder, lighting, particles, screen fx | performance, geometry | `03_engineering/output/rendering.md` |
| **UI/Client Engineer** | screens, HUD, input state machine, theming, accessibility | feel, flow, polish | `02_direction/output/ux_direction.md` |
| **Netcode Engineer** | room server, WebSocket protocol, snapshots, profiles, web host | protocols, failure handling | `03_engineering/output/netcode.md` |
| **QA / Playtester** | unit/headless tests, automated browser/native playtests, bug log | finding the broken thing | `05_playtest/output/*` |

Working agreement:
- Read your stage contracts first; do not load the whole repo.
- One branch per workstream; small commits; tests before claim of done.
- No game code outside `game/`; no undocumented platform glue outside `web/`.
- The director merges to `main` only after `blood check`, `blood test` and the relevant playtest pass.
