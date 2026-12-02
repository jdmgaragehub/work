'use strict';
/**
 * Weather model (B2, pure — no THREE/DOM): the 11 presets, parameter interpolation, wetness dynamics,
 * thunder delay and a photosensitivity-safe lightning flash limiter.
 *
 * The sky is three independent axes: CLOCK (hour + day of year), CONDITION (cloud/rain/fog numbers)
 * and WIND (speed, direction, gustiness). A preset sets all three.
 *
 *   PRESETS[id] · PRESET_ORDER · resolve(id, opts) → full params (hour computed from the target sun elevation)
 *   lerpParams(a, b, s) → params (s in 0..1; smooth, bounded, angle-aware for hour/direction)
 *   ease(t) — smootherstep · stepWetness(w, rain, target, dt) · thunderDelay(distance) = d / 343 s
 *   createFlashLimiter({ maxPerSecond = 3 }) → { allow(nowMs) → bool, count(nowMs) }
 *   createLightning(seed) → { step(dtSec, nowMs, rate, photosafe) → [strike events] }
 *   MOOD_TO_PRESET / moodForPreset(id) — legacy 'day' | 'dusk' | 'night' aliases
 */
const solar = require('./solar.js');

const SPEED_OF_SOUND = 343;
const DEFAULT_DOY = 106; // mid April — warm, clear season at 25.4° N
const DEFAULT_YEAR = 2024; // a waxing half moon stands in the west-north-west late in the evening

// Numeric parameters. All bounded; NUM_BOUNDS gives [min, max].
const NUM_BOUNDS = {
  cloudCover: [0, 1], cloudType: [0, 1], cloudDark: [0, 1], anvil: [0, 1], cirrus: [0, 1],
  rain: [0, 1], fog: [0, 1], mist: [0, 1], turbidity: [1, 10], windSpeed: [0, 30], gustiness: [0, 1],
  lightning: [0, 1], wetness: [0, 1], dew: [0, 1], cloudSpeed: [0, 4], dayOfYear: [1, 365],
};
const ANGLES = { hour: 24, windDir: 360 };

/**
 * sun: { elev, half } — the hour is solved so the sun sits at that elevation (am/pm) on DEFAULT_DOY.
 * Ranges follow the spec: morning 15–25°, dawn −6..+2°, golden 3–10°, evening = blue hour.
 */
const PRESETS = {
  clear_noon: { label: 'Clear Noon', icon: '☀️', key: 'noon', condition: 'fair', sun: { hour: 12.6 }, cloudCover: 0.32, cloudType: 0.05, cloudDark: 0, anvil: 0, cirrus: 0.25, rain: 0, fog: 0.08, mist: 0, turbidity: 2.2, windSpeed: 3, windDir: 225, gustiness: 0.3, lightning: 0, wetness: 0, dew: 0, cloudSpeed: 1 },
  morning: { label: 'Morning', icon: '🌤️', key: 'morning', condition: 'fair', sun: { elev: 20, half: 'am' }, cloudCover: 0.28, cloudType: 0.05, cloudDark: 0, anvil: 0, cirrus: 0.4, rain: 0, fog: 0.22, mist: 0.15, turbidity: 3.2, windSpeed: 1.6, windDir: 200, gustiness: 0.2, lightning: 0, wetness: 0.05, dew: 0.8, cloudSpeed: 0.6 },
  dawn: { label: 'Dawn', icon: '🌅', key: 'dawn', condition: 'clear', sun: { elev: -1.8, half: 'am' }, cloudCover: 0.2, cloudType: 0.15, cloudDark: 0, anvil: 0, cirrus: 0.55, rain: 0, fog: 0.3, mist: 0.55, turbidity: 3.0, windSpeed: 0.8, windDir: 180, gustiness: 0.1, lightning: 0, wetness: 0.08, dew: 1, cloudSpeed: 0.4 },
  windy_sunlight: { label: 'Windy Sunlight', icon: '🌬️', key: 'windy', condition: 'fair', sun: { hour: 13.6 }, cloudCover: 0.45, cloudType: 0, cloudDark: 0.05, anvil: 0, cirrus: 0.15, rain: 0, fog: 0.04, mist: 0, turbidity: 1.8, windSpeed: 11, windDir: 250, gustiness: 0.85, lightning: 0, wetness: 0, dew: 0, cloudSpeed: 3.2 },
  golden_hour: { label: 'Golden Hour', icon: '🌇', key: 'golden', condition: 'fair', sun: { elev: 6, half: 'pm' }, cloudCover: 0.3, cloudType: 0.1, cloudDark: 0, anvil: 0, cirrus: 0.5, rain: 0, fog: 0.16, mist: 0, turbidity: 3.6, windSpeed: 2.2, windDir: 235, gustiness: 0.25, lightning: 0, wetness: 0, dew: 0, cloudSpeed: 0.7 },
  evening: { label: 'Evening', icon: '🌆', key: 'evening', condition: 'clear', sun: { elev: -4.5, half: 'pm' }, cloudCover: 0.22, cloudType: 0.2, cloudDark: 0, anvil: 0, cirrus: 0.45, rain: 0, fog: 0.14, mist: 0.1, turbidity: 3.0, windSpeed: 1.4, windDir: 220, gustiness: 0.15, lightning: 0, wetness: 0, dew: 0.2, cloudSpeed: 0.5 },
  night: { label: 'Night', icon: '🌙', key: 'night', condition: 'clear', sun: { hour: 23.0 }, cloudCover: 0.12, cloudType: 0.1, cloudDark: 0, anvil: 0, cirrus: 0.2, rain: 0, fog: 0.1, mist: 0.15, turbidity: 2.0, windSpeed: 1.0, windDir: 200, gustiness: 0.1, lightning: 0, wetness: 0, dew: 0.4, cloudSpeed: 0.4 },
  rainy: { label: 'Rainy', icon: '🌧️', key: 'rain', condition: 'rain', sun: { hour: 11.2 }, cloudCover: 0.97, cloudType: 0.85, cloudDark: 0.45, anvil: 0, cirrus: 0, rain: 0.65, fog: 0.5, mist: 0.3, turbidity: 6, windSpeed: 4.5, windDir: 210, gustiness: 0.35, lightning: 0, wetness: 0.85, dew: 0, cloudSpeed: 1.2 },
  stormy: { label: 'Stormy', icon: '⛈️', key: 'storm', condition: 'storm', sun: { hour: 16.4 }, cloudCover: 1, cloudType: 0.55, cloudDark: 0.95, anvil: 1, cirrus: 0, rain: 1, fog: 0.55, mist: 0.2, turbidity: 7, windSpeed: 14, windDir: 240, gustiness: 0.9, lightning: 0.75, wetness: 1, dew: 0, cloudSpeed: 2.6 },
  overcast: { label: 'Overcast', icon: '☁️', key: 'overcast', condition: 'overcast', sun: { hour: 12.9 }, cloudCover: 0.92, cloudType: 0.9, cloudDark: 0.25, anvil: 0, cirrus: 0, rain: 0, fog: 0.3, mist: 0.05, turbidity: 4.5, windSpeed: 3.5, windDir: 230, gustiness: 0.3, lightning: 0, wetness: 0.1, dew: 0, cloudSpeed: 0.9 },
  misty_morning: { label: 'Misty Morning', icon: '🌫️', key: 'mist', condition: 'mist', sun: { elev: 7, half: 'am' }, cloudCover: 0.4, cloudType: 0.7, cloudDark: 0.05, anvil: 0, cirrus: 0.2, rain: 0, fog: 0.85, mist: 1, turbidity: 6, windSpeed: 0.5, windDir: 180, gustiness: 0.05, lightning: 0, wetness: 0.25, dew: 1, cloudSpeed: 0.25 },
};
// Order shown on the wheel and used by [ / ] (spec order first, then the extra three).
const PRESET_ORDER = ['morning', 'dawn', 'windy_sunlight', 'golden_hour', 'evening', 'night', 'rainy', 'stormy', 'clear_noon', 'overcast', 'misty_morning'];
const MOOD_TO_PRESET = { day: 'clear_noon', dusk: 'evening', night: 'night' };
const N_CYCLE = ['clear_noon', 'evening', 'night'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const _hourCache = new Map();
function presetHour(id, dayOfYear) {
  const p = PRESETS[id]; if (!p) return 12;
  if (p.sun.hour != null) return p.sun.hour;
  const doy = dayOfYear || DEFAULT_DOY, k = id + ':' + doy;
  if (!_hourCache.has(k)) _hourCache.set(k, solar.hourForElevation(p.sun.elev, p.sun.half, { year: DEFAULT_YEAR, dayOfYear: doy }));
  return _hourCache.get(k);
}

/** Full numeric parameter set for a preset (plus id/condition). */
function resolve(id, opts) {
  const p = PRESETS[id] || PRESETS.clear_noon;
  opts = opts || {};
  const doy = opts.dayOfYear || DEFAULT_DOY;
  const out = { id: PRESETS[id] ? id : 'clear_noon', condition: p.condition, hour: presetHour(PRESETS[id] ? id : 'clear_noon', doy), dayOfYear: doy };
  for (const k of Object.keys(NUM_BOUNDS)) if (k !== 'dayOfYear') out[k] = p[k] == null ? 0 : p[k];
  out.windDir = p.windDir;
  return out;
}

/** Smootherstep easing (C2), monotonic on [0, 1]. */
function ease(t) { t = clamp(fin(t, 0), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }

function lerpAngle(a, b, s, period) {
  let d = ((b - a) % period + period * 1.5) % period - period / 2;
  return ((a + d * s) % period + period) % period;
}

/** Interpolate two parameter sets. s ∈ [0,1] (caller applies easing). Output is bounded and finite. */
function lerpParams(a, b, s) {
  s = clamp(fin(s, 0), 0, 1);
  const out = { id: s < 0.5 ? a.id : b.id, condition: s < 0.5 ? a.condition : b.condition };
  for (const k of Object.keys(NUM_BOUNDS)) {
    const [lo, hi] = NUM_BOUNDS[k];
    const va = clamp(fin(a[k], lo), lo, hi), vb = clamp(fin(b[k], lo), lo, hi);
    out[k] = clamp(va + (vb - va) * s, lo, hi);
  }
  for (const k of Object.keys(ANGLES)) out[k] = lerpAngle(fin(a[k], 0), fin(b[k], 0), s, ANGLES[k]);
  return out;
}

/** Surface wetness dynamics: wets quickly under rain, dries slowly toward the preset's base wetness. */
function stepWetness(w, rain, target, dt) {
  w = clamp(fin(w, 0), 0, 1); rain = clamp(fin(rain, 0), 0, 1); target = clamp(fin(target, 0), 0, 1); dt = Math.max(0, fin(dt, 0));
  const goal = Math.max(target, rain > 0.02 ? Math.min(1, 0.4 + rain) : 0);
  const rate = goal > w ? 0.08 + 0.25 * rain : 0.025; // per second
  return clamp(w + (goal - w) * (1 - Math.exp(-rate * dt)), 0, 1);
}

function thunderDelay(distanceM) { return Math.max(0, fin(distanceM, 0)) / SPEED_OF_SOUND; }

/** Sliding-window limiter: never more than maxPerSecond flashes within any 1000 ms window (WCAG 2.3.1). */
function createFlashLimiter(o) {
  const max = Math.max(1, Math.min(3, (o && o.maxPerSecond) || 3));
  const times = [];
  return {
    max,
    allow(now) {
      while (times.length && now - times[0] >= 1000) times.shift();
      if (times.length >= max) return false;
      times.push(now); return true;
    },
    count(now) { while (times.length && now - times[0] >= 1000) times.shift(); return times.length; },
  };
}

function rng32(seed) {
  let s = 0; const str = String(seed); for (let i = 0; i < str.length; i++) s = (Math.imul(s, 31) + str.charCodeAt(i)) | 0;
  s = s || 0x9e3779b9;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };
}

/**
 * Lightning scheduler. step() returns strike events {x, z, distance, strength, flashes: [delayMs...], soft}.
 * rate 0..1 → mean interval 22 s … 5 s. Each strike is a double (sometimes triple) flicker; every flicker
 * passes the flash limiter, so the stream never exceeds 3 flashes/s. Photosafe: one soft glow, ≥ 4 s apart.
 */
function createLightning(seed) {
  const rnd = rng32(seed == null ? 'lightning' : seed);
  const limiter = createFlashLimiter({ maxPerSecond: 3 });
  let timer = 3 + rnd() * 4, lastSoft = -1e9;
  return {
    limiter,
    step(dt, now, rate, photosafe) {
      rate = clamp(fin(rate, 0), 0, 1);
      if (rate <= 0) { timer = Math.max(timer, 2); return []; }
      timer -= Math.max(0, fin(dt, 0));
      if (timer > 0) return [];
      timer = (22 - 17 * rate) * (0.4 + rnd() * 1.2);
      const ang = rnd() * Math.PI * 2, distance = 350 + rnd() * rnd() * 4200;
      const ev = { x: Math.cos(ang) * distance, z: Math.sin(ang) * distance, distance, strength: clamp(1.25 - distance / 5000, 0.2, 1), flashes: [], soft: !!photosafe };
      if (photosafe) {
        if (now - lastSoft < 4000) return [];
        lastSoft = now; ev.flashes = [0];
        return [ev];
      }
      const n = rnd() < 0.35 ? 3 : 2;
      let t = 0;
      for (let i = 0; i < n; i++) {
        if (limiter.allow(now + t)) ev.flashes.push(t);
        t += 340 + rnd() * 160; // ≥ 340 ms apart → ≤ 3 per second by construction too
      }
      return ev.flashes.length ? [ev] : [];
    },
  };
}

function moodForPreset(id) {
  if (id === 'night') return 'night';
  if (id === 'evening' || id === 'dawn' || id === 'stormy') return 'dusk';
  return 'day';
}
/** Lamps/windows on? */
function lampsOn(params) {
  const h = fin(params.hour, 12);
  const dark = h < 6.2 || h > 18.6;
  return dark || fin(params.cloudDark, 0) > 0.7;
}

module.exports = {
  PRESETS, PRESET_ORDER, MOOD_TO_PRESET, N_CYCLE, NUM_BOUNDS, ANGLES, DEFAULT_DOY, DEFAULT_YEAR, SPEED_OF_SOUND,
  presetHour, resolve, ease, lerpAngle, lerpParams, stepWetness, thunderDelay, createFlashLimiter, createLightning, moodForPreset, lampsOn,
};
