# V2 Baseline (Step 0)

Measured on the V1 build (commit 6872bb3) before any V2 feature code. Environment: headless Chromium, SwiftShader (no GPU).

| Metric | V1 value |
|---|---|
| Unit tests | 188 pass, 0 fail |
| Bundle | 4.03 MB, 108,798 lines, 95 modules |
| Boot (e2e, low tier) | ≈ 4.2 s |
| Low tier (courtyard) | ≈ 96–104 draw calls, ≈ 114k triangles |
| Clinic / social zone | ≈ 25 draw calls, ≈ 90k triangles |
| Neuro zone | ≈ 150 draw calls, ≈ 169k triangles |
| Headless fps (SwiftShader) | 0.6–8 fps depending on tier and mode (not representative of a GPU) |
| Stimulus onset error | median 0.02 frames, p95 ≤ 0.05 frames |
| Soak heap growth | 0.00 % over 10 min |

Baseline screenshots: `docs/screenshots/` (V1 e2e set: modes, zones, day/dusk/night, tiers).
