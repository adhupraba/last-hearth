# LAST HEARTH — Game Design Document (v1.0)

> *Hold the last light.*

## High concept

A tilted, top-down, pre-rendered 3D (Diablo-style) **co-op zombie survival RPG** with base defense. By day you and up
to three friends scavenge the dead streets around your compound. By night you hold the Hearth —
the last burning light — against a horde that walks in readable rivers toward it. Fight, build,
level up, survive the season.

- **Genre:** action RPG / base-defense survival, roguelite campaign
- **Players:** 1–4 (solo offline; co-op over a room server)
- **Session:** one night ≈ 8–10 minutes; full campaign 12 nights ≈ 2 hours
- **Camera:** fixed-angle tilted top-down diorama (classic ARPG angle, ~55° pitch, no rotation)
- **Platforms:** browser + Linux/macOS/Windows desktop first; Android/iOS after playtests pass
- **Engine:** Blood (`pkg/ui` for UI, custom Blood vector renderer for the world, `pkg/audio` for sound)

## Pillars

1. **The base is the protagonist.** The Hearth, its walls, turrets and lamp glow are the thing
   you love and fear losing. Every screen reminds you what you are holding.
2. **Day belongs to the living; night belongs to the dead.** Day is short, greedy and bright:
   loot, build, prepare. Night is loud, dark and relentless. The rhythm is sacred.
3. **Readable chaos.** Hundreds of zombies flow along readable lanes toward the light. Clear
   silhouettes, telegraphs, colour language and sound make the horde feel enormous but never
   unfair.
4. **Built to share.** Solo and co-op run the same simulation. Friends join with a room code in
   the browser; no install, no account. Shared scrap, shared walls, personal heroes.
5. **Every night tells a story.** Seeded stragglers, loot, horde composition and modifiers mean
   no two nights play the same, while the campaign arc stays authored.

## The experience

You are the last crew of Wardens. The Hearth sits in the middle of a dying district, a furnace
of warm amber light in a cold blue night. At dusk you have minutes: run the lots for crates,
shoot the stragglers, weld a barricade, decide whether to buy the autocannon or the generator
that feeds it. Then the lamps flicker, the ground shakes, and the dead come from the lanes.

You do not just shoot a health bar. You feel the **weight of the line**: the barricade you built
at the north lane is cracking; your Ranger is kiting a Brute; your Engineer is sprinting
between turrets with a wrench; your Medic is reviving you under a flickering lamp. Dawn breaks,
the Hearth roars back up, and you get to choose who you are becoming.

## Modes

| Mode | Description | Unlock |
|---|---|---|
| **Story (solo or private co-op)** | 12 nights across 3 districts; 1–4 players; continues from profile | Default |
| **Co-op** | Same campaign, room-code lobby, up to 4 players, drop-in between nights | Default |
| **Long Night (endless)** | Start at night 13 scaling; modifiers rotate; score = nights survived + kills; local best | Clear night 12 |
| **How to Play / Codex** | Controls, enemies, structures, cards | Default |

### Difficulty (chosen when a profile is created, changeable in Settings)
- **Recruit** — overshoot-friendly: zombie HP ×0.8, damage ×0.8
- **Warden** — the intended experience: ×1.0 / ×1.0
- **Nightmare** — for the obsessed: HP ×1.3, damage ×1.25, count ×1.15, starting bank 40

## Controls (desktop & browser)

| Input | Action |
|---|---|
| Move pointer | Aim; hover entities shows name/health |
| Hold LMB on ground | Walk toward cursor (click-to-move, ARPG-style) |
| Hold LMB on a zombie | Fire/melee at it while it stays under the cursor |
| Q | Class ability (at cursor / self) |
| E | Context interact: open crate, build on pad, repair structure, revive ally |
| Space | Dodge step toward cursor (0.22 s, short i-frames, 2.5 s cooldown) |
| H | Use a medkit (channel 1.5 s, heal 35) |
| F | Swap between equipped gun and melee |
| R | Ready / skip remaining daylight (all players must ready in co-op) |
| Tab | Hold for briefing / night summary overlay |
| 1–6 | Quick-pick in the build panel when a pad is targeted |
| Esc | Pause / settings |

Pointer events are the only continuous input the Blood `ui` event model provides; the design is
therefore click-to-move by construction. Touch (post-desktop): left virtual stick moves, right
stick aims and fires, buttons for ability/interact/dodge — same commands.

## Session shape (one night)

1. **Briefing (lobby/overlay, ~20 s):** night number, district, modifier, wave preview, class +
   weapon pick, upgrade card picks owed.
2. **Day (75 s max):** free roam of the district map. 8–12 crates, a handful of stragglers,
   build/repair/place, spend scrap, end early by readying.
3. **Night:** 3 escalating waves from 3–4 lanes (boss nights: 2 waves + boss wave). Survive.
4. **Dawn:** summary, loot, XP and level-ups, card picks, unlock notifications, save, next night.
5. **Defeat:** retry night (snapshot restore of bank, full reset) or return to title.

## Content summary

- **Districts (3):** Ashgrove (suburb/firehouse), Old Rail (rail depot), Quarantine Ring (checkpoint).
- **Nights:** 12 authored + endless scaling. Bosses on nights 4, 8, 12.
- **Survivors (4):** Vanguard, Ranger, Engineer, Medic — one class ability + one passive each.
- **Weapons:** 6 guns (Pistol, SMG, Shotgun, Rifle, Flamethrower, Grenade Launcher) + 3 melee
  (Crowbar, Wrench, Sledge); 4 rarity tiers; 8 affixes; drops go to a shared Armory.
- **Enemies (5 + boss trio):** Walker, Runner, Spitter, Brute, Abomination (Butcher / Breaker /
  Patient Zero).
- **Structures (6):** Barricade, Autogun, Flame Vent, Shock Coil, Generator, Med Bay — on 14 pads.
- **Cards (28):** 23 universal + 5 class cards; max 30 level-ups per profile.
- **Modifiers (5):** Blood Moon, Fog, Stampede, Blackout, Toxic Rain (see campaign).
- **Audio:** adaptive 3-stem night score, day ambience, dawn stinger, 28+ synthesized SFX.

## Player fantasy / anti-goals

**Fantasy:** *I am one of the last people holding a light in the dark — and my friends and I
are very, very good at it.*

**Non-goals (v1):** open-world exploration, crafting trees deeper than weapons/structures,
PvP, persistent worlds, story cutscenes with voice, procedural 3D terrain, gamepad (post-launch),
Android/iOS builds (designed for, built after desktop + browser pass playtests), online accounts.

## Success criteria

- A full 12-night campaign is completable solo on Warden and in 2–4 player co-op.
- Night defeats feel fair: the player can say *why* they lost.
- Browser build loads in < 5 s on a laptop and holds 60 fps at 1280×720 with the peak horde.
- Every screen is reachable, legible, and free of placeholder content.
- A new player can finish night 1 without reading docs; controls are taught in the first minute.
