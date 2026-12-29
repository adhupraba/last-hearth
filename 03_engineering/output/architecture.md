# Architecture

Blood **0.0.25** compiler. One workspace at `game/` with five packages plus `web/` glue. The
game logic is written once in pure Blood and compiled to native (server, desktop) and wasm
(browser).

## 1. Package graph

```
game/workspace.blood       members: ["core", "render", "audio", "bake", "client", "server"]
game/core/     lh.core     caps: []                 sim, content, maps, save, protocol
game/render/   lh.render   caps: [], deps: [lh.core] 2.5D projection + triangle mesh builder
game/audio/    lh.audio    caps: []                 SFX/loop ids, filenames, playback commands
game/bake/     lh.bake     caps: [.Fs], deps: [lh.audio, audio, std]  renders WAV assets
game/client/   lh.client   caps: [.Fs, .Env, .Net, .Clock, .Process], deps: [lh.core, lh.render, lh.audio, ui, ui.tokens, motion, audio]
game/server/   lh.server   caps: [.Fs, .Net, .Env], deps: [lh.core, lh.audio?, http, ui.web? (no), motion]
web/                       index.html, app.js (host boot + WS/store/audio bridge), vendor/blood-ui/*.js
```

Dependency direction is strictly acyclic: `core` knows nothing; `render` reads `core` types;
`client` and `server` compose; `web` is the only JavaScript we own.

Official packages come from `blood pkg add` (recorded in each `package.blood` + `game/package.lock`):
`ui`, `ui.tokens`, `motion`, `audio`, `http` (server), `verify` (tests, optional).

## 2. Ownership boundaries

| Package | Owns | Never does |
|---|---|---|
| `lh.core` | rules, numbers, maps, RNG, sim state, wave director, saves, snapshots, protocol encode/decode, pure progress (levels/cards/offers) | IO, clocks, UI, rendering types, `ui`/`std.sys` deps |
| `lh.render` | camera projection, terrain cache, mesh building, lighting/fog, particles/decals derived from events, screen-shake offsets | holding game state, drawing (`ui`), IO |
| `lh.audio` | ids/filenames + `Snapshot → music layers/SFX` decision helpers | DSP/bake (that is `lh.bake`), device playback |
| `lh.bake` | `pkg/audio` score/DSP, WAV files under `game/assets/audio/` | runtime |
| `lh.client` | screens/state machine, input translation, fixed-step driver, render→`ui.TriInst` upload, host bridges (store/audio/net) | game rules |
| `lh.server` | HTTP + WebSocket rooms, authoritative room sims, crew saves, snapshot broadcast | rendering |

## 3. Simulation contract (`lh.core`)

Fixed step: **30 Hz**, `dt = 1.0/30.0`. One call = `pub fn step(mut sim: Sim, inputs: [Input]) -> ()`
plus `sim.events: Vec<Event>` filled during the call (drained by the caller). All state lives in
`Sim`; no globals, no clocks, no unordered iteration affecting results, no float transcendental
randomness beyond `std.math` deterministic ops.

Key public surface (names fixed; exact fields may grow):

```blood
pub const TICKS_PER_SEC: u32 = 30
pub struct Input { ... }                  // per-player command state (see systems + below)
pub enum Event { ... }                    // See §4
pub struct Sim { ... }                    // full night state
pub fn new_night(map_id: u8, night: u8, difficulty: u8, modifier: u8, seed: u64,
                 party: [PlayerSetup; 4], player_count: u8, scrap: u32) -> Sim
pub fn step(mut s: Sim, inputs: [Input; 4]) -> ()
pub fn outcome(s: Sim) -> Outcome         // .Running | .Dawn | .Defeat(reason)
pub fn pick_target(s: Sim, x: f32, z: f32, radius: f32) -> u32   // hovered zombie id or 0
pub fn pad_near(s: Sim, player: u8) -> i32                      // pad index or -1
pub fn prompt_for(s: Sim, player: u8) -> Prompt                 // world context prompt for HUD
pub fn encode_snapshot(s: Sim, mut out: std.bytes.Bytes) -> ()
pub fn decode_snapshot(bytes: [u8]) -> Sim fails { std.Malformed, std.Overflow }

// content + progress (pure)
pub fn weapon_def(id: u8) -> WeaponDef
pub fn class_def(id: u8) -> ClassDef
pub fn structure_def(id: u8) -> StructureDef
pub fn zombie_def(kind: u8) -> ZombieDef
pub fn card_def(id: u8) -> CardDef
pub fn modifier_def(id: u8) -> ModifierDef
pub fn map_def(id: u8) -> MapDef
pub fn xp_to_next(level: u8) -> u32
pub fn apply_xp(save: RunSave, member: u8, xp: u32) -> u8   // returns levels gained
pub fn draw_offers(save: RunSave, member: u8, rng: u64) -> [u8; 3]
pub fn apply_card(save: RunSave, member: u8, card: u8) -> bool
pub fn effective_stats(def: ClassDef, cards: [CardStack]) -> Stats
pub fn weapon_stats(inst: WeaponInst, cards: [CardStack]) -> WeaponStats
```

`Input` per player per tick:
`aim_x, aim_z: f32` (world cursor), `walk: bool` (LMB held on ground), `fire: bool` (LMB held on
enemy), `fire_target: u32` (0 = direction of aim, else zombie id), `ability: bool` (edge),
`interact_pressed: bool`, `interact_held: bool`, `dodge: bool` (edge), `medkit: bool` (edge),
`swap: bool` (edge), `ready: bool` (edge/held toggle), `build_choice: u8` (0/1..6, edge),
`build_pad: u8` (0..13 or 255). Edge flags are true for one tick; client tracks held keys.

**Client loop (both solo and co-op):** a `Tick` message arrives ~16 ms via `ui.Cmds.after`; the
client accumulates elapsed time and calls `core.step` floor(acc/dt) times (max 4 per frame,
solo). Rendering happens every `ui` frame with the newest state. In co-op the client sends its
`Input` (on change + 10 Hz heartbeat) and never steps the sim locally.

**Sim tick order (deterministic):**
1. Day/Night phase timers, wave spawner, structure/ability cooldowns.
2. Players: input → movement/dodge, weapon fire/reload, interactions (revive, crate, build
   choice, repair), medkit, ready.
3. Structures: targeting, turret fire, med bay heal, overclock timers.
4. Zombies: aggro rolls (every 15 ticks), flow-field steering / chase, separation, attacks;
   boss behaviours; status effects (burn/acid/slow/stagger).
5. Projectiles and pools (acid globs, grenades, pools).
6. Deaths, loot drops, XP events, Hearth damage, dawn/defeat checks.
7. Cleanup, event flush.

**Flow field:** Dijkstra from the Hearth over the 56×40 grid, `u16` distance, recomputed on
`new_night` and whenever `structures` changes (build/destroy). Cost: orth 10, diag 14, static
obstacle blocked, structure cell +25 (+40 barricade). 8-neighbour, deterministic neighbour order
(N, E, S, W, NE, SE, SW, NW).

## 3b. State shape (implemented in `core/state.blood`)

`Input`, `Event`, `Player`, `Zombie`, `Structure`, `Projectile`, `Pool`, `Crate`, `SpawnOrder`,
`WaveState`, `Sim`, `Prompt`, `PlayerSetup` live in `core/state.blood` / `core/save.blood`. Field
names there are the contract: put sim results in `Sim` fields so render/snapshot/save read them;
phase constants `PHASE_DAY/NIGHT/DAWN/DEFEAT`, event kinds, `PROJ_*`, `TK_*`, `CRATE_*`, prompt
kinds, and `OUTCOME_*` are defined in the same file.

## 4. Events (render + audio + HUD)

```blood
pub enum Event {
    Shot { player: u8, weapon: u8, x: f32, z: f32, dir_x: f32, dir_z: f32, hit: bool }
    Melee { player: u8, x: f32, z: f32, dir_x: f32, dir_z: f32, hit: bool }
    Hit { x: f32, z: f32, amount: u16, crit: bool, kind: u8 }     // kind: 0 zombie, 1 structure, 2 hearth, 3 player
    ZombieDied { id: u32, kind: u8, x: f32, z: f32, xp: u8 }
    Explosion { x: f32, z: f32, radius: f32 }
    AcidSplat { x: f32, z: f32 }
    StructureBuilt { pad: u8, kind: u8 }
    StructureBroken { x: f32, z: f32, kind: u8 }
    Repaired { x: f32, z: f32, amount: u16 }
    CrateOpened { x: f32, z: f32, scrap: u16, medkit: bool, weapon: bool }
    WeaponDropped { weapon: u8, tier: u8, affix_a: u8, affix_b: u8 }
    Healed { player: u8, amount: u16 }
    Ability { player: u8, class: u8 }
    PlayerDowned { player: u8 }
    PlayerRevived { player: u8 }
    PlayerDied { player: u8 }
    LevelUp { player: u8, level: u8 }
    WaveStarted { wave: u8 }
    BossSpawned { kind: u8 }
    BossEnraged { kind: u8 }
    HearthHit { amount: u16 }
    Dawn
    Defeat { reason: u8 }             // 0 hearth, 1 crew
    PhaseChanged { phase: u8 }
    ScrapGained { amount: u16 }
}
```

Events are also the basis of the client's audio mapping (`lh.audio`) and `render`'s particle/decals.

## 5. Client architecture (`lh.client`)

```
Screen = Title | Campaign | Lobby | Briefing | Game | Dawn | Defeat | HowTo | Settings
App { screen, save: Option<RunSave>, profile_name, net: NetState, game: Option<GameSession>,
      ui: UiState (menus, panels, toasts), settings, last_snapshot ... }
```

- `GameSession` = `{ sim: Sim, camera: Camera, fx: FxState, audio: AudioState, mode: Solo|Remote,
  pending_events, interpolation prev/curr snapshot, input: Input }`.
- **Solo:** `core.step` in the tick handler; results applied immediately.
- **Remote (co-op):** host bus messages drive `net`; snapshots decode into `Sim`; local inputs go
  out through the bus. No local sim stepping.
- **World rendering:** the Game screen composes a background box with `v.tris([...])` from
  `render.build_frame(sim, &fx, camera, events)` converted to `ui.engine.TriInst`, plus HUD nodes
  drawn afterwards. Static terrain mesh is cached per map (`render.build_terrain(map)`), dynamic
  mesh rebuilt each frame.
- **Input:** the world viewport node's `v.on_input` receives `ui.InputEvent`s; the app maintains
  cursor position, button-held state, and edge queues, converted to `core.Input` each tick.
  HUD panels that need clicks are separate nodes drawn after the viewport.

## 6. Host services (`lh.client`)

A tiny service layer keeps native and web differences in two files (`host_native.blood`,
`host_web.blood`):

| Service | Native | Browser |
|---|---|---|
| `Store` | JSON file under `$XDG_DATA_HOME/last-hearth/` or `~/.local/share/last-hearth/` (`std.sys.Fs`) | JS bridge → `localStorage` |
| `AudioOut` | miniaudio C shim (`extern service`) | JS bridge → WebAudio |
| `Net` | `pkg/http` WebSocket client (M4) | JS bridge → `WebSocket` |
| `Clock` | `std.time` | `std.time` (wasm monotonic) |

The wasm client exposes exports (wrapped around `ui.web.Surface`) for the JS host and polls an
outbox / accepts an inbox for bridge messages. Details in `netcode.md §5`.

## 7. Testing strategy

1. **Unit tests** beside each module (`*_tests.blood`): geometry, RNG, content tables, wave
   formulas, damage math, card effects, map validity.
2. **Simulation tests:** scripted scenarios on a `Sim` (new_night + N steps with synthetic
   inputs): movement, collision, firing/kill, crate loot, build/power, repair, zombie flow,
   boss summon, dawn/defeat, snapshot round-trip, determinism (same seed/inputs → identical
   `encode_snapshot`).
3. **Balance bot tests:** headless "autoplayer" in tests drives a whole night (or 5 nights) with
   kiting + auto-build to catch dead-ends and gross imbalance; also runs under `blood test`.
4. **Render tests:** projection round-trip, polygon counts/budgets, frame contains terrain/units.
5. **UI tests:** `ui.Scene` + `ui.FakeShell` + `ui.OutlineText` headless: menu navigation,
   class/loadout selection, HUD invariants, card pick flow.
6. **Playtests:** automated browser runs in headless Chrome (screenshots + console errors) and a
   scripted native run; results in `05_playtest/output/reports/`.

## 8. Performance budgets (target hardware: 4-core laptop, wasm in Chrome)

| Path | Budget |
|---|---|
| `core.step` with 350 zombies + 14 structures + 4 players (wasm) | ≤ 5 ms average, < 8 ms p99 |
| `core.step` native release | ≤ 2 ms |
| `render.build_frame` dynamic mesh (wasm) | ≤ 3 ms |
| Triangles per frame | ≤ 6,500 |
| Fixed-step catch-up | max 4 steps per UI frame |
| wasm payload (gzip) | ≤ 2.2 MB (UI host dominates; report actual) |
| Solo save JSON | ≤ 64 KB |
| Co-op snapshot (350 zombies) | ≤ 6 KB; 15–20 Hz (v0.1.5: 66 B/zombie, ~1 KB base; 75 zombies ≤ 6 KB) |
| Memory (wasm) | < 96 MB steady |

Zero heap allocation in `core.step` is a stretch goal (not required); `@budget` tests are used
for pure hot helpers (projection, tri building, wave composition).

## 9. Repository layout (inside `game/`)

```
game/
  workspace.blood, package.lock
  core/    package.blood  math.blood  rng.blood  content.blood  maps.blood  save.blood
           progress.blood  state.blood  sim.blood  ai.blood  combat.blood  protocol.blood
           *_tests.blood
  render/  package.blood  camera.blood  mesh.blood  terrain.blood  units.blood  fx.blood
           frame.blood  world_tests.blood  ...
  audio/   package.blood  ids.blood  music_logic.blood  *_tests.blood
  bake/    package.blood  main.blood  score.blood  sfx.blood
  client/  package.blood  main.blood  app.blood  screens/*.blood  game_input.blood
           game_view.blood  host_native.blood  host_web.blood  theme.blood  store.blood
           net_client.blood  *_tests.blood
  server/  package.blood  main.blood  rooms.blood  ws.blood  crew_store.blood  *_tests.blood
  assets/audio/*.wav
```
