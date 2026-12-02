'use strict';
/** B9 WS8.2: drone flight model — limits, geofence, ceiling, battery, return-to-home, autopilot paths, no NaN. */
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/player/droneflight.js');

const DT = 1 / 30;
function fly(s, input, env, secs) { for (let t = 0; t < secs; t += DT) { env.t = t; D.stepDrone(s, typeof input === 'function' ? input(s, t) : input, env, DT); } return s; }
function airborne(o) { const s = D.createDroneState(Object.assign({ home: { x: 0, y: 0, z: 0 } }, o)); fly(s, { takeoff: true, u: 1 }, {}, 4); return s; }

test('take-off from the pad arms the motors and climbs', () => {
  const s = D.createDroneState({ home: { x: 5, y: 0, z: 5 } });
  assert.equal(s.landed, true);
  fly(s, { u: 0 }, {}, 1); assert.equal(s.landed, true, 'no stick → stays on the pad');
  fly(s, { takeoff: true }, {}, 0.1); fly(s, {}, {}, 2);
  assert.equal(s.landed, false); assert.ok(s.armed); assert.ok(s.y > 1.2, 'climbed ' + s.y);
});

test('per-mode speed and tilt limits hold (Cine < Normal < Sport)', () => {
  const top = {};
  for (const m of D.MODE_ORDER) {
    const s = airborne({ mode: m });
    let maxTilt = 0, maxV = 0;
    fly(s, (st) => { maxTilt = Math.max(maxTilt, Math.abs(st.tiltF), Math.abs(st.tiltR)); maxV = Math.max(maxV, Math.hypot(st.vx, st.vz)); return { f: 1, r: 1 }; }, {}, 20);
    assert.ok(maxV <= D.MODES[m].vmax + 1e-6, m + ' speed ' + maxV);
    assert.ok(maxV > D.MODES[m].vmax * 0.95, m + ' reaches its top speed');
    assert.ok(maxTilt <= D.MODES[m].tilt + 1e-6, m + ' tilt ' + maxTilt);
    top[m] = maxV;
  }
  assert.ok(top.cine < top.normal && top.normal < top.sport);
});

test('inertia: acceleration is limited (no instant velocity change)', () => {
  const s = airborne({ mode: 'sport' });
  D.stepDrone(s, { f: 1 }, {}, DT);
  assert.ok(Math.hypot(s.vx, s.vz) <= D.MODES.sport.acc * DT * 1.01);
});

test('geofence: the drone never leaves the fence radius', () => {
  const s = airborne({ mode: 'sport' });
  s.battery = 1;
  let maxR = 0;
  fly(s, (st) => { maxR = Math.max(maxR, Math.hypot(st.x - D.LIMITS.fence.x, st.z - D.LIMITS.fence.z)); st.battery = 1; return { f: 1 }; }, {}, 40);
  assert.ok(maxR <= D.LIMITS.fence.r + 1e-6, 'max radius ' + maxR);
  assert.ok(s.fenceHits > 0);
});

test('ceiling: 120 m above ground is never exceeded (illustrative rule)', () => {
  const s = airborne({ mode: 'sport' });
  const env = { terrainAt: (x) => (x > 20 ? 6 : 0) };
  let maxAgl = 0;
  fly(s, (st) => { maxAgl = Math.max(maxAgl, st.y - env.terrainAt(st.x)); st.battery = 1; return { u: 1, r: 0.3 }; }, env, 60);
  assert.ok(maxAgl <= 120 + 1e-6, 'max AGL ' + maxAgl);
  assert.ok(s.ceilingHits > 0);
});

test('battery: 15–20 minutes of cruising in Normal mode; Sport and wind drain faster', () => {
  const cruise = (mode, wind) => {
    const s = airborne({ mode });
    s.battery = 1; s.home = { x: 1e6, y: 0, z: 1e6 }; // disable auto-RTH for the endurance measurement
    let t = 0; const env = { wind: () => ({ x: wind, z: 0 }) };
    while (s.battery > 0.05 && t < 3600) { D.stepDrone(s, { auto: { vx: Math.sin(t / 20) * 7, vy: 0, vz: Math.cos(t / 20) * 7 } }, env, 0.1); if (s.phase !== 'fly') s.phase = 'fly'; t += 0.1; }
    return t / 0.95 / 60;
  };
  const normal = cruise('normal', 0), sport = cruise('sport', 0), windy = cruise('normal', 10);
  assert.ok(normal >= 15 && normal <= 20, 'normal endurance ' + normal.toFixed(1) + ' min');
  assert.ok(sport < normal, 'sport drains faster');
  assert.ok(windy < normal, 'wind drains faster');
});

test('return-to-home: auto-triggers on low battery, flies back and lands with charge left', () => {
  const s = airborne({ mode: 'normal' });
  // fly far out
  fly(s, { f: 1, u: 0.4 }, {}, 25);
  assert.ok(s.dist > 150, 'far away ' + s.dist);
  s.battery = 0.35; // drain until the model decides to come home
  const env = { wind: () => ({ x: 3, z: -2 }) };
  let triggered = false;
  fly(s, (st) => { if (st.phase === 'rth') triggered = true; return st.phase === 'rth' ? {} : { r: 0.2 }; }, env, 600);
  assert.ok(triggered, 'RTH triggered');
  assert.equal(s.landed, true, 'landed (phase ' + s.phase + ')');
  assert.ok(Math.hypot(s.x - s.home.x, s.z - s.home.z) < 2.5, 'on the pad, off by ' + Math.hypot(s.x, s.z).toFixed(2));
  assert.ok(s.battery > 0.02, 'charge left ' + s.battery);
});

test('manual RTH from 250 m arrives home with battery to spare', () => {
  const s = airborne();
  s.x = 200; s.z = -150; s.y = 30;
  D.startRTH(s);
  const b0 = s.battery;
  fly(s, {}, {}, 400);
  assert.equal(s.landed, true);
  assert.ok(s.battery > 0.5 && s.battery < b0);
  assert.ok(D.rthNeeded(D.createDroneState({ home: { x: 0, y: 0, z: 0 } }), {}) < 0.2);
});

test('obstacles are soft: boxes push the drone out instead of letting it through', () => {
  const s = airborne();
  const wall = { min: { x: -20, y: 0, z: -30 }, max: { x: 20, y: 25, z: -28 } };
  fly(s, (st) => { st.battery = 1; return { f: 1, u: st.y < 8 ? 0.5 : 0 }; }, { boxes: [wall] }, 15);
  assert.ok(s.z > -28 || s.y > 25, 'did not pass through the wall: z=' + s.z.toFixed(2));
  assert.ok(s.collided > 0);
});

test('wind drift: with no stick input the drone drifts downwind', () => {
  const s = airborne();
  fly(s, {}, { wind: () => ({ x: 8, z: 0 }) }, 10);
  assert.ok(s.x > 3, 'drifted ' + s.x);
});

test('no NaN for garbage input', () => {
  const s = airborne();
  const bad = [NaN, Infinity, -Infinity, undefined, null, 1e9, -1e9];
  for (let i = 0; i < 400; i++) {
    const v = bad[i % bad.length];
    D.stepDrone(s, { f: v, r: v, u: v, yaw: v, auto: i % 3 === 0 ? { vx: v, vy: v, vz: v, yaw: v } : null }, { wind: () => ({ x: v, z: v }), t: v }, i % 5 === 0 ? v : DT);
  }
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'battery', 'throttle', 'tiltF', 'tiltR']) assert.ok(Number.isFinite(s[k]), k + ' = ' + s[k]);
  const h = D.hud(s);
  for (const k of ['battery', 'timeLeftS', 'agl', 'hSpeed', 'dist', 'heading']) assert.ok(Number.isFinite(h[k]), 'hud ' + k);
});

test('HUD values mirror the model state', () => {
  const s = airborne(); fly(s, { f: 1 }, {}, 5);
  const h = D.hud(s);
  assert.equal(h.battery, Math.round(s.battery * 100));
  assert.equal(h.dist, Math.round(Math.hypot(s.x, s.z)));
  assert.ok(Math.abs(h.agl - s.agl) < 0.06);
  assert.equal(h.mode, 'Normal');
  assert.ok(h.heading >= 0 && h.heading < 360);
});

test('autopilot: spline tour visits every waypoint; orbit holds its radius', () => {
  const pts = [{ x: 0, y: 30, z: 0 }, { x: 80, y: 35, z: 0 }, { x: 80, y: 40, z: 80 }, { x: -60, y: 35, z: 60 }];
  const path = D.buildPath(pts, false);
  assert.ok(path.length > 200);
  const s = airborne(); s.y = 30;
  let d = 0; const visited = new Set();
  for (let t = 0; t < 200 && d < path.length - 0.5; t += DT) {
    const c = D.followPath(s, path, d, 10);
    D.stepDrone(s, { auto: c.auto }, {}, DT); s.battery = 1;
    d = D.advanceOnPath(s, path, d, DT, 10);
    pts.forEach((p, i) => { if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < 8) visited.add(i); });
  }
  assert.equal(visited.size, pts.length, 'visited ' + [...visited]);
  const o = airborne(); o.x = 30; o.y = 20;
  for (let t = 0; t < 40; t += DT) { D.stepDrone(o, { auto: D.orbitInput(o, { x: 0, y: 20, z: 0 }, 30, 5, 1) }, {}, DT); o.battery = 1; }
  assert.ok(Math.abs(Math.hypot(o.x, o.z) - 30) < 3, 'orbit radius ' + Math.hypot(o.x, o.z));
});
