# LAST HEARTH — Campaign, Districts and Saves

## 1. Districts

Three districts, four nights each. A district map is **56 × 40 m** with a compound around the
Hearth, open lanes from the edges, scavenging lots with crates, and static cover. Layout
coordinates below are anchors; the renderer/layout engineer places exact props inside the
constraints (14 pads, min 3.5 m apart, three untouched 3 m-wide lanes to the Hearth).

### Ashgrove — *The Hearth Firehouse* (nights 1–4)
- **Mood:** blue-hour suburbs, warm firehouse bay doors, wet asphalt, overgrown lawns.
- **Hearth:** (28, 24). **Player starts:** ring of 4 at radius 2.5 around the Hearth.
- **Lanes (spawns):** North (28, 1.5) · West (1.5, 21) · East (54.5, 21) · South-East (47, 38.5, unlocked night 3+).
- **Cover:** 6 houses (5×4 rects) at the corners and mid-edges, 7 trees (r 0.8), 2 wrecked cars, low garden walls.
- **Pads:** 14 in two arcs around the Hearth (radius 7–10 m), leaving the four lane mouths open.
- **Crates:** 12 candidate spots along the lots and behind houses; 10 used.
- **Boss:** The **Butcher** — 1500 HP; slam does +120% to structures.

### Old Rail — *Signal Depot* (nights 5–8)
- **Mood:** rust-orange dusk, sodium lamps, steel blue shadows, stacked containers, a dead signal gantry.
- **Hearth:** (28, 23). **Lanes:** North (27, 1.5) · West (1.5, 24) · East (54.5, 18) · South (16, 38.5).
- **Cover:** 8 container stacks (6×2.4 and 2.4×6 rects), 2 flatbed cars, rail lines painted across the ground, signal boxes, 3 light poles.
- **Pads:** 14, clustered to corridor chokepoints; the depot's center has a wide plaza.
- **Crates:** 12 candidates around container rows.
- **Boss:** **Breaker** — 2200 HP; summons 2 Runners instead of Walkers.

### Quarantine Ring — *Checkpoint Zero* (nights 9–12)
- **Mood:** cold violet-cyan night, red triage tents, hazard yellow, chain-link, humming decon lights.
- **Hearth:** (28, 22). **Lanes:** North-West (10, 1.5) · North-East (46, 1.5) · West (1.5, 20) · East (54.5, 26).
- **Cover:** checkpoint gates, 4 triage tents (4×4), 3 humvees, hazmat containers, 5 floodlight poles.
- **Pads:** 14 around the central decon yard.
- **Crates:** 12 candidates outside the ring of tents.
- **Boss:** **Patient Zero** — 2600 HP; every 6 s spits 3 acid globs at players; summons Walkers.

## 2. Night schedule (story campaign)

| Night | District | Modifier | Boss | Unlock on clear |
|---|---|---|---|---|
| 1 | Ashgrove | — | — | — |
| 2 | Ashgrove | `fog` | — | — |
| 3 | Ashgrove | `stampede` | — | `flamer` |
| 4 | Ashgrove | — | Butcher | — |
| 5 | Old Rail | `stampede` | — | `sledge` |
| 6 | Old Rail | `blackout` | — | — |
| 7 | Old Rail | `toxic_rain` | — | — |
| 8 | Old Rail | — | Breaker | `launcher` |
| 9 | Quarantine Ring | `blood_moon` | — | — |
| 10 | Quarantine Ring | `fog` | — | — |
| 11 | Quarantine Ring | `toxic_rain` | — | — |
| 12 | Quarantine Ring | — | Patient Zero | Endless (`Long Night`) |

Rules: boss nights carry no modifier. First clear of a night with an unlock adds the weapon to the
shared armory. Replaying a cleared night is allowed from the Campaign screen (no extra unlock).

## 3. Long Night (endless)

- Unlocks after clearing night 12. Starts at night 13 using the same scaling formulas.
- Map: Quarantine Ring. Crest level: highest night reached.
- Bosses every 4th night (16, 20, 24…), cycling Butcher → Breaker → Patient Zero.
- Modifier cycles by night index: 13 `blood_moon`, 14 `fog`, 15 `stampede`, 16 `blackout` (boss
  night keeps its modifier in endless — extra spice), 17 `toxic_rain`, 18 none, repeat.
- Defeat ends the run; score = `nights_survived × 100 + total_kills`; `best_endless` in profile.
- Each dawn in endless still heals, grants cards and keeps the bank; unlocks are all on.

## 4. Run save (`RunSave`, JSON)

One schema for solo profiles and co-op crews (a crew is a shared party save on the server).

```text
RunSave {
  schema: u16 = 1
  crew_name: str
  difficulty: u8            // 0 recruit, 1 warden, 2 nightmare
  seed: u64
  campaign_night: u8        // next night to play, 1..13 (13 = campaign cleared)
  endless_unlocked: bool
  endless_best: u32         // best score
  best_night_reached: u8
  scrap_bank: u32
  unlocks: Vec<u8>          // extra weapon base ids unlocked (flamer, sledge, launcher)
  armory: Vec<WeaponInst>   // every owned weapon instance (starter kits included)
  members: Vec<Member>      // 1 for solo, up to 4 for a crew
  stats: Stats { nights_cleared: u32, kills: u32, deaths: u32, scrap_earned: u32 }
}

Member {
  name: str
  class_id: u8              // 0 vanguard, 1 ranger, 2 engineer, 3 medic
  level: u8                 // 1..30
  xp: u32
  pending_picks: u8
  cards: Vec<CardStack>     // { card: u8, stacks: u8 }
  equipped_gun: u16         // index into armory
  equipped_melee: u16
}

WeaponInst {
  base: u8                  // weapon table id
  tier: u8                  // 0..3
  affixes: Vec<u8>          // 0..2 affix ids
  seen: bool = true
}
```

- Autosave after every dawn and every defeat rollback; save at night start is kept so a defeat
  restores the pre-night bank/profile (no lost progress, no free shopping).
- Solo stores the JSON locally (browser `localStorage` key `last-hearth/save/v1`; desktop file
  `<data dir>/save.json`).
- Co-op stores crew saves on the Blood server (in-memory + `bsqlite` when available), keyed by
  crew code. A client joining a crew slot loads that member's build; shared fields (bank,
  armory, unlocks, campaign_night) come from the crew save.
- **Weapon unlocks into armory:** every new profile's armory starts with one `Worn` instance of
  `pistol`, `smg`, `shotgun`, `crowbar`, `wrench`, `rifle`. Default loadouts: each member's
  equipped gun/melee are chosen in the Lobby; defaults are the first matching item.

## 5. Content tone (for all copy)

Short, dry, human. The apocalypse is old news; these people are professionals keeping a fire
alive. No exclamation marks in UI copy. Names lean on fire/light/iron: *Hearth, Warden, Longspur,
Cinder, Thumper, Mule, Wasp, Truncheon-9, Ashgrove, Old Rail, Quarantine Ring*. Death isn't
gore-porn; zombies are "the dead", "the horde", "the night". The player is a **Warden**.
