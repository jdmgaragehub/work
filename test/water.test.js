'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../src/engine/water.js');

test('water › Gerstner heights are bounded, finite and grow with the wind', () => {
  for (const ws of [0, 2, 6, 12, 18, 40, NaN]) {
    const waves = W.waveSet(ws, 0.7); const lim = W.maxHeight(waves) + 1e-9;
    assert.ok(lim <= 0.14 * W.MAX_SCALE + 1e-9, 'max amplitude capped');
    for (let i = 0; i < 400; i++) {
      const x = (i * 7.31) % 60 - 30, z = (i * 3.17) % 44 - 22, t = i * 0.173;
      const h = W.heightAt(x, z, t, waves);
      assert.ok(Number.isFinite(h), 'finite'); assert.ok(Math.abs(h) <= lim, `|h| ${h} <= ${lim}`);
    }
  }
  assert.ok(W.maxHeight(W.waveSet(14, 0)) > W.maxHeight(W.waveSet(2, 0)) * 2, 'storm waves are clearly higher');
  // never self-intersecting: horizontal amplitude below the Gerstner loop limit 1/(k·N)
  for (const w of W.waveSet(18, 0)) assert.ok(w.H * w.k * W.WAVES.length <= 0.75 + 1e-9);
});

test('water › CPU twin is deterministic, matches the forward displacement and respects shoreline damping', () => {
  const waves = W.waveSet(7, 1.2);
  assert.equal(W.heightAt(3.3, -4.1, 12.5, waves), W.heightAt(3.3, -4.1, 12.5, waves));
  // invert: displaced rest point (x0 + dx) must report the same height as the forward model
  for (let i = 0; i < 50; i++) {
    const x0 = i * 0.77 - 15, z0 = i * 0.41 - 9, t = i * 0.3; const g = W.gerstner(x0, z0, t, waves);
    const h = W.heightAt(x0 + g.x, z0 + g.z, t, waves); assert.ok(Math.abs(h - g.y) < 0.02, `twin ${h} vs ${g.y}`);
  }
  const damp = (x) => (x > 0 ? 0 : 1);
  assert.equal(Math.abs(W.heightAt(5, 1, 3, waves, damp)), 0, 'fully damped at the shore');
  assert.equal(W.heightAt(NaN, 0, 0, waves), 0); assert.equal(W.heightAt(0, 0, Infinity, waves), 0);
});

test('water › baked shore field encodes distance, depth and a foam band only near the shoreline', () => {
  const sdf = (x, z) => Math.hypot(x, z) - 10; // 10 m round pond
  const f = W.bakeShore(sdf, { minX: -16, minZ: -16, size: 32 }, 64);
  assert.equal(f.data.length, 64 * 64 * 4);
  const at = (x, z) => { const i = Math.floor(((x + 16) / 32) * 64), j = Math.floor(((z + 16) / 32) * 64); return (j * 64 + i) * 4; };
  assert.equal(f.data[at(0, 0) + 2], 0, 'no foam in open water'); assert.ok(f.data[at(0, 0) + 1] > 240, 'deepest at the centre');
  assert.equal(f.data[at(9.6, 0) + 2], 255, 'foam at the shoreline'); assert.equal(f.data[at(15, 15) + 2], 0, 'no foam far inland');
  assert.ok(f.data[at(0, 0)] < f.data[at(9.6, 0)] && f.data[at(9.6, 0)] < f.data[at(13, 0)], 'signed distance increases outward');
});
