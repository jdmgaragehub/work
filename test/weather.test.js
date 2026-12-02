'use strict';
/** B2: weather model, wind field, sky model reference integral, photosafe lightning, thunder delay. */
const test = require('node:test');
const assert = require('node:assert/strict');
const wm = require('../src/sim/weathermodel.js');
const { createWind, beaufort } = require('../src/sim/wind.js');
const { createSkyModel, skyViewUV, skyViewElev, kelvinToRGB } = require('../src/sim/skymodel.js');
const solar = require('../src/sim/solar.js');

const REQUIRED = ['clear_noon', 'morning', 'dawn', 'windy_sunlight', 'golden_hour', 'evening', 'night', 'rainy', 'stormy', 'overcast', 'misty_morning'];
const elevOf = (id) => solar.solarPosition({ year: wm.DEFAULT_YEAR, dayOfYear: wm.DEFAULT_DOY, hour: wm.resolve(id).hour }).elevation;

test('all 11 presets exist, are ordered, and resolve to finite bounded parameters', () => {
  assert.deepEqual([...wm.PRESET_ORDER].sort(), [...REQUIRED].sort());
  for (const id of REQUIRED) {
    const p = wm.resolve(id);
    assert.equal(p.id, id);
    for (const [k, [lo, hi]] of Object.entries(wm.NUM_BOUNDS)) assert.ok(Number.isFinite(p[k]) && p[k] >= lo && p[k] <= hi, `${id}.${k}=${p[k]}`);
    assert.ok(p.hour >= 0 && p.hour < 24);
    assert.ok(wm.PRESETS[id].label && wm.PRESETS[id].icon);
  }
});

test('preset sun elevations match the spec ranges', () => {
  const e = (id) => elevOf(id);
  assert.ok(e('morning') >= 15 && e('morning') <= 25, 'morning ' + e('morning'));
  assert.ok(e('dawn') >= -6 && e('dawn') <= 2, 'dawn ' + e('dawn'));
  assert.ok(e('golden_hour') >= 3 && e('golden_hour') <= 10, 'golden ' + e('golden_hour'));
  assert.ok(e('evening') < 0 && e('evening') > -8, 'evening (blue hour) ' + e('evening'));
  assert.ok(e('night') < -18, 'night ' + e('night'));
  assert.ok(e('clear_noon') > 55, 'noon ' + e('clear_noon'));
  assert.ok(wm.resolve('dawn').hour < 12 && wm.resolve('golden_hour').hour > 12);
});

test('only rain and storm presets rain; storm has lightning; wetness follows rain', () => {
  for (const id of REQUIRED) {
    const p = wm.resolve(id);
    assert.equal(p.rain > 0, id === 'rainy' || id === 'stormy', id);
    assert.equal(p.lightning > 0, id === 'stormy', id);
  }
  assert.ok(wm.resolve('stormy').wetness > wm.resolve('rainy').wetness - 1e-9 && wm.resolve('rainy').wetness > 0.5);
});

test('interpolation is monotonic, bounded and NaN-free between every pair of presets', () => {
  for (const a of REQUIRED) for (const b of REQUIRED) {
    const A = wm.resolve(a), B = wm.resolve(b);
    let prev = null;
    for (let i = 0; i <= 20; i++) {
      const s = wm.ease(i / 20), p = wm.lerpParams(A, B, s);
      for (const [k, [lo, hi]] of Object.entries(wm.NUM_BOUNDS)) {
        assert.ok(Number.isFinite(p[k]) && p[k] >= lo - 1e-12 && p[k] <= hi + 1e-12, `${a}->${b} ${k}`);
        if (prev) {
          const d = B[k] - A[k];
          if (d > 0) assert.ok(p[k] >= prev[k] - 1e-12, `${a}->${b} ${k} not monotonic`);
          if (d < 0) assert.ok(p[k] <= prev[k] + 1e-12, `${a}->${b} ${k} not monotonic`);
        }
      }
      assert.ok(Number.isFinite(p.hour) && p.hour >= 0 && p.hour < 24);
      assert.ok(Number.isFinite(p.windDir) && p.windDir >= 0 && p.windDir < 360);
      prev = p;
    }
    const end = wm.lerpParams(A, B, 1);
    for (const k of Object.keys(wm.NUM_BOUNDS)) assert.ok(Math.abs(end[k] - B[k]) < 1e-9);
  }
  // garbage in → bounded out
  const bad = wm.lerpParams({ rain: NaN, hour: Infinity }, { rain: 7, hour: -3 }, NaN);
  for (const k of Object.keys(wm.NUM_BOUNDS)) assert.ok(Number.isFinite(bad[k]));
});

test('hour and wind direction take the short way round', () => {
  const p = wm.lerpParams({ hour: 23, windDir: 350 }, { hour: 1, windDir: 10 }, 0.5);
  assert.ok(Math.abs(p.hour - 0) < 1e-9 || Math.abs(p.hour - 24) < 1e-9);
  assert.ok(Math.abs(p.windDir) < 1e-9 || Math.abs(p.windDir - 360) < 1e-9);
  assert.equal(wm.ease(0), 0); assert.equal(wm.ease(1), 1);
  for (let i = 1; i <= 100; i++) assert.ok(wm.ease(i / 100) >= wm.ease((i - 1) / 100));
});

test('wetness rises under rain and dries afterwards, bounded', () => {
  let w = 0;
  for (let i = 0; i < 60; i++) w = wm.stepWetness(w, 1, 1, 0.5);
  assert.ok(w > 0.9, 'wets ' + w);
  const wet = w;
  for (let i = 0; i < 60; i++) w = wm.stepWetness(w, 0, 0, 0.5);
  assert.ok(w < wet && w >= 0, 'dries');
  assert.ok(Number.isFinite(wm.stepWetness(NaN, NaN, NaN, NaN)));
});

test('thunder delay = distance / 343 m/s', () => {
  assert.equal(wm.thunderDelay(343), 1);
  assert.ok(Math.abs(wm.thunderDelay(1715) - 5) < 1e-12);
  assert.equal(wm.thunderDelay(-5), 0);
});

test('photosafe: the flash limiter never allows more than 3 flashes in any 1 s window', () => {
  const lim = wm.createFlashLimiter({ maxPerSecond: 3 });
  const allowed = [];
  for (let t = 0; t < 10000; t += 37) if (lim.allow(t)) allowed.push(t);
  for (let i = 3; i < allowed.length; i++) assert.ok(allowed[i] - allowed[i - 3] >= 1000, 'window violated');
  assert.equal(wm.createFlashLimiter({ maxPerSecond: 99 }).max, 3);
  // The storm scheduler at maximum rate stays within the cap, and photosafe glows are ≥ 4 s apart.
  for (const photosafe of [false, true]) {
    const L = wm.createLightning('t' + photosafe);
    const flashes = [];
    for (let now = 0; now < 600000; now += 16) {
      for (const ev of L.step(0.016, now, 1, photosafe)) {
        assert.equal(ev.soft, photosafe);
        assert.ok(ev.distance > 0 && Number.isFinite(ev.x) && Number.isFinite(ev.z));
        for (const d of ev.flashes) flashes.push(now + d);
      }
    }
    flashes.sort((a, b) => a - b);
    assert.ok(flashes.length > 20, 'storm produced flashes');
    const win = photosafe ? 1 : 3;
    for (let i = win; i < flashes.length; i++) assert.ok(flashes[i] - flashes[i - win] >= (photosafe ? 4000 : 1000), 'cap violated');
  }
});

test('wind field: bounded, finite, gusts travel downwind, Beaufort scale', () => {
  const w = createWind('test');
  w.set({ speed: 10, dirDeg: 270, gustiness: 0.8 }); // from the west → flows east (+x)
  assert.ok(w.state.dirX > 0.99);
  let maxS = 0;
  for (let i = 0; i < 400; i++) {
    const s = w.sample(i * 3.1, i * -1.7, i * 0.25);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && s.gust >= 0 && s.gust <= 1 && s.speed >= 0);
    maxS = Math.max(maxS, s.speed);
  }
  assert.ok(maxS <= 10 * (1 + 0.8 * 1.1) + 1e-9 && maxS > 10);
  // advection: the gust at (x, t) equals the gust at (x + U·dt, t + dt) up to slow evolution
  const g1 = w.gustAt(0, 0, 10), g2 = w.gustAt(10 * 0.5, 0, 10.5);
  assert.ok(Math.abs(g1 - g2) < 0.15, 'advected');
  assert.equal(beaufort(0.1), 0); assert.equal(beaufort(11), 6); assert.equal(beaufort(40), 12);
  w.set({ speed: NaN, dirDeg: Infinity, gustiness: -4 });
  assert.ok(Number.isFinite(w.state.speed) && Number.isFinite(w.state.dirDeg) && w.state.gustiness === 0);
});

test('legacy moods map to presets; lamps on at evening, night and storm', () => {
  assert.deepEqual(wm.MOOD_TO_PRESET, { day: 'clear_noon', dusk: 'evening', night: 'night' });
  assert.deepEqual(wm.N_CYCLE, ['clear_noon', 'evening', 'night']);
  assert.ok(wm.lampsOn(wm.resolve('evening')) && wm.lampsOn(wm.resolve('night')) && wm.lampsOn(wm.resolve('stormy')));
  assert.ok(!wm.lampsOn(wm.resolve('clear_noon')) && !wm.lampsOn(wm.resolve('morning')));
});

/* ---- Sky model: CPU reference single-scattering integral at the 7 spec elevations */
const D = Math.PI / 180;
const dir = (el, az) => [Math.cos(el * D) * Math.sin(az * D), Math.sin(el * D), -Math.cos(el * D) * Math.cos(az * D)];
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('sky reference: blue zenith, pale horizon at noon; orange/red horizon at ≤ 8°; dark at night', () => {
  const m = createSkyModel({ turbidity: 2.2 });
  const res = {};
  for (const e of [60, 30, 10, 3, 0, -6, -18]) {
    const l = dir(e, 90);
    res[e] = { zen: m.radiance([0, 1, 0], l), hSun: m.radiance(dir(2, 90), l), hAnti: m.radiance(dir(2, 270), l) };
  }
  for (const e of [60, 30]) {
    const z = res[e].zen; assert.ok(z[2] > z[1] && z[1] > z[0], 'blue zenith at ' + e);
    const h = res[e].hAnti; assert.ok(h[2] / h[0] < z[2] / z[0], 'horizon paler than zenith at ' + e);
    assert.ok(lum(res[e].hAnti) > lum(z), 'horizon brighter than zenith at ' + e);
  }
  for (const e of [3, 0]) { const h = res[e].hSun; assert.ok(h[0] > h[1] && h[1] > h[2], 'orange/red horizon toward the sun at ' + e); }
  // luminance ordering with sun elevation (zenith)
  const order = [60, 30, 10, 3, 0, -6, -18].map((e) => lum(res[e].zen));
  for (let i = 1; i < order.length; i++) assert.ok(order[i] < order[i - 1], 'zenith dims as the sun sets');
  assert.ok(order[6] < order[0] * 1e-4, 'astronomical night is dark');
  // Belt of Venus: shortly after sunset the antisolar sky above the horizon is pinker than the zenith
  const l = dir(-2, 90), belt = m.radiance(dir(8, 270), l), zen = m.radiance([0, 1, 0], l);
  assert.ok(belt[0] / belt[2] > zen[0] / zen[2], 'pink anti-twilight arch above the Earth shadow');
  // sun colour: white-ish high, red low
  const t60 = m.transmittance(0.05, Math.sin(60 * D)), t3 = m.transmittance(0.05, Math.sin(3 * D));
  assert.ok(t60[2] / t60[0] > 0.7 && t3[2] / t3[0] < 0.1);
  for (const e of Object.keys(res)) for (const k of ['zen', 'hSun', 'hAnti']) for (const c of res[e][k]) assert.ok(Number.isFinite(c) && c >= 0);
});

test('sky-view LUT parametrisation round-trips; LUT is finite; turbidity whitens the horizon', () => {
  for (const el of [-1.2, -0.3, 0, 0.01, 0.4, 1.5]) assert.ok(Math.abs(skyViewElev(skyViewUV(el)) - el) < 1e-9);
  const m = createSkyModel({ turbidity: 2 });
  const lut = m.skyView(dir(20, 0), 16, 24);
  assert.equal(lut.length, 16 * 24 * 4);
  for (const v of lut) assert.ok(Number.isFinite(v) && v >= 0);
  const clear = m.radiance(dir(3, 180), dir(40, 0)); m.setTurbidity(8); const hazy = m.radiance(dir(3, 180), dir(40, 0));
  assert.ok(hazy[2] / hazy[0] < clear[2] / clear[0] + 1e-9);
  const k = kelvinToRGB(3500); assert.ok(k[0] === 1 && k[2] < k[1]);
  const k2 = kelvinToRGB(9000); assert.ok(k2[2] === 1);
});
