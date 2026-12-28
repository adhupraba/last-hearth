# Blood Conventions for LAST HEARTH (compiler 0.0.25)

Read the `blood` skill (`/tmp/opencode/blood-ref/skills/blood/SKILL.md`) before writing non-trivial
Blood. These rules sit on top of it.

## Language rules that bite (from the skill + probes)

- `let` is mutable; no `let mut`. Functions take `mut`/`move` at the **call site** (`f(mut x)`,
  `f(move x)`); default params borrow. Convention mismatches are compile errors.
- `pub`/`priv` explicitly on every item and field. Length is `.len()` (method, with parens).
- Failures: `fn f() -> T fails { E }`, `?`, `??`, `try`/`catch`. No panics for user/data errors;
  traps are for programmer bugs only.
- Closure/callback-typed parameters: pass `move` at the call site only if the parameter is
  `move`-typed; `ui.run(..., State {}, draw, on)` with `on: (mut S, move Msg, move ui.Cmds<Msg>)
  -> ui.Cmds<Msg>`. When in doubt run `blood check` early — signature errors are exact.
- Test names become item names in the namespace: never reuse a function name as a test name
  (`test "add"` next to `fn add` is a duplicate-definition error). Use sentences:
  `test "walkers reach the hearth"`.
- `if x is .Some(v)`, `let .Some(v) = x else { ... }`, `for i in 0..n`, string interpolation
  `"$x ${a + 1}"`, `+=`, `continue(i + 1)` loops.
- `@derive(Copy, Eq, Hash, std.Json, Show)` as needed; `@derive(std.Json)` on save structs.
- Caps: packages declare `caps: []` when pure. `lh.core` and `lh.render` MUST stay `caps: []`
  (no `std.sys.Fs` etc.). Only `client`, `server`, `bake` get host caps.
- `@budget(max_heap_allocs: 0)` on pure hot helpers (projection, shading, small struct packers).
- `dbg()` only while debugging tests; never in shipped paths or committed output spam.

## Namespaces and files

- One package = one top namespace: `lh.core`, `lh.render`, `lh.audio`, `lh.client`, `lh.server`,
  `lh.bake`. Files live directly in the package folder (no `src/`): `core/sim.blood`, etc.
  Sub-namespaces inside a package when a file is a self-contained sub-module (`lh.core.rng`).
- File names: `snake_case.blood`; tests in `<module>_tests.blood` beside the module.
- One concern per file; keep files under ~600 lines where practical; split by system.
- Content tables are `pub const` ids (`WEAPON_PISTOL: u8 = 0`) and pure `*_def()` functions
  returning `@derive(Copy)` structs — never string-keyed maps in the sim.

## Data and determinism

- Ids are `u8` indices with named constants; `u8` enums only where the value is wire/save data
  (document the numbering in a comment/table in the same file; never renumber shipped values).
- Sim state uses `Vec<T>` (stable order) + `u32` ids; never iterate a `Map` to produce sim
  results. Remove with swap_remove only if order does not matter; otherwise linear remove.
- `u32` for ticks/counters; `f32` for world coordinates; `i32` for HP; avoid `usize`.
- RNG: `lh.core.rng` (splitmix64): `next_u64(mut s: Rng)`, `range_u32`, `chance`, `pick`. Every
  sim random draw goes through `Sim.rng` or a seeded local RNG derived from it.
- No `std.time`/`std.perf` calls inside `lh.core` or `lh.render`.

## Style

- Function names: `verb_noun` (`spawn_zombie`, `apply_damage`, `draw_hud`); predicates `is_`/`has_`;
  conversions `to_`/`from_`. Types `UpperCamel`.
- Keep functions small enough to test directly; expose pure helpers `pub` only when another
  package/tests need them (`priv` by default).
- Comments explain *why* and cite the rule doc (`systems.md §5`) when a constant is non-obvious.
- Every tuning number lives in `content.blood` (or `systems.blood` constants) and matches
  `01_design/output/systems.md`; update both in one commit when tuning.

## Tests

- Every public rule gets a test: happy path + one boundary/failure. Sim scenarios use a testkit
  helper (`core/testkit.blood`: `test_night(map, night, seed)`, `give_scrap`, `spawn_at`, input
  builders) — no window, no IO.
- Snapshot tests: encode/decode round-trip and byte-determinism.
- UI logic tests with `ui.Scene` + `ui.FakeShell` + `ui.OutlineText` (see `pkg/ui/README.md`).
- Test names describe behavior from the player's/rule's perspective.

## Commits and worktrees

- Workstreams live in `.worktrees/<branch>` (one branch per stream: `core`, `render`, `client`,
  `web`, `server`, `audio`, `playtest`). The director merges into `main` after review + checks.
- Commit prefixes: `core:`, `render:`, `client:`, `web:`, `server:`, `audio:`, `docs:`, `test:`,
  `chore:`. Small commits; never commit build artifacts (see `.gitignore`).
- Before "done": `blood check`, `blood test`, `blood lint` (at the end), relevant playtest, and
  the owning doc updated.

## Performance hygiene

- Reuse scratch `Vec`s in `Sim`/`Frame`/`FxState` (`.clear()`); avoid per-tick clones of big
  structs; pass big structs by view/borrow and only `move` when ownership transfers.
- `lh.render` builds into a caller-provided `Frame` (`build_frame(mut out: Frame, ...)` keeps
  capacity across frames).
- No `Map`/`Set` in hot paths; linear scans only over tiny arrays (≤ 14 structures, ≤ 4 players);
  spatial hash grid for zombie-vs-zombie separation and bullet hits (cell 2 m, rebuild each tick
  into preallocated buckets).
- Anything > 1 ms/tick in native needs a test or note in `architecture.md §8`.
