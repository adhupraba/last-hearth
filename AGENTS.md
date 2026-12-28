# LAST HEARTH — studio workspace

A tilted top-down, pre-rendered 3D (Diablo-style), co-op zombie survival RPG built in Blood. You defend the last
hearth. This workspace is both the studio's ICM pipeline and the game's git repository.

## Where things live

| Folder | What holds |
|---|---|
| `01_design/` | stage 1: the game (GDD, systems, campaign) |
| `02_direction/` | stage 2: art, audio and UX direction (factory references for every build) |
| `03_engineering/` | stage 3: architecture, rendering, netcode, platform plan, conventions |
| `04_plan/` | stage 4: roadmap, milestones, backlog with acceptance criteria |
| `05_playtest/` | stage 5: playtest plan, reports, bug log |
| `06_release/` | stage 6: live status, build matrix, changelog |
| `_shared/` | factory: team roles, quality bar (stable, every run) |
| `_templates/` | blank contracts and stage starter |
| `_tools/` | scripts (`links.py` checks every link; `index.py`; `studio_check.sh`) |
| `game/` | the Blood workspace: `core`, `render`, `client`, `server`, shared `assets` |
| `web/` | browser shell (HTML + vendored `ui.web` JS host + bridge) |
| `.worktrees/` | git worktrees per workstream (ignored; one branch each) |

## Route by what you need

| If you are… | Read first | Then |
|---|---|---|
| starting any task | [CONTEXT.md](CONTEXT.md) | the stage `CONTEXT.md` for your job |
| designing content or rules | [01_design/CONTEXT.md](01_design/CONTEXT.md) | `output/gdd.md`, `output/campaign.md` |
| styling UI, meshes or sound | [02_direction/CONTEXT.md](02_direction/CONTEXT.md) | `output/art_direction.md`, `output/audio_direction.md` |
| writing Blood code | [03_engineering/CONTEXT.md](03_engineering/CONTEXT.md) | `output/architecture.md`, `output/conventions.md` |
| picking up work | [04_plan/CONTEXT.md](04_plan/CONTEXT.md) | `output/backlog.md` |
| testing or playtesting | [05_playtest/CONTEXT.md](05_playtest/CONTEXT.md) | `output/playtest_plan.md`, `output/bug_log.md` |
| reporting state | [06_release/CONTEXT.md](06_release/CONTEXT.md) | `output/status.md` |

## Commands

```sh
source ~/.zshrc                       # puts `blood` on PATH (v0.0.25)
cd game && blood check && blood test  # from the Blood workspace root
blood build game.client.main -o ../../build/last-hearth          # native desktop
bash _tools/studio_check.sh           # doc links + Blood check + tests
```

State lives on disk: a stage is done when its `output/` holds its artifacts and `check.md` says pass.
Nothing moves to the next stage until the last check passes.
