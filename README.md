# LAST HEARTH

_Hold the last light._

A tilted top-down, low-poly, **co-op zombie survival RPG with base defense**, built entirely in
[Blood](https://github.com/anomalyco/blood). Scavenge by day. Hold the Hearth by night. Solo or
with up to three friends. Browser and desktop first; Android and iOS after the playtests pass.

## Repo map (ICM workspace)

| Path | What |
|---|---|
| [AGENTS.md](AGENTS.md) | entry file and routing for people and agents |
| [01_design/](01_design/) | GDD, systems rules, campaign/save schema |
| [02_direction/](02_direction/) | art direction, audio direction, UX spec |
| [03_engineering/](03_engineering/) | architecture, rendering, netcode, platforms, conventions |
| [04_plan/](04_plan/) | roadmap + backlog |
| [05_playtest/](05_playtest/) | playtest plan, reports, bug log |
| [06_release/](06_release/) | live status + changelog |
| `game/` | Blood workspace: `core`, `render`, `audio`, `bake`, `client`, `server` |
| `web/` | browser shell (HTML + patched `ui.web` host JS + bridge) |
| `_tools/` | check/build/playtest scripts |
| `.worktrees/` | per-workstream git worktrees (ignored) |

## Quick start

```sh
source ~/.zshrc
cd game && blood check && blood test        # rules + sim tests
bash ../_tools/studio_check.sh             # docs + blood matrix
```

Builds:

```sh
# browser
bash _tools/build_web.sh                   # -> web/last-hearth.wasm
python3 -m http.server -d web 8080         # then open http://localhost:8080

# desktop (Linux; needs the ui runtime libs, see 03_engineering/output/platforms.md)
cd game && blood build lh.client.main -o ../build/last-hearth

# co-op server + web (serves web/ + game/assets on :8080)
cd game && blood build lh.server.main -o ../build/last-hearth-server
```

Status lives in [06_release/output/status.md](06_release/output/status.md).

## Credits

Built by the LAST HEARTH studio: a director plus specialist agents (design, art, sound,
simulation, renderer, UI, netcode, QA). See [_shared/team_roles.md](_shared/team_roles.md).
