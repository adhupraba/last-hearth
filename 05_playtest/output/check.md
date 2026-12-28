# 05_playtest — check

pass (solo suite) — 2026-12-28.

- Plan: `playtest_plan.md` (automated matrix, scripted browser flows, visual review, feel checks, release gates).
- Reports: `reports/2026-12-28-browser-solo-suite.md` — flows `smoke`, `title`, `night1`, `save`,
  `codex`, `fail` pass in headless Chrome with 0 console/page errors; screenshots committed under
  `output/screenshots/`.
- Bug log current: LH-001 … LH-006 all verified fixed.
- Pending for release gate: co-op flow (`coop2`), full-matrix rerun (`verify.log`), visual review of
  co-op screens, and a second bug-bash pass (M3-6).
