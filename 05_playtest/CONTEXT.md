# 05_playtest — test, play, log, fix

One job: prove the build works and feels right; record every failure and its fix.

## Inputs
- Working: current `game/` build + `04_plan/output/backlog.md`
- Reference (every run): `../_shared/quality_bar.md`, `../03_engineering/output/platforms.md §6`
- Reference (every run): `output/playtest_plan.md`

Do NOT load: the full design docs unless diagnosing a balance question.

## Process
1. Run the automated matrix (`verify_unit`, `verify_web`, `verify_native`, `verify_play`).
2. Run the scripted browser/native playtests in `output/playtest_plan.md`; capture screenshots
   under `output/screenshots/<run>/` (git-ignored) and link them from the report.
3. Write a report `output/reports/YYYY-MM-DD-<name>.md` from the template: build, scenario,
   observations, bugs filed, verdict.
4. Triage bugs into `output/bug_log.md` (id, severity, area, status). Fixes get a test and a
   commit referencing the bug id.
5. When a bug is fixed: re-run the failing playtest and mark the bug `verified fixed` only with
   evidence (output line or screenshot).

## Outputs
- `output/reports/*.md`, `output/bug_log.md`, `output/verify.log` (latest matrix output)

## Check
A playtest report counts only if it names the exact build (git sha + commands), lists commands
run, shows pass/fail per scenario, and every failure has a bug id. The director signs the
release gate in `../06_release/output/status.md`.
