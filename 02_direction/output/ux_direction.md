# UX Direction — screens, flows, feel

Blood `ui` app with one state machine: `Screen` enum + overlays. Every screen works with mouse
and keyboard (Tab focus, Enter activate, Esc back). Target window 1280×720 logical; browser
fills the viewport; desktop opens at 1280×720 and supports fullscreen.

## 1. Screen map

```
Title ──► Story (Campaign) ──► Briefing ──► [GAME: Day → Night] ──► Dawn ──► Briefing (next)
  │            │                                   │
  │            └─► Solo setup (name/difficulty)    └─► Defeat ──► Retry (Briefing) / Title
  ├─► Co-op Lobby ──► Briefing (same screen family, crew save)
  ├─► Long Night ──► Briefing (endless) ──► [GAME] ──► Dawn ──► ... ──► Defeat ──► Title
  ├─► How to Play
  ├─► Settings
  └─► Quit
Overlay anywhere: Pause (Esc) — Resume · Controls · Settings · Abandon Night
```

## 2. Screen sketches

### Title
```
┌──────────────────────────────────────────────────────────────────────┐
│  ▲ LAST HEARTH                         (live diorama: Ashgrove day,  │
│  ▲ Hold the last light.                 slow pan, embers drifting)   │
│                                                                      │
│  [ Story     ]                                                       │
│  [ Co-op     ]                                                       │
│  [ Long Night]  (locked until night 12)                              │
│  [ How to Play]                                                      │
│  [ Settings  ]                                                       │
│  [ Quit      ]                                                       │
│  Warden 1 · Blood 0.0.25                              v0.1.0        │
└──────────────────────────────────────────────────────────────────────┘
```
- Story opens Campaign; if no solo save exists, show the **Create Warden** card first: name
  (default `Warden`), difficulty picker (Recruit/Warden/Nightmare with 1-line descriptions).

### Campaign (Story)
```
┌──────────────────────────────────────────────────────────────────────┐
│  ← Title            THE WARDEN · Lv 3 (XP 18/54)      ⛁ 140 scrap     │
│                                                                      │
│  ┌─ ASHGROVE ────┐  ┌─ OLD RAIL ─────┐  ┌─ QUARANTINE ───┐           │
│  │ ●1 ●2 ●3 ○4   │  │ 🔒             │  │ 🔒             │           │
│  │  firehouse    │  │  nights 5–8    │  │  nights 9–12   │           │
│  └───────────────┘  └────────────────┘  └────────────────┘           │
│                                                                      │
│  NEXT: Night 4 — The Butcher                    [ Enter Night → ]    │
│  Class: Engineer ▾   Gun: Wasp ▾   Melee: Wrench ▾   Cards (3) ▾     │
│                                                    [ Armory (11) ]   │
└──────────────────────────────────────────────────────────────────────┘
```
- District cards unlock as campaign advances (Old Rail after night 4, Quarantine after 8).
- Night nodes: filled amber = cleared, ring = next, dim = locked. Clicking a cleared node lets
  you replay it (Briefing shows "Replay — no unlocks").
- Cards button opens a side panel listing current build cards with stacks.
- Loadout selectors (class, gun, melee) save on change; gun/melee list from armory with
  rarity colour and affix names.

### Co-op lobby
```
┌──────────────────────────────────────────────────────────────────────┐
│  ← Title                     CREW                                      │
│  Crew code: [ 7K2Q ]  (copy)   [ Join crew ]                         │
│  ┌ slot 1 (you) ───────────┐  ┌ slot 2 ─ empty ───────┐              │
│  │ Wren · Engineer · Lv 3  │  │                          │             │
│  │ [ Change class ] [Ready]│  │ [ Invite: share code ]   │             │
│  └─────────────────────────┘  └──────────────────────────┘             │
│  ┌ slot 3 ─ empty ─────────┐  ┌ slot 4 ─ empty ─────────┐            │
│  Crew progress: Night 3 · 140 scrap · 11 weapons   [ Start Night ]   │
└──────────────────────────────────────────────────────────────────────┘
```
- Flow: `Create crew` (server returns 4-char code) → friends open the game → Co-op → enter code
  + name → join a slot + pick class → ready. Host starts when all connected players are ready.
- Solo play is the same lobby with one slot (no server). If the server is unreachable, the
  Co-op button explains and offers Solo.

### Briefing (pre-night)
- Centered panel: `NIGHT 4 — THE BUTCHER` · district art strip (canvas-drawn silhouette), modifier
  chip + description, wave preview line (`Waves: 34 Walkers · 6 Runners · 4 Spitters · 1 Brute ·
  BOSS`), starting scrap `140`, loadout compact row, and buttons `Start Night` / `Back`.
- If `pending_picks > 0`, the card picker appears first (`LEVEL UP — choose an upgrade`, 3 cards).

### In-game HUD
```
┌──────────────────────────────────────────────────────────────────────┐
│ NIGHT 4 · ASHGROVE          ╭─ HEARTH ────────────────╮   ⛁ 128      │
│ [☾ Blood Moon]              │ ██████████████░░░░ 812/1000│  DAY 0:42   │
│                             ╰───────────────────────────╯              │
│                                                                      │
│                        (world: tilted diorama)                       │
│                                                                      │
│ ┌ Wren · ENGINEER ───────┐                                  LMB move │
│ │ HP ███████████░░ 84/110│                                  Q ability│
│ │ [Q] Overclock   ready  │                                  E interact│
│ │ Wasp  23/32  ▮▮▮▮▮▯▯  ▮▮▮                           Space dodge│
│ └────────────────────────┘                                  H medkit │
│              [E] Open crate                                          │
└──────────────────────────────────────────────────────────────────────┘
```
- Context prompt priority: `[E] Revive <name>` › `[E] Open crate` › `[E] Build here (1–6)` ›
  `Hold [E] Repair (N scrap)` › `[R] Ready for dusk` (during day, always available, dim).
- Build panel (when a pad is targeted with E or click): six cards in a row above the prompt:
  `1 Barricade 20 · 2 Autogun 40⚡1 · 3 Flame Vent 45⚡1 · 4 Shock Coil 55⚡2 · 5 Generator 30
  · 6 Med Bay 35`; disabled cards grey with reason on hover (`Not enough scrap`, `No power`).
  Click or 1–6 builds, Esc closes.
- Boss bar appears under the Hearth bar when a boss is alive: name + crimson bar.
- Wave banner: brief center-top text on each wave (`WAVE 2`, `THE BUTCHER APPROACHES`) fading
  over 2 s.
- Day ready: `[R] Ready` → `Ready ✓ — waiting for crew (2/3)`; solo immediately ends day.

### Dawn
```
┌──────────────────────────────────────────────────────────────────────┐
│                          DAWN                                        │
│   The Hearth holds.      Night 4 cleared                             │
│   Kills 112 · Time 4:38 · Scrap +86 · XP +35                         │
│   LEVEL UP — choose an upgrade    (pick 1 of 3)                      │
│   ┌ Card A ─────┐  ┌ Card B ─────┐  ┌ Card C ─────┐                 │
│   │  Hollow     │  │  Keener Eye │  │  Field Bag  │                 │
│   │  Points     │  │             │  │             │                 │
│   │ +15% damage │  │ +10% crit   │  │ +1 medkit   │                 │
│   │  ●○○        │  │  ●○         │  │  ●○         │                 │
│   └────────────┘  └─────────────┘  └─────────────┘                 │
│   Unlocked: Cinder flamethrower                                      │
│   [ Return to Camp ]                                [ Next Night → ] │
└──────────────────────────────────────────────────────────────────────┘
```

### Defeat
`THE LIGHT GOES OUT` · cause line (`The Hearth fell.` / `The crew fell.`) · stats (night,
kills, time, wave reached) · `[ Retry Night ]  [ Return to Title ]`.

### How to Play
Scrollable panel with three sections: **Controls** (key table), **Surviving the Night**
(day/night loop, scrap, waves, dawn healing), **Codex** tabs: Enemies (5 + boss cards), Structures
(6 cards with cost/power/HP), Tips.

### Settings
SFX volume slider · Music volume slider · Screen shake toggle · Show FPS toggle · Fullscreen
(desktop/browser) · Difficulty (campaign only, changes future zombie multipliers) · Reset save
(confirm dialog) · Back.

## 3. Interaction state rules

- **Pointer:** over the world, `Move` updates aim. `Down` on world → either select target under
  cursor (zombie/pad/crate) or start hold-to-move (LMB). `Up`/`Cancel` stops move/fire. Over UI
  controls, pointer events belong to the control (the world viewport is the background node).
- **Keyboard:** all shortcuts active only while `Screen == Game` and pause/build panels closed
  (except Esc, which closes the topmost panel first). 1–6 pick build option only while the build
  panel is open.
- **Ready:** R toggles ready during day; any player can un-ready until day ends.
- **Pause:** Esc in Game opens Pause (sim keeps state frozen; single-player pauses sim; co-op
  shows "paused for you" and keeps running — clients simply stop sending inputs).
- **No dead ends:** every error (server unreachable, save missing/corrupt, host left) shows an
  inline message and a way back. Corrupt save → offer fresh start, keep backup string.
- **First-minute teaching:** Night 1 shows a compact controls strip for the first 20 s and the
  hunt prompt; the first crate highlights `[E] Open crate` when within 6 m.
- **Feedback:** every scrap gain pulses the counter (+12 gold for 0.4 s); every kill ticks XP in
  the HUD; damage flashes the player card; low Hearth pulses crimson; abilities flash the ability
  pill; sounds accompany all of it (`audio_direction.md`).
- **Co-op clarity:** other players show name tags (small text above head) and class-coloured
  rings; downed allies show a crimson countdown ring and a screen-edge arrow if off-camera (v1:
  a HUD row `Wren is down — 12 s` with distance).
