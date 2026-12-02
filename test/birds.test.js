'use strict';
/** V2 (B8): procedural bird recipes — numeric spectral / envelope sanity on an offline additive render. */
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/audio/birds.js');
const D = require('../src/audio/dsp.js');

const REQUIRED = ['asian_koel', 'common_cuckoo', 'rose_ringed_parakeet', 'house_crow', 'common_myna', 'red_vented_bulbul', 'oriental_magpie_robin',
  'house_sparrow', 'laughing_dove', 'hoopoe', 'indian_peafowl', 'spotted_owlet', 'black_kite', 'rock_pigeon', 'greater_flamingo', 'whooper_swan'];

test('at least 14 species, including every required one', () => {
  const ids = Object.keys(B.SPECIES);
  assert.ok(ids.length >= 14);
  for (const id of REQUIRED) assert.ok(B.SPECIES[id], id);
});

test('every recipe: fundamentals inside documented bounds, sane duration and envelopes (20 seeds each)', () => {
  for (const [id, sp] of Object.entries(B.SPECIES)) {
    for (let s = 0; s < 20; s++) {
      const ph = B.phrase(id, id + s);
      const f = B.features(ph);
      assert.ok(f.f0Lo >= sp.f0[0] && f.f0Hi <= sp.f0[1], `${id} seed ${s}: f0 ${f.f0Lo.toFixed(0)}–${f.f0Hi.toFixed(0)} outside ${sp.f0}`);
      assert.ok(f.dur >= sp.dur[0] && f.dur <= sp.dur[1], `${id} seed ${s}: dur ${f.dur.toFixed(2)} outside ${sp.dur}`);
      for (const n of ph.notes) {
        assert.ok(n.dur > 0 && n.a >= 0 && n.r > 0 && n.a + n.r <= n.dur + 1e-9, `${id} envelope`);
        assert.ok(n.gain > 0 && n.gain <= 0.4, `${id} gain ${n.gain}`);
        assert.equal(B.noteEnv(n, 0), 0); assert.equal(B.noteEnv(n, n.dur), 0);
        for (const [u, hz] of n.f) assert.ok(u >= 0 && u <= 1 && Number.isFinite(hz) && hz > 0);
      }
    }
  }
});

test('offline render: no NaN, peak below −1 dBFS, negligible DC, measured pitch inside bounds', () => {
  const sr = 22050;
  for (const [id, sp] of Object.entries(B.SPECIES)) {
    const ph = B.phrase(id, 'render:' + id, id === 'asian_koel' ? { calls: 10 } : undefined);
    const x = B.render(ph, sr, 3);
    const st = D.signalStats(x);
    assert.equal(st.nan, 0, id);
    assert.ok(st.peakDb < -1, `${id} peak ${st.peakDb.toFixed(1)} dBFS`);
    assert.ok(Math.abs(st.dc) < 0.01, `${id} DC ${st.dc}`);
    assert.ok(st.rms > 1e-4, `${id} silent`);
    // zero-crossing pitch of the most tonal note (lowest noise, mid-section) lies within ±25 % of the documented bounds
    const n = ph.notes.slice().sort((a, b) => a.noise - b.noise || b.dur - a.dur)[0];
    if (n.noise < 0.2 && n.harm.slice(1).every((a) => a < 0.3)) {
      const i0 = Math.floor((n.t + n.dur * 0.3) * sr), i1 = Math.floor((n.t + n.dur * 0.7) * sr);
      const p = B.zcPitch(x, sr, i0, i1);
      assert.ok(p > sp.f0[0] * 0.75 && p < sp.f0[1] * 1.25, `${id} measured ${p.toFixed(0)} Hz`);
    }
  }
});

test('Asian koel: bouts of 10–30 "ko-el" calls that rise and accelerate', () => {
  for (let s = 0; s < 10; s++) {
    const ph = B.phrase('asian_koel', 'k' + s);
    const calls = ph.notes.length / 2;
    assert.ok(calls >= 10 && calls <= 30, 'calls ' + calls);
    const starts = ph.notes.filter((_, i) => i % 2 === 0).map((n) => n.t);
    const gaps = starts.slice(1).map((t, i) => t - starts[i]);
    assert.ok(gaps[gaps.length - 1] < gaps[0] * 0.75, 'accelerates');
    const el = ph.notes.filter((_, i) => i % 2 === 1);
    assert.ok(el[el.length - 1].f[0][1] > el[0].f[0][1] * 1.15, 'climbs in pitch');
    for (const n of el) assert.ok(n.f[n.f.length - 1][1] > n.f[0][1] * 1.2, '"el" rises');
  }
});

test('Common cuckoo: falling two-note "cu-ckoo" (second note a minor-to-major third lower)', () => {
  const ph = B.phrase('common_cuckoo', 'c1');
  for (let i = 0; i < ph.notes.length; i += 2) {
    const r = ph.notes[i + 1].f[0][1] / ph.notes[i].f[0][1];
    assert.ok(r > 0.77 && r < 0.86, 'interval ratio ' + r);
  }
});

test('activity: dawn chorus peak, owls at night, quiet in storms, silent in heavy rain', () => {
  const clear = { condition: 'clear', rain: 0, wind: { speed: 2 } };
  assert.ok(B.activity('red_vented_bulbul', 6, clear) > B.activity('red_vented_bulbul', 13, clear) * 2, 'dawn chorus');
  assert.ok(B.activity('spotted_owlet', 23, clear) > B.activity('spotted_owlet', 12, clear) * 5, 'owl at night');
  assert.ok(B.activity('asian_koel', 6, { condition: 'stormy', rain: 0.4, lightning: true }) < B.activity('asian_koel', 6, clear) * 0.1, 'storm');
  for (const id of Object.keys(B.SPECIES)) assert.equal(B.activity(id, 7, { rain: 0.8 }), 0, 'heavy rain ' + id);
});

test('chorus: koel and cuckoo answer each other from different perches ≥ 15 m apart', () => {
  const ch = new B.BirdChorus('t');
  const perches = B.defaultPerches();
  let answered = 0;
  for (let k = 0; k < 40; k++) {
    ch.pending = null;
    const p = ch.answer('asian_koel', 3, 100 * k);
    if (!p) continue;
    assert.equal(p.species, 'common_cuckoo');
    const ev = ch.step(p.at + 0.01, { hour: 7, weather: { rain: 0 }, listener: { x: 0, z: 0 }, perches });
    const r = ev.find((e) => e.response);
    assert.ok(r, 'response event');
    assert.notEqual(r.perchIndex, 3);
    assert.ok(Math.hypot(r.perch.x - perches[3].x, r.perch.z - perches[3].z) >= 15);
    answered++;
  }
  assert.ok(answered > 10);
  // a simulated morning hour produces many species and both signature birds
  const ch2 = new B.BirdChorus('morning'); const seen = new Set();
  for (let t = 0; t < 3600; t += 0.5) for (const e of ch2.step(t, { hour: 6.5, weather: { rain: 0 }, perches })) seen.add(e.species);
  assert.ok(seen.has('asian_koel') && seen.has('common_cuckoo') && seen.size >= 10, [...seen].join(','));
  const ch3 = new B.BirdChorus('rain'); let n = 0;
  for (let t = 0; t < 600; t += 0.5) n += ch3.step(t, { hour: 6.5, weather: { rain: 0.9 }, perches }).length;
  assert.equal(n, 0, 'nothing in heavy rain');
});

test('registerSpecies lets fauna add a recipe', () => {
  B.registerSpecies('test_bird', { f0: [900, 1100], gen: () => ({ notes: [{ t: 0, dur: 0.2, f: [[0, 1000], [1, 1000]], harm: [1], noise: 0, gain: 0.2, a: 0.01, r: 0.02 }], dur: 0.2 }) });
  assert.equal(B.features(B.phrase('test_bird', 1)).f0Lo, 1000);
  delete B.SPECIES.test_bird;
  assert.throws(() => B.registerSpecies('x', {}));
});
