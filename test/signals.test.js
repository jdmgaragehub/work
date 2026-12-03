'use strict';
const test = require('node:test');
const assert = require('node:assert');
const layout = require('../src/world/layout.js');
const { createSignals } = require('../src/traffic/signals.js');

test('signals: junctions derived from the shared road data', () => {
  const S = createSignals(layout);
  assert.ok(S.junctions.length >= 5, 'junctions ' + S.junctions.length);
  assert.ok(S.list.length >= 12, 'heads ' + S.list.length);
  for (const s of S.list) { assert.ok(Number.isFinite(s.pos[0]) && Number.isFinite(s.pos[1])); assert.ok(['green', 'amber', 'red'].includes(s.phase(0))); }
});

test('signals: never two conflicting groups non-red at the same junction', () => {
  const S = createSignals(layout);
  for (const J of S.junctions) {
    let greensSeen = new Set();
    for (let t = 0; t < J.cycle * 3; t += 0.25) {
      const live = J.groups.filter((g) => S.groupPhase(J.id, g, t) !== 'red');
      assert.ok(live.length <= 1, `${J.id} t=${t}: ${live.join(',')}`);
      for (const g of J.groups) if (S.groupPhase(J.id, g, t) === 'green') greensSeen.add(g);
    }
    assert.deepStrictEqual([...greensSeen].sort(), [...J.groups].sort(), 'every group gets a green at ' + J.id);
  }
});

test('signals: heads of one group agree; amber always follows green', () => {
  const S = createSignals(layout);
  for (const J of S.junctions) {
    const heads = S.list.filter((s) => s.junction === J.id);
    for (let t = 0; t < J.cycle; t += 0.5) {
      for (const g of J.groups) { const ph = heads.filter((h) => h.group === g).map((h) => h.phase(t)); assert.ok(ph.every((p) => p === ph[0])); }
    }
    for (const g of J.groups) {
      let prev = S.groupPhase(J.id, g, 0);
      for (let t = 0.1; t < J.cycle * 2; t += 0.1) { const p = S.groupPhase(J.id, g, t); if (prev === 'green' && p !== 'green') assert.strictEqual(p, 'amber'); prev = p; }
    }
  }
});

test('signals: pedestrian walk only while all vehicle groups are red', () => {
  const S = createSignals(layout);
  for (const J of S.junctions) for (let t = 0; t < J.cycle; t += 0.2) {
    if (S.walk(J.id, t)) for (const g of J.groups) if (g !== 'ped') assert.strictEqual(S.groupPhase(J.id, g, t), 'red');
  }
});
