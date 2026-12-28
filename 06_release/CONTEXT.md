# 06_release — report state, ship builds

One job: keep one truthful status page and the changelog for what exists on `main`.

## Inputs
- Working: `../04_plan/output/backlog.md`, `../05_playtest/output/reports/`, git history
- Reference: `../_shared/quality_bar.md`, `../03_engineering/output/platforms.md`

## Process
1. Update `output/status.md` after every merged workstream: what works, what is stubbed, the
   exact build/test commands and their last results, open bugs by severity, milestone state.
2. Record notable changes in `output/CHANGELOG.md` under the unreleased version.
3. For a release candidate: tag `v0.1.0`, list artifacts + how to run, and copy the gate evidence
   (test output lines, playtest report links) into `status.md`.

## Outputs
- `output/status.md`, `output/CHANGELOG.md`

## Check
Director reads `status.md` against git + playtest reports: every "passes" has a command +
result or report link; nothing claimed that cannot be reproduced from a clean checkout.
