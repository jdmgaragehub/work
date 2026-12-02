'use strict';
/** B9 WS8.1: player gait selection, foot planting (measured), camera spring arm. */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/player/gait.js');

test('gait selection from controller state', () => {
  assert.equal(G.selectGait({ speed: 0 }), 'idle');
  assert.equal(G.selectGait({ speed: 0.1, turnRate: 2 }), 'turn');
  assert.equal(G.selectGait({ speed: 3.2 }), 'walk');
  assert.equal(G.selectGait({ speed: 6.5 }), 'run');
  assert.equal(G.selectGait({ speed: 0, crouch: 1 }), 'crouch');
  assert.equal(G.selectGait({ speed: 1.4, crouch: 0.9 }), 'crouch_walk');
  assert.equal(G.selectGait({ speed: 3, sitting: true }), 'sit');
  assert.equal(G.selectGait({ speed: 3, grounded: false, airTime: 0.5 }), 'air');
  assert.equal(G.selectGait({ speed: NaN }), 'idle');
});

test('phase advance is distance-synced (π per step) so feet do not slide', () => {
  for (const v of [1.4, 3.2, 6.5]) {
    let ph = 0; for (let i = 0; i < 60; i++) ph = G.advancePhase(ph, v, 1 / 60);
    const steps = ph / Math.PI, metres = v * 1;
    assert.ok(Math.abs(steps * G.stepLength(v) - metres) < 1e-9);
  }
  assert.ok(G.stepLength(6.5) > G.stepLength(1.4));
});

test('gait poses are finite for every gait and never a T-pose', () => {
  for (const g of ['idle', 'walk', 'run', 'crouch', 'crouch_walk', 'turn']) {
    for (let ph = 0; ph < 7; ph += 0.7) {
      const P = G.gaitPose(g, ph, g === 'run' ? 6.5 : 2, g.startsWith('crouch') ? 1 : 0, ph);
      for (const k in P) for (const v of P[k]) assert.ok(Number.isFinite(v), g + ' ' + k);
      assert.ok(Math.abs(P.shL[2]) < 0.5 && Math.abs(P.shR[2]) < 0.5, 'arms down, not a T-pose');
    }
  }
});

test('leg IK round-trips with FK', () => {
  const L = 0.41;
  for (const [y, z] of [[-0.8, 0], [-0.6, 0.1], [-0.45, -0.2], [-0.7, 0.3]]) {
    const ik = G.legIK(L, L, y, z), fk = G.legFK(L, L, ik.thigh, ik.knee);
    assert.ok(Math.abs(fk.y - y) < 1e-6 && Math.abs(fk.z - z) < 1e-6, `${y},${z} → ${fk.y},${fk.z}`);
    assert.ok(ik.knee >= -1e-9, 'knee bends forward only');
  }
});

test('feet stay planted on steps and slopes (measured, ≤ 1 cm)', () => {
  const L = 0.41, hipH = 0.9, ankleH = 0.08;
  // ground under each foot relative to the body's ground: flat, step up, step down, uneven slope
  for (const [gl, gr] of [[0, 0], [0.15, 0], [0, -0.18], [0.08, -0.06], [0.3, 0.3]]) {
    const r = G.plantFeet({ L1: L, L2: L, hipH, ankleH, rootY: 0, plant: 1, legs: [{ thigh: 0, knee: 0.02, ground: gl }, { thigh: 0, knee: 0.02, ground: gr }] });
    assert.ok(Math.abs(r.legs[0].ankleY - (gl + ankleH)) <= 0.01, `left ${gl}: ${r.legs[0].ankleY}`);
    assert.ok(Math.abs(r.legs[1].ankleY - (gr + ankleH)) <= 0.01, `right ${gr}: ${r.legs[1].ankleY}`);
    assert.ok(r.pelvis <= 0);
  }
  // crouch: pelvis lowered 0.35 m → knees bend, ankles stay on the ground (no sinking)
  const c = G.plantFeet({ L1: L, L2: L, hipH, ankleH, rootY: -0.35, plant: 1, legs: [{ thigh: -0.9, knee: 1.5, ground: 0 }, { thigh: -0.9, knee: 1.5, ground: 0 }] });
  for (const l of c.legs) { assert.ok(Math.abs(l.ankleY - ankleH) <= 0.01); assert.ok(l.knee > 0.8); }
  // a swinging foot above the ground is left alone when not planted
  const sw = G.plantFeet({ L1: L, L2: L, hipH, ankleH, plant: 0, legs: [{ thigh: -0.3, knee: 1.0, ground: 0 }, { thigh: 0, knee: 0, ground: 0 }] });
  assert.ok(sw.legs[0].ankleY > ankleH + 0.05);
});

test('spring arm: walls shorten the arm, ground keeps the camera above it', () => {
  const pivot = { x: 0, y: 1.6, z: 0 }, dir = { x: 0, y: 0, z: 1 };
  assert.equal(G.springArm({ pivot, dir, len: 3, boxes: [] }), 3);
  const wall = { min: { x: -5, y: 0, z: 1.5 }, max: { x: 5, y: 4, z: 2 } };
  const l = G.springArm({ pivot, dir, len: 3, boxes: [wall], pad: 0.25 });
  assert.ok(l < 1.3 && l > 1.1, 'stops before the wall: ' + l);
  const down = { x: 0, y: -0.6, z: 0.8 };
  const lg = G.springArm({ pivot, dir: down, len: 4, boxes: [], groundAt: () => 0, groundPad: 0.3 });
  assert.ok(pivot.y + down.y * lg >= 0.3 - 0.02, 'above ground: ' + (pivot.y + down.y * lg));
  // ray-box helper
  assert.equal(G.rayBoxDist({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { min: { x: 2, y: -1, z: -1 }, max: { x: 3, y: 1, z: 1 } }), 2);
  assert.equal(G.rayBoxDist({ x: 0, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { min: { x: 2, y: -1, z: -1 }, max: { x: 3, y: 1, z: 1 } }), Infinity);
});

test('damp and angleDiff', () => {
  assert.ok(Math.abs(G.damp(0, 10, 5, 10) - 10) < 1e-6);
  assert.equal(G.damp(3, 10, 5, 0), 3);
  assert.ok(Math.abs(G.angleDiff(3, -3) - (2 * Math.PI - 6)) < 1e-9);
  assert.deepEqual(G.VIEWS, ['pov_body', 'pov_hands', 'third', 'shoulder']);
});
