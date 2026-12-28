# LAST HEARTH — Systems (single source of truth for rules)

All numbers here are locked for v1 unless a playtest report in `05_playtest/` changes them and
this file is updated in the same commit. World units are **metres**; time is **seconds**.
Simulation step is fixed at **30 Hz** (`dt = 1/30`), deterministic for a given binary and input
sequence. Distances are on the **XZ plane**; `y` is visual height only.

## 1. World and entities

- Map bounds: **56 × 40 m** per district. Navigation grid: 1 m cells (56 × 40 = 2240).
- Collision: units and projectiles are circles; static obstacles are AABBs (`x, z, w, d`) and
  circles (trees). Destructible structures are solid circles (radius by kind).
- Entity ids are monotonically increasing `u32` assigned by the sim and never reused.
- PRNG: sim-owned `u64` state (splitmix64-style); every random draw goes through it, seeded per
  night from campaign seed + night index. No clocks, no hash-map iteration order.

| Entity | Radius (m) | Notes |
|---|---|---|
| Player | 0.38 | soft-collides with players |
| Walker | 0.34 | |
| Runner | 0.30 | |
| Spitter | 0.38 | prefers to stop at range 8.5 m |
| Brute | 0.62 | pushes players |
| Boss | 1.10 | |
| Crate | 0.45 | non-blocking, interact radius 1.6 m |

## 2. Survivors (classes)

| Class | HP | Speed m/s | Armor | Passive | Ability (Q) | CD |
|---|---|---|---|---|---|---|
| **Vanguard** | 150 | 4.8 | 12% | Stalwart: −15% damage from Brutes/Bosses | **Bulwark:** 4 s taunt — zombies within 7 m target Vanguard; Vanguard takes −40% damage | 14 s |
| **Ranger** | 100 | 5.4 | 0% | Steady Aim: +10% crit chance | **Deadeye:** 3 s — +50% damage, shots pierce all targets, +20% crit | 15 s |
| **Engineer** | 110 | 5.0 | 0% | Tinker: builds cost −15%; repairs 2× speed and +50% scrap efficiency; each Generator gives +3 power instead of +2 | **Overclock:** target structure within 7 m of cursor (nearest to self if none): full repair + 60% fire-rate bonus for 8 s | 18 s |
| **Medic** | 110 | 5.2 | 0% | Triage: +25% scrap from crates; revives 2× speed; +1 medkit from med crates | **Field Kit:** heal allies within 6 m for 45 HP; instant revive downed allies in radius; self-heal 30 | 16 s |

Shared player rules:
- **Dodge (Space):** dash 3.5 m toward cursor over 0.22 s, invulnerable during dash, 2.5 s cooldown.
- **Medkit (H):** channel 1.5 s (rooted), heals 35 HP, consumes 1 medkit; carried max 3 (start 1).
- **Swap (F):** switches between equipped gun and melee.
- **Downed:** at 0 HP a player is downed for 20 s (cannot act). An ally holds E within 1.6 m for
  1.6 s (0.8 s with Triage) to revive at 45% HP. Bleedout expiry = dead for the night.
  Solo: downed = defeat. Co-op: all players downed/dead = defeat. Hearth at 0 = immediate defeat.
- Crits: base 5% (Ranger 15%), ×1.6 damage. Crit chance/crit damage stack additively.
- Crew XP is shared: every player gets the full XP of every kill.

## 3. Weapons

One gun + one melee slot. Stats below are **tier 0**; tier multiplies damage only. Hitscan shots
stop at static obstacles (line vs AABBs) and hit the nearest zombie on the ray; pierce continues
through that many additional zombies; damage is not reduced by pierce.

| Id | Name | Slot | Damage | Pellets | Rate /s | Spread | Range m | Mag | Reload s | Pierce | Crit | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `pistol` | Truncheon-9 | gun | 14 | 1 | 4.0 | 1.5° | 24 | 12 | 1.0 | 0 | 5% | reliable |
| `smg` | Wasp | gun | 8 | 1 | 11.0 | 5.5° | 18 | 32 | 1.5 | 0 | 5% | |
| `shotgun` | Mule | gun | 7 | 7 | 1.6 | 17° | 11 | 6 | 2.0 | 0 | 5% | damage falls to 40% at max range; light knockback |
| `rifle` | Longspur | gun | 42 | 1 | 1.5 | 0.8° | 36 | 5 | 2.0 | 1 | 20% | knockback 0.6 m |
| `flamer` | Cinder | gun | 6 per tick | 1 | 10 ticks/s | 36° cone | 8 | 80 fuel | 1.8 | — | — | cone hits all zombies; applies Burn 4 dps for 2 s |
| `launcher` | Thumper | gun | 55 + 55 splash | 1 | 0.75 | 1.0° | 20 (min 2) | 4 | 2.2 | — | — | lobbed (0.55 s flight); splash radius 2.6 m, 50% at edge; no self-damage |
| `crowbar` | Crowbar | melee | 24 | — | 2.2 | 110° arc | 1.9 | — | — | — | 5% | knockback 0.8 m |
| `wrench` | Wrench | melee | 18 | — | 2.4 | 100° arc | 1.8 | — | — | — | 5% | |
| `sledge` | Sledge | melee | 55 | — | 0.85 | 100° arc | 2.1 | — | — | — | 5% | knockback 2.4 m, +0.4 s stagger |

- **Rarity tiers:** Worn 1.0× / Service 1.15× / Prime 1.3× / Relic 1.5× damage.
  Drop weights: 55 / 30 / 12 / 3. Affix count by tier: 0 / 1 / 1 / 2 (melee: 0 / 0 / 1 / 1).
- **Affixes:** Sharp +15% damage · Swift +15% rate · Quick −25% reload · Bore +1 pierce ·
  Kindled hits apply Burn 3 dps 2 s · Chilled hits slow 25% for 2 s · Hollow +12% crit ·
  Hunter +20% damage vs Brutes/Bosses.
- **Starting armory (every profile):** `pistol`, `smg`, `shotgun`, `crowbar`, `wrench`, `rifle`.
- **Unlocks:** `flamer` at night 3 cleared, `sledge` at night 5, `launcher` at night 8.
- **Drops:** tech crates roll a weapon from the unlocked pool (any, including duplicates with new
  stats); found weapons are added to the shared Armory for future loadouts.
- **Reload:** automatic when the magazine empties; manual reload not bound (keep the flow simple).

## 4. Structures

Built on the map's 14 pads. One structure per pad. Costs are paid from the shared scrap bank.
Engineer pays 85% (rounded down). All structures are solid obstacles to zombies.

| Id | Name | HP | Cost | Power | Effect |
|---|---|---|---|---|---|
| `barricade` | Barricade | 240 | 20 | 0 | Wall. Highest path penalty (+40/cell in flow field). |
| `autogun` | Autogun | 140 | 40 | 1 | Shoots nearest zombie in 14 m: 12 dmg, 4/s, 1.5% crit. |
| `flame_vent` | Flame Vent | 140 | 45 | 1 | Cone 6.5 m / 40°, pulses 3/s for 8 dmg + Burn 6 dps 2 s. |
| `shock_coil` | Shock Coil | 140 | 55 | 2 | Every 0.8 s: 18 dmg to up to 3 chained zombies within 9 m (chain hops 4 m), slows 25% for 0.5 s. |
| `generator` | Generator | 160 | 30 | **+2** (+3 Engineer) | Adds power capacity. Explodes harmlessly when destroyed? No — just dies. |
| `med_bay` | Med Bay | 160 | 35 | 0 | Heals players within 5.5 m for 4 HP/s while no zombie is within 9 m of it. |

- **Power:** capacity starts at **1** each night; every powered structure in the map must fit the
  capacity (spending order irrelevant; building a powered structure requires spare capacity;
  destroying a power consumer frees its draw). Blackout modifier removes the base 1.
- **Build:** stand within 2.2 m of an empty pad, press E, pick 1–6 in the build panel (cost shown,
  disabled when unaffordable or over capacity). Building is instant and allowed day or night.
- **Repair:** hold E within 2.2 m of a damaged structure. Channel drains scrap: **1 scrap → 6 HP**
  at 30 HP/s (Engineer: 1 scrap → 9 HP at 60 HP/s). Stops when full HP, E released, or no scrap.
- **Selling:** not available in v1.
- **Dawn:** surviving structures heal +25% of max HP (capped); the Hearth heals +250 HP (capped).
- **Hearth:** 1000 HP, radius 2.0 m, sits at the map's hearth point. Repaired only at dawn.

## 5. Enemies

All zombie HP/damage scale with night `n`: `hp× (1 + 0.11(n−1))`, `dmg× (1 + 0.055(n−1))`,
`speed× (1 + 0.012(n−1))` capped at +30%. Elites (Blood Moon only): +80% HP, +15% speed,
+20% damage, crimson tint, double XP.

| Kind | HP | Speed m/s | Attack | Cooldown | vs Player | vs Structure | XP | Notes |
|---|---|---|---|---|---|---|---|---|
| Walker | 30 | 1.3–1.8 | bite | 0.9 s | 6 | 12 | 2 | baseline horde |
| Runner | 18 | 3.3–3.9 | slash | 0.6 s | 5 | 8 | 3 | 70% chance to divert to a player within 6 m |
| Spitter | 45 | 1.6 | acid lob | 2.4 s | 10 + pool | 20 + pool | 5 | stops 8.5 m from target; acid glob lands at target after 0.8 s, 1.6 m radius pool for 2.5 s at 7 dps (both sides) |
| Brute | 320 | 0.9 | smash | 1.6 s | 22 + knockback | 55 | 12 | breaks barricades; ignores taunt? No — taunt works |
| Abomination / boss | 1800 | 0.75 | slam (r 3.0 m) | 2.2 s | 28 | 80 | 60 | summons 4 Walkers every 9 s; enrages at ≤50% HP: +30% speed, slam cd −25% |

Boss variants (same base, tweaks): **Butcher** (night 4) — 1500 HP, slam +120% vs structures.
**Breaker** (night 8) — 2200 HP, summons 2 Runners instead of Walkers, +1 stun resistance?
(keep: summons Runners). **Patient Zero** (night 12) — 2600 HP, every 6 s spits 3 acid globs at
random players; summons Walkers every 9 s. Bosses spawn at the end of wave 3 from the lane
nearest the Hearth and are announced in the HUD.

### Zombie AI (deterministic)
1. **Navigation:** a Dijkstra flow field to the Hearth is computed on the 1 m grid. Walkable
   cells cost 10 (orthogonal) / 14 (diagonal). Static obstacles are impassable. A cell occupied by
   a structure costs +25 (+40 for barricades). Recomputed on map load and whenever a structure is
   built or destroyed. Zombies move down the lowest-cost neighbour.
2. **Targets:** default Hearth. A zombie whose next cell holds a solid structure attacks that
   structure. Every 0.5 s, a zombie within 5 m of a living player (Runner 6 m) diverts to that
   player with probability 35% (Runner 70%) for 4 s (direct steering, flow field ignored).
   Taunt forces target = Vanguard for its duration. After the chase timer or taunt ends → Hearth.
3. **Attacking:** when target is within reach (zombie radius + 0.9 m for players; structure radius
   + 0.9 m; Hearth 1.2 m + radius), stop and attack on cooldown. Spitters stop at 8.5 m and lob.
4. **Separation:** zombies repel each other softly (cap 2.4 m/s) and never overlap static
   obstacles; they do not push players (players are pushed by Brutes/Boss slams only).
5. **Status:** Burn and Acid deal damage over time (refresh, don't stack); Chilled/Slow reduces
   speed by the strongest active slow. Stagger freezes movement and attacks briefly.

## 6. Day, crates and economy

- **Day:** up to **75 s**. Everyone can press R to ready; when all living players are ready, the
  day ends early. Solo R ends the day. At 0 s the day ends automatically.
- **Crates:** 10 crates placed from the map's 12 candidate points (RNG). Opened with E within
  1.6 m (instant, 0.2 s channel). Types rolled per crate:
  - Scrap cache (60%): 18–30 scrap (+2/night).
  - Tech crate (25%): 24–36 scrap; 15% chance to roll a weapon drop.
  - Med crate (15%): 12–18 scrap + 1 medkit to opener; Medic gets +1 extra.
  - Medic's Triage: +25% scrap from all crates.
- **Day stragglers:** `3 + n/3` Walkers and (n≥2) `1 + n/4` Runners idle near crates; they award
  no XP but drop scrap normally. They do not attack the Hearth.
- **Scrap bank:** profile-wide, shared by the party. Start of a new profile: **80 scrap**
  (Nightmare: 40). Defeat restores the bank and profile to the pre-night snapshot.
- **Weapon crates:** roll from the unlocked pool; drop weights by tier 55/30/12/3.
- **Dawn:** Hearth +250 HP (cap 1000), surviving structures +25% HP, players full HP, +1 medkit
  (cap 3), XP bonus `15 + 5n`, pending card picks resolved, autosave.

## 7. Wave director and scaling

Threat budget: `T(n) = 30 + 12n + 0.7n²` (ends: T(1)=42.7, T(4)=89.2, T(8)=170.8, T(12)=282.8,
T(20)=550). Boss nights (n = 4, 8, 12, and every 4th endless night) use `0.7 × T(n)` for waves
1–2 and a boss wave instead of wave 3.

Playable evening = **3 waves**, with **16 s** between the end of one wave and the start of the next.

Per wave `w ∈ {0,1,2}` (weights 0.28 / 0.34 / 0.38; 0.70× on boss nights):
1. `wave_T = T(n) × weight[w] × boss_night_factor`
2. `brutes = 0 (n<5) else min(3, (n−3)/2 + (w==1 ? 1 : 0))`
3. `spitters = 0 (n<3) else min(6, n−2 + (w==1 ? 1 : 0))`
4. `runner_share = 0 (n<2) else min(0.35, 0.08 × (n−1))`, +0.15 with Stampede (cap 0.50)
5. `spend = brutes×9 + spitters×3`, capped at **60% of `wave_T`**: trim Spitters first, then
   Brutes, until the spend fits. The remaining budget splits `runner_share` to Runners (cost 1.4)
   and the rest to Walkers (cost 1.0); round counts.
6. **Spawning:** the wave's zombies are released over `12 + 2w` seconds from the map's 3–4 lanes,
   cycling lanes evenly and shuffled within lanes by the sim RNG.
7. **Boss wave (boss nights):** `0.15 × T(n)` Walkers as escort + the district boss at the lane
   closest to the Hearth at t=0 of the wave.

Night ends (dawn) when all three waves are spawned and no zombie is alive. Endless uses the same
formulas for n > 12; modifiers rotate each night from the seeded cycle; bosses every 4th night.

**Modifiers**

| Id | Name | Effect |
|---|---|---|
| `blood_moon` | Blood Moon | `T(n) × 1.25`; 10% of zombies become elites |
| `fog` | Fog | Vision radius 15 m around players and the Hearth (visual only) |
| `stampede` | Stampede | Runner share +0.15 (cap 0.50); Runner speed +10% |
| `blackout` | Blackout | Base power capacity 0 instead of 1 for the night |
| `toxic_rain` | Toxic Rain | Spitters +2 per wave; acid damage +25% |

## 8. Progression

- **XP:** Walker 2 · Runner 3 · Spitter 5 · Brute 12 · Boss 60 · elite ×2 · night clear
  `15 + 5n`. XP is profile-wide and shared by all players.
- **Levels:** 1 → 30. XP for next level: `18 + 12 × level` (L1→2 = 30, L2→3 = 42, …).
  Each level-up queues one **card pick** (resolved at dawn, sequential, or immediately in the
  lobby when entering a session with picks outstanding).
- **Card offer:** 3 distinct cards valid for that player (not maxed; class cards only for their
  class), drawn with the sim RNG; choosing adds one stack to the player's build.
- **Cards (28: 23 universal + 5 class):**

| Id | Name | Max stacks | Effect | Class |
|---|---|---|---|---|
| `hollow` | Hollow Points | 3 | +15% damage | any |
| `rapid` | Trigger Discipline | 3 | +12% fire rate | any |
| `quickhands` | Quick Hands | 2 | −20% reload time | any |
| `fleet` | Fleet Foot | 3 | +8% move speed | any |
| `thick` | Thick Skin | 3 | +20 max HP (and heal 20) | any |
| `plating` | Scrap Plating | 3 | +8% damage reduction | any |
| `keener` | Keener Eye | 2 | +10% crit chance | any |
| `executioner` | Executioner | 2 | +40% crit damage | any |
| `bore` | Bore Rounds | 2 | +1 pierce on guns | any |
| `heavy` | Heavy Swing | 2 | +25% knockback | any |
| `scrapper` | Scrapper | 3 | +20% scrap from all sources | any |
| `focused` | Focused | 2 | −15% ability cooldown | any |
| `caregiver` | Caregiver | 2 | +50% revive speed | any |
| `ember` | Ember Rounds | 2 | Hits apply Burn 3 dps for 2 s | any |
| `frost` | Frost Rounds | 2 | Hits chill: −25% speed for 2 s | any |
| `frag` | Frag Rounds | 2 | Hits splash 15% damage in 1.2 m | any |
| `leech` | Bloodthirst | 2 | Heal 2 HP per kill | any |
| `adrenaline` | Adrenaline | 1 | +15% fire rate below 50% HP | any |
| `turret_dmg` | Loader's Touch | 2 | +20% turret damage | any |
| `turret_rof` | Servo Tuning | 2 | +15% turret fire rate | any |
| `mason` | Masonry | 2 | +25% structure max HP (new and existing) | any |
| `welder` | Field Welding | 2 | +30% repair efficiency | any |
| `hearthward` | Hearthward | 1 | Hearth takes 10% less damage | any |
| `bulwark` | Ironclad | 2 | Bulwark +1.5 s and +10% damage reduction | Vanguard |
| `deadeye` | Cold Nerve | 2 | Deadeye +1 s and +15% crit damage | Ranger |
| `overclock` | Overclock+ | 2 | Overclock lasts +2 s and bonus +20% | Engineer |
| `fieldkit` | Field Kit+ | 2 | Field Kit heals +20 and radius +1.5 m | Medic |
| `medbag` | Field Bag | 2 | +1 max medkit | Medic |

## 9. Difficulty, mixing and the night lifecycle

- **Difficulty multipliers** on zombie HP / damage / count: Recruit 0.8 / 0.8 / 1.0; Warden
  1.0 / 1.0 / 1.0; Nightmare 1.3 / 1.25 / 1.15. Nightmare starting bank 40.
- **Night lifecycle (sim states):** `Briefing → Day → Night → Dawn | Defeat`. Sim exposes
  `start_night(profile, party, night, seed, mods)` and `step(inputs) → events`.
- **Inputs per tick:** for each player: aim point (world), move target (while held), fire hold,
  ability pressed, interact hold/pressed, dodge pressed, medkit pressed, swap pressed, ready
  pressed, build choice, plus pause-free (sim always advances during Day/Night).
- **Events** (consumed by renderer, HUD, audio, profiling): see `03_engineering/output/architecture.md`.
