# LAST HEARTH — the studio pipeline

The flow in one line: design the game, direct its look and sound, engineer it, plan it, playtest it, ship it.

| Stage | Folder | Job (five words) |
|---|---|---|
| 1 | `01_design/` | define the game |
| 2 | `02_direction/` | set look and sound |
| 3 | `03_engineering/` | architect the Blood build |
| 4 | `04_plan/` | break into gated milestones |
| 5 | `05_playtest/` | test, play, log, fix |
| 6 | `06_release/` | report state, ship builds |

Factory (stable, every run): `_shared/team_roles.md`, `_shared/quality_bar.md`.
Product (changes per run): each stage's `output/`.
The game itself lives in `game/` (Blood workspace) and `web/` (browser shell); worktrees in `.worktrees/`.

Rules:
- One home per fact. Link to it; never copy it.
- Every numbered folder has a `CONTEXT.md` naming inputs, process, outputs and check.
- A stage passes when its `output/` exists and its `check.md` says `pass`.
- Blood is pre-alpha v0.0.25: pin it, keep every API assumption in `03_engineering/`.
- Desktop + browser first. Android and iOS are designed for and deferred until playtests pass.
