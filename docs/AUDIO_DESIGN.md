# ZEHN V2 — Audio design (B8, WS7.1 / 7.2 / 7.4)

## Honest limits (read first)

- **Every sound is synthesised in the browser with Web Audio.** There are no recordings, samples or audio files.
- **Bird, insect, weather and city sounds are procedural approximations.** They follow published descriptions of pitch range, contour and rhythm. They are not faithful reproductions of the species, and a birder will hear the difference. The in-game Sound Test (Options → Audio) says the same.
- **Cricket chirp rate uses Dolbear's law** (chirps/min ≈ 7.2·T(°C) − 32). The law was fitted to the snowy tree cricket. Here it is a labelled approximation, and the air temperature is a game estimate from the hour and weather.
- **Thunder delay is physical** (distance / 343 m/s). The low-pass filter that dulls distant thunder is a game approximation, not an atmospheric model.
- **Music ("ZEHN Calm") uses raga-INSPIRED scale colours** by time of day, such as Bhairav's, Yaman's or Malkauns's note sets. It is generative ambient music, **not an authentic raga performance**: it has no chalan, pakad, gamak grammar or tala.
- **No religious audio** of any kind is synthesised (no adhan, no recitation, no temple bells used as worship cues).
- **Hearing safety:** a master limiter caps peaks at −1 dBFS. "Reduce loud sounds" lowers the ceiling to −6 dBFS and attenuates the ambience, nature, animals and city buses, which carry thunder, peafowl and horns. Calm mode halves sound density.

## Mixer

`master (settings.volume) ← limiter ← comp ← buses`. The buses are music, ambience, nature, animals, player, city, ui and voice. Slider gain is perceptual, so gain = slider². Mutes and levels live in `settings.audioMix` and `settings.audioMute`. Experiment stimuli (`tone`, `noise`, `chirp`, `binaural`) bypass the mixer and the limiter, so their calibrated dB levels stay exact. World buses duck to 0 during experiments.

**Spatial sources.** `audio.spatial({bus, pos, ref, max, roll, model, outdoor, reverb, hrtf})` creates an HRTF `PannerNode` with the inverse distance model. HRTF is capped at 14 concurrent sources (equal-power beyond that, or in Calm mode). The listener follows `engine.camera` every frame. `audio.playAt(pos, bus, build, dur)` plays one-shot spatial sounds.

**Occlusion.** Outdoor buses pass through a low-pass filter. The cutoff runs from 18 kHz down to 700 Hz as the engine's interior factor goes from 0 to 1.

**Reverb zones.** Procedural convolution impulse responses: small room (RT60 0.45 s), café (0.8 s), library or hall (2.1 s), open courtyard (1.1 s). Two convolvers crossfade when the zone changes.

**Doppler.** `audio.doppler(pos, vel)` returns the frequency ratio. `source.setVelocity()` and `source.bindDoppler(param, base)` retune on every listener update. This is for M3 vehicles.

**Hidden tab.** The AudioContext suspends **only when nothing needs it**: music off and no live experiment stimulus. Otherwise it keeps running, music continues, and world beds fade out.

## World layers (src/audio/nature.js)

| Layer | Driver | Synthesis |
|---|---|---|
| Wind: low, mid, high | weather wind speed + `engine.globals.uGust` (the same gust the grass and trees use) | brown low-pass rumble, pink band-pass whoosh, white high-Q whistle (strong gusts, near structures) |
| Leaves | nearby `world.flora.trees` (deterministic ring fallback); rate follows wind | band-passed noise swells per species: neem fine, gulmohar soft, peepal flutter (13 Hz AM), bamboo or palm clacks, willow swish, cherry light |
| Rain | `weather.rain`, indoor factor | leaf hiss, paving band, roof rumble (indoors), Poisson drop clicks at 6–96 per second |
| Thunder | `weather:lightning {distance}` | delayed by distance / 343 s; brown-noise swells low-passed by distance; a crack within 1.2 km |
| Crickets | night, rain < 0.3 | 3-pulse 4.3–4.8 kHz chirps from 3 spatial crickets; rate from Dolbear's law (approximate) |
| Cicadas | day, warm (> 27 °C est.), dry | white noise band at 5.8 kHz, 96 Hz pulse AM, slow swells |
| Frogs | after rain (10 min) or wet ground; evening, night or overcast | pulsed (32 Hz) saw-wave croaks at 360–480 Hz |
| Fountain | spatial at the courtyard centre | pink band-pass and a high hiss |
| City | spatial at the nearest point beyond the wall (130 m) | low-passed brown traffic rumble |
| Footsteps | `controls.vel`, `grounded`, mode; stride 0.72 m walking, 1.15 m running | grass, paving, gravel, stone, wood or carpet; a wet splash layer; grass swish; L/R alternation and random variation |

## Birds (src/audio/birds.js)

A note is a pitch contour (log-linear breakpoints) with a harmonic spectrum (a PeriodicWave live; additive offline), FM, AM, band-limited noise (breath or rasp), and a linear attack/hold/release envelope.

The schedule (`BirdChorus`) runs on a diurnal profile: a dawn-chorus peak near 06:00, a smaller evening peak, and owlets at dusk and night. It multiplies in a weather factor: 0 in heavy rain (≥ 0.6), ×0.08 in storms or lightning, and reduced in strong wind.

**Koel and cuckoo call-and-response.** After one of the pair finishes a bout, the other answers 1.2–4 s later from a different perch at least 15 m away, during the morning and daytime.

**Fauna API.** `audio.birds.sing(species, pos)` returns `{phrase, dur, t0}` and emits `bird:call {species, pos, dur, notes}`, so beak animation can sync. `audio.birds.register(id, recipe)` adds a species, and `audio.sfx.add(id, recipe)` adds a one-shot.

### Numeric feature table

The table is generated by the offline renderer from 500 seeded phrases per species. "Documented bounds" are rounded published ranges that the tests enforce. Peak is the offline render level before distance and bus gain.

| Species | Latin | Documented f0 bounds (Hz) | Generated f0 range (Hz) | Phrase dur (s) | Notes / phrase | Peak (dBFS) | Activity profile | Call description |
|---|---|---|---|---|---|---|---|---|
| Asian koel | *Eudynamys scolopaceus* | 550–1550 | 614–1355 | 14.6–43.7 | 20–60 | -11.4 | koel | Male "ko-el": a short note then a rising whistle; bouts of 10–30 calls that accelerate and climb in pitch. |
| Common cuckoo | *Cuculus canorus* | 450–780 | 492–727 | 3.0–10.5 | 6–18 | -11.3 | cuckoo | Male "cu-ckoo": two soft hooted notes, the second about a minor-to-major third lower, repeated about once a second. |
| Rose-ringed parakeet | *Psittacula krameri* | 1600–4300 | 2090–3763 | 0.5–2.2 | 2–6 | -13.2 | day | Shrill, rasping "kee-ak" screeches, often in flight. |
| House crow | *Corvus splendens* | 380–1000 | 447–760 | 0.4–2.6 | 1–4 | -11.5 | day | Harsh, nasal "kaa-kaa", rich in harmonics with a raspy grain. |
| Common myna | *Acridotheres tristis* | 700–4000 | 713–3799 | 0.6–3.3 | 4–9 | -14.6 | day | Varied chatter: gurgles, clicks, whistles and "chuk" notes. |
| Red-vented bulbul | *Pycnonotus cafer* | 1300–3300 | 1600–2988 | 0.4–0.8 | 3–4 | -13.3 | day | Cheerful short phrase often rendered "be-care-ful". |
| Oriental magpie-robin | *Copsychus saularis* | 1500–5000 | 1615–4935 | 1.2–3.9 | 6–12 | -13.7 | day | Rich, varied whistled song with glides and short trills. |
| House sparrow | *Passer domesticus* | 2400–5300 | 2852–4132 | 0.5–2.3 | 3–9 | -15.1 | day | Repeated "cheep" chirps, a broad chevron around 3–4 kHz. |
| Laughing dove | *Spilopelia senegalensis* | 300–650 | 388–543 | 1.0–1.8 | 5–7 | -13.6 | day | Soft, bubbling "oo-oo-oo-oo-oo", rising then falling. |
| Eurasian hoopoe | *Upupa epops* | 380–660 | 456–560 | 2.8–6.8 | 4–12 | -13.1 | day | Low, soft "oop-oop-oop" in groups of 2–4. |
| Indian peafowl | *Pavo cristatus* | 480–1250 | 620–1085 | 2.2–7.1 | 4–10 | -10.5 | day | Loud, far-carrying "may-awe", repeated a few times (attenuated by Reduce loud sounds). |
| Spotted owlet | *Athene brama* | 850–2300 | 1150–1980 | 0.7–2.2 | 6–14 | -14.3 | owl | Harsh, excited chattering "chirurr-chirurr", mostly at dusk and night. |
| Black kite | *Milvus migrans* | 1500–3100 | 1742–2699 | 0.9–1.3 | 9–15 | -13.8 | day | Whistling "ewe-wir-r-r-r": a long note then a falling trill. |
| Rock pigeon | *Columba livia* | 170–460 | 250–377 | 1.4–5.3 | 2–6 | -12.6 | day | Low, throaty "oo-roo-oo" coo. |
| Greater flamingo | *Phoenicopterus roseus* | 430–1150 | 540–860 | 0.9–2.8 | 3–6 | -12.9 | water (lake / fauna only) | Goose-like honking and gabbling (water birds; heard near the lake). |
| Swan | *Cygnus sp. (whooper-like)* | 280–820 | 368–594 | 1.1–3.5 | 2–4 | -14.0 | water (lake / fauna only) | Bugle-like "whoop" honks (water birds; heard near the lake). |

Tests (`test/birds.test.js`) check the following for every species and 20 seeds:

- The fundamental, including FM depth, stays inside the bounds.
- Duration stays inside the bounds.
- Envelopes start and end at 0, with attack + release ≤ note length.
- Note gain is ≤ 0.4.
- The render has no NaN, a peak below −1 dBFS and |DC| < 0.01.
- For tonal notes, the zero-crossing pitch falls within ±25 % of the bounds.
- The koel bout has 10–30 calls, accelerates and climbs. Each cuckoo interval ratio is 0.77–0.86.
- Dawn, owl, storm and heavy-rain activity follow the rules above. A simulated dawn hour yields at least 10 species, including both signature birds.

## Music — "ZEHN Calm" (src/audio/music.js, src/audio/musictheory.js)

- **Default and controls.** Off by default. `U` toggles it. Options → Audio has on/off, mood, volume and a sleep timer (15–90 min; the last quarter fades out, then the music stops).
- **Moods.** Calm, Focus, Sleep and Nature (Nature adds a soft stream texture). The tempo feel is 50–70 bpm, with free-tempo drift of ±6 %.
- **Instruments.**
  - pad: 2 detuned saws per voice through a slow low-pass sweep
  - felt-piano-like: sine plus partials with a felt "thump"
  - bansuri-like flute: scoop, delayed vibrato and breath noise
  - tanpura-like drone: Karplus–Strong with a jawari-style buzz, in a Pa–Sa'–Sa'–Sa pattern
  - glass bells: inharmonic partials
- **Scales by hour.** dawn (Bhairav-inspired), morning (Bhupali-like pentatonic), midday (Sarang-like), golden hour (Yaman-inspired Lydian), evening (Kafi-like Dorian), night (Malkauns-like pentatonic), sleep (minor pentatonic).
- **Melody.** A first-order Markov chain over scale degrees (stepwise-weighted, pulled toward resting degrees), driven by a seeded RNG. Phrases end on a resting degree and are followed by breaths. Rain makes the music lighter; golden hour makes it warmer.
- **Auto-mute.** `exp:start` mutes and `exp:complete`/`exp:withdrawn` resume. A clinic session (`clinic.active` or `client:turn`) mutes until `client:session:end`. Scheduling pauses while muted, so the score resumes where it stopped. The service emits `music:state`.
- **Background play.** The scheduler runs on its own timer with a 2.5 s look-ahead (4 s when the tab is hidden), so music keeps playing in a background tab.
- **Tests** (`test/music.test.js`):
  - scale sets and labels never claim authenticity
  - Markov rows are distributions
  - cadences and determinism
  - mood adjustments and the sleep fade
  - Karplus–Strong output is finite, has no DC and decays
  - a 10-minute plan per mood has summed overlap peak < −1 dBFS, no periodic melodic loop, and a median inter-onset of 0.6–4 s

## Sound Test

Options → Audio → Sound Test lists every bird (with its Latin name, description and Hz range), every weather, insect, water, city, leaf and footstep recipe, each music instrument, and each mood. Each has a ▶ button. A live log-frequency spectrogram (100 Hz–11 kHz) reads an AnalyserNode on the master. Meaningful sounds raise captions (`caption` bus events, when `settings.captions` is on).

## Not yet done

- Spectrogram PNGs in `docs/audio/` (WS7.5) are not generated yet.
- Animal recipes (WS7.3) arrive in M7 through `audio.sfx.add` and `audio.birds.register`.
- Lake water beds wait for the lake (M7).
