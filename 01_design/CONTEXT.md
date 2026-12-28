# 01_design — define the game

One job: turn the director's brief into a complete, buildable game design.

## Inputs
- Working: the director's brief in the conversation and the locked decisions in `output/`
- Reference (every run): `../_shared/quality_bar.md`
- Reference (every run): `../03_engineering/CONTEXT.md` only when a mechanic's feasibility is in doubt

Do NOT load: playtest logs, release notes, or code while designing rules.

## Process
1. Write the fantasy, pillars, loop and modes in `output/gdd.md`.
2. Write every rule and number an engineer needs in `output/systems.md` (single source of truth).
3. Write district layouts, night schedule, modifiers, unlocks, bosses in `output/campaign.md`.
4. Mark anything not yet decidable as an explicit Open Question in the artifact.

## Outputs
- `output/gdd.md` — vision, pillars, modes, controls, content summary
- `output/systems.md` — deterministic rules, formulas, entities, tables, state
- `output/campaign.md` — 3 districts × 4 nights, endless, difficulty, unlocks

## Check
The director reads the three artifacts against the quality bar: every system an engineer must
build has numbers or a named formula; no rule contradicts another artifact. Result in
`output/check.md` (`pass` or `fail: <why>`).
