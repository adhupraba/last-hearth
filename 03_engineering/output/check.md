# 03_engineering — check

pass — director review, 2026-12-28 (first version; updated when spikes prove a detail wrong).

- `architecture.md`: package graph, ownership, sim contract + tick order, events, client state,
  host services, testing strategy, budgets, file layout.
- `rendering.md`: camera math (pitch 55°, yaw 28°), frame/Tri types, terrain + props cache,
  standing-sort + box/billboard emitters, FX table + caps, `ui.TriInst` conversion, budgets.
- `netcode.md`: solo flow, crew model, HTTP action/sync protocol, snapshot encoding, server
  lifecycle, vendored web-host patch + outbox/inbox bridge, failure modes.
- `platforms.md`: target matrix, build/serve commands, server deployment, verification matrix,
  mobile readiness and environment limits.
- `conventions.md`: Blood 0.0.25 gotchas, determinism, naming, tests, commits, performance.
- Cross-checked against `01_design/output/*` and `02_direction/output/*`: every system has a
  package home; every UI screen has a host path; constants/ids used in rendering/netcode match
  the design tables.
- Open items tracked in `04_plan/output/backlog.md` (spikes S1 native UI, S2 web host ABI).
