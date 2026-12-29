# Rendering — 2.5D vector diorama in Blood

The world is drawn as coloured triangles through the `ui` renderer's triangle plane; menus and
HUD are ordinary `ui` widgets drawn on top. `lh.render` is pure (caps: []): it turns a `Sim`
into a `Frame` of triangles in screen pixels; `lh.client` converts each to `ui.engine.TriInst`
and feeds them to `v.tris`. Audio/feel effects that are screen-space (vignette) are `ui` nodes.

## 1. Camera (`lh.render.camera`)

```blood
pub const PITCH_SIN: f32 = 0.8192
pub const PITCH_COS: f32 = 0.5736
pub const YAW_SIN: f32 = 0.4695
pub const YAW_COS: f32 = 0.8829

pub struct Camera { cx: f32, cz: f32, zoom: f32, vw: f32, vh: f32, shake_x: f32, shake_z: f32 }
pub struct P2 { x: f32, y: f32 }

pub fn default_zoom(vw: f32, vh: f32) -> f32
pub fn project(c: Camera, x: f32, y: f32, z: f32) -> P2
pub fn unproject_ground(c: Camera, sx: f32, sy: f32) -> P2      // world x,z at y = 0
pub fn depth(c: Camera, x: f32, z: f32) -> f32                   // rz, larger = nearer
pub fn clamp_camera(cx: f32, cz: f32, zoom: f32, vw: f32, vh: f32, bounds_x: f32, bounds_z: f32) -> (f32, f32)
```

Projection math is fixed by `02_direction/output/art_direction.md §1` (must match exactly).
`shake_x/shake_z` are added to `cx/cz` in world metres (≈ pixels/zoom), from `FxState`.

## 2. Frame types (`lh.render.frame`)

```blood
pub struct Tri { ax: f32, ay: f32, bx: f32, by: f32, cx: f32, cy: f32,
                 ca: u32, cb: u32, cc: u32 }   // u32 = 0xRRGGBBAA straight-alpha sRGB
pub struct Frame { tris: Vec<Tri> }
pub fn build_frame(sim: Sim, cam: Camera, fx: &FxState, terrain: &TerrainCache) -> Frame
```

- Colour packing helpers: `rgb(hex, alpha) -> u32`; shading `shade(col: u32, k: f32) -> u32`
  (multiplies RGB, keeps alpha); mixing `mix(a, b, t)`.
- Vertex colour `0xRRGGBBAA` is sRGB, straight alpha. The client converts to `ui.engine.TriInst`
  linear **premultiplied** half-floats (`ink_a/b/c`): sRGB → linear via the standard IEC curve,
  rgb × alpha, alpha as-is, written with `std.f16`/`std.simd.f16x4` (exact helper name confirmed
  by the web/native spike; see `conventions.md`).
- No `Map` iteration; everything is indexed vectors. `@budget(max_heap_allocs: 0)` on
  projection and triangle emit helpers.

## 3. Static terrain and props (cached per map)

- `TerrainCache { map_id: u8, tris: Vec<Tri> }` built once by `build_terrain(map: MapDef, vw, vh)`?
  No — cache in **world-local metres projected only at draw**? Projection needs camera, so cache
  world-space geometry instead: `TerrainCache` holds pre-shaded, world-space triangle lists
  (x, z, y, colour) grouped by kind, and `build_frame` projects them. For v1 simplicity:
  terrain triangles are projected each frame from compact `WorldTri { ax,az,ay, bx,bz,by, cx,cz,cy,
  color }` arrays (1120 terrain + ~480 prop + ~140 structure tris ≈ 1.7k projections/frame, cheap).
- **Ground:** 2 m cells (`GROUND_CELL = 2.0`), 28 × 20 = 560 cells = 1120 tris. Base colour from
  biome `ground`/`ground_hi`; variation from `noise` seeded by map id (cheap value hash, ±6%).
- **Decals (flat, y = 0.02):** roads/lots from `MapDef.roads` rects (as two triangles each),
  lane arrows/dashes, cracks, puddles, grass tufts (tiny tris), blood stains. Emitted right after
  terrain, before standing things.
- **Props:** every `MapDef.props` (houses, containers, cars, trees, tents, poles) has a world
  footprint + height; emitted as boxes or tree shapes (see art direction) and sorted with
  standing entities by `rz` (max corner depth of footprint). Precompute per-prop triangle list
  once per map into `PropMesh` arrays.
- **Pads:** 14 rings at y = 0.03: 12-gon outline (12 thin quads = 24 tris, or 12 tris for a
  filled faint disc when empty). Empty pad: `line` colour at 35% alpha; highlighted when the
  local player is within 2.2 m (`amber` @ 70%); occupied pads draw no ring.

## 4. Standing layer (world → projected, sorted by depth)

`build_frame` collects `StandItem { depth: f32, kind, index }` for props, structures, crates,
zombies, players, downed players, corpses — sorts ascending depth (stable by id tiebreak) — then
emits each item's triangles. Implementation may instead build an array of "draw closures" — in
Blood use an enum of (kind, index) and a match.

### Box emitter (structures, crates, props, cars, tents)
`emit_box(out, cam, x, z, half_w, half_d, height, col_front, col_top, col_side, light)`:
- 8 corners; project bottom and top quads; test each face's 2D winding (clockwise = front-facing);
  emit top + visible sides (with yaw 28°: front (z+) and one side (x− or x+)). Shade per face from
  the lighting model in art direction §3 (`light` computed once per structure position, cheap).
- Footprint sits on `rz` of its centre for sorting. HP bar (only when damaged): tiny two-quad bar
  floating 0.5 m above the top, drawn in the FX/overlay pass (always visible, not occluded).

### Billboard emitters (units)
All units are upright triangles in screen space: project ground point → `(sx, sy)`; scale
`u = zoom`; height in px = `height_m · zoom · 0.92`; lateral px = `lateral_m · zoom`.
Each template emits 8–16 tris from local `(lx, ly)` coordinates (lx = lateral fraction of width,
ly = height fraction 0..1, origin at feet centre). Templates (see art direction §4):
`emit_player`, `emit_zombie(kind)`, `emit_boss`, `emit_crate`, `emit_shadow(radius, alpha)`.
Per-unit shade: `k = light_at(x, z)`; flash white when `fx.flash(id) > 0`; elite/boss rim tris in
`elite_rim`. Walk animation: limb offsets from `sin(sim.tick * freq + phase)` where phase comes
from entity id — deterministic, no per-entity fx state needed.

## 5. FX and overlays (`lh.render.fx`)

`FxState` (client-owned, advanced each UI frame with dt and sim events): particles, tracers,
rings, slashes, flashes, decals, screen shake, flame tongues. Pure data; `fx_step(mut fx, events,
dt)`, `fx_apply_events(mut fx, events)`, `fx_shake(fx) -> (f32, f32)`.

| Effect | Trigger | Rendering |
|---|---|---|
| Tracer | `Shot` (non-flamer/launcher) | thin quad from muzzle to hit/max range, 0.05 s, 60% alpha |
| Muzzle star | `Shot`/`Melee` | 3 tris at muzzle, 0.06 s |
| Slash arc | `Melee` | 5-tri arc in front, 0.12 s, class tint |
| Flame cone | flamer firing (state) | 3–6 flickering tris between muzzle and 8 m, ember/amber |
| Pellet fan | shotgun shot | 7 tracers |
| Grenade | launcher firing + projectile in sim | triangle projectile + landing ring |
| Explosion | `Explosion` | 8-tri expanding ring + 10 ember shards, 0.3 s |
| Acid pool | sim pools | 16-gon `acid` @ 35%, bubbles |
| Hit burst | `Hit` | 3–5 small tris; crit adds 4-point spark; structure hit adds sparks |
| Blood stain | `ZombieDied` | 3 dark-red decal tris, 6 s, max 40 decals |
| Hearth pulse | `HearthHit` | expanding crimson ring, 0.4 s; camera shake 3 px |
| Shock chain | coil fire event | 3 short violet zigzag tris between targets, 0.12 s |
| Boss slam | boss attack | ring + shake 6 px |
| Spawn embers | night ambient | 24 drifting ember tris around the Hearth and edges |

Hard caps: 400 particles, 60 decals, 80 tracers (drop oldest). Particle update is allocation-free
(`Vec` reused, truncate).

## 6. Conversion to `ui.TriInst` (client)

```blood
// lh.client.game_view
pub fn mesh_to_ui(frame: Frame) -> Vec<ui.engine.TriInst>
```

- `TriInst { a: simd<f32,2>, b, c, ink_a: simd<f16,4>, ink_b, ink_c, meta }`. Set `meta` to
  `[NO_CLIP, flags|TRI_BAND_MASK?, 0, 0]` — use the constants in `ui.engine` (see
  `pkg/ui/gpu/abi.blood`); simplest valid value is clip `NO_CLIP` and band 0. Triangles are
  emitted in painter order (no per-tri sort by `ui`).
- Convert colour: `srgb_to_linear(c)`, premultiply, `f32 → f16`.
- The world container is a full-window `ui` box; call `v.tris(instances)` inside it, then draw
  HUD overlay nodes after it (normal `ui` layout). `ui` preserves declaration order, so world
  triangles stay below HUD panels.
- Tests in `lh.client` cover conversion and a headless `v.tris` frame (`ui.Scene` + `FakeShell`)
  asserting the tri count.

## 7. Budgets and verification

- Worst-case frame: terrain 1120 + decals 250 + props ~500 + structures 14×12=170 + zombie
  billboards 350×12=4200 + players 4×16=64 + shadows 370×4=1480? → **shadows must be cheap**:
  use a single ellipse quad (2 tris) per unit; 370×2 = 740. FX ≤ 400. Total ≈ 7,100 — trim the
  unit template to 9 tris (350×9=3150) → total ≈ 6,000. Target ≤ 6,500.
- `render` tests assert: projection↔unprojection round-trip error < 0.01 m; `build_frame` on a
  peak synthetic state ≤ 6,500 tris; no NaN/Inf pixels from off-map units; far units are drawn
  before near ones (depth monotonic check on a sample); terrain cache stable.
- Performance is measured in the client benchmark test (200 iterations of `build_frame` in
  native) and in the browser playtest (FPS overlay + `performance.now` around step/render when
  debug flag set).

## 8. UI shell integration notes

- HUD/menus/overlays are normal `ui` nodes per `02_direction/output/ux_direction.md`; theme
  colours come from `lh.client.theme` tokens (matching the palette hex table).
- The world viewport listens for pointer input via `v.on_input` (`Move`, `Down`, `Up`, `Cancel`,
  `Key`), using `ui.InputEvent` coordinates. UI buttons/dialogs are declared later so they hit-
  test above the world.
- Frame loop: self-scheduled `Tick` message every 16 ms (`cmds.after(std.time.millis(16), .Tick)`)
  drives fixed-step sim + fx + redraw. On wasm the `ui.web` host sleeps until the `after`
  deadline (`wakeup.at`), so idle menu screens cost nothing.

## 9. Pre-rendered 3D sprite renderer (browser, v1.2)

The flat-triangle world (`build_frame`) is kept for tests and as the native fallback when the
baked sprite pack is absent. The browser client paints `build_world_ops` in `web/world.js`; the
native Linux client paints the same ops with a C software canvas/compositor
(`game/client/native/lh_world.c`) over `game/assets/native/native_world.bin` (baked from
`web/models.js` by `_tools/bake_native_world.mjs`), uploading the RGBA frame through the ui
image API. Both use a Diablo-style pre-rendered 3D pipeline:

- **`game/render/world_ops.blood`** — `build_world_ops(sim, cam, fx, terrain, local_player) -> str`
  emits one compact JSON op list per tick: camera (`zoom/cx/cz/vw/vh` in hundredths), darkness,
  fog flag, ground rects (`base`/`lot`/`road`/`dash`), empty pads (with `near` flag), lights
  (hearth + poles + flame vent/shock coil/generator/med bay + crate beacons), and depth-sorted
  sprite anchors: props by kind/variant (rotated `car?r`/`cont?r` keys when `hw < hd`),
  structures (`ax/az` aim, overclock, flash, hp), crates (`kd/op/ot`), zombies (`zk/bk/var`,
  facing `fx/fz`, stride `wp`, elite/enraged/flash/attack), players (`cls`, facing `fx/fz`,
  stride `wp`, flash, ability, alpha), and the Hearth on top. Positions/sizes in cm; alphas in
  per-mille. `Player.walk_phase` (in the sim + snapshot) advances with distance moved (2.6 rad/m)
  and resets to 0 when standing; zombies use their existing `walk_phase`.
- **`build_overlay`** builds the smaller `Frame` that stays on the `ui` triangle layer:
  acid pools, blood/scorch decals, player pulse rings, hearth-hit ring, vector FX and HP bars.
- **`web/models.js`** — a small software 3D pipeline. `Mesh` (boxes with subdivided faces,
  ellipsoids, tapered limbs, gabled roof prisms) → `bake()` projects triangles with the same
  camera constants as `camera.blood` (`YAW 0.4695/0.8829`, `PITCH 0.8192/0.5736`), shades with
  key/fill/bounce directional lights, painter-sorts by depth and rasterises at 2x supersampling,
  downsampled to 24 px/m. `bakeUnit()` builds shared-anchor 8-direction frames (plus white/red
  silhouettes for hit flash and elite/enraged halos). Atlas: 4 Warden classes × (gun, melee) ×
  4 stride frames + downed, 4 zombie kinds × 4 stride frames, 3 bosses × 4 stride frames,
  barricade, autogun base/barrel, flame vent, shock coil, generator, med bay, Hearth,
  crate/open, 3 houses, 2 trees, 2 cars, 3 containers (+ rotated), 2 tents, lamp pole, wall.
  Static sprites get a deterministic **weathering pass** (`weatherCanvas`: grain speckle,
  rain/rust streaks, base grime, top sheen). Boot bake ≈ 1.8 s in headless Chrome (was 0.7 s
  with single-frame units).
- **`web/world.js`** (`WorldView`) composites each frame: cached per-map ground texture
  (24 px/m, 16 m margin, affine-mapped; the Old Rail map paints railway tracks — wooden sleepers
  plus twin steel rails — on wide corridors instead of lane dashes), dashed pad rings, soft
  shadows, painter-sorted sprites
  (8-dir units with facing `atan2(fz, fx)`, attack frame, red elite halo, white flash, night
  self-illumination lift; 2D-rotated 3D-baked autogun barrel around the baked pivot; crate
  markers; animated gradient Hearth fire/sparks), night multiply grade + cool moonlit lift,
  radial fog, additive flickering lights, vignette.
- **Transport:** the client builds `App.world_ops` inside `game_tick` / the title tick; JS calls
  `lh_world_ops(handle, ptr, cap)` on rAF and paints `<canvas id="world">` under the transparent
  `ui` surface (`web/index.html`). Title and Game screens render a transparent UI root so the
  world shows through; other menus paint opaque backgrounds.
- Costs: atlas ~0.7 s once at boot; `world_ops` JSON ≈ 5 KB title / 20–30 KB peak horde parsed
  per rAF. Headless Chrome (software canvas) measured ~53–60 fps during night 1.

## 10. Web shell conveniences

- `<canvas id="world">` is a fixed full-viewport canvas behind the transparent `#surface` UI
  canvas; the Blood `ui` host renders HUD/menus/FX on top.
- `#bgnotice` (index.html + app.js `updateBgNotice`) is shown only while `document.hidden` is
  true in a co-op session (game/lobby/dawn), because browsers throttle hidden tabs to ~1 Hz.

## 11. Physics feedback (v0.1.3)

- **Blasts (core):** `blast_zombies(cx, cz, radius, power, stagger, killer)` pushes zombies
  radially with linear falloff and per-kind mass resistance; used by the launcher explosion
  (16 m/s, 0.5 s stagger), Frag Rounds splash (3.2 m/s) and the Shock Coil pulse (4.2 m radius,
  5.6 m/s, emits `Event.Shockwave`). Staggered zombies cannot steer but keep sliding with their
  knockback velocity through collisions.
- **Spring lean (core → ops → sprite):** each zombie/player has a damped spring
  (`lean_x/z`, `lean_vx/vz`, k=140, c=10.5, max 0.85) kicked by `apply_knock` and blasts.
  `world_ops` emits `lx/lz`; `web/world.js` rotates the sprite around its feet by the
  screen-projected lean so bodies rock and settle after impacts.
- **Ragdolls (core → FX → 3D sprite):** `cleanup_deaths` emits `Event.ZombieLaunched { kind, x,
  z, vx, vz }` when a dying zombie carries > 3.6 m/s of knock speed. `FxState.ragdolls` integrate
  ballistic flight (g = 24), bounce (restitution 0.34), ground slide friction and spin; heavy
  bounces stamp blood decals; bodies expire after 1.8 s. `world_ops` emits `ragdolls`
  (`k/x/z/y/r/a`); `web/world.js` draws the baked zombie sprite tumbling around its torso centre,
  depth-sorted with other sprites, with a shrinking ground shadow and the same night lift as
  living units. `Event.Shockwave` draws a double violet ring + spark burst + camera shake on the
  Blood FX overlay.
- **Verification:** `core/physics_tests.blood` (blast falloff/mass, stagger slide, spring
  overshoot/settle, launcher explosion → launch cue, event snapshot round-trip), an FX ragdoll
  test, and the `physics` browser flow (night 3, grenade launcher + Shock Coil + Autogun).

### Gore (v0.1.4)

- **Body tear rule (core):** `damage_zombie` flags `Zombie.gib` when a lethal hit overkills by
  ≥ `GIB_OVERKILL` (16) or deals ≥ 150% of max HP; bosses never gib. `on_zombie_death` emits
  `Event.ZombieGibbed { kind, x, z, vx, vz }` (tag 29) instead of `ZombieLaunched`.
- **Gib simulation (FX):** `FxState.gibs` (cap 72) holds 7 chunks per gibbed body with type
  (0 meat, 1 source-skin, 2 bone, 3 dark flesh), size, position, velocity, spin and life. They
  integrate gravity 26 m/s², bounce (0.38), slide friction and stamp small `DK_BLOOD` decals on
  bounces, expiring after ~3 s. A gib also emits a 16-particle blood burst, skin shards, a large
  blood pool (~18 s) and directional splatter decals along the launch vector.
- **Rendering:** `world_ops.gibs` (`t/k/x/z/y/r/s/a`) is drawn by `web/world.js` `drawGib()` as
  rotating shaded ellipses with skin-dependent palettes, ground shadows, depth-sorted with
  sprites and night-lit. Blood decals are rendered by `emit_fx_decals` on the FX overlay.
