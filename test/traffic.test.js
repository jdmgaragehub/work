'use strict';
// B5 — traffic AI, lane graph and pedestrians (pure modules; no THREE, no DOM).
const test = require('node:test');
const assert = require('node:assert');
const layout = require('../src/world/layout.js');
const { createSignals } = require('../src/traffic/signals.js');
const G = require('../src/traffic/graph.js');
const I = require('../src/traffic/idm.js');
const { createPedSim } = require('../src/traffic/pedsim.js');

const signals = createSignals(layout);
const net = G.buildNetwork(layout, { signals });

test('lane graph: left-hand traffic, connected, every lane leads somewhere', () => {
  const lanes = net.paths.filter((p) => p.kind === 'lane');
  assert.ok(lanes.length >= 30 && net.paths.some((p) => p.kind === 'ring'));
  for (const p of net.paths) assert.ok(p.next.length > 0 || p.sink, 'dead end ' + p.id);
  // main road: eastbound traffic (+X) keeps LEFT, i.e. on the −Z side? left of +X is (0, −1)·… → z < 268
  const east = lanes.find((p) => p.road === 'main' && p.dir === 1 && p.pts[0][0] < p.pts[p.pts.length - 1][0]);
  assert.ok(east.pts[0][1] < 268, 'eastbound main-road lane must be on the left (north, −Z) side');
  const west = lanes.find((p) => p.road === 'main' && p.dir === -1);
  assert.ok(west.pts[0][1] > 268);
  // lane centres sit inside the carriageway
  for (const p of lanes) { const r = net.roads.find((q) => q.id === p.road); const off = G.projectS(r.pts, p.pts[0][0], p.pts[0][1]).d; assert.ok(off < r.width / 2 - 0.5, p.road + ' lane off ' + off); }
  // roundabout circulates clockwise (+X → +Z): angle increases along a ring arc
  const ring = net.paths.find((p) => p.kind === 'ring' && !p.ringPass);
  const c = layout.ROUNDABOUT.center; const a0 = Math.atan2(ring.pts[0][1] - c[1], ring.pts[0][0] - c[0]), a1 = Math.atan2(ring.pts[1][1] - c[1], ring.pts[1][0] - c[0]);
  assert.ok(Math.sin(a1 - a0) > 0, 'ring must run clockwise seen from above');
});

test('IDM: free-road acceleration, stops behind a standing car, never closes the gap', () => {
  const p = { a: 1.2, b: 2, s0: 2, T: 1.4 };
  assert.ok(I.idmAccel(0, 14, Infinity, 0, p) > 1.1);
  assert.ok(Math.abs(I.idmAccel(14, 14, Infinity, 0, p)) < 1e-9);
  assert.ok(I.idmAccel(10, 14, 10, 10, p) < -2);
  // single-lane platoon with a leader that brakes to a stop: no collisions
  const cars = Array.from({ length: 12 }, (_, i) => ({ s: 200 - i * 18, v: 12 }));
  for (let t = 0; t < 120; t += 0.1) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const a = i === 0 ? (t > 5 && t < 30 ? -3 : 0.5) : I.idmAccel(c.v, 14, cars[i - 1].s - c.s - 4.5, c.v - cars[i - 1].v, p);
      c.na = Math.max(-9, a);
    }
    for (const c of cars) { const nv = Math.max(0, c.v + c.na * 0.1); c.s += Math.max(0, (c.v + nv) / 2 * 0.1); c.v = nv; }
    for (let i = 1; i < cars.length; i++) assert.ok(cars[i - 1].s - cars[i].s > 4.5, 'collision at t=' + t.toFixed(1));
  }
});

test('signals: conflicting groups are never green together (B4 timing used by the traffic AI)', () => {
  for (const J of signals.junctions) for (let t = 0; t < 300; t += 0.25) {
    const on = J.groups.filter((g) => signals.groupPhase(J.id, g, t) !== 'red');
    assert.ok(on.length <= 1, J.id + ' @' + t + ': ' + on.join(','));
  }
  // every signalised connector maps onto an existing group
  for (const p of net.paths) if (p.ctl && p.ctl.type === 'signal') assert.ok(signals.junctions.find((j) => j.id === p.ctl.jid).groups.includes(p.ctl.group));
});

test('20 simulated minutes at 20×: 0 overlaps, 0 stuck vehicles, ≥60 active (High), player + pedestrians respected', () => {
  const T = I.createTrafficSim(net, { signals, seed: process.env.TRAFFIC_SEED || 'test', tier: 'high' });
  const S = createPedSim(net, { seed: process.env.TRAFFIC_SEED || 'test', count: 110, signals, clock: () => T.time });
  // the "player" steps onto the main road for 2 minutes (a hit = a MOVING vehicle overlapping them)
  const player = { x: 60, z: 270.6, r: 0.45, kind: 'player' };
  let overlaps = 0, playerHits = 0, pedHits = 0, offWalk = 0, minActive = Infinity, maxStill = 0, frames = 0;
  const dt = 20 / 60;
  for (let f = 0; f < 3600; f++) {
    const t = f * dt;
    const obs = S.obstacles(); if (t > 60 && t < 180) obs.push(player);
    T.update(dt, { hour: 12, obstacles: obs });
    S.update(dt, { vehicles: T.vehicles, hour: 12 });
    T.events.length = 0;
    frames++;
    if (t > 60) minActive = Math.min(minActive, T.vehicles.length);
    for (const v of T.vehicles) maxStill = Math.max(maxStill, v.still);
    if (f % 2) continue;
    const vs = T.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      for (let k = i + 1; k < vs.length; k++) { const b = vs[k]; if (Math.abs(a.x - b.x) < 12 && Math.abs(a.z - b.z) < 12 && I.overlap(a, b)) overlaps++; }
      if (t > 60 && t < 180 && a.v > 0.2 && I.overlap(a, { x: player.x, z: player.z, yaw: 0, T: { len: 0.9, wid: 0.9 } }, 0)) playerHits++;
      for (const o of obs) if (o.kind === 'ped' && a.v > 0.2 && I.overlap(a, { x: o.x, z: o.z, yaw: 0, T: { len: 0.6, wid: 0.6 } }, 0)) pedHits++;
    }
    if (f % 30 === 0) for (const p of S.peds) if (p.active && p.role === 'walker' && G.sidewalkDistance(net, p.x, p.z) > 0.05) offWalk++;
  }
  const st = T.stats();
  assert.strictEqual(overlaps, 0, 'vehicle overlaps');
  assert.strictEqual(playerHits, 0, 'vehicles hit the player');
  assert.strictEqual(pedHits, 0, 'vehicles hit pedestrians');
  assert.strictEqual(offWalk, 0, 'pedestrians off the sidewalks / crossings');
  assert.ok(maxStill < 180, 'a vehicle was stuck for ' + maxStill.toFixed(0) + ' s');
  assert.ok(minActive >= 60, 'active vehicles dropped to ' + minActive);
  assert.ok(st.honks > 0, 'the player in the road should draw honks');
  assert.ok(Object.values(st.counts).filter((n) => n > 0).length >= 8, 'vehicle mix');
});

test('density follows the hour and the weather; focus radius pools vehicles', () => {
  const T = I.createTrafficSim(net, { signals, seed: 'd', tier: 'high' });
  for (let i = 0; i < 60; i++) T.update(0.5, { hour: 8 });
  const rush = T.vehicles.length;
  for (let i = 0; i < 200; i++) T.update(0.5, { hour: 3 });
  assert.ok(T.vehicles.length < rush * 0.6, 'night is sparse');
  const T2 = I.createTrafficSim(net, { signals, seed: 'f', tier: 'high' });
  const focus = { x: -300, z: 268 };
  for (let i = 0; i < 200; i++) T2.update(0.5, { hour: 12, focus });
  for (const v of T2.vehicles) assert.ok(Math.hypot(v.x - focus.x, v.z - focus.z) < 345);
  T2.setDensity(0.3); for (let i = 0; i < 400; i++) T2.update(0.5, { hour: 12, focus });
  assert.ok(T2.vehicles.length < 40);
});
