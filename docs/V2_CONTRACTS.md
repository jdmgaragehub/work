# ZEHN V2 — Shared contracts (B0)

Read with `docs/ZEHN_V2_MODIFICATION_PROMPT.md` (the spec), `docs/ARCHITECTURE.md` and `docs/WORLD_API.md` (V1 contracts, still valid).

## Engine globals (src/engine/renderer.js)
`engine.globals` — shared uniform objects. **Reference these objects directly** in every wind- or weather-aware shader (do not copy values):
`uTime` (s), `uWindDir` (Vector2, unit, XZ), `uWindSpeed` (m/s), `uGust` (0..1 current gust strength), `uWet` (0..1 surface wetness), `uDaylight` (0..1), `uCamPos` (Vector3).
Owner of the values: the weather service (B2) writes `uWindDir/uWindSpeed/uGust/uWet/uDaylight` each frame; the engine writes `uTime/uCamPos`.
Patch existing materials with `onBeforeCompile` and keep a `customProgramCacheKey` so variants compile once.

## Wind (src/sim/wind.js — pure, no THREE/DOM)
`createWind(seed)` → `{ set({speed, dirDeg, gustiness}), sample(x, z, t) → {x, z, speed, gust}, state }`.
CPU users: drone drift, flags, animals, audio. GPU users read `engine.globals`.

## Weather (sim.services.weather — B2)
Presets: `clear_noon` (default), `morning`, `dawn`, `windy_sunlight`, `golden_hour`, `evening`, `night`, `rainy`, `stormy`, `overcast`, `misty_morning`.
API: `set(id, {duration, instant})`, `get() → state`, `cycle(±1)`, `setClock(hour)`, `autoCycle(speedOrFalse)`, `presets()`.
State: `{ id, hour, condition, cloudCover, rain (0..1), fog, wind:{speed, dirDeg, gustiness}, wetness, lightning (bool), sunElevDeg, moonPhase }`.
Events: `weather:change {id, state}` (start of a transition), `weather:lightning {x, z, distance, strength}`.
`sim.state.weather` holds `{id, hour}` (persisted only by manual Save). Legacy `engine.setTimeOfDay('day'|'dusk'|'night')` maps to clear_noon / evening / night.
World hook: `world.setWeather(state)` is called on change; zone handles may implement `setWeather(state)` (lamps, windows, NPC shelter).

## Flora (B3)
`require('src/world/flora/index.js').buildFlora(sim, engine, world)` called from main after `buildWorld`. Use `world.onPath(x, z, margin)`, `world.inZone(x, z, margin)`, `world.colliders`, `world.pathEnds`, `world.ringRadius`. Expose `world.flora = { trees: [{x, z, species, height}], perches: [Vector3...], update(dt, t), setWeather(state), dispose() }` — perches are used by audio birds and fauna birds. Grass exposes `world.flora.trample(x, z, radius, strength)` so the player, animals and drone can flatten grass.

## Options menu (src/ui/options.js — B0)
`sim.services.options.addTab(id, title, render(container, sim), order)`; built-in tabs: graphics (10), access (80), controls (90). Audio tab is order 30, weather tab order 20, camera 40, gameplay 50.
HUD: append compact buttons to `sim.services.ui.hud.tools` (a container in the bottom bar) — keep each button an icon + short label (`.modebtn` with `.mi` icon and `.ml` label spans); the layout gate (`node e2e/layout.mjs`) must stay green.

## Audio (sim.services.audio — B8)
Keep V1 API (`tone`, `noise`, `chirp`, `ui`, `ambience`, `duck`). Add buses `music, ambience, nature, animals, player, city, ui, voice`; `audio.spatial(opts) → source {setPosition(x,y,z), play..., stop}`; listener follows the camera each frame. Music: `sim.services.music` (`play(mood)`, `stop()`, `setVolume()`), off by default, auto-mutes on `exp:start` and clinic sessions, resumes on `exp:complete`.

## Keys
In use: 1–7, E, Tab, T, M, F1, P, N, Esc, F, H, J, C, Shift, Space, Q, Z, O (options). Reserved for V2: G (weather wheel), [ ] (prev/next weather), V (camera view), U (music). Add new keys in `src/engine/input.js` ACTION_KEYS and in `src/ui/options.js` KEYMAP; `test/keymap.test.js` asserts no duplicates.

## Events added in V2
`weather:change`, `weather:lightning`, `area:enter`, `gate:checkin`, `gate:checkout`, `animal:fed`, `animal:petted`, `camera:view`, `drone:state`, `music:state`, `options:open`, `layout:overflow`.

## Rules for every agent
- Never break V1: `npm test` green, `npm run build` OK, no console errors at boot (`node /tmp/.../boot.cjs`-style smoke), `node e2e/layout.mjs` green.
- Isolate your subsystem: construct inside try/catch in main.js (`tryService`), never throw into the frame loop, `dispose()` everything.
- Time-slice heavy generation (yield to the event loop every ~30 ms) and report boot progress via `window.__bootProgress` steps only through main.js.
- Seeded RNG (`sim.rng.fork('name')` or `new Rng(seed + ':name')`). No network, no external assets. Original names only (no real brands).
- Only edit the files you own; ask the orchestrator for changes elsewhere.

## Layout V2 (src/world/layout.js — B0, done)
- Inner campus unchanged (ring R = 78, V1 zones). **New outer perimeter wall at `WALL_RADIUS = 240`**; the V1 wall at 116 m becomes a low garden boundary with wide openings (B4).
- New zones (`V2_ZONES`, also in `ZONES`): `gatehouse` (0,226; main entry + reception, faces south to the road), `exitgate` (226,0; faces east), `grove` (-165,40; 120 m — Forest Garden & Mini Zoo), `cafe` (120,145), `pavilion` (150,-120), `readgarden` (-120,160). Entrances of grove/cafe/pavilion/readgarden face the campus centre; `entry(id)` gives a standing point outside the entrance.
- `zoneAt(x,z)` returns new zone ids, `'district'` beyond the wall, else V1 zones. `DISTRICT.bounds`, `ROADS` (polylines with lanes/width/median), `ROUNDABOUT` (0,330 r18) define the outside area; B4 builds geometry from them, B5 drives traffic on them (same data → they always line up).
- Flora's far tree belt (radius 150–260) overlaps new zones/roads: B4/B7 call `world.flora.clearArea(x, z, r)` for footprints, roads and the lake.

## Habitats (B7 writes, B6 reads)
`world.habitats = { lake: {center:[x,z], radius, waterY}, deerMeadow, aviary, dogGarden, catGarden, petting, paddock, wetland: {center:[x,z], radius, fence?:bool}, trail: [[x,z],...], shelters: [[x,z],...] }`. If absent, B6 derives defaults around `ZONES.grove.center`. Water: `world.water = { heightAt(x,z,t), ripple(x,z,strength) }`.

## Fauna (B6)
`sim.services.fauna = { animals:[...], spawn(speciesId, habitatId, n), nearest(pos, maxDist) → animal, interact(animal, 'feed'|'pet'|'ride'|'info'), setEnabled(bool) }`; events `animal:fed {species, id}`, `animal:petted {species, id}`, `animal:ride {id, on}`. Respects `settings.animalFree` and `settings.calmMode`. Bird calls: `sim.services.audio.birds.sing(species, pos)`; animal sounds via `sim.services.audio.spatial()`/`playAt()`.

## Areas & gates (B4)
`sim.services.areas = { current, set(area), on }`, event `area:enter {area:'campus'|'district'|<interior>}`; `gate:checkin {role, name?}`, `gate:checkout {}`. The exit flow reminds the player to Save and never saves automatically.
