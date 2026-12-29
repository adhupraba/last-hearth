# Art Direction — "Ember Diorama"

> **v1.2 renderer pivot (browser build) — pre-rendered 3D sprites (Diablo pipeline).**
> The browser client renders the world with a **software 3D model baker** (`web/models.js`):
> every object is a real 3D mesh built from primitives (ellipsoids, tapered limbs, subdivided
> boxes, gabled roof prisms) and rasterised with key + fill + bounce lighting and 2x
> supersampling into anti-aliased sprite sheets (8 compass directions for units, 4-frame stride
> cycles for Wardens, zombies and bosses; single lit bake for static props/structures with a
> weathering pass: grain speckle, rain/rust streaks, base grime and top sheen). `web/world.js`
> composites the 3D-lit sprites over procedural ground textures with soft shadows, rotated
> autogun barrel, animated Hearth fire, additive lights, moonlit night grade, fog and vignette.
> The sprite list covers 4 Warden classes (gun / melee / downed), 4 zombie kinds + 3 bosses,
> 6 structures + the Hearth, crates, 3 houses, 2 trees, 2 cars, 3 containers, 2 tents, lamp pole
> and wall, plus rotated car/container footprints. Blood's `ui` triangle layer stays on top for
> HUD/menus and vector FX (tracers, particles, slashes, rings, HP bars). The native Linux build
> composites the same op list over the same baked sprites in `client/native/lh_world.c`; the
> flat-triangle `build_frame` renderer remains only as a fallback when the sprite pack is absent.

A paper-cut diorama of the end of the world, lit by one warm fire. Low-poly, flat-shaded,
high-contrast silhouettes. Everything in the world is drawn as vector triangles by Blood; the
UI is dark glass with amber edges.

## 1. Camera and projection

- **Fixed tilted orthographic camera** with a slight yaw so boxes show two side faces (diarama
  view). Pitch **55° downward from horizontal** (`SIN_P = 0.8192`, `COS_P = 0.5736`), yaw
  **28°** (`SIN_Y = 0.4695`, `COS_Y = 0.8829`). No player rotation of the camera.
- Projection (translate, yaw, pitch):
  `dx = x − cam.x`, `dz = z − cam.z`; `rx = dx·COS_Y − dz·SIN_Y`, `rz = dx·SIN_Y + dz·COS_Y`;
  `sx = rx·zoom + vw/2`, `sy = (rz·SIN_P − y·COS_P)·zoom + vh/2`.
- Unproject ground point (y = 0): `rx = (sx − vw/2)/zoom`, `rz = (sy − vh/2)/(zoom·SIN_P)`;
  `x = cam.x + rx·COS_Y + rz·SIN_Y`, `z = cam.z − rx·SIN_Y + rz·COS_Y`.
- Zoom: `zoom = clamp(min(vw/50, vh/38) · 1.05, 14, 28)` px/m (≈19 at 1280×720). Camera target =
  centroid of living players (or average of the party), smoothed; clamped so the view stays
  inside the 56×40 map with a 1 m margin.
- Painter's order: far → near by depth `rz` (ground contact point); terrain first, then flat
  decals, then standing things (props, structures, units) sorted by `rz`, then airborne FX and
  overlays. Box faces are front-facing when their projected winding is clockwise on screen.

## 2. Palette (all code colours come from here)

### Neutrals / UI
| Token | Hex | Use |
|---|---|---|
| `ink` | `#0B0E13` | app background, scrims |
| `panel` | `#131922` | panels, HUD cards |
| `panel_hi` | `#1B2431` | raised panels, hover |
| `line` | `#2A3546` | hairlines, panel borders |
| `bone` | `#EFE8D8` | primary text |
| `bone_dim` | `#A7A79B` | secondary text |
| `amber` | `#FFB454` | primary accent, Hearth, buttons |
| `ember` | `#FF7A2F` | hot accent, highlights, active |
| `crimson` | `#E5484D` | danger, damage, defeat |
| `heal` | `#7BD88F` | health, healing |
| `shield` | `#6CB6FF` | shields, confirm |
| `violet` | `#9B7BFF` | arcane/tech accents, modifiers |
| `gold` | `#E8C15A` | scrap, currency, rare tier |

### World biomes
| Token | Ashgrove | Old Rail | Quarantine |
|---|---|---|---|
| `ground` | `#33463A` | `#4A3A2E` | `#2E3944` |
| `ground_hi` | `#3E5546` | `#5A4736` | `#374553` |
| `road` | `#2B313A` | `#35312F` | `#262D37` |
| `lot` | `#4A4438` | `#3E3832` | `#2B3340` |
| `wall` | `#6A5A50` | `#55606C` | `#5A6470` |
| `roof` | `#7A3B32` | `#B5532E` | `#B8433F` |
| `accent` | `#2C5B45` | `#E0B23A` | `#4CC9D6` |
| `sky/fog` | `#131C26` | `#1D1714` | `#141322` |
| `prop_a` | `#2C5B45` (trees) | `#B5532E` (container) | `#B8433F` (tent) |
| `prop_b` | `#8A8F98` (cars) | `#2E6B7A` (container) | `#E0B23A` (hazard) |

### Entities
| Token | Hex | Use |
|---|---|---|
| `zombie_skin` | `#8FA36B` | Walker body |
| `runner_skin` | `#C46B5E` | Runner body |
| `spitter_skin` | `#6FA85B` | Spitter body |
| `brute_skin` | `#7A5E8E` | Brute body |
| `boss_skin` | `#5C3B6E` | Abomination / bosses |
| `acid` | `#B6F06A` | Spitter acid, pools |
| `elite_rim` | `#FF4D4D` | Elite/boss eye + rim glow |
| `eye` | `#FFE08A` | Normal zombie eyes |
| `blood` | `#9B2F3A` | Player blood, gore accents |
| `vanguard` | `#FFB454` | Vanguard class colour |
| `ranger` | `#6FD3E0` | Ranger class colour |
| `engineer` | `#FF7A4A` | Engineer class colour |
| `medic` | `#7BD88F` | Medic class colour |
| `shadow` | `#000000` @ 38% alpha | Ground shadows |

## 3. Lighting

- **Hearth light:** point light at the Hearth (x, y=2.4, z), colour `#FFB454`, radius 17 m,
  falloff `max(0, 1 − d/17)²`. Night intensity 1.0, day 0.35.
- **Moon light:** directional from the upper-left, colour `#93A8D6`, night intensity 0.30,
  day 0.12.
- **Sun light (day only):** directional from upper-right, colour `#FFE2B8`, intensity 0.55.
- **Face shade:** `shade = clamp(ambient + sun/moon · max(0, n·L) + hearth, 0, 1.35)`, ambient
  night 0.26, day 0.50. Apply to a triangle's fill colour uniformly (flat shading).
- **Fog modifier:** beyond 15 m from any player or the Hearth, lerp colour toward the biome
  `sky/fog` by 70% and desaturate; enemies emerge from the edge as eyes first.
- **Night grade:** night multiplies world colours by 0.82 and pushes shadows toward
  blue-black; day is 1.0 with warm highlights.

## 4. Shape language

The whole world is `ui.engine.TriInst` triangles (2D projected vertices + per-vertex linear
RGBA). Budgets in `03_engineering/output/rendering.md`.

- **Terrain:** 2×2 m ground cells; each cell 2 triangles, colour varied by seeded noise
  (±6% lightness) from `ground`/`ground_hi`. Roads/lots are flat decal triangles drawn over the
  ground (slightly raised in sort order, not geometry). Add sparse flat detail: cracks (short
  dark slivers), grass tufts (2–3 blade triangles), puddles (dark-blue flattened triangles),
  road dashes.
- **Structures (built):** extruded prisms from the footprint. Visible faces = top + two camera-
  facing sides. Barricade: 1.0 m tall plank wall (3 alternating slats). Autogun: 1.2 m tripod
  block + barrel triangle pointing at its target. Flame Vent: low squat barrel with a `ember`
  burner tip. Shock Coil: mast with `violet` tip. Generator: boxy unit with a pulsing amber
  status bar. Med Bay: white/green tent box with a `heal` cross on top. Hearth: a 2.0 m radius
  hexagonal brazier (12 tris), flame = 3 flickering animated triangles in `amber`/`ember`.
- **Unbuilt pads:** a faint `line`-coloured ring (12-gon, 1.4 m radius) on the ground; glows
  `amber` when the player is within 2.2 m. Damaged structures show a small HP bar floating over
  them (two quads) only while damaged or hovered.
- **Characters (triangles, billboarded, always upright):**
  - Shadow: flattened dark ellipse (6-gon) under feet, 0.45 m radius (scaled by entity size).
  - Player 1.7 m tall: two legs (2 tris), torso trapezoid (2 tris), head (diamond, 2 tris),
    class-coloured shoulder/weapon triangle; a 3-triangle gun silhouette pointing along aim.
    Team ring under feet in the class colour (`vanguard`, `ranger`, `engineer`, `medic`).
  - Walker 1.6 m: hunched silhouette — leaning torso (2 tris), head (2 tris), two arms
    (2 tris), `eye` 2 tiny triangles. Slight per-zombie walk sway from phase.
  - Runner 1.5 m: thinner, forward lean, longer arms.
  - Spitter 1.7 m: bloated belly triangle (acid-tinted `#7FA35B`), acid sac highlight.
  - Brute 2.4 m: massive shoulders (wide trapezoid), tiny head, huge arms.
  - Boss 3.4 m: hulking torso, bone spikes, glowing `elite_rim` eyes and cracks, breathing scale.
  - Elite/boss rim: 1-px-equivalent outline triangles in `elite_rim` at 60% alpha.
- **Crates:** 0.8 m box with a lid seam and a coloured band by type (`gold` scrap, `violet` tech,
  `heal` med); opened crates dim and lift their lid.
- **Props:** houses (box + prism roof), containers (coloured boxes with corrugated stripe), trees
  (trunk + 2 stacked triangular canopy in `#2C5B45`/`#347054`), cars (box + cabin trapezoid),
  tents, floodlight poles (thin post + amber light pool triangle on the ground).
- **Iconography:** scrap = small gold diamond; night = crescent; wave = three chevrons;
  Hearth = flame triad.

## 5. FX

- **Muzzle flash:** 0.06 s, 3-point star triangle at the gun tip in `amber`, bright.
- **Tracer:** line quad from muzzle to hit point, 0.05 s, 60% alpha (pistol/smg/rifle).
- **Shotgun:** 7 short tracers fanning; **flamer:** 3–5 flickering cone triangles between muzzle
  and max range, `ember`/`amber` @ 50%; **launcher:** visible arcing grenade triangle + ground
  target ring, then explosion ring (8 triangles, 0.25 s) + 12 ember shards.
- **Hit:** target flashes white for 0.08 s; 3 small `blood`/sap triangles burst away; crits show
  a 4-point spark and slightly bigger burst. **Hit flash on damage dealt numbers**: no floating
  text in the world in v1; feedback is visual + audio + HP bars.
- **Acid pool:** translucent `acid` 16-gon @ 35% alpha, bubbling triangles, 2.5 s fade.
- **Death:** 6–10 triangles scatter and shrink (0.35 s), leaving a short-lived dark stain decal
  (`blood` @ 30%, 6 s).
- **Hearth:** flame flickers via deterministic noise; pulse ring on hit (crimson), radius 4 m;
  Hearth HP bar lives in the top HUD, not in the world.
- **Screen shake:** camera offset of up to 6 px (2× on boss slam), decaying 0.25 s; disabled by
  Settings. **Low Hearth:** amber HUD bar turns crimson and pulses under 25%.

## 6. UI theme

- Built with Blood `ui` (`ui.kit` controls). Backgrounds: `ink`; cards `panel` with 1 px `line`
  border, radius 12; raised/hover `panel_hi`; primary buttons `amber` fill with `ink` text,
  radius 8; secondary buttons `panel_hi` with `bone` text; destructive `crimson`.
- Display type: sizes 44 / 32 / 24 bold (`ui.FACE_BOLD` or default bold style), section labels
  13–14 semibold in `bone_dim` (UPPERCASE text), body 15–16 `bone`, captions 12–13 `bone_dim`.
  Numerals in counters use the mono face or tabular digits. No letter-spacing tricks.
- Spacing: 8 px grid; panel padding 16–20; screen margins 24.
- **Title screen:** live diorama background (Ashgrove, slow camera drift, day palette with long
  shadows, drifting ember particles), left-aligned wordmark in the upper-left:
  `LAST HEARTH` (bone, 56 bold) with `Hold the last light.` in `amber` 18 below; a vertical menu
  of buttons on the left: `Story`, `Co-op`, `Long Night`, `How to Play`, `Settings`, `Quit`.
  Bottom-left small build tag. Wordmark has a 3-triangle flame emblem in `amber`/`ember`.
- **Panels over the world** (briefing, dawn, defeat, pause): 70% `ink` scrim + centered
  `panel` card, max width 680–820, radius 16, 24 padding.
- **HUD (in game):**
  - Top-center: Hearth card — flame icon, "HEARTH" label, 360×14 rounded bar (`amber` > 50%,
    `gold` 25–50%, `crimson` < 25%), numeric HP mono, pulse when low.
  - Top-left: night label `NIGHT 3 · ASHGROVE` (13 semibold `bone_dim`), modifier chip
    (`violet` outline) with icon + name.
  - Top-right: scrap counter (gold diamond + mono number), phase chip `DAY 0:42` (amber) or
    `WAVE 2/3` / `BOSS` (crimson), FPS in small dim text if enabled.
  - Bottom-left: player card 320 px — class colour bar + name/class, HP bar (heal) with
    numeric, ability pill with key cap `Q`, cooldown fill and seconds, weapon row: weapon name,
    ammo `12/12` mono, reload thin bar, medkits `+` pips, `F swap` hint.
  - Bottom-center: contextual prompt bar (key cap `E` + text) when near an interactable;
    build panel opens above it as a row of 6 option cards (icon, name, cost, power, hotkey).
  - Bottom-right: tiny controls legend (dim, 12): `LMB move/attack · Q ability · E interact ·
    Space dodge · H medkit · F swap · R ready`.
  - Wave counter + inter-wave countdown in the top-right chip.
- **Card pick UI (dawn):** three cards side by side, 220×280, each with an emblem triangle in the
  class/rarity colour, name, effect sentence, stack pips (`●○`), hover raises. Picks are
  keyboard (1–3) and clickable.
- **Class emblem glyphs** (canvas-drawn, consistent across lobby/loadout/HUD): Vanguard =
  shield triangle, Ranger = crosshair, Engineer = gear hexagon, Medic = cross.

## 7. Copy voice

Short lines. Dry. Human. Title-case headers, sentence case body. Examples:
- Title tagline: `Hold the last light.`
- Night start: `Dusk. They heard the fire.`
- Dawn: `Dawn. The Hearth holds.`
- Defeat: `The light goes out.` / `The night takes the Hearth.`
- Low Hearth: `The Hearth is failing.`
- Boss warning: `Something big is coming.`
- Unlock: `New armory piece: Cinder flamethrower`
