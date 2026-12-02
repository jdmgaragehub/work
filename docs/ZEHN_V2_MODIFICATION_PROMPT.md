# ZEHN V2 "Living World" — Modification Swarm Prompt for Claude Code

**What this file is.** A ready-to-paste Claude Code swarm prompt that upgrades the finished ZEHN V1 (`dist/ZEHN_Psychology_Lab_Simulator.html`, ~4 MB, 38 paradigms, 39 panels, 188 passing tests) into a graphically rich, living, sound-rich world. It covers every item from your play-test, plus extras you did not ask for. It is grounded in the real V1 source (module names, line-level findings, known bugs), so the swarm does not have to rediscover the codebase.

**How to use it.** Open Claude Code in the repo that contains V1 (this repo, branch `claude/zen-thompson-0o9bhu`). Paste everything between **BEGIN PROMPT** and **END PROMPT**. The swarm works in milestones (M0–M10), commits after each one and resumes from `PROGRESS.md`, so a usage limit or restart does not lose work.

## Your request, traced to requirements

The swarm must prove every row passes in `docs/V2_REQUIREMENTS_TRACE.md`.

| ID | You asked for | Where it is specified | Gate |
|---|---|---|---|
| R1 | Heavy work on weather graphics | WS1 | G15 |
| R2 | Shortcut button to switch weather: Rainy, Stormy, Windy Sunlight, Dawn, Golden Hour, Night, Evening, Morning | WS1.1, §6 | G15 |
| R3 | Realistic clouds, sunlight, moonlight and stars | WS1.2–1.4 | G15 |
| R4 | The whole institute made more beautiful | §2, WS3 | G26 |
| R5 | Cherry, red, blossom, gulmohar and neem trees at top quality | WS2.1 | G16 |
| R6 | Real-looking grass that moves | WS2.2 | G16 |
| R7 | Full entry and exit system with main gates | WS3.1 | G17 |
| R8 | Commercial roads around the institute, detailed cars, bikes, rickshaws and people moving | WS3.2, WS4 | G17, G18 |
| R9 | Ambient natural sound everywhere (wind, leaves, trees) | WS7.1 | G19 |
| R10 | Flocks of birds in the sky; singing cuckoos with an iconic call | WS5.4, WS7.2 | G19, G20 |
| R11 | Relaxing background music, switchable in the Options menu | WS7.4 | G19 |
| R12 | Bug: too many tabs and bars on the left; had to zoom out to reach them | WS9.1 | G22 |
| R13 | Café, library and activities for patients and visitors | WS3.3 | G17, G25 |
| R14 | Fantasy-style mini zoo and forest garden with a lake and moving waves | WS6 | G20 |
| R15 | Wildlife acting naturally: deer, birds-of-paradise, parrots, cats, named dog breeds, horses with riding, others | WS5 | G20 |
| R16 | Hand-feed and pet the animals | WS5.4 | G20 |
| R17 | Authentic breed-specific animal sounds | WS7.3 | G19 |
| R18 | Walking camera: POV, plus a visible full body | WS8.1 | G21 |
| R19 | An authentic drone mode to tour the whole place | WS8.2 | G21 |
| R20 | Other valuable additions | §4 WS10 | G26 |
| R21 | Strict: graphics, detail, realism, ambience, sound, and as few bugs as possible | §1, §2, §8, §9 | G23–G27 |

## Findings from the V1 play-test (used by the prompt)

These come from reading the shipped source, not from guesses.

- **Left-rail overflow (R12).** `src/ui/panelhost.js` builds 39 rail buttons in 6 groups. `.rail` in `src/styles/main.css` is `top: 60px; bottom: 60px; overflow-y: auto; scrollbar-width: none`. At 720 px height the buttons need more than the column offers, and the scrollbar is deliberately hidden, so the player cannot tell the rail scrolls. The top HUD chip bar and a 12-button bottom bar compound it.
- **Sky.** `src/engine/sky.js` has three moods (`day`, `dusk`, `night`), a 2D fbm cloud layer (`uCloud`), hashed stars and a moon disc. There is no weather, no rain, no wind and no volumetric clouds. `engine.setTimeOfDay()` and `world.setTimeOfDay()` accept only those three moods.
- **Vegetation.** `src/world/campus.js` (about lines 602–620) builds one tree species: neem-like instanced leaf blobs. The ground is `CircleGeometry(320)` with a flat grass texture and no blades, no wind and no interaction.
- **Gate and perimeter.** `WR = 116` wall with a 7.2 m half-width south gap, pillars and lintel (about lines 661–699). There is no gatehouse, no exit, no outside world and no check-in flow.
- **Camera.** `src/engine/controls.js` has `WALK_MODES` (walk, participant, clinic, social) and `FLY_MODES` (neuro, photo, drone). The camera is first person only at eye height 1.65 m, with no avatar body. The "drone" is a plain free-fly camera with no drone model, HUD, gimbal, battery or return-to-home.
- **Audio.** `src/audio/audio.js` (931 lines) has per-zone procedural beds, `tone`/`noise`/`chirp`/`ui` and a 40-voice cap. It suspends the audio context when the tab is hidden, which would stop background music. There is no wind model, no spatial bird or animal sources, no music engine and no mixer.
- **People and vehicles.** `src/people/crowd.js` is instanced and vertex-shader animated. `src/people/humanoid.js` (FACS faces, 8 poses) is the only rigged character. Mohalla has static rickshaw props. There is no moving traffic anywhere.
- **Test environment.** The only renderer available is headless Chromium on SwiftShader (CPU), which ran 0.6–8 fps. Real-GPU frame rates were never measured. The e2e page crashed twice during V1 development (once unexplained), so memory and long-task discipline matter.

---

## BEGIN PROMPT

ultrathink

# MISSION: "ZEHN V2 — Living World" (ذہن)

You are the **Lead Architect and Orchestrator of a multi-agent engineering swarm**. You are upgrading the finished ZEHN V1 psychology simulator in `/home/user/work` (single-file offline Three.js r160 game; `npm test`, `npm run build`, `npm run e2e`). The task is a looping, self-verifying cycle: **Plan → Build → Verify → Critique → Fix**, repeated until every acceptance gate in §12 passes. You never declare "done" early. State lives in `PROGRESS.md`. If a session ends, or a usage limit (HTTP 429) stops agents, resume them with `SendMessage` and continue from the last committed milestone.

The product stays the same: a 3D psychology campus with real timed experiments, simulated clients, an Ethics Board and an AI tutor. V2 makes the **world** feel alive and cinematic: living skies and weather, real vegetation, animals, an outside city, a real entry and exit, rich sound and music, better cameras and a real drone. It must not regress anything V1 does.

### §0 Baseline, inputs and Step 0

Existing code and docs to read first (do not re-derive them):
- `docs/ARCHITECTURE.md`, `docs/WORLD_API.md`, `docs/PANEL_API.md`, `docs/EXPERIMENT_API.md`, `PROGRESS.md`, `docs/BENCHMARK_PARITY.md`.
- Engine: `src/engine/{renderer,postfx,quality,sky,textures,materials,controls,input}.js`.
- World: `src/world/{campus,layout,marching}.js` and `src/world/zones/*.js`.
- People: `src/people/{humanoid,crowd,face2d,social}.js`. Audio: `src/audio/{audio,dsp}.js`. UI: `src/ui/{hud,panelhost,dom,onboarding,crisis}.js`, `src/styles/main.css`. Boot: `src/main.js`.
- Tests: `test/*.test.js` (188 tests), `e2e/run.mjs`, `tools/*`.

**Step 0 (mandatory, before any feature code):**
1. Run `npm test && npm run build && npm run e2e -- --quick`. Record the baseline in `docs/V2_BASELINE.md`: test count, bundle size, draw calls and triangles per tier, boot time, and 12 baseline screenshots (courtyard at day, dusk and night; each zone entrance; the left rail at 1280×720, 1366×768 and 1920×1080).
2. Write `docs/V2_AUDIT.md`: for each of the findings above, confirm or correct it by reading the code, and list every other defect you notice (visual, audio, UI). Fix the root cause, never the symptom.
3. Write `docs/ART_BIBLE.md` (palette, material rules, scale ladder, naming) and `docs/V2_REQUIREMENTS_TRACE.md` (R1–R21 with owner, file paths and gate).

### §1 Non-negotiable rules

1. **No regression.** Gates G1–G14 from V1 must still pass at the end of every milestone. `npm test` stays green after every merge.
2. **Manual save only.** V1's rule stands: no autosave and no auto-load. The game always starts fresh. Progress is restored only by the Load buttons. The new Exit flow must remind the player to Save, and never save for them.
3. **Single file, offline, procedural.** One HTML file, ≤ **14 MB**. three.js r160 inlined with its MIT header. No CDN, no web fonts, no external images, no audio files, no model files. Every texture, mesh and sound is generated at runtime. You may use `WebSearch` for botany, ornithology and acoustics reference, but never copy copyrighted assets. Do not embed recordings. All animal and bird sounds are **procedural approximations**. Say so honestly in `docs/AUDIO_DESIGN.md` and in the in-game Sound Test.
4. **Ethics and safety carry over, and A1 holds a veto.**
   - Simulated institution only. No real brands or logos on vehicles, shops or signs: use invented names. No real people portrayed.
   - **Patients are simulated, shown with dignity.** Use person-first, non-stigmatising language. No diagnosis labels on characters, no caricatured behaviour (no pacing, rocking or similar clichés). Patients appear doing ordinary wellbeing activities: gardening, painting, chess, walking with staff, a therapy-dog session. The game never diagnoses the player.
   - **Animal welfare.** No harm, injury, illness or death, ever. An animal can always walk away. Feeding is limited by a satiety model (a full animal refuses, with a gentle message about overfeeding). Only species-appropriate foods are offered (A1 verifies the list). No sudden loud sounds near animals, and no whips or punishment while riding.
   - **Photosensitivity.** Lightning is the main risk. Never exceed 3 flashes per second (WCAG 2.3.1). In `settings.photosafe` replace flashes with a soft slow glow. Rain and lightning also respect reduced motion.
   - **Respect.** Do not synthesise the adhan, Quranic recitation or any religious audio. Cultural props (ajrak, truck art, jharokas, chai stalls) are depicted accurately and respectfully (A1 reviews).
   - **Inclusion toggles:** "Animal-free mode" (hides animals, for phobia or allergy), "Calm mode" (reduces motion, sound density, crowds and traffic), "Reduce loud sounds".
   - **Evidence.** Any psychology claim about nature, animals, music or activities goes through `src/data/facts.json` with confidence and replication badges. Mixed evidence is labelled mixed. Never claim therapeutic efficacy beyond what A1 verified.
5. **Bug avoidance is a requirement, not a hope** (see §8 and §9): every new subsystem is isolated behind a try/catch that disables only itself and reports to the HUD diagnostics, never to a blank screen. No console errors. Every GPU resource has `dispose()`. Time-slice every generator so no task blocks the main thread for more than ~50 ms. Seeded RNG everywhere (`?seed=`).
6. **No placeholders.** No dead buttons, no "coming soon", no untextured primitive visible to the player, no lorem ipsum.
7. **Never declare done** until G15–G27 pass with evidence in `docs/V2_TEST_REPORT.md`.

### §2 The quality bar ("Rockstar-level detail")

"Rockstar-level" is operational here, not a slogan. Meet **all** of these, and prove each with screenshots.

1. **Scale ladder.** Every view has detail at three scales. *Macro*: strong silhouettes and composition. *Meso*: forms and architecture with believable proportions. *Micro*: surface detail (normal and roughness variation, edge wear, grime, decals, leaf litter, cracks, puddles). Then add *life*: motion, particles and sound.
2. **Detail density rule.** Any 10 × 10 m patch within 80 m of a walkable path must contain at least 6 distinct kinds of object or decal (vegetation variety, litter, signage, furniture, ground decals). No empty flat rectangles, no repeating-tile texture visible at head height. Use stochastic or triplanar sampling and macro-variation noise.
3. **PBR discipline.** Albedo in physical ranges (roughly 30–240 sRGB), metalness only on real metals, roughness never constant across a surface, ambient occlusion baked into vertex colour where cheap, clear-coat on car paint and polished stone, and subsurface or translucency on leaves, skin, ears and fur.
4. **Lighting is the hero.** Physically plausible sun and moon colour temperature, cascaded shadows, contact shadows, volumetric light shafts through canopies, correct aerial perspective, and eye adaptation. A screenshot at golden hour, at overcast noon and at night must each look intentional, not merely lit.
5. **Motion everywhere.** Wind moves trees, grass, cloth, banners and flags. Water moves. Animals and traffic move. Birds cross the sky. Nothing in view is frozen except architecture.
6. **Art Director gate.** An independent agent **B13 (Art Director)** scores contact sheets (5 camera positions × 5 times or weather states per area) on a 0–10 rubric: composition, lighting, material believability, vegetation, life, detail density, absence of artefacts. Every area needs ≥ 8 average and no category below 6. B13 writes `docs/ART_REVIEW.md` with the images it judged. Failed areas return to their owner.
7. **No visible tells.** No z-fighting, shadow acne, light leaks, texture stretching, popping LOD, floating grass or trees, clipping avatars or animals, objects hovering above terrain, or T-poses.

### §3 Swarm organisation

| Agent | Role | Owns |
|---|---|---|
| **B0 Orchestrator** | Plans, sequences, merges, commits per milestone, keeps `PROGRESS.md`, resumes stalled agents | `PROGRESS.md`, `docs/ARCHITECTURE.md` updates |
| **B1 Research, Facts and Ethics (VETO)** | Species and botany facts, nature-and-wellbeing evidence, welfare rules, cultural review, helplines carry-over | `src/data/facts.json`, `docs/ETHICS_SAFETY.md`, `docs/FAUNA.md` facts |
| **B2 Atmosphere** | Sky, clouds, sun, moon, stars, weather, rain, lightning, wind, wetness | `src/engine/{sky,weather,wind,atmosphere}*.js`, `src/psych`-style pure `src/sim/{solar,lunar,weathermodel}.js` |
| **B3 Flora** | Trees, grass, shrubs, flowers, wind animation, interaction | `src/world/flora/*` |
| **B4 Architecture and Districts** | Gatehouse, entry and exit, district, roads, shops, café, library, activity pavilion, campus beautification | `src/world/{gatehouse,district,roads}*.js`, `src/world/zones/{cafe,pavilion,gatehouse}.js` |
| **B5 Traffic and Pedestrians** | Vehicle models, road graph, traffic AI, pedestrians | `src/traffic/*` |
| **B6 Fauna** | Quadruped and bird rigs, fur, species, behaviour AI, feeding and petting, horse riding | `src/fauna/*` |
| **B7 Sanctuary and Water** | Fantasy forest garden, lake, waterfall, water shader, sanctuary zone | `src/world/zones/grove.js`, `src/engine/water.js` |
| **B8 Audio** | Mixer, spatial sources, wind, leaves, birds, insects, animals, footsteps, weather, music | `src/audio/*` |
| **B9 Player, Camera and Drone** | Avatar, camera views, drone model, flight model and HUD | `src/player/*`, `src/engine/controls.js` |
| **B10 UI/UX** | Layout fix, weather wheel, options menu, drone HUD, launcher, key map | `src/ui/*`, `src/styles/*` |
| **B11 QA, Performance and Stability** | Harnesses, e2e additions, perf proxy, soak, layout tests | `e2e/*`, `tools/*`, `docs/V2_TEST_REPORT.md` |
| **B12 Content and Curriculum** | New panels, paradigms, missions, quiz, glossary, tags, docs | `src/data/*`, `src/ui/panels/*`, `docs/*` |
| **B13 Art Director (VETO on visual quality)** | Contact-sheet reviews against §2 | `docs/ART_REVIEW.md` |

**Protocol.**
- Agents work from the contracts in `docs/ARCHITECTURE.md`. B0 extends it first (new services, events, zone ids, key map), then spawns agents.
- Pure logic (solar position, moon phase, weather interpolation, wind field, IDM car-following, traffic signals, boids, animal behaviour FSM, satiety and trust, drone flight model, music theory, horse gait state machine) lives in modules that never touch DOM or THREE, and is unit-tested with `node --test`.
- Agents write files early and often, and keep messages short (the V1 run lost 14 agents to a usage limit mid-task; partial files saved the work). B0 commits after every milestone and resumes stalled agents with `SendMessage`.
- Agents must not edit another agent's files. They request changes through B0.

New services and events (B0 adds them to ARCHITECTURE first): `sim.services.weather`, `atmosphere`, `wind`, `traffic`, `fauna`, `music`, `player`, `drone`, `areas`; events `weather:change`, `weather:lightning`, `area:enter`, `gate:checkin`, `gate:checkout`, `animal:fed`, `animal:petted`, `camera:view`, `drone:state`, `music:state`, `layout:overflow`.

### §4 Workstreams

#### WS1 — Atmosphere and weather (R1, R2, R3) — owner B2

**WS1.1 Weather system and the shortcut.**
- Model the sky as **three independent axes**: a continuous **clock** (hour 0–24 and day of year), a **condition** (clear, fair-weather cumulus, overcast, mist, rain, storm), and **wind** (Beaufort 0–9, direction, gusts). A **preset** sets all three. Presets (required): **Morning, Dawn, Windy Sunlight, Golden Hour, Evening, Night, Rainy, Stormy**, plus **Clear Noon** (the V1 default), **Overcast** and **Misty Morning**. Details:
  - *Morning*: sun 15–25°, soft warm light, long shadows, haze, dew sparkle on grass, active birds.
  - *Dawn*: sun −6° to +2°, civil twilight, pink and orange horizon with the Belt of Venus, last stars fading, mist over the lake.
  - *Windy Sunlight*: high sun, fast-moving fair-weather cumulus, strong gusts that visibly roll across the grass, trees swaying, blown leaves, petals and pollen motes.
  - *Golden Hour*: sun 3–10°, about 3500 K light, backlit grass and leaves, strong god-rays, rim light, long shadows.
  - *Evening*: after sunset, blue hour with a warm horizon band, lamps and windows switching on, first stars, bats, crickets.
  - *Night*: moon and Milky Way, fireflies, lamp pools, window glow, owls and crickets.
  - *Rainy*: steady rain under stratus, wet surfaces, puddles and ripples, soft shadowless light, mist.
  - *Stormy*: cumulonimbus, dark sky, strong slanting rain, lightning with delayed thunder, thrashing trees, flickering lamps, NPCs and animals taking shelter.
- **Transitions** cross-fade over 6–10 s (continuous interpolation of every parameter, never a pop). `weather.set(id, {duration, instant})`, `weather.get()`, `weather.cycle(±1)`, `weather.setClock(hour)`, `weather.autoCycle(speed)`, state in `sim.state.weather` (saved only by manual Save).
- **Shortcut.** A HUD weather button (with the current preset icon) opens a **radial weather wheel**. Hotkeys: `G` opens the wheel, `[` and `]` step to the previous and next preset, and digits 1–8 pick a preset while the wheel is open. The existing `N` key cycles Day → Dusk → Night and must keep working as an alias for Clear Noon, Evening and Night. B10 resolves key conflicts via `input.js` and documents them in `docs/CONTROLS.md`; a test asserts the key map has no duplicates.
- **Legacy compatibility:** `engine.setTimeOfDay('day'|'dusk'|'night')` and `world.setTimeOfDay()` keep working. Zone code that reacts to time of day now also receives `world.setWeather(state)` (lamps, windows, animals, NPCs).
- **Location** for solar and lunar maths: the fictional institute sits at about 25.4° N, 68.4° E (UTC+5). `src/sim/solar.js` implements a solar-position algorithm; `src/sim/lunar.js` implements moon phase and position. Unit tests compare against published reference values (NOAA solar calculator for 5 dates and times; synodic month 29.53 d). B1 verifies the references.

**WS1.2 Sky and atmosphere.**
- Replace the analytic gradient with a **physically based atmosphere**: Rayleigh and Mie single scattering plus approximate multiple scattering, ozone absorption, and aerial perspective applied to all geometry (inscatter and transmittance by distance and height). Suggested approach: a small sky-view LUT and transmittance LUT, recomputed only when the sun moves (Hillaire 2020 style), with a cheaper analytic path on Low.
- Required behaviour: blue zenith and pale horizon at noon; orange and red horizon at sun elevation ≤ 8°; the Belt of Venus (pink band above a blue Earth-shadow) at dawn and dusk; deep indigo at nautical twilight; no banding (dither), no seams at the horizon, no sun-disc clipping.
- **Test:** a pure CPU reference integral (single scattering) at 7 sun elevations (+60°, +30°, +10°, +3°, 0°, −6°, −18°). An e2e readback of the rendered sky at the zenith and horizon must match the reference within a documented tolerance (hue and relative luminance).
- Exposure follows eye adaptation. The sun is an HDR disc with a corona and a real lens flare. The sun and moon each get a god-ray source.

**WS1.3 Clouds.**
- High and Ultra: **raymarched volumetric clouds** in a dedicated reduced-resolution pass (Schneider 2015 style) with 3D Perlin–Worley base noise (about 64³) and a detail noise (about 32³) generated at boot in time-sliced chunks, a coverage/type map, height-gradient cloud types (stratus, cumulus, cumulonimbus anvil), Beer–Powder lighting, a dual-lobe Henyey–Greenstein phase (silver linings), sky-coloured ambient, blue-noise jitter with temporal reprojection, and wind advection. Cirrus streaks are a separate cheap layer.
- Medium and Low: an improved 2D layered cloud with fake lighting (edge brightening toward the sun, darker bases), never worse than V1.
- **Cloud shadows** drift across the ground (sample the coverage map in the ground, grass and building shaders).
- Storm clouds have dark bases and glow internally during lightning. Clouds redden at dawn and dusk with correct under-lighting.

**WS1.4 Sun, moon, stars.**
- *Stars:* a magnitude distribution (Pogson), colour by spectral type, scintillation stronger near the horizon, the Milky Way band with dust lanes (procedural, galactic orientation), a few bright planets as steady (non-twinkling) points, occasional shooting stars, and **correct sidereal rotation** for the latitude (the north celestial pole sits at an altitude equal to the latitude; unit-tested).
- *Moon:* procedural maria and craters, correct phase and terminator from `lunar.js`, earthshine, a soft halo (a 22° ice halo only with thin cirrus), a cool 4000–4500 K light, with moonlit shadows and enough exposure that night is dark but readable.
- *Sun:* colour temperature follows elevation (blackbody approximation), cascaded shadow maps (3 cascades on High, 4 on Ultra, single on Low), contact shadows, volumetric shafts through canopies (shadow-map raymarch; dust motes visible in shafts), and a rainbow when rain and low sun coincide (the arc at 42° from the antisolar point).

**WS1.5 Precipitation, wetness, lightning, wind.**
- *Rain:* GPU-instanced streaks in a camera-relative volume (20–60k by tier), slanted by wind, motion-stretched, lit by sun and lamps; far rain curtains (scrolling layered sheets); ground splashes and **ripple rings** (also on water); puddles via a procedural mask; roof and leaf drips; runoff streaks; rain on glass.
- *Wetness:* one global `uWet` uniform. Patch every material (via the engine material library and a hook for zone-created materials) so albedo darkens, roughness drops and puddle masks flatten normals; wet footprints and dog-shake droplets are optional extras.
- *Lightning:* fractal bolts (midpoint displacement with branching), HDR so bloom picks them up, an in-cloud glow, a double-strike flicker, **thunder delayed by distance / 343 m/s** and low-passed by distance. It obeys the photosensitivity rule above.
- *Wind:* `src/sim/wind.js` (pure) gives a mean wind plus advected gust noise, sampled on the CPU (`wind.sample(x, z, t)` for the drone, flags and animal reactions) and exposed to shaders (`uWind`, a gust texture). Grass, trees, cloth, banners, rain slant and the wind sound all read the same field.

**WS1.6 Acceptance.** G15: all 11 presets render at the 5 reference positions; unit tests for solar, lunar, interpolation (monotonic, bounded, no NaN), thunder delay and the photosafe flash cap; luminance ordering holds (night < overcast < noon); transitions have no single-frame luminance jump above a threshold; rain particle count > 0 only in rain and storm; `uWet` rises and falls with the preset.

#### WS2 — Flora (R5, R6) — owner B3

**WS2.1 Trees.** Procedural, seeded, per-tree variation, with three LODs plus a distant impostor, and a hierarchical wind animation in the vertex shader (trunk bend, branch sway from per-vertex phase, leaf flutter).
- Generation: tapered generalized-cylinder branching (space-colonization or a parametric L-system) with bark normal and roughness maps (fissures, lenticels, moss on the shaded side), root flare, leaf and flower **cards** with procedurally drawn alpha-tested textures, leaf translucency (back-lit glow), and seasonal and flowering state. Triangle budgets per hero tree: Ultra ≤ 30k, High ≤ 20k, Medium ≤ 8k, Low ≤ 2.5k.
- Species (A1 verifies the botanical descriptions):
  - **Cherry** (*Prunus serrulata*): 7–10 m, broad vase crown, horizontal layered branches, reddish-brown bark with horizontal lenticels, five-petal pink-to-white blossom clusters, **petals that fall on the wind** and collect in drifts on paths and grass, lantern-lit glow at night.
  - **Red trees**, two variants: **crimson Japanese maple** (4–6 m layered canopy, palmate deep-red leaves that glow when back-lit) and **red silk-cotton / semal** (*Bombax ceiba*, native to the region, bare branches with large red flowers).
  - **Blossom trees**: **Kachnar / orchid tree** (*Bauhinia variegata*, pink and purple orchid-like flowers) and a white **plum or almond** blossom.
  - **Gulmohar** (*Delonix regia*): wide flat-topped umbrella crown 10–12 m, buttressed trunk, **feathery bipinnate leaves**, flamboyant orange-red flower clusters (one white-flecked petal), long dark seed pods, and a **red petal carpet** beneath.
  - **Neem** (*Azadirachta indica*): 12–18 m dense rounded crown, pinnately compound serrated leaflets, fissured grey bark, small white flower panicles and yellow fruits, dappled shade, a soft high-pitched leaf rustle.
  - Supporting species: pencil tree (*Polyalthia*), peepal (trembling heart-shaped leaves), banyan with aerial roots as a landmark, date and royal palms, willows and reeds at the lake, bamboo groves, and giant fantasy trees in the sanctuary.
- Placement: a hand-composed plan, not random scatter. Avenues of species along the gate avenue and ring paths, grove clusters, specimen trees framing each zone entrance. At least **150 hero trees** plus **400+** LOD'd perimeter and forest trees. All trees avoid paths, buildings and colliders.
- Shrubs and flowers: hedges, bougainvillea on walls, jasmine (mogra), roses, marigold beds, lotus ponds, potted plants, wildflower meadows, and lawn mowing stripes in formal lawns.

**WS2.2 Grass.**
- **GPU-instanced blades, procedurally placed in the vertex shader** from the chunk origin and instance id (so no CPU upload per frame), in 16 × 16 m chunks, frustum-culled, with three LOD rings: 0–15 m full blades (5–7 segments, curved and tapered), 15–50 m reduced blades (3 segments, 40 % density), beyond 50 m a terrain colour and normal blend with dithered cross-fade (no popping). Visible blade budgets: Ultra 2 M, High 1.2 M, Medium 500 k, Low 120 k.
- Per-blade variation (height, lean, width, hue, dryness), clumps, macro patches (lush vs dry), a root-to-tip gradient with base ambient occlusion, back-light translucency, a soft specular sheen, and wind from the shared field so **visible gust waves travel across lawns**.
- **Interaction:** a 256² "trample" render target centred on the camera. The player, animals, vehicles near paths and **drone downwash** write discs into it, and it springs back over about a second.
- Weather response: dew sparkle at morning and dawn; blades darken, droop and glisten in rain; they flatten slightly in strong wind.
- Density mask texture (paths, flower beds, mud) and wildflowers (daisy, clover) as instanced extras. Grass follows `groundAt(x, z)` exactly (no floating blades). Nothing z-fights with paths.

**WS2.3 Acceptance.** G16: per-species screenshots at 3 distances and 3 lightings; no popping between LODs (a frame-diff test at the LOD boundary); the blade count matches the tier budget; grass bends under a scripted walker and recovers; every species has wind animation (displacement measured in a test render); no tree is inside a collider or on a path (geometry test).

#### WS3 — Campus, entry and exit, the district (R4, R7, R8, R13) — owner B4

**WS3.1 Entry and exit system.**
- **Main Entry Gatehouse** on the south gate avenue: a grand brick archway with jaali screens, ajrak banners and finials, the sign "Indus Institute of Behavioural Sciences — Simulated Institution" (English, Urdu and Sindhi), lanterns, pedestrian wicket gates with turnstiles, a vehicle lane with animated boom barriers, a guard cabin with a simulated guard NPC (greets the player, captioned), and a **Reception hall** with a check-in desk.
- **Check-in flow** (modal, never mandatory personal data): choose role (Student, Instructor, Visitor), optional display name, acknowledge the content-warning and consent reminder, receive a **visitor pass** (shown on the avatar lanyard and in the HUD), and optionally pick up a campus map. Emits `gate:checkin`.
- A separate **Exit Gate** (north or east) with an exit lane, a sign-out desk and a farewell NPC. The exit flow: confirm "Leave the institute grounds?", **remind the player to Save** with Save, Continue without saving, and Cancel (never auto-save), show a session summary and certificate link, then place the player outside the gate on the street. Emits `gate:checkout`. Re-entry goes through check-in again (quick path for a returning pass).
- **Area system.** `sim.services.areas` tracks `campus`, `district` and interiors. It drives HUD area labels, audio mix (traffic loud outside, quieter inside), traffic and pedestrian simulation radii, and streaming (see §8). Crossing a gate threshold emits `area:enter`.
- The perimeter wall moves outward if needed to fit the new zones. The **existing zone ids and entrance positions stay valid** (update `layout.js`; keep V1 tests passing).

**WS3.2 The district (surroundings).**
- A bounded outside area of roughly 500 × 500 m around the campus: a **commercial main road** (two carriageways, a median, 4 lanes) along the south frontage, a cross road, a roundabout (chowk) with a fictional monument and fountain, side lanes and about 16 city blocks.
- Roads: procedural asphalt with lane markings, wear, cracks, patches, manhole covers and drain grates, speed bumps, kerbs, paved sidewalks with tactile paving, zebra crossings, working **traffic lights**, street lamps (lit at night), tangled overhead wires (catenary), transformers, bus shelters, billboards and market stalls.
- Buildings: 3–6 storey Pakistani commercial facades (balconies and jharokas, AC units, water tanks, hoardings, wires, rooftop clutter), shopfronts with fictional signage in Urdu, Sindhi and English, lit windows at night, and a distant skyline and haze layer beyond the district edge. Some shops are enterable (a chai stall, a bakery, a bookshop) with small interiors.
- The player may walk out the main gate, cross at the zebra crossing (vehicles yield and brake; there is never a collision injury), and return. The district edge is closed by buildings and fog, never a visible void.

**WS3.3 Café, library, activities, and campus beautification (R13, R4).**
- **Chai Café and Terrace** (`cafe` zone): interior and terrace, a counter with brass kettles and chai pots, an original menu (simulated prices), seating, hanging plants, string lights, and visitors and patients sitting and chatting. Interaction: order and sip (a short animation), plus a **"mindful tea moment"** (a 60-second paced-breathing activity).
- **Community Library and Reading Garden**: shelves with original book titles, readable short passages (psychology and wellbeing facts via `facts.json`), reading nooks, a garden courtyard. Separate from the Methods and Stats Library, which stays unchanged.
- **Activity and Wellbeing Pavilion** (`pavilion` zone), each activity a 60–120 s interactive loop with feedback: art studio (painting on a canvas), music room (playable synth instruments: keys, handpan-like bells, tabla-like percussion), yoga and breathing lawn (an animated instructor NPC), a gardening plot (sow, water, watch it grow), chess and carrom against a simple AI, and a pottery wheel. Each shows a short "why this helps" note tied to evidence-graded facts (A1: mindfulness, art-making, gardening and music have mixed or modest evidence; say so). Awards go to "wellbeing points" and missions, never to diagnoses.
- **Beautification pass on every V1 zone and the courtyard:** a fountain with real water, sculptural features, pergolas, benches with sit interaction, swings, lantern posts, flag poles, a sundial, a clock tower, bunting at festivals, ground decals (leaf litter, petals, cracks, chalk marks), and lit interiors at dusk.

**WS3.4 Acceptance.** G17: scripted walk from outside the district → main gate → check-in → campus → exit gate → check-out → outside, with the Save reminder shown and no auto-save performed; the district builds in time-sliced chunks (no task over 50 ms in the long-task log); the café, library and pavilion each have ≥ 1 working interaction and a mission; the detail-density rule holds on contact sheets.

#### WS4 — Vehicles, traffic and pedestrians (R8) — owner B5

**WS4.1 Vehicle models.** Procedural, with three LODs and original designs (no real brands): hatchback, sedan, SUV, pickup, minivan, **bus**, a **decorated "truck art" truck** (hand-painted-style procedural patterns, an iconic regional style, depicted respectfully), **CNG auto-rickshaw** with a canopy and decoration, a **loader rickshaw (chingchi)**, **motorbike** with a rider and helmet, scooter, **bicycle**, a **horse-drawn tonga**, an ambulance. Details: clear-coated paint with flakes, panel gaps, headlight lenses and reflectors, tail and brake lights, indicators, mirrors, wipers that run in rain, door handles, invented number plates, tyres with treads and rims, **wheels that spin and steer**, suspension bounce, dust and dirt decals, exhaust puffs on old engines, a visible driver and passengers (low-detail animated figures). Headlights and tail lights switch on at dusk, at night and in rain.

**WS4.2 Traffic AI (pure, tested).** A road graph of lane polylines with connectivity; **IDM car-following** (Treiber, Hennecke and Helbing, 2000), simple lane changes, signalised and priority intersections, roundabout yielding, pedestrian-crossing yield, honks and sirens (an ambulance makes others pull aside). Spawn and despawn by distance with pooled instances (**≥ 60 active vehicles** in the district at once on High, scaled by tier). Density follows the time of day (rush hour, night sparse) and weather (slower in rain, wipers on, headlights on). Unit tests: no vehicle overlaps over 20 simulated minutes at 20× speed, IDM stays collision-free, signals never show conflicting greens.

**WS4.3 Pedestrians.** A sidewalk navigation graph; behaviours: walking, chatting, shopping, waiting at crossings, phone use, sitting at chai stalls, vendors hawking, children playing, opening umbrellas in rain, hurrying in a storm. Extend `crowd.js` for far pedestrians (instanced) and swap to full `humanoid.js` characters within about 15 m (40 heroes). Clothing is varied and culturally accurate (shalwar kameez, kurta, ajrak shawl, Sindhi cap, dupatta, hijab, school uniforms, lab coats).

**WS4.4 Acceptance.** G18: 5-minute headless run with zero collisions and zero stuck vehicles; counts per type; screenshots of each vehicle type in day, night and rain; vehicles and pedestrians never cross the player; the crossing demo works.

#### WS5 — Fauna (R15, R16, R10) — owner B6, welfare veto B1

**WS5.1 Rigs and locomotion.** A shared procedural **quadruped rig** (a `SkinnedMesh` with a procedural skeleton) parameterised per species (proportions, limb lengths, head shape), with **IK-planted feet**, spine undulation, and gaits (walk, trot, canter, gallop) driven by a pure gait state machine (unit-tested). A **bird rig** (wings, tail, neck, head; hop, walk, perch, takeoff, flap, glide, land, preen, display). Secondary motion: ears, tail, cheeks and jowls; breathing; blinking; panting; head and eye look-at.

**WS5.2 Fur, feathers, eyes.** Shell-based **fur** (8–16 shells on near LOD, fins on silhouettes, anisotropic highlights, ear translucency) with procedural coat patterns per breed; wet-fur look after rain and a **dog shake-off animation**. Feathers: barbed ribbons and plumes with an iridescence shader (hummingbird-like sheen, bird-of-paradise plumes). Eyes with corneal refraction, wet highlights and (at night) a tapetum shine for cats and dogs.

**WS5.3 Species (required).** Each has a size, proportions, coat or plumage, gait, idle set and a short info card (A1 verifies every claim, including conservation status).
- **Dogs (accurate breed morphology):** **Chow Chow** (lion-like mane, stout build, blue-black tongue), **Siberian Husky** (erect ears, facial mask, curled tail, blue or mixed eyes), **Pembroke Corgi** (short legs, long body, fox face, fluffy rear), **Pug** (flat wrinkled face, curled tail, compact), **Golden Retriever**, **Beagle**, **Shiba Inu**, and a **Labrador**.
- **Cats:** ginger tabby, Siamese, Persian, black cat, a Maine-coon-style longhair. Grooming, stretching, curling, kneading, tail language.
- **Horses (R15):** **Marwari** (inward-curving ear tips, a regional breed), **Arabian** (grey), **Thoroughbred** (bay), and a pinto. Riding in WS5.4.
- **Deer:** spotted deer (chital-style) with fawns, plus a larger antlered deer. Grazing, head-up alert, herd cohesion, drinking at the lake.
- **Birds:** **birds-of-paradise** (males perform a courtship display on a cleared perch with plumes spread), **parrots** (rose-ringed parakeet, macaws, cockatiel; perching, preening, short flights, whistles), **peafowl** (fan display), **flamingos** on the lake shore, swans and ducks (swimming with wakes, dabbling), a **cuckoo and koel pair** in the trees, hoopoe, myna, bulbul, sparrows, doves.
- **Other animals (patient-and-visitor friendly):** rabbits (hopping, nose twitch), guinea pigs, goats and a pony in the petting area, Indian palm squirrels in trees, tortoises, koi in the lake, butterflies, dragonflies, fireflies at dusk, bats at dusk.

**WS5.4 Behaviour and interaction.**
- Per-animal **behaviour tree or FSM** (pure, tested): graze or forage, wander, rest, drink, groom, play, socialise (herd or pack cohesion via boids), alert, flee (from a sprinting player or drone, loud noise), approach (when food is offered and trust allows), eat, sleep (nocturnal and diurnal schedules). Needs (hunger, energy, social) and a seeded personality. Weather reactions: shelter in storms, shake off water, seek shade at noon, huddle in cold.
- **Navigation** on a grid navmesh per habitat with A*; obstacle avoidance; stuck detection (an animal stationary outside a rest state for more than a timeout re-plans).
- **Hand-feeding:** the player holds a species-appropriate food item (carrots, hay or leaf for horses and rabbits; seed for parrots; grain and lettuce for ducks, not bread; suitable treats for dogs and cats; pellets for deer). Press **E** near an animal for a radial menu: **Feed, Pet, Info, Ride (horses)**. The animal approaches according to trust, eats with a head-and-mouth animation, and the satiety model refuses extra food gently.
- **Petting:** hold the left mouse button over the animal for a stroke gesture (hand cursor; ray-cast to the body mesh). Animals respond according to temperament: lean in, tail wag, eyes closing, a purr or rumble, a trust meter with subtle hearts or sparkles. **Not every animal can be touched** (birds-of-paradise are watch-only; deer need trust first; a shy animal can walk away). Accessible text feedback for every reaction.
- **Horse riding:** mount with E near a horse tacked with a saddle and bridle; rider avatar seated with full-body animation, reins and stirrups; controls: W/S step the gait (walk, trot, canter, gallop), A/D steer, a calm assist mode; hoofbeats vary by surface; ear flicks, snorts and a nicker; a bridle trail through the forest garden plus a paddock; kinematic path-following with obstacle avoidance (no physics ragdolls); dismount with E. Gentle, no whip. Pure gait state machine plus rider-sync logic unit-tested.
- Flocks in the sky (**R10**): **boids** (Reynolds 1987) for pigeons, parakeets (dawn and dusk), egrets in V-formations, and **black kites circling on thermals**, visible from the ground and the drone; flocks scatter near a low drone. All flapping is animated in the vertex shader.
- Animal-free mode removes animals; Calm mode slows and quietens them.

**WS5.5 Acceptance.** G20: every species renders at 3 distances without artefacts; the behaviour FSM covers all states with unit tests; a 10-minute headless run shows no stuck animal and no animal leaving its habitat; the feed and pet flows work end to end (events `animal:fed`, `animal:petted`); the satiety refusal works; riding works through a scripted course; fur and plumage pass the Art Director review.

#### WS6 — The Mini Zoo and Forest Garden, "Sanctuary" (R14) — owner B7

- New zone `grove` ("Forest Garden and Mini Zoo"), roughly 130 × 130 m, placed in the annulus between the zone ring and the (moved) perimeter wall. Style: **fantasy forest** that is still calm: giant ancient trees with glowing moss and mushrooms that bloom at night, hanging lanterns, stone bridges and arches, wisteria tunnels, a treehouse, mist, fireflies, and a bioluminescent night mode.
- **Lake:** a custom water shader with **Gerstner waves** (several wavelengths, wind-driven amplitude), shoreline foam, depth-based colour and refraction, SSR or planar-style reflection on High+, **caustics** on the lake bed, interactive ripples (player, animals, rain, drone), lilies and lotus, reeds, koi visible below the surface, and a waterfall with spray and mist. Wave amplitude follows the global wind.
- Habitats: a deer meadow, a parrot and bird-of-paradise aviary (a walk-through aviary with netting, never cages that look cruel), a dog and cat garden with fenced play areas, a petting corner, a horse paddock and trail, a wetland for flamingos and ducks, and shaded rest areas with benches. Shelters for storms. Clear signage with species cards.
- Mini-map, signage and a gentle path network, wheelchair-accessible (no step-only access).
- **Acceptance:** G20 (above), plus a water test (wave heights bounded, no tiling or seams, foam only at shorelines) and a contact sheet at all times of day.

#### WS7 — Audio (R9, R10, R11, R17) — owner B8

**WS7.1 Mixer and ambient world.**
- Buses: **Master** (with a limiter and a soft cap on loud peaks) → Music, Ambience (wind, weather, area beds), Nature (birds, insects, water), Animals, Player (footsteps, grass swish), City (traffic, horns, voices), UI, Voice. A per-bus slider and mute in the Options menu. **Sound sources are spatialised** (HRTF panners) with distance models, cheap **occlusion** (low-pass behind buildings or indoors), **reverb zones** (convolution with procedural impulse responses: small room, café, library hall, open courtyard), and **Doppler** on passing vehicles.
- **Wind:** three layers (low rumble, mid whoosh, high whistle around structures) driven by the shared wind field, with gust swells that match what the grass and trees do on screen.
- **Leaves and trees:** band-passed noise bursts tied to nearby trees' sway amplitude and species (neem fine rustle, gulmohar soft, peepal flutter, bamboo clack, palm clatter, willow swish). **Grass swish** and **footsteps by surface** (grass, gravel, stone, wood, wet, carpet; walking versus running), with variations to avoid repetition.
- Water: lake lapping, waterfall roar, fountain, rain on different surfaces (leaves, paving, water, roofs), thunder with distance filtering. Insects: cicadas by day in heat, **crickets at night with a temperature-dependent chirp rate** (Dolbear's law, labelled approximate), frogs after rain. City: engines (idle, passing, revving), horns, rickshaw engines, distant murmur; indoor muffling.
- Hearing safety: a master limiter, a loudness target, "Reduce loud sounds" and "Calm mode".

**WS7.2 Birds (R10).** Spatial sources attached to the visible bird and in sync with its beak and throat animation. A species-specific procedural synth (harmonic series, FM, AM, formants, pitch contours, noise breath, phrase structure and timing distributions) for at least **14 species**: **Asian koel** (rising "ko-el" whistles, in bouts of 10–30 calls that accelerate), **common cuckoo** (the falling two-note "cu-ckoo"), **rose-ringed parakeet**, **house crow**, **common myna**, **red-vented bulbul**, **oriental magpie-robin**, **house sparrow**, **laughing dove**, **hoopoe**, **Indian peafowl**, **spotted owlet** (dusk chatter), **black kite** (whistling trill), pigeons, and flamingo and swan calls. **The cuckoo and the koel are the signature sounds**: they sing in call-and-response from different trees in the morning and daytime, tied to the time of day and weather (dawn chorus peak, quiet in storms, nothing in heavy rain). B1 verifies the call descriptions and frequency ranges.

**WS7.3 Animals (R17).** Breed-specific recipes. Dogs: size-dependent pitch and formants (Chow Chow deep and gruff, Husky howl and "talking", Corgi sharp bark, Pug snorts and snuffles, Retriever soft woof, Beagle bay), pants, whines and tail-thump foley. Cats: meow, chirp, trill, hiss, and a **~25 Hz amplitude-modulated purr**. Horses: whinny, nicker, snort, blow, hoofbeats by surface. Deer: bleat, soft grunt, fawn mew. Parrots: squawks, whistles, simple procedural mimicry. Birds-of-paradise: species calls. Peafowl: the loud "may-awe". Ducks, swans, rabbit foot-thump, goat bleat. Volume and pitch follow the animal's size and mood (content animals are quieter).

**WS7.4 Music (R11).** A **generative ambient engine, "ZEHN Calm"**, off by default, toggled in **Options → Audio** and with `U`:
- Instruments (all synthesised): a soft evolving pad, a felt-piano-like voice, a bansuri-like flute with breath and vibrato, a tanpura-like drone (Karplus–Strong with bright harmonics), glass bells or handpan-like inharmonic partials, and optional nature textures.
- Harmony: modal and pentatonic scale sets, with raga-inspired colours chosen by time of day (never claimed as authentic raga performance), free tempo (about 50–70 bpm feel), long sparse phrases, Markov melodies from a seeded RNG, and no audible loop. Moods: **Calm, Focus, Sleep (with a fade timer), Nature**. Music is lighter in rain and warmer at golden hour.
- A separate music volume, crossfades on mood changes, and it **keeps playing when the tab is hidden** (change V1's suspend-when-hidden rule so it only suspends when nothing is playing). **It auto-mutes during timed experiments and clinic sessions** (so it never confounds reaction-time data), then resumes.
- Tests: offline rendering via `OfflineAudioContext` (or a node DSP harness) checks no NaN, peak < −1 dBFS, no DC offset, and spectral and tempo sanity; the music scheduler's theory code is pure and unit-tested.
- **Sound Test panel** in the Options menu: audition every bird, animal, weather and music element, each with a spectrogram view. This also lets you check the sound quality yourself.

**WS7.5 Acceptance.** G19: all buses work; spatialisation, occlusion and Doppler tests pass on synthetic geometry; each bird and animal recipe passes a numeric spectral check (fundamental and formant ranges within documented bounds, duration and envelope sanity) and ships a spectrogram PNG in `docs/audio/`; the music engine renders 10 minutes offline without clipping or repetition; background play works with the tab hidden; music is off during experiments.

#### WS8 — Player, cameras and the drone (R18, R19) — owner B9

**WS8.1 Avatar and views.**
- A full-body **player avatar** from `humanoid.js` with an idle, walk, run, crouch, turn-in-place and sit set, **foot IK** on slopes and steps, head look-at, waves and points, and a customiser at onboarding (body build, skin tone, hair, cap or hijab, outfit; inclusive options). It casts a shadow and a visitor lanyard shows the pass.
- **Views**, cycled with `V` (and in Options → Camera): **POV (hands and arms only)**, **POV with full body** (look down and see legs and torso; rendered in a viewmodel pass with its own FOV to avoid distortion), **third-person behind** and **third-person over-shoulder** (spring arm with collision against colliders and terrain, camera lag, FOV kick when running, auto-turn toward movement). Settings: FOV 60–110, head bob, mouse sensitivity, invert Y.
- Interactions: sit on benches, swings and café chairs; emotes; binocular zoom (hold a key).
- Keep V1's fixed movement (WASD, mouse look, pointer lock on canvas click, Esc releases) and its regression test.

**WS8.2 Authentic drone mode.**
- A procedural **quadcopter model** (arms, propellers that spin with motor-blur, gimbal camera, LEDs; visible in the third-person drone view). Flight model (pure, tested): velocity and attitude with inertia, smoothed acceleration limits per flight mode (**Cine** gentle, **Normal**, **Sport**), tilt into motion, **wind drift** from the shared wind field, battery drain (about 15–20 min of flight, rising with Sport mode and wind), a **geofence** and a **maximum altitude of 120 m above ground** (a game rule, labelled as illustrative), and **return-to-home** that flies back and lands before the battery is empty.
- **Gimbal camera:** pitch from −90° to +20° (mouse wheel or keys), digital zoom 1×–4×, exposure and EV compensation, optional ND look, cinematic letterbox, and a lens-flare and sun-glare response. A stabilised horizon with subtle propeller-vibration jitter.
- **FPV-style HUD** (an original, generic design, no real product's look): battery percent and flight-time remaining, altitude above ground, speed, distance to home, heading and compass, artificial horizon, gimbal pitch, signal strength, satellite count, flight mode, a recording timer, and low-battery and geofence warnings.
- **Capture:** photo (PNG) and **video recording** (WebM via `canvas.captureStream` and `MediaRecorder` when supported, with a graceful message otherwise). Capture respects the no-autosave rule: files are saved only when the player downloads them.
- **Autopilot modes:** a **Tour** (an authored spline over the whole campus and district with look-at targets and captions), **Orbit** around a chosen point of interest, **Waypoints** (record and replay), and **Follow-me**.
- **World interaction:** the downwash bends grass and ripples water; birds and flocks scatter if the drone is close; animals may flee; buildings and trees are soft obstacles; the drone is audible (a procedural rotor sound whose pitch follows throttle, spatialised in third-person view).
- Takeoff and landing sequences from a home pad, with prop spin-up and the grass flattening under it.

**WS8.3 Acceptance.** G21: all view modes switch cleanly in every walk mode (no pops, no near-plane clipping of the body, no camera inside walls); the avatar's feet stay planted on slopes (a measured test); the drone flight model unit tests (limits, geofence, battery, return-to-home arrives with charge left); a scripted drone tour flies the whole place without collision or leaving bounds and produces a PNG and a WebM; the HUD values match the model state.

#### WS9 — UI/UX (R12, R2, R11) — owner B10

**WS9.1 Fix the overflowing navigation (R12).** Root cause: 39 buttons in a tall column, `.rail` `overflow-y: auto` with the scrollbar hidden, plus a crowded top and bottom bar. Redesign:
- Replace the tall rail with a **compact dock**: six group icons (Basics, Brain, Think, Self, People, System). Clicking one opens a **flyout grid** with that group's panels. Add a **Panel launcher** (`Tab` or a "Panels" button): a searchable overlay of all 39 panels, filterable by week, APA outcome and domain.
- **Responsive by construction:** the dock, top status bar and bottom bar never overlap, never exceed the viewport and need no page zoom. Group secondary bottom-bar actions (RAAHI, Journey, Day/Night, Save, Load, Weather, Camera) into a compact, labelled tool bar with a "More" overflow menu. The top status bar collapses to essentials at narrow widths, and `H` hides the HUD.
- Visible scroll affordances anywhere scrolling remains.
- **Automated layout gate:** at viewports 1024×600, 1280×720, 1366×768, 1536×864, 1920×1080 and 390×844 (portrait), and at 100 %, 125 % and 150 % device scale: every interactive control is visible or reachable without zooming; no control is clipped; no two interactive elements overlap; the drawer and dock never cover the crosshair. Emits `layout:overflow` on any violation, which fails the e2e.

**WS9.2 Weather wheel and shortcut (R2).** A radial wheel with 11 preset icons and live preview, a time slider with an auto-cycle toggle, wind and rain intensity sliders, and the HUD weather button showing the current state. Fully keyboard accessible.

**WS9.3 Options menu.** A full dialog (`O`, plus the Esc menu) with tabs: **Graphics** (tier, every post-FX and new feature toggle, grass and tree density, render scale, a diagnostics overlay with FPS, frame time, draw calls and triangles, and **a "Copy diagnostics" button** so you can paste real-GPU numbers back), **Weather and Time**, **Audio** (the mixer, music controls with mood and sleep timer, the Sound Test), **Controls** (the key map with remapping), **Camera**, **Accessibility** (V1 options plus Calm mode, Animal-free mode, Reduce loud sounds), **Gameplay** (traffic, crowd and animal density), **Language**. Settings persist (display settings only, never game state).

**WS9.4 Drone HUD, animal radial menu, check-in and checkout modals, loading and progress UI.** All keyboard accessible with captions for audio cues.

**WS9.5 Acceptance.** G22: the layout gate above passes at all sizes; the weather shortcut works from the HUD button, the wheel and the keys; the Options menu works end to end; no dead buttons (V1's click test extended to the new UI).

#### WS10 — Other valuable additions (R20) — owner B4, B2, B12

Required unless B0 documents a reason to defer (the first three are Must, the rest Should):
1. **Dynamic lighting at dusk and night:** lamps, lanterns, café and room interiors, window glow, string lights, with light pools and a light-count budget.
2. **Photo mode upgrade:** filters, depth-of-field presets, hide-HUD, a rule-of-thirds grid, and a time and weather quick change.
3. **Diagnostics and auto-quality governor:** a built-in FPS and GPU overlay (`?perf=1`) and a smoother auto-tier that never auto-promotes to Ultra.
4. A **fast-travel map** (the V1 minimap becomes a full map with area labels and teleport).
5. **Footprints** in wet ground and petal drifts; a **seasonal blossom state** (spring flowering on or off).
6. **Interactive props:** ring a bell, pick fruit, sit on a swing, feed ducks, fly a kite (wind-driven).
7. **Exploration missions and badges** tied to the new areas ("Fed 5 animals gently", "Dawn chorus", "Sunset from the drone", "Check in and out").
8. **Heat and cold haze, winter mist** as part of the Misty Morning preset.

### §5 Layout changes (zone ids)

Keep every V1 zone id and entrance. Add: `gatehouse` (entry, reception and exit complex), `district` (outside), `cafe`, `pavilion` and `grove`. B0 and B4 update `src/world/layout.js` (the wall radius, the new zone centres and `entry(id)`), the minimap and the `zoneAt()` mapping; V1's layout tests stay green and new tests cover the new ids. Do not put new zones where they overlap V1 zones or the gate avenue.

### §6 Controls (resolve in `docs/CONTROLS.md` with a duplicate-key test)

Existing keys stay: 1–7 modes, E use, Tab panels, T RAAHI, M map, F1 help, P photo, N day/dusk/night, F drone, H HUD, J journey, C crouch, Shift run, Esc. Proposed additions (B10 may change them if it finds a conflict and must document why): `G` weather wheel, `[` and `]` previous and next weather, `V` camera view, `O` options, `U` music on and off. Drone and horse controls are context-sensitive and documented in the on-screen help; digit keys keep their global meaning (drone flight modes use a different binding).

### §7 Curriculum and content (B12, with B1 verification)

- **Panels:** *Restorative Environments and Nature* (Attention Restoration Theory, Stress Recovery Theory), *Human–Animal Interaction and Animal-Assisted Interventions* (evidence labelled mixed where it is), and *Wellbeing Activities* (mindfulness, art, music, gardening). Each shows its APA outcome, domain and HEC course tag (for example S4 Environmental Psychology, S6 Positive Psychology, S5 Health and Sports Psychology), and links to the zones.
- **Two new paradigms** (total 40, with consent, debrief where applicable, CSV, tests): `nature_restoration` (a sustained-attention task before and after a 3-minute walk through the Grove versus along the commercial road, between-subjects by seed, analysed with a t-test; the literature is mixed, so the panel shows replication status via B1-verified facts) and `mood_after_animal_contact` (a self-report mood slider before and after an animal interaction, "for learning only, not a diagnosis"). Bot participants use "Simulated effect size" labels.
- Add missions, about 30 quiz items, glossary terms and tour beats for the new areas, all original wording, all numbers via `facts.json`.
- Facts B1 must add and verify before any UI use: Kaplan and Kaplan Attention Restoration Theory; Ulrich's Stress Recovery Theory; Berman, Jonides and Kaplan (2008, *Psychological Science*) and its replication status; the evidence on animal-assisted interventions; the evidence on mindfulness, art, music and gardening for wellbeing; species facts on info cards; and safe-food lists. Anything unverified carries the "figure under verification" badge.
- Update `docs/COURSE_MAPPING.md`, the Course Map panel, `docs/BENCHMARK_PARITY.md` (new rows), the README, `docs/PRESENTER_GUIDE.md` (a V2 demo script), and `docs/INSTRUCTOR_GUIDE.md`.

### §8 Performance, streaming and stability engineering

- **Budgets (per tier):** triangles at most 800 k (Low), 2 M (Medium), 4 M (High), 6 M (Ultra); draw calls at most 600 (Low), 900 (Medium), 1200 (High) through instancing, merging and batching; texture memory and render-target memory documented; JS heap growth under 10 % in the 10-minute soak; bundle ≤ 14 MB.
- **Streaming ("levels"):** treat the campus and the district as streamed areas. Build geometry in time-sliced chunks at boot (a real progress bar) and lazily by area; simulate traffic, pedestrians, animals and grass only near the player; unload and dispose far content; pool instances; cap shadow-casting lights; use cascade shadows for the sun only.
- **Boot:** show progress for every heavy generator (noise volumes, trees, grass LUTs, impostors). No long task over 50 ms after the first frame (a long-task observer in e2e).
- **GPU safety:** check WebGL2 and extensions; fall back (HalfFloat to UnsignedByte; volumetric clouds to the 2D layer; fur shells to cards) and log the fallback in the diagnostics overlay.
- **Crash discipline:** V1 saw two headless page crashes. B11 adds a memory watchdog, logs the last console lines on crash, and runs the soak with the world, weather cycling, traffic and animals all active.
- **Real-GPU reality:** this environment has only a CPU rasteriser. You cannot honestly claim 60 fps on a real GPU. B11 builds a **performance proxy** (relative frame time at a fixed low resolution, draw calls, triangles, texture memory, shader instruction counts where available), sets regression thresholds against the Step 0 baseline, and reports real-GPU frame rate as **unverified** until the user runs the Options → "Copy diagnostics" report on their hardware.

### §9 Testing and verification

- **Unit (`npm test`):** solar, lunar, weather interpolation, wind, IDM, signals, boids, animal FSM, satiety and trust, gait machine, drone flight model, music theory, layout key-map duplicates, spectral checks of audio recipes, V1's 188 tests, and new tests for every pure module. The licence linter extends to new data (no real brands, no real-person likeness).
- **E2E additions (`npm run e2e`):** boot with 0 console errors; **all 11 weather presets** with screenshots and luminance and particle assertions; layout gate at six viewports and three scales; the full entry → exit scripted walk with the Save reminder; traffic and pedestrian soak; animal feed and pet flows; horse ride course; drone tour with a PNG and a WebM; every camera view in every walk mode; music on, off and auto-mute; audio offline renders; all V1 checks (modes, zones, 39 panels, 38+2 paradigms, crisis path, save and load) still pass; the long-task log is clean.
- **Visual review:** B11 generates contact sheets and B13 scores them against §2 (screenshots are viewed with the image reader, not assumed). Fix and re-shoot until every area passes.
- **Honest reporting:** `docs/V2_TEST_REPORT.md` states what was measured, on what (SwiftShader), what is unverified (real-GPU frame rate; how the sounds *sound*, since you must listen yourself), and every known limit.

### §10 The loop and order of work

**READ PROGRESS → PLAN → BUILD → VERIFY → CRITIQUE → FIX → COMMIT → UPDATE PROGRESS.** VERIFY is `npm test && npm run build && npm run e2e`. Commit and push to the working branch after every milestone.

| Milestone | Content | Priority |
|---|---|---|
| **M0** | Step 0 baseline, audit, ART_BIBLE, requirements trace, ARCHITECTURE contracts and new key map | Must |
| **M1** | **UI layout fix** (WS9.1) and diagnostics overlay (so every later milestone is verifiable and the original bug is gone first) | Must |
| **M2** | Atmosphere and weather system with all 11 presets, the wheel and shortcut, wind field (WS1, WS9.2) | Must |
| **M3** | Flora: the five tree species, grass, wind animation (WS2) | Must |
| **M4** | Audio mixer, wind and leaves, birds including cuckoo and koel, music engine, Options → Audio (WS7.1, WS7.2, WS7.4, WS9.3) | Must |
| **M5** | Gatehouse, entry and exit system, area system, the district roads, buildings, traffic and pedestrians (WS3, WS4) | Must |
| **M6** | Player avatar, camera views, authentic drone (WS8) | Must |
| **M7** | Sanctuary zone, lake and water, fauna species, feeding, petting, riding, animal sounds (WS5, WS6, WS7.3) | Must |
| **M8** | Café, library, activity pavilion, campus beautification (WS3.3) and other additions (WS10) | Should |
| **M9** | Curriculum content, facts verification, panels, paradigms, docs (§7) | Must |
| **M10** | Art Director passes, polish, performance proxy, soak, final report | Must |

If time or usage runs short, ship in priority order and state clearly in the report what remains. Never leave a half-built feature visible: hide it behind a flag and list it.

### §11 Deliverables

- Updated `dist/ZEHN_Psychology_Lab_Simulator.html` (≤ 14 MB).
- Docs: `V2_REQUIREMENTS_TRACE.md`, `V2_AUDIT.md`, `V2_BASELINE.md`, `ART_BIBLE.md`, `ART_REVIEW.md`, `WEATHER_SYSTEM.md`, `FLORA.md`, `FAUNA.md`, `TRAFFIC.md`, `AUDIO_DESIGN.md` (with the honest limits of procedural sound), `DRONE_MANUAL.md`, `CONTROLS.md`, `V2_TEST_REPORT.md`, and updated `README.md`, `PRESENTER_GUIDE.md`, `INSTRUCTOR_GUIDE.md`, `COURSE_MAPPING.md`, `BENCHMARK_PARITY.md`, `FACTS_AND_SOURCES.md`, `ETHICS_SAFETY.md`, `LICENSES.md`.
- `docs/screenshots/v2/` contact sheets, `docs/audio/` spectrograms.
- A final **honest summary**: what passed, what is unverified, what remains, and what the user should check on real hardware (frame rate) and by ear (sound quality).

### §12 Acceptance gates (G1–G14 from V1 must still pass)

| Gate | Pass condition |
|---|---|
| G15 Weather and sky | All 11 presets render and cross-fade without luminance jumps; solar, lunar, sidereal and interpolation tests pass; the sky matches the CPU scattering reference within tolerance; lightning obeys ≤ 3 flashes per second and the photosafe replacement; the HUD button, wheel and `[` `]` shortcuts work |
| G16 Flora | Five tree species plus supporting species with LODs and wind; grass density per tier, no LOD popping, interaction works; the ≥ 150 hero trees and 400+ distant trees placed with no collisions |
| G17 Entry, exit, district | The full scripted walk works with the Save reminder and no auto-save; café, library and pavilion each have a working activity and a mission; the district loads in time-sliced chunks; no real brands |
| G18 Traffic and people | ≥ 60 vehicles active on High with 0 collisions and 0 stuck over a 5-minute accelerated run; the crossing yields; every vehicle type reviewed by the Art Director |
| G19 Audio and music | Mixer, spatialisation, occlusion and Doppler tests pass; ≥ 14 bird recipes and all animal recipes pass spectral checks; the cuckoo and koel bouts work; music engine offline render clean; background play with the tab hidden; auto-mute during experiments; Sound Test panel works |
| G20 Fauna and sanctuary | All required species present and behaving; feed, pet and ride flows work; satiety and welfare rules hold; flocks in the sky; lake water tests pass; no stuck or escaped animals in the 10-minute run |
| G21 Camera and drone | The three view families switch cleanly; the full body is visible in POV-with-body; feet planted; the drone model passes unit tests; the scripted tour yields a PNG and a WebM |
| G22 UI layout | Layout gate passes at all six viewports and three scales; no overlap, no clipping, no zoom needed; no dead controls |
| G23 Regression | All V1 gates G1–G14 and the 188 V1 tests still pass; manual-save-only holds; the WASD and mouse-look test passes |
| G24 Performance proxy and stability | Budgets met; no long task over 50 ms after boot; 10-minute soak under 10 % heap growth; 0 console errors; the crash watchdog is clean; real-GPU frame rate reported as unverified with the "Copy diagnostics" path documented |
| G25 Ethics, welfare, content | The B1 review passes: welfare rules, dignified patient depiction, no religious audio, no real brands, evidence-graded claims, Animal-free and Calm modes work |
| G26 Visual quality | The Art Director scores every area ≥ 8 average and no category below 6, with contact sheets committed |
| G27 Docs | All §11 deliverables exist and are accurate |

**END PROMPT**

## Notes for the person running the prompt

- **Order of value.** Milestone M1 fixes your left-menu bug first, and M2 (weather) and M3 (trees and grass) deliver most of the visible beauty. If you only have a limited budget, stop after M4 and still have the biggest wins.
- **Cost and limits.** This is a very large job (roughly the size of V1 again). V1's run hit the usage limit twice. The prompt tells the orchestrator to commit per milestone and resume stalled agents rather than restart.
- **What a test cannot tell you.** The test machine has no GPU, so real frame rates are unknown until you press **Options → Graphics → Copy diagnostics** on your own computer. Nobody can verify by test how the synthesised bird and animal sounds *sound*, so use the in-game Sound Test and tell the swarm what to change.
- **Honest limit on animal and bird sounds.** Because the game must stay one offline file with no recordings, the sounds are synthesised approximations, convincing but not identical to real recordings.
- **Respect and welfare are built in.** The prompt keeps patients depicted with dignity, forbids synthesised religious audio, avoids real brands, and gives animals welfare rules (satiety limits, the ability to walk away, an Animal-free mode).
