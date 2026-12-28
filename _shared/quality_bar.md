# Quality bar — what "done" means at LAST HEARTH

A feature is done only when all of these are true:

1. **It compiles** on the current Blood 0.0.25 toolchain: `blood check` clean.
2. **It is tested:** every rule with behavior has a `blood test`; deterministic sim tests run
   without a window; UI logic runs headless via `ui.Scene`/`FakeShell`.
3. **It is measured:** sim tick and render build stay inside the budgets in
   `03_engineering/output/architecture.md` (60 fps target at 1280×720 with the full horde).
4. **It is seen:** a screenshot or headless render is attached to the playtest report for any
   visual change; no placeholder boxes in shipped screens.
5. **It feels right:** input latency, hit feedback, sound cue, death, and failure states exist.
   Nothing important happens silently.
6. **It survives:** no trap on empty state, pause, resize, rapid input, defeat, disconnect, or
   reload. Save data never corrupts.
7. **It is documented:** the owning doc in the pipeline reflects what was built; no fact lives
   only in code comments.
8. **It is clean:** no debug spam on screen, no dead code, no unused assets, no warnings.

Anti-goals (failure even if it runs):
- Features that exist only in solo but crash the sim when 2–4 players join.
- "Polish" that hides bugs with faked numbers or disabled tests.
- Blood-free glue sneaking into the client beyond the small host bridges listed in `platforms.md`.
- Claiming desktop/browser parity without building both.
