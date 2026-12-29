# Audio Direction — "Ember & Ash"

Everything is synthesized in Blood with `pkg/audio` (analog poly, FM, modular/reese/braam, chip,
plucks, bells, choir, CinemaDrum, FDN reverb, tape, chorus, limiter). No samples, no external
audio files. The bake tool writes WAVs; the client plays them through the platform audio host.

## 1. Musical identity

- **Key:** D minor (night, title) / D Dorian → D major lift at dawn.
- **Tempo:** title 84 BPM · night 92 BPM (half-time feel) · day free / 72 BPM implied.
- **Ember motif** (4 notes, the game's hook): `D4 – F4 – A4 – C5` (long, short-short, long).
  Appears: title pluck intro, dawn bell, boss roar tail, Hearth theme swell.
- **Texture rules:** warmth = analog/low-passed/saturated; danger = metal, dissonance (minor
  2nd / tritone), tremolo; dawn = open fifths, bells, air. No chiptune leads in v1 (chip only for
  UI/notification pips if needed).

## 2. Stems and adaptive score

All stems are seamless loops checked with `pkg/audio` loop QA (no click at seam, consistent LUFS).
Engine: `gain(target, ms)` crossfade in the client, updated at most every 250 ms.

| Id | Length | Loop | Role / character |
|---|---|---|---|
| `mus_title` | 24 s | yes | Title: warm pad (CS80), Juno strings, pluck arpeggio on Ember motif, soft kick/hat at 84 BPM, vinyl drift. |
| `mus_day` | 32 s | yes | Day: airy pad + sparse plucks + low wind; 72 BPM implied, no drums until the last 4 s (a soft tick). |
| `mus_night_hush` | 16 s | yes | Night base: horror drone, low heartbeat kick (92 BPM half-time), distant metallic pings. Always on during the night. |
| `mus_night_pressure` | 16 s | yes | Night +1: Reese/saw pulse bass ostinato on D, ticking hats, toms, staccato strings. |
| `mus_night_horde` | 16 s | yes | Night +2: full drums (CinemaDrum), aggressive FM/analog lead stabs, choir pad, braam every 8 bars. |
| `mus_dawn` | 4 s | no | One-shot: rising major pad swell + 4 bell notes (Ember motif) + soft cymbal. |
| `mus_defeat` | 3.5 s | no | One-shot: descending drone, low modal bell, fire dying out. |
| `mus_boss` | 16 s | yes | Boss layer: replaces pressure/horde while a boss is alive: 2× kick, distorted braam riff, choir. |

**Adaptive state (client, from sim snapshot):**
- Day → `mus_day` at −6 dB (SFX dominate).
- Night → `hush` always (0 dB); `pressure` fades in when (zombies alive ≥ 25% of wave total) or
  (Hearth damaged in last 10 s), target −4 dB; `horde` fades in when (alive ≥ 55%) or
  (Hearth < 50%) at −3 dB (pressure drops −6 dB); boss alive → `boss` at −3 dB, others ducked.
- Dawn / Defeat → stop night stems over 600 ms, play one-shot.
- Music master volume default 70%, SFX 80% (settings persist in save? settings.json).

## 3. SFX list (bake ids → `game/assets/audio/sfx_<id>.wav`)

Mono, 24 kHz, 16-bit, trimmed, peak ≤ −1 dBFS, 5 ms fades. `~s` = duration.

| Id | Character / synthesis sketch |
|---|---|
| `ui_click` | tiny soft amber tick (sine blip 660 Hz, 0.04 s) |
| `ui_hover` | quieter 880 Hz blip, 0.025 s |
| `ui_back` | descending two-tone 520→390 Hz, 0.07 s |
| `ui_confirm` | rising two-tone + tiny bell, 0.12 s |
| `ui_error` | muted low buzz 180 Hz, 0.12 s |
| `shot_pistol` | crisp pop: noise burst + 180 Hz thump, 0.16 s |
| `shot_smg` | tighter, brighter pop, 0.09 s |
| `shot_shotgun` | wide boom + noise spread, 0.35 s |
| `shot_rifle` | sharp crack with tail, 0.4 s, slight reverb |
| `shot_flamer` | airy roaring whoosh loop-ish 0.5 s (low-passed noise + flutter) |
| `shot_launcher` | heavy thunk + pressure wave, 0.3 s |
| `reload_pistol` | two clicks 0.18 s |
| `reload_long` | mag slide + snap 0.4 s |
| `melee_swing` | short airy slice 0.12 s |
| `melee_hit` | meaty thud + crunch 0.15 s |
| `zombie_groan_1..3` | formant-ish low moans (pluck/FM at 70–110 Hz with pitch droop), 0.5–0.9 s |
| `zombie_hit` | wet thump 0.1 s |
| `zombie_death_1..2` | gurgle + fall 0.35 s |
| `runner_shriek` | high FM screech 0.3 s |
| `brute_growl` | sub-bass growl 0.6 s |
| `boss_roar` | braam + choir + distortion 1.4 s |
| `spitter_spit` | squelchy launch 0.18 s |
| `acid_splat` | fizzing splat 0.35 s |
| `explosion` | low boom + noise tail 0.7 s |
| `build_hammer` | two wood knocks + metal ping 0.25 s |
| `repair_weld` | sizzling zap 0.25 s |
| `structure_break` | wood/metal collapse 0.5 s |
| `crate_open` | creak + latch 0.22 s |
| `pickup_scrap` | bright metallic chime 0.1 s |
| `medkit_use` | soft wrap + hiss + warm tone 0.45 s |
| `heal_pulse` | rising glassy chord 0.35 s |
| `ability_vanguard` | shout-like low brass swell + ring 0.5 s |
| `ability_ranger` | focused high sine "ping" with slow attack 0.4 s |
| `ability_engineer` | fast up-chirp + electric sparkle 0.35 s |
| `ability_medic` | warm three-note chime 0.5 s |
| `dodge` | cloth whoosh 0.16 s |
| `player_hurt_1..2` | short choked grunt-like thud (filtered saw/noise) 0.18 s |
| `player_downed` | descending tone + thud 0.5 s |
| `revive` | rising sparkle chord 0.5 s |
| `level_up` | bright arpeggio 0.6 s |
| `card_pick` | paper flick + warm bell 0.2 s |
| `wave_horn` | low two-note horn (brass via saw/formant) 0.9 s |
| `hearth_hit` | deep metallic clang + fire flare 0.3 s |
| `hearth_alarm` | two-tone klaxon pulse 0.5 s (plays when Hearth < 25%) |
| `dawn_bell` | single warm bell, 1.2 s |

## 4. Bake workflow

- Package `game.audio` (Blood): `bake.main` renders every stem + SFX with `pkg/audio` into
  `assets/audio/` (WAV), using the score DSL/DSP directly. Deterministic (fixed seeds) so
  re-running produces identical files.
- `pkg/audio` QA: normalize loops (peak/LUFS targets), verify seam continuity and true-peak ≤
  −1 dBFS in tests; keep total audio payload small (v0.1.5: music 16 kHz, SFX 24 kHz → 4.83 MB total;
3.5 MB would need shorter loops or a compressed format).
- Native player: miniaudio (single-header C, vendored) behind a small `extern service Audio`.
  Browser player: WebAudio `AudioBufferSourceNode` loops scheduled with `currentTime`, gains
  crossfaded in JS; the Blood client sends tiny play/stop/gain commands through the web bridge.
- Settings: `sfx_volume`, `music_volume` 0–100; mute when window loses focus (browser only,
  optional); no audio until first user gesture in the browser (WebAudio policy).
