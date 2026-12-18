# Hyperframes Composition Brief: MJ ESPORTS

## Objective
Create a 20-second vertical (`1080x1920`, `30fps`) polished brand introduction video for **MJ ESPORTS** grounded strictly in the project's actual design system, logo, and verified competitive capabilities.

## Output
- Composition directory: `brag-output-2026-12-18-151407/composition/`
- Rendered video (deferred until user approval): `brag-output-2026-12-18-151407/brag.mp4`
- Format: vertical — `1080x1920` (`30fps`)
- Duration: `20` seconds

## Source Material
- Project root: `c:\Users\MANJUNATH\Downloads\MJ-ESPORTS`
- Primary files read: `index.html`, `src/index.css`, `src/pages/Home.jsx`, `src/pages/LeaderboardPage.jsx`, `src/components/tournament/PlayerMatchSchedule.jsx`, `package.json`
- Product name: `MJ ESPORTS`
- Tagline / strongest claim: `COMPETE • PLAY • WIN.`
- Key UI or visual moment to recreate:
  - Tactical `#090909` grid canvas with `#f5c518` corner brackets (`0px` sharp-edge borders)
  - Official `MJ ESPORTS` emblem (`assets/images/mj-esports-logo.webp`)
  - Sharp-edge `#141414` tournament format showcase (`SOLO`, `DUO`, `SQUAD`) and competitive pillar cards
- Copy that must appear verbatim:
  - `MJ ESPORTS`
  - `FREE FIRE COMMUNITY TOURNAMENTS`
  - `COMPETE • PLAY • WIN.`
  - `FOLLOW FOR TOURNAMENT UPDATES.`

## Creative Direction
- Tone preset: `polished`
- Creative direction: Professional competitive esports branding — black, white, and restrained yellow; zero excessive glow, zero generic AI visuals, and zero unnecessary effects.
- Interpretation: 4 deliberate scenes with crisp `0px` sharp-edge geometry, clean slide/crossfade transitions, and generous holds so every line is effortlessly readable inside mobile safe zones (`y: 250–1536`, clear of right-side 140px overlay area).
- Angle: Broadcast-grade brand introduction that lets MJ ESPORTS' obsidian-and-gold sharp-edge identity speak for itself without invented stats, payout claims, or operational promises.
- Hook: Tactical `#090909` grid + `#f5c518` corner brackets framing `MJ ESPORTS` logo, `FREE FIRE COMMUNITY TOURNAMENTS` badge, and `COMPETE • PLAY • WIN.`
- Outro / punchline: `MJ ESPORTS` logo lockup + `COMPETE • PLAY • WIN.` + `FOLLOW FOR TOURNAMENT UPDATES.`
- Avoid:
  - Generic SaaS language
  - Excessive glow, neon bloom, or generic AI visuals
  - Simulated registration clicks or changing slot counters
  - Fictional player standings, kills, points, or payout claims

## Visual Identity
- Background: `#090909` (canvas), `#141414` (cards), `#181818` (elevated surfaces), `0px` border radius (`--radius: 0px`)
- Text: `#ffffff` (primary), `#a3a3a3` (secondary), `#d4d4d8` (muted light)
- Accent: `#f5c518` (restrained gold/yellow)
- Display font: `Barlow Condensed` (with `Hanken Grotesk`, system sans fallback)
- Body font: `Inter` (with monospace telemetry labels)
- Visual references from the project: `src/index.css` `@theme` tokens, `src/pages/Home.jsx` corner-bracket tactical frames & `72px` grid background, `public/mj-esports-logo.webp`.

## Storyboard
Use the storyboard in `brag-output-2026-12-18-151407/brag-plan.md` as the creative contract.

Scene summary:
1. **Brand Hook** — `4.0s` (`0.0s–4.0s`) — Official `MJ ESPORTS` logo (`assets/images/mj-esports-logo.webp`), `FREE FIRE COMMUNITY TOURNAMENTS` badge, and `COMPETE • PLAY • WIN.` locking on the `1.60s` strong beat.
2. **Tournament Experience** — `5.0s` (`4.0s–9.0s`) — Sharp-edge `#141414` tournament showcase (`FREE FIRE COMMUNITY TOURNAMENTS`, `TOURNAMENT FORMATS`: `SOLO`, `DUO`, `SQUAD`). No registration buttons or slot counters.
3. **Competitive Gaming** — `6.5s` (`9.0s–15.5s`) — `COMPETITIVE ARENA` sequence revealing 3 pillar cards (`01 // TACTICAL SQUADS`, `02 // COMPETITIVE FORMATS`, `03 // PURE COMPETITION`) sequentially on the beat grid with generous hold.
4. **Outro** — `4.5s` (`15.5s–20.0s`) — Clean `#090909` lockup with `MJ ESPORTS` logo, `COMPETE • PLAY • WIN.`, and `FOLLOW FOR TOURNAMENT UPDATES.` above a thin `#f5c518` rule as music fades smoothly out.

## Audio
- Audio role: Subtle, confident rhythmic bed with sparse motion-matched UI accents
- Audio arc: Steady moderate bed (`0.32`) from `0.0s–18.0s`, sparse low-HF-risk UI ticks on key settles, smooth fade-out `18.0s–20.0s`.
- Music: `assets/music/happy-beats-business-moves-vol-11-by-ende-dot-app.mp3`
- Music treatment: `data-start="0"`, `data-duration="20"`, `data-volume="0.32"`, fade out over `18.0s–20.0s`.
- Music cue guidance: `.agents/skills/brag/assets/music/cues/happy-beats-business-moves-vol-11-by-ende-dot-app.music-cues.md` (`114.84 BPM`); strong cues `1.60s`, `6.34s`, `8.96s`, `12.65s`, `17.91s`; beat-grid windows `8.96s`, `10.54s`, `12.12s`.
- Audio-reactive treatment: `none` (keep `#090909` / `#141414` surfaces crisp without pulsing glows or waveform bars).
- SFX posture: Sparse, crisp, low-HF-risk (`impact/impactSoft_medium_001.ogg`, `interface/click_003.ogg`, `interface/bong_001.ogg`) copied into `composition/assets/sfx/`.
- Audio-coupled moments:
  - Scene 1 (`1.60s`): `impactSoft_medium_001.ogg` on tagline lock
  - Scene 2 (`4.80s`, `5.40s`, `6.00s`): `click_003.ogg` on `SOLO` / `DUO` / `SQUAD` format settles
  - Scene 3 (`9.00s`, `10.54s`, `12.12s`): `click_003.ogg` on pillar card arrivals
  - Scene 4 (`17.91s`): `bong_001.ogg` subtle final settle before fade-out
