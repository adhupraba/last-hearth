# 02_direction — set look and sound

One job: make the visual, audio and interaction direction concrete enough that an engineer can
build every pixel and sample without asking a taste question.

## Inputs
- Working: `../01_design/output/gdd.md`, `../01_design/output/systems.md`
- Reference (every run): `../_shared/quality_bar.md`
- Technical limits: `../03_engineering/output/rendering.md` (read only the budget section)

Do NOT load: playtest logs or release notes.

## Process
1. Lock the art direction: camera, palette (named hex values), shape language, lighting, FX, UI
   theme, logo, screen backgrounds. Every colour used in code must appear in the palette table.
2. Lock the audio direction: motifs, tempo/key, stems, adaptive rules, full SFX list with
   character notes and mix targets.
3. Lock UX: screen-by-screen flows with text sketches, control mapping, teaching moments,
   empty/error/defeat states.

## Outputs
- `output/art_direction.md`
- `output/audio_direction.md`
- `output/ux_direction.md`

## Check
The director checks: every palette value is a hex literal; every screen named in the GDD has a
sketch; every SFX referenced by a system exists in the SFX list; playback/adaptation rules are
testable. Result in `output/check.md`.
