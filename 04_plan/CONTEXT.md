# 04_plan — break into gated milestones

One job: turn the design and architecture into an ordered, owned, testable plan.

## Inputs
- Working: `../01_design/output/*`, `../02_direction/output/*`, `../03_engineering/output/*`
- Reference (every run): `../_shared/team_roles.md`, `../_shared/quality_bar.md`

Do NOT load: raw Blood package sources while planning.

## Process
1. Write `output/roadmap.md`: milestones M0..M5+, each with scope, deliverables, exit gate and
   what is explicitly out of scope.
2. Write `output/backlog.md`: atomic work items with id, owner seat, dependencies, acceptance
   criteria and status (`todo | wip | review | done`).
3. Update statuses as work lands; never delete an item (mark `cut` with a line why).

## Outputs
- `output/roadmap.md`, `output/backlog.md`

## Check
Director checks: every architecture package/feature appears in a milestone, every milestone has
a measurable gate, no item is assigned to a seat that does not exist. Result: `output/check.md`.
