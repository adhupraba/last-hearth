# Bug log

Severity: **P0** blocks all play / data loss · **P1** blocks a release gate or main loop ·
**P2** visible defect with workaround or notable polish gap · **P3** minor/cosmetic.
Status: `open · fixed · verified fixed · wontfix · cut`.

| Id | Sev | Area | Summary | Evidence | Status |
|---|---|---|---|---|---|
| LH-001 | P1 | web/render | Menu text clipped mid-word on Canvas 2D (wasm layout metrics under-run real system-font widths) | `05_playtest/output/reports/2026-12-28-browser-solo-suite.md`; fixed in vendored `render.js` paintRun slack | verified fixed |
| LH-002 | P1 | client/web | Save and settings never written to `localStorage` in the browser (`persist_*_native` wrote to the native store instead of the bridge) | `save` flow pass after fix; `outbox` now carries kind 2 frames | verified fixed |
| LH-003 | P2 | web/render | First slack patch treated all-zero label bounds as an empty clip → all labels vanished on Briefing/HUD | fixed (`hasBounds` check); Dawn/HUD text shown in `night1` shots | verified fixed |
| LH-004 | P2 | client | How-to title overlapped tabs; prompt pill and top HUD panels stretched full width; long Briefing ability line clipped | `codex` + `night1` screenshots after fix | verified fixed |
| LH-005 | P3 | web | Probe status bar remained visible at the bottom of the page | hidden in `web/index.html` | verified fixed |
| LH-006 | P2 | client | Hearth/structures/timer sim-vs-render conventions: `Pool.t`/`open_t` elapsed vs remaining | checked against `core/structures.blood` (`p.t += DT`); render's `1 - t/dur` is correct | verified fixed (no change) |

## Template for new entries

```
| LH-000 | P1 | core/render/client/web/server/audio | one-line symptom | report + screenshot/command | open |
```

Fix commits reference the id (`fix(client): HUD scrap pulse LH-012`). A bug becomes
`verified fixed` only after its failing test or playtest passes again (paste the result line).
