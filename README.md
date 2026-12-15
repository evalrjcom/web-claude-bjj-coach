# web-claude-bjj-coach — BJJ Coach v1.0.0

An animated beginner **Brazilian Jiu-Jitsu coach / instructor** that runs entirely in the browser on GitHub Pages.

**Live:** https://evalrjcom.github.io/web-claude-bjj-coach/
**App file:** `bjj_coach_v1.0.0.html` (`index.html` forwards to it and keeps `#` deep links)

## Features
- **Learn:** 10 animated, step-by-step techniques with two figures (You in blue, Partner in white): shrimp, bridge, technical stand-up, back breakfall, upa mount escape, elbow-knee escape, scissor sweep, armbar from closed guard, rear-naked choke and double-leg takedown. Each one has play/pause and step controls, speed, loop, a ghost of the next step, a mirror for the other side, key details, common mistakes, a drill prescription and safety notes.
- **Train:** a round timer (presets, get-ready countdown, 10-second warning, WebAudio beeps, screen wake lock) and a session builder for solo or partner sessions of 20–60 minutes.
- **Curriculum:** a white-to-black belt checklist with progress bars. Progress stays in this browser (localStorage, schema-validated) and can be exported or imported as JSON.
- **Positions:** the positional hierarchy, with goals for the top and bottom player.
- **Rules & Safety:** IBJJF-style points, how to tap, mat etiquette and hygiene.
- **Glossary:** searchable BJJ terms.

Deep links: `#learn/<id>` (e.g. `#learn/armbar`), `#train`, `#curriculum`, `#positions`, `#rules`, `#glossary`.

## Engineering
- One HTML file with no dependencies, no network requests and no tracking. A strict CSP blocks all network access.
- Animation engine: forward-kinematic stick figures with fixed bone lengths, authored with analytic 2-bone IK and pre-solved at load time. Angles interpolate along the shortest arc with easeInOutCubic, the camera auto-frames each technique, the canvas is DPR-aware, and the render loop pauses in hidden tabs.
- Security: every dynamic string goes in via `textContent` (there's no `innerHTML`), imports are size-limited and schema-checked, and deep-link ids are allow-listed.
- The timer runs on deadlines (`performance.now()`), so it doesn't drift.

## Versioning
SemVer. Every version string (filename, header, `<title>`, banner, footer, `APP.version`, `index.html`, this README) is bumped together on each release.

| Version | Date | Notes |
|---|---|---|
| 1.0.0 | 2026-12-15 | Initial release |

## Disclaimer
This is an educational aid, not a substitute for a qualified instructor. Train under supervision, tap early, and release as soon as your partner taps.
