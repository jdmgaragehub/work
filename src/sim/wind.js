'use strict';
/**
 * Wind field (B2, pure — no THREE/DOM). Mean wind + advected gust noise, shared by CPU users (drone,
 * flags, animals, audio) and mirrored to shaders through engine.globals (uWindDir/uWindSpeed/uGust).
 *
 *   const w = createWind(seed);
 *   w.set({ speed (m/s), dirDeg, gustiness (0..1) })   // dirDeg: meteorological FROM direction, clockwise from N
 *   w.sample(x, z, t) → { x, z, speed, gust }            // x/z: flow velocity (m/s) in world axes (x = E, −z = N)
 *   w.state → { speed, dirDeg, gustiness, dirX, dirZ }   // dirX/dirZ: unit flow direction (where the air goes)
 *   beaufort(speed) / speedForBeaufort(b)
 * Gusts are 3-octave value noise advected with the mean flow (so gust fronts visibly travel across a
 * lawn) and evolving slowly in time; gust ∈ [0, 1]. speed = mean · (1 + gustiness · (1.6·gust − 0.5)), never < 0.
 */

function hash32(n) {
  n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15;
  return (n >>> 0) / 4294967296;
}
function seedInt(seed) {
  const s = String(seed == null ? 'wind' : seed); let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function makeNoise3(seed) {
  const S = seedInt(seed);
  const lat = (x, y, z) => hash32((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ S) | 0);
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(lat(xi, yi, zi), lat(xi + 1, yi, zi), xf), l(lat(xi, yi + 1, zi), lat(xi + 1, yi + 1, zi), xf), yf),
      l(l(lat(xi, yi, zi + 1), lat(xi + 1, yi, zi + 1), xf), l(lat(xi, yi + 1, zi + 1), lat(xi + 1, yi + 1, zi + 1), xf), yf), zf);
  };
}

const BEAUFORT = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
function beaufort(speed) { let b = 0; while (b < BEAUFORT.length && speed >= BEAUFORT[b]) b++; return b; }
function speedForBeaufort(b) { b = Math.max(0, Math.min(12, b)); return b === 0 ? 0.15 : (BEAUFORT[b - 1] + (BEAUFORT[b] || BEAUFORT[b - 1] + 4)) / 2; }

function createWind(seed) {
  const noise = makeNoise3(seed);
  const state = { speed: 2, dirDeg: 225, gustiness: 0.3, dirX: 0, dirZ: 0 };
  const upd = () => {
    const a = (state.dirDeg + 180) * Math.PI / 180; // flow goes opposite to the FROM direction
    state.dirX = Math.sin(a); state.dirZ = -Math.cos(a);
  };
  upd();
  const fin = (v, d) => (Number.isFinite(+v) ? +v : d);
  function set(o) {
    o = o || {};
    if (o.speed != null) state.speed = Math.max(0, Math.min(40, fin(o.speed, state.speed)));
    if (o.dirDeg != null) state.dirDeg = ((fin(o.dirDeg, state.dirDeg) % 360) + 360) % 360;
    if (o.gustiness != null) state.gustiness = Math.max(0, Math.min(1, fin(o.gustiness, state.gustiness)));
    upd();
    return api;
  }
  /** Gust strength 0..1 at a point: noise advected with the mean flow. */
  function gustAt(x, z, t) {
    const sp = Math.max(0.5, state.speed);
    // advect: sample the field at the upstream position
    const ax = x - state.dirX * sp * t, az = z - state.dirZ * sp * t;
    const sc = 1 / 38; // gust fronts ~40 m across
    let g = 0, amp = 0.55, f = 1, tot = 0;
    for (let o = 0; o < 3; o++) { g += amp * noise(ax * sc * f, az * sc * f * 1.7, t * 0.07 * f + o * 17.3); tot += amp; amp *= 0.5; f *= 2.1; }
    g /= tot;
    // sharpen into discrete gust fronts
    const k = Math.max(0, Math.min(1, (g - 0.42) / 0.38));
    return k * k * (3 - 2 * k);
  }
  function sample(x, z, t) {
    x = fin(x, 0); z = fin(z, 0); t = fin(t, 0);
    const gust = gustAt(x, z, t);
    const speed = Math.max(0, state.speed * (1 + state.gustiness * (1.6 * gust - 0.5)));
    // slight veer in gusts
    const veer = (gust - 0.5) * 0.35 * state.gustiness;
    const cx = state.dirX * Math.cos(veer) - state.dirZ * Math.sin(veer), cz = state.dirX * Math.sin(veer) + state.dirZ * Math.cos(veer);
    return { x: cx * speed, z: cz * speed, speed, gust };
  }
  const api = { set, sample, gustAt, state, beaufort: () => beaufort(state.speed) };
  return api;
}

module.exports = { createWind, beaufort, speedForBeaufort, makeNoise3 };
