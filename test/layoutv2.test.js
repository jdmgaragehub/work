'use strict';
/* V2 layout (B4): outer zones, roads, perimeter wall gaps, reachable entries. Builds the real campus + district
 * headless (three.js from vendor/, no DOM) and checks geometry against the shared layout data. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

// resolve require('three') to the vendored r160 build (the bundler does the same)
const THREE_ID = path.join(__dirname, '..', 'vendor', '__three_virtual.js');
if (!require.cache[THREE_ID]) {
  const m = new Module(THREE_ID); m.filename = THREE_ID; m.paths = [];
  m._compile(fs.readFileSync(path.join(__dirname, '..', 'vendor', 'three.r160.raw.js'), 'utf8') + '\nmodule.exports = __THREE;', THREE_ID);
  m.loaded = true; require.cache[THREE_ID] = m;
  const orig = Module._resolveFilename; Module._resolveFilename = function (req, ...rest) { return req === 'three' ? THREE_ID : orig.call(this, req, ...rest); };
}
const layout = require('../src/world/layout.js');
const { roadSegments, SIDEWALK, KERB } = require('../src/world/roads.js');

const corners = (Z, pad = 0) => { const hs = Z.size / 2 + pad, c = Math.cos(Z.yaw), s = Math.sin(Z.yaw); return [[-hs, -hs], [hs, -hs], [hs, hs], [-hs, hs]].map(([lx, lz]) => [Z.center[0] + lx * c + lz * s, Z.center[2] - lx * s + lz * c]); };
function overlap(A, B) { // SAT on two convex quads
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % 4]; const nx = z2 - z1, nz = x1 - x2;
    const pa = A.map(([x, z]) => x * nx + z * nz), pb = B.map(([x, z]) => x * nx + z * nz);
    if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
  }
  return true;
}
const roadRect = (s, extra) => { const hw = s.hw + extra; return [[-hw, 0], [hw, 0], [hw, s.L], [-hw, s.L]].map(([o, t]) => [s.a[0] + s.ux * t - s.uz * o, s.a[1] + s.uz * t + s.ux * o]); };

test('layout v2: outer zones do not overlap each other, the V1 zones or the courtyard', () => {
  const ids = layout.V2_ORDER;
  for (let i = 0; i < ids.length; i++) for (let k = i + 1; k < ids.length; k++) assert.ok(!overlap(corners(layout.ZONES[ids[i]]), corners(layout.ZONES[ids[k]])), ids[i] + ' overlaps ' + ids[k]);
  for (const id of ids) {
    for (const v1 of layout.ORDER) assert.ok(!overlap(corners(layout.ZONES[id]), corners(layout.ZONES[v1], 2)), id + ' overlaps V1 ' + v1);
    assert.ok(!overlap(corners(layout.ZONES[id]), corners(layout.ZONES.courtyard)), id + ' overlaps the courtyard');
  }
});

test('layout v2: zones stay inside the perimeter wall (gates straddle it) and clear of roads', () => {
  for (const id of layout.V2_ORDER) {
    const C = corners(layout.ZONES[id]);
    if (id !== 'gatehouse' && id !== 'exitgate') for (const [x, z] of C) assert.ok(Math.hypot(x, z) < layout.WALL_RADIUS - 1, id + ' corner outside wall');
    for (const s of roadSegments(layout)) assert.ok(!overlap(C, roadRect(s, KERB + SIDEWALK)), id + ' overlaps road ' + s.road.id);
  }
  const g = layout.ZONES.gatehouse, e = layout.ZONES.exitgate;
  assert.ok(g.center[2] - g.size / 2 < layout.WALL_RADIUS && g.center[2] + g.size / 2 > layout.WALL_RADIUS, 'gatehouse straddles the wall');
  assert.ok(e.center[0] - e.size / 2 < layout.WALL_RADIUS && e.center[0] + e.size / 2 > layout.WALL_RADIUS, 'exitgate straddles the wall');
});

let built = null;
async function world() {
  if (built) return built;
  const { buildWorld } = require('../src/world/campus.js');
  const { buildDistrict } = require('../src/world/district.js');
  const THREE = require('three');
  const scene = new THREE.Scene(); const engine = { scene, tier: 'low', addUpdate() { return () => {}; }, camera: new THREE.PerspectiveCamera() };
  const sim = { bus: { on() { return () => {}; }, emit() {} }, settings: {}, state: {}, services: {}, params: new URLSearchParams(''), data: {} };
  const warn = console.warn; console.warn = () => {}; // zones that need a DOM fall back to placeholders headless
  try { const w = buildWorld(sim, engine); const d = buildDistrict(sim, engine, w, {}); await d.ready; built = { w, d, THREE }; } finally { console.warn = warn; }
  return built;
}
const blocked = (w, x, z, r = 0.3) => w.colliders.some((b) => b.max.y > 0.46 && b.min.y < 1.7 && x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r);

test('layout v2: entries of the new zones are free standing spots', async () => {
  const { w } = await world();
  for (const id of layout.V2_ORDER) { const e = layout.entry(id); assert.ok(!blocked(w, e.pos[0], e.pos[2]), id + ' entry inside a collider at ' + e.pos.map((v) => v.toFixed(1))); }
});

test('layout v2: perimeter wall is closed except at the two gates; walking routes through both gates are open', async () => {
  const { w } = await world();
  const R = layout.WALL_RADIUS;
  // closed: sample the wall line away from the gates
  for (let a = 0; a < 360; a += 7.3) { const r = a * Math.PI / 180; const x = Math.sin(r) * R, z = Math.cos(r) * R; if (Math.hypot(x - 0, z - R) < 30 || Math.hypot(x - R, z) < 24) continue; assert.ok(blocked(w, x, z, 0.05), 'wall open at ' + a.toFixed(1) + '°'); }
  // main gate pedestrian route (west wicket, x ≈ −7.95) from the avenue to the street sidewalk
  const walk = (pts, label) => { for (let i = 0; i + 1 < pts.length; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); for (let d = 0; d <= L; d += 0.4) { const t = d / L, x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, z = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t; assert.ok(!blocked(w, x, z, 0.25), label + ' blocked at ' + x.toFixed(1) + ',' + z.toFixed(1)); } } };
  walk([[0, 196], [0, 233], [-7.95, 233], [-7.95, 258]], 'main-gate route (west wicket)');
  walk([[0, 196], [0, 233], [7.95, 233], [7.95, 258]], 'main-gate route (east wicket)');
  // exit gate pedestrian route (wicket at local x ≈ 5.9 → world z ≈ −5.9) out to the east-road sidewalk
  for (let x = 196; x <= 261; x += 0.5) assert.ok(!blocked(w, x, -5.9, 0.25), 'exit route blocked at x=' + x);
  // the old garden boundary (116 m) is open on the avenue and on the new garden paths
  for (const P of w.paths2.filter((p) => p.id !== 'outerloop')) {
    const pts = P.pts; for (let i = 0; i + 1 < pts.length; i++) for (let t = 0; t <= 1; t += 0.02) { const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, z = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t; if (Math.abs(Math.hypot(x, z) - 116) < 2) assert.ok(!blocked(w, x, z, 0.2), P.id + ' path blocked by the garden boundary'); }
  }
});

test('layout v2: district lots never sit on roads, sidewalks or inside the wall', async () => {
  const { d } = await world();
  assert.ok(d.lots.length > 100, 'lots ' + d.lots.length);
  for (const L of d.lots) {
    for (const [x, z] of [[L.x0, L.z0], [L.x1, L.z0], [L.x0, L.z1], [L.x1, L.z1]]) { assert.ok(Math.hypot(x, z) > layout.WALL_RADIUS + 2, 'lot inside wall'); assert.ok(!d.roads.inRoad(x, z, SIDEWALK + KERB - 0.2), 'lot corner on a road/sidewalk'); }
  }
  assert.ok(d.interiors.length === 3, 'three enterable shops');
  for (const it of d.interiors) assert.ok(!blocked(built.w, it.entry[0], it.entry[2]), it.id + ' entry blocked');
});
