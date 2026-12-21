# web-claude-bjj-coach — BJJ Coach v1.8.0

An animated beginner **Brazilian Jiu-Jitsu coach / instructor** that runs entirely in the browser on GitHub Pages.

**Live:** https://evalrjcom.github.io/web-claude-bjj-coach/
**App file:** `bjj_coach_v1.8.0.html` (`index.html` forwards to it and keeps `#` deep links)

## Features
- **Learn:** 18 animated, step-by-step techniques with teaching overlays (gold rings and labels on what to focus on, dashed arrows for what moves next, motion trails, a scrub bar and a TAP cue on submissions), with two figures (You in blue, Partner in white), filterable by belt level and category: shrimp, bridge, technical stand-up, back breakfall, upa and elbow-knee mount escapes, scissor and hip bump sweeps, armbar, triangle, kimura, Americana, cross-collar choke from mount, rear-naked choke, double-leg takedown, plus the blue-belt guillotine, butterfly sweep and bow-and-arrow choke. Each one has play/pause and step controls, speed, loop, a ghost of the next step, a mirror for the other side, key details, common mistakes, a drill prescription and safety notes.
- **Train:** a round timer (7 presets, get-ready countdown, 10-second warning, WebAudio beeps, screen wake lock) and a belt-aware session builder for solo or partner sessions of 20–60 minutes.
- **Belt Guide:** for every belt from white to black: mindset, technical focus, how to train, how to roll, body and recovery, common traps, when you're ready for the next belt, and a list of techniques to study (animated where available).
- **Masters:** paraphrased advice from top practitioners (Hélio Gracie, Rickson Gracie, Roger Gracie, Marcelo Garcia, John Danaher, Saulo Ribeiro, Gordon Ryan, Bernardo Faria, André Galvão and Gracie Barra professors) filterable by belt, with links to the sources.
- **Curriculum:** a white-to-black belt checklist (67 items) with progress bars. Progress stays in this browser (localStorage, schema-validated) and can be exported or imported as JSON.
- **Positions:** the positional hierarchy, with goals for the top and bottom player.
- **Rules & Safety:** IBJJF-style points, how to tap, mat etiquette and hygiene.
- **Glossary:** searchable BJJ terms.

Deep links: `#learn/<id>` (e.g. `#learn/armbar`), `#train`, `#curriculum`, `#beltguide/<white|blue|purple|brown|black>`, `#masters`, `#positions`, `#rules`, `#glossary`.

## Engineering
- One HTML file with no dependencies, no network requests and no tracking. A strict CSP blocks all network access.
- Animation engine: forward-kinematic stick figures with fixed bone lengths, authored with analytic 2-bone IK and pre-solved at load time. Angles interpolate along the shortest arc with easeInOutCubic, the camera auto-frames each technique, the canvas is DPR-aware, and the render loop pauses in hidden tabs.
- Security: every dynamic string goes in via `textContent` (there's no `innerHTML`), imports are size-limited and schema-checked, and deep-link ids are allow-listed.
- The timer runs on deadlines (`performance.now()`), so it doesn't drift.

## Versioning
SemVer. Every version string (filename, header, `<title>`, banner, footer, `APP.version`, `index.html`, this README) is bumped together on each release.

| Version | Date | Notes |
|---|---|---|
| 1.8.0 | 2026-12-21 | UI/UX pass: phone browse drawer, light/dark theme, progress ring, prev/next technique, resume, welcome card, toasts, shortcuts dialog |
| 1.7.0 | 2026-12-21 | Roomier map with zoom, half guard (bottom) with recovery and sweep, Learn search |
| 1.6.0 | 2026-12-21 | Half guard, knee on belly and north-south with 4 new techniques; shareable My game plan; plan gap warnings |
| 1.5.0 | 2026-12-21 | Flow map: animations for Knee Cut Pass, Knee Slide to Mount and Back Take from Mount; My game plan; per-position coverage |
| 1.4.0 | 2026-12-21 | Technique flow map (positions, transitions, if-it's-defended chains, route planner), update banner, 250 ms hidden-tab timer tick, quick/full tests, size budget, pose snapshot |
| 1.3.1 | 2026-12-16 | Audit release 2: roundRect fallback, hash lookup crash, Masters overflow at 320px, scrub-bar focus bug, service-worker 206 guard |
| 1.3.0 | 2026-12-15 | Intuitive animations: focus rings and labels per step, motion arrows, trails, scrub bar, TAP cue |
| 1.2.0 | 2026-12-15 | Efficiency release: idle-aware render loop and cached kinematics, offline-first PWA (service worker, manifest, icons), Web Worker timer, content moved to a JSON block, tests + CI |
| 1.1.1 | 2026-12-15 | Audit release: curriculum keeps belts open and focus, reduced-motion and pause respected, URL hash follows tabs, safe progress import, multi-tab-safe storage, timer fixes (0 rest, no drift, locked while running), keyboard and tab a11y |
| 1.1.0 | 2026-12-15 | Belt Guide and Masters tabs, 8 new animated techniques, expanded curriculum, belt-aware session builder |
| 1.0.0 | 2026-12-15 | Initial release (tag `v1.0.0`) |

## Disclaimer
This is an educational aid, not a substitute for a qualified instructor. Train under supervision, tap early, and release as soon as your partner taps.
