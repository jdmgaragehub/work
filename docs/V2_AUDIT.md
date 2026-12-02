# V2 Audit (Step 0)

Each play-test finding re-checked in the source.

| # | Finding | Confirmed? | Root cause | Fix / milestone |
|---|---|---|---|---|
| 1 | Left menu needs zooming out | Yes | 39 buttons in one `.rail` column, `overflow-y:auto` with `scrollbar-width:none` (scroll invisible); 12-button bottom bar | **Fixed in M1**: 7-button dock + flyout grids + searchable launcher (Tab); compact bottom bar with "More" menu; responsive breakpoints; `e2e/layout.mjs` passes 9 viewports incl. 125 %/150 % zoom equivalents and phone portrait |
| 2 | No weather | Yes | `sky.js` has 3 moods only | M2 (weather service, 11 presets, wheel + keys) |
| 3 | Clouds / stars / moon basic | Yes | 2D fbm clouds, hashed stars | M2 |
| 4 | One tree type, flat grass | Yes | `campus.js` instanced leaf blobs; grass is a texture | M3 |
| 5 | No entry/exit, no outside | Yes | perimeter wall with a gap only | M5 |
| 6 | No moving traffic | Yes | static rickshaw props in Mohalla | M5 |
| 7 | Sparse nature sound, no music | Yes | per-zone beds only; audio suspends when tab hidden | M4 |
| 8 | No animals, no zoo | Yes | — | M7 |
| 9 | First-person only, no body; drone is a free-fly camera | Yes | `controls.js` | M6 |
| 10 | No Options menu | Yes | settings only inside the Settings panel | **M1**: Options dialog (O key / More menu) with Graphics, Accessibility, Controls tabs, diagnostics and "Copy diagnostics"; tab API for later milestones |

Other defects noticed: the bottom bar could exceed 1024 px width (fixed in M1); top chips crowded at ≤ 1180 px (time and APA chips now hide); no FPS overlay for real-GPU reporting (added: `?perf=1` or Options → Show FPS overlay).
