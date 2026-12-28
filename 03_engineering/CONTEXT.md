# 03_engineering — architect the Blood build

One job: turn the design and direction into a concrete, testable Blood architecture and
platform plan.

## Inputs
- Working: `../01_design/output/*`, `../02_direction/output/*`
- Reference (every run): `../_shared/quality_bar.md`
- Facts about Blood: fetched package docs and the local reference clone `/tmp/opencode/blood-ref`
  (dev branch; APIs are pinned to the installed compiler **blood 0.0.25**)

Do NOT load: playtest reports while writing the first version; update these docs only when a
playtest proves an assumption wrong.

## Process
1. Fix the package graph, ownership boundaries, sim contract and data flow in `output/architecture.md`.
2. Fix camera math, mesh pipeline, budgets and the `ui` integration in `output/rendering.md`.
3. Fix solo/co-op runtime, wire protocol, saves and the web host bridge in `output/netcode.md`.
4. Fix build targets, commands, host bridges and mobile readiness in `output/platforms.md`.
5. Write the coding rules every engineer follows in `output/conventions.md`.

## Outputs
- `output/architecture.md`, `output/rendering.md`, `output/netcode.md`, `output/platforms.md`,
  `output/conventions.md`

## Check
Director + one fresh engineer read the docs against the design: every rule has a home, every
public type/function named in the docs exists or is scheduled in the backlog, and every budget
is measurable. Result in `output/check.md`.
