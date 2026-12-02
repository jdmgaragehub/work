'use strict';
/**
 * Drone flight model (B9, WS8.2). PURE: no THREE, no DOM — unit-tested in test/drone.test.js.
 * A game model of a small camera quadcopter, not an aerodynamic simulation: velocity + attitude with inertia,
 * per-mode acceleration/speed/tilt limits (Cine / Normal / Sport), tilt into motion, wind drift, battery drain
 * (~15–20 min), a geofence and a 120 m above-ground ceiling (ILLUSTRATIVE GAME RULES, not legal advice), automatic
 * return-to-home (RTH) that climbs, flies back and lands with charge left, take-off / landing on the home pad.
 *
 *   const s = createDroneState({ home: {x, y, z}, yaw })
 *   stepDrone(s, input, env, dt)   input = { f, r, u, yaw } sticks −1..1 (forward, right, up, yaw-right)
 *                                  or { auto: { vx, vy, vz, yaw } } world-velocity autopilot command; { takeoff, land, rth }
 *   env = { groundAt(x, z) → height of the surface below (roofs count), terrainAt(x, z) → bare ground height,
 *           wind(x, z, t) → {x, z} m/s, boxes: [{min, max}] obstacles, trees: [{x, z, r, h}], t }
 *   setMode(s, 'cine'|'normal'|'sport') · startRTH(s) · rthNeeded(s, env) · hud(s, env)
 *   Path helpers for the autopilot: buildPath(points, closed) · pathPoint(path, dist) · followPath · orbitInput · seekInput · followInput
 * Heading: yaw 0 looks toward −Z ("north" on the minimap); forward = (−sin yaw, −cos yaw).
 */

const G = 9.81;
const MODES = {
  cine: { label: 'Cine', vmax: 5, vup: 2, vdown: 1.5, acc: 2.2, yawRate: 0.6, tilt: 0.2, drain: 0.92, authority: 0.7 },
  normal: { label: 'Normal', vmax: 10, vup: 4, vdown: 3, acc: 4.5, yawRate: 1.3, tilt: 0.42, drain: 1, authority: 0.8 },
  sport: { label: 'Sport', vmax: 18, vup: 6, vdown: 4, acc: 9, yawRate: 2.4, tilt: 0.62, drain: 1.3, authority: 0.9 },
};
const MODE_ORDER = ['cine', 'normal', 'sport'];
const LIMITS = {
  ceilingAGL: 120,          // illustrative game rule
  fence: { x: 0, z: 0, r: 290 },
  rthAlt: 40, rthSpeed: 12, rthReserve: 0.06, critical: 0.04,
  enduranceS: 18 * 60,      // base endurance in Normal mode, calm air (hover ≈ 20 min, cruise ≈ 15–19 min)
  radius: 0.45, gear: 0.0,
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fin = (x, d) => (Number.isFinite(x) ? x : d);
function wrapAngle(a) { a = fin(a, 0) % (Math.PI * 2); if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; }
function headingToPoint(dx, dz) { return Math.atan2(-dx, -dz); }

function createDroneState(o) {
  o = o || {};
  const h = o.home || { x: 0, y: 0, z: 0 };
  return {
    x: h.x, y: h.y, z: h.z, vx: 0, vy: 0, vz: 0, yaw: fin(o.yaw, 0), yawRate: 0, tiltF: 0, tiltR: 0,
    battery: o.battery == null ? 1 : clamp(o.battery, 0, 1), armed: false, landed: true, mode: MODES[o.mode] ? o.mode : 'normal',
    home: { x: h.x, y: h.y, z: h.z }, phase: 'landed', rthStage: null, rthReason: null, flightTime: 0, throttle: 0,
    drainRate: 0, warnings: [], agl: 0, dist: 0, collided: 0, fenceHits: 0, ceilingHits: 0, lastAuto: false,
  };
}

function setMode(s, m) { if (MODES[m]) s.mode = m; return s.mode; }
function cycleMode(s, dir) { const i = MODE_ORDER.indexOf(s.mode); s.mode = MODE_ORDER[(i + (dir || 1) + MODE_ORDER.length) % MODE_ORDER.length]; return s.mode; }
function startRTH(s, reason) { if (s.landed && !s.armed) return false; s.phase = 'rth'; s.rthStage = 'climb'; s.rthReason = reason || 'manual'; return true; }
function cancelRTH(s) { if (s.phase === 'rth' || s.phase === 'landing') { s.phase = s.landed ? 'landed' : 'fly'; s.rthStage = null; } }

function baseDrain() { return 1 / LIMITS.enduranceS; }
/** Battery fraction per second for a given state of motion. */
function drainPerSec(mode, hSpeed, climb, wind) {
  const M = MODES[mode] || MODES.normal;
  const k = 0.9 + 0.4 * Math.pow(Math.min(1.3, hSpeed / 18), 2) + 0.12 * Math.max(0, climb) / 6 + 0.25 * Math.min(1.5, wind / 12);
  return baseDrain() * M.drain * k;
}

function groundOf(env, x, z) { return env && typeof env.groundAt === 'function' ? fin(env.groundAt(x, z), 0) : 0; }
function terrainOf(env, x, z) { return env && typeof env.terrainAt === 'function' ? fin(env.terrainAt(x, z), 0) : 0; }

/** Battery fraction needed to get home and land from here (with RTH climb), plus the reserve. */
function rthNeeded(s, env) {
  const dx = s.home.x - s.x, dz = s.home.z - s.z, dist = Math.hypot(dx, dz);
  const agl = s.y - terrainOf(env, s.x, s.z);
  const climb = dist > 15 ? Math.max(0, LIMITS.rthAlt - agl) : 0;
  const alt = Math.max(agl + climb, 1);
  const t = climb / MODES.normal.vup + dist / LIMITS.rthSpeed + alt / 1.8 + 6;
  return t * drainPerSec('normal', LIMITS.rthSpeed, 0, env && env._windSpeed || 0) * 1.2 + LIMITS.rthReserve;
}

function seekVel(s, tx, ty, tz, speed, slowR) {
  const dx = tx - s.x, dy = ty - s.y, dz = tz - s.z, d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return { vx: 0, vy: 0, vz: 0, d: 0 };
  const v = Math.min(speed, speed * d / (slowR || 8), Math.sqrt(2 * 3 * d));
  return { vx: dx / d * v, vy: dy / d * v, vz: dz / d * v, d };
}

/** One simulation step. Mutates and returns `s`. Never produces NaN: bad input is treated as zero. */
function stepDrone(s, input, env, dt) {
  input = input || {}; env = env || {};
  dt = clamp(fin(dt, 0), 0, 0.1);
  s.warnings = [];
  if (dt <= 0) return s;
  const M = MODES[s.mode] || MODES.normal, t = fin(env.t, 0);
  // wind (shared field), the drone compensates only part of it → visible drift
  let wx = 0, wz = 0;
  if (typeof env.wind === 'function') { const w = env.wind(s.x, s.z, t) || {}; wx = fin(w.x, 0); wz = fin(w.z, 0); }
  const windSpeed = Math.hypot(wx, wz);
  env._windSpeed = windSpeed;
  const terrain = terrainOf(env, s.x, s.z), ground = Math.max(groundOf(env, s.x, s.z), terrain);
  s.agl = s.y - terrain;

  if (input.rth) startRTH(s, 'manual');
  if (input.land && !s.landed) { s.phase = 'landing'; s.rthStage = null; }
  const u = clamp(fin(input.u, 0), -1, 1), f = clamp(fin(input.f, 0), -1, 1), r = clamp(fin(input.r, 0), -1, 1), yi = clamp(fin(input.yaw, 0), -1, 1);

  // ---- arming / take-off
  if (s.landed) {
    if ((input.takeoff || u > 0.3) && s.battery > LIMITS.critical + 0.02) { s.armed = true; s.landed = false; s.phase = 'takeoff'; }
    else {
      s.vx = s.vy = s.vz = 0; s.yawRate = 0; s.tiltF *= 0.8; s.tiltR *= 0.8; s.y = ground + LIMITS.gear;
      s.throttle = Math.max(0, s.throttle - dt * 0.8); if (s.throttle < 0.02) s.armed = false;
      s.drainRate = 0; s.dist = Math.hypot(s.x - s.home.x, s.z - s.home.z);
      return s;
    }
  }

  // ---- battery-driven safety
  if (s.phase !== 'rth' && s.phase !== 'landing' && s.phase !== 'takeoff') {
    const need = rthNeeded(s, env);
    if (s.battery <= need + 0.03 && Math.hypot(s.x - s.home.x, s.z - s.home.z) > 3) startRTH(s, 'low battery');
  }
  if (s.battery <= LIMITS.critical && s.phase !== 'landing') { s.phase = 'landing'; s.rthStage = null; s.rthReason = 'critical battery'; }

  // ---- target velocity + yaw rate
  let tvx = 0, tvy = 0, tvz = 0, tyawRate = 0, vmax = M.vmax, auto = false;
  const fwdX = -Math.sin(s.yaw), fwdZ = -Math.cos(s.yaw), rgtX = Math.cos(s.yaw), rgtZ = -Math.sin(s.yaw);
  if (s.phase === 'takeoff') {
    tvy = 1.6; if (s.agl >= 1.6 || s.y - ground >= 1.6) s.phase = 'fly';
    tvx = (fwdX * f + rgtX * r) * M.vmax * 0.3; tvz = (fwdZ * f + rgtZ * r) * M.vmax * 0.3;
  } else if (s.phase === 'landing') {
    const h = s.y - ground; tvy = -clamp(0.35 * h + 0.5, 0.5, 3);
    tvx = (fwdX * f + rgtX * r) * 1.5; tvz = (fwdZ * f + rgtZ * r) * 1.5; tyawRate = yi * M.yawRate * 0.5;
  } else if (s.phase === 'rth') {
    auto = true; vmax = LIMITS.rthSpeed;
    const dx = s.home.x - s.x, dz = s.home.z - s.z, d = Math.hypot(dx, dz);
    const cruiseY = Math.min(terrain + LIMITS.ceilingAGL - 2, Math.max(s.y, terrain + LIMITS.rthAlt));
    if (s.rthStage === 'climb') {
      if (d < 15) s.rthStage = 'return';
      else { tvy = MODES.normal.vup; if (s.y >= cruiseY - 0.5) s.rthStage = 'return'; }
    }
    if (s.rthStage === 'return') {
      const v = seekVel(s, s.home.x, s.y, s.home.z, LIMITS.rthSpeed, 14);
      tvx = v.vx; tvz = v.vz; tvy = clamp((cruiseY - s.y) * 0.8, -1, 1) * (d > 15 ? 1 : 0);
      if (d > 2) tyawRate = clamp(wrapAngle(headingToPoint(dx, dz) - s.yaw) * 2, -M.yawRate, M.yawRate);
      if (d < 1.2 && Math.hypot(s.vx, s.vz) < 1.2) s.rthStage = 'descend';
    }
    if (s.rthStage === 'descend') {
      const v = seekVel(s, s.home.x, s.y, s.home.z, 2, 2); tvx = v.vx; tvz = v.vz;
      const h = s.y - ground; tvy = -clamp(0.35 * h + 0.5, 0.5, 4);
    }
  } else {
    if (input.auto) {
      auto = true; const a = input.auto;
      tvx = fin(a.vx, 0); tvy = fin(a.vy, 0); tvz = fin(a.vz, 0);
      if (a.yaw != null && Number.isFinite(a.yaw)) tyawRate = clamp(wrapAngle(a.yaw - s.yaw) * 2.2, -M.yawRate, M.yawRate);
      else tyawRate = yi * M.yawRate;
    } else {
      tvx = (fwdX * f + rgtX * r) * M.vmax; tvz = (fwdZ * f + rgtZ * r) * M.vmax;
      tvy = u > 0 ? u * M.vup : u * M.vdown;
      tyawRate = yi * M.yawRate;
    }
  }
  s.lastAuto = auto;
  // clamp to the mode envelope
  const hs = Math.hypot(tvx, tvz); if (hs > vmax) { tvx *= vmax / hs; tvz *= vmax / hs; }
  tvy = clamp(tvy, -Math.max(M.vdown, 4), Math.max(M.vup, auto ? 4 : 0));
  // wind drift: the uncompensated share of the wind adds to the commanded velocity
  // (autopilot / RTH use GPS position hold, which cancels most of it)
  const drift = (1 - M.authority) * (auto ? 0.15 : 1);
  tvx += wx * drift; tvz += wz * drift;

  // ---- inertia: limited, smoothed acceleration
  const ax0 = tvx - s.vx, az0 = tvz - s.vz, al = Math.hypot(ax0, az0), amax = M.acc * dt * (auto ? 1.2 : 1);
  const k = al > amax ? amax / al : 1;
  const dvx = ax0 * k, dvz = az0 * k;
  s.vx += dvx; s.vz += dvz;
  const ay0 = tvy - s.vy, aymax = M.acc * 1.4 * dt; s.vy += clamp(ay0, -aymax, aymax);
  s.yawRate += (tyawRate - s.yawRate) * Math.min(1, dt * 6);
  s.yaw = wrapAngle(s.yaw + s.yawRate * dt);
  // attitude: tilt into the acceleration + aerodynamic lean with speed (body frame)
  const accF = (dvx * fwdX + dvz * fwdZ) / dt, accR = (dvx * rgtX + dvz * rgtZ) / dt;
  const vF = s.vx * fwdX + s.vz * fwdZ, vR = s.vx * rgtX + s.vz * rgtZ;
  const wantF = clamp(Math.atan2(accF, G) * 1.6 + vF / 18 * 0.35, -M.tilt, M.tilt);
  const wantR = clamp(Math.atan2(accR, G) * 1.6 + vR / 18 * 0.35, -M.tilt, M.tilt);
  const kt = Math.min(1, dt * 7); s.tiltF += (wantF - s.tiltF) * kt; s.tiltR += (wantR - s.tiltR) * kt;

  // ---- integrate
  let nx = s.x + s.vx * dt, ny = s.y + s.vy * dt, nz = s.z + s.vz * dt;
  // obstacles (soft): push the body sphere out of boxes and tree crowns
  const R = LIMITS.radius;
  if (env.boxes) for (const b of env.boxes) {
    if (ny < b.min.y - R || ny > b.max.y + R) continue;
    const cx = clamp(nx, b.min.x, b.max.x), cy = clamp(ny, b.min.y, b.max.y), cz = clamp(nz, b.min.z, b.max.z);
    const dx = nx - cx, dy = ny - cy, dz = nz - cz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= R * R) continue;
    s.collided++;
    if (d2 > 1e-10) { const d = Math.sqrt(d2), p = (R - d) / d; nx += dx * p; ny += dy * p; nz += dz * p; if (dy > 0 && Math.abs(dy) >= Math.max(Math.abs(dx), Math.abs(dz))) s.vy = Math.max(0, s.vy); }
    else { ny = b.max.y + R; s.vy = Math.max(0, s.vy); }
    s.vx *= 0.5; s.vz *= 0.5;
  }
  if (env.trees) for (const tr of env.trees) {
    const dx = nx - tr.x, dz = nz - tr.z, rr = (tr.r || 2.5) + R, d = Math.hypot(dx, dz);
    if (d >= rr || ny > (tr.h || 8) + R || d < 1e-6) continue;
    const p = (rr - d) / d * Math.min(1, dt * 8); nx += dx * p; nz += dz * p;
  }
  // geofence (illustrative)
  const F = LIMITS.fence, fdx = nx - F.x, fdz = nz - F.z, fd = Math.hypot(fdx, fdz);
  if (fd > F.r) {
    nx = F.x + fdx / fd * F.r; nz = F.z + fdz / fd * F.r;
    const out = (s.vx * fdx + s.vz * fdz) / fd; if (out > 0) { s.vx -= out * fdx / fd; s.vz -= out * fdz / fd; }
    s.fenceHits++; s.warnings.push('GEOFENCE');
  } else if (fd > F.r - 25) s.warnings.push('NEAR GEOFENCE');
  // ceiling (illustrative 120 m above ground)
  const nTerrain = terrainOf(env, nx, nz), nGround = Math.max(groundOf(env, nx, nz), nTerrain);
  if (ny > nTerrain + LIMITS.ceilingAGL) { ny = nTerrain + LIMITS.ceilingAGL; if (s.vy > 0) s.vy = 0; s.ceilingHits++; s.warnings.push('ALTITUDE LIMIT'); }
  // ground / landing
  if (ny <= nGround + LIMITS.gear) {
    ny = nGround + LIMITS.gear;
    const landingPhase = s.phase === 'landing' || (s.phase === 'rth' && s.rthStage === 'descend');
    if (s.vy < 0) s.vy = 0;
    if ((landingPhase || (u < -0.3 && !auto)) && Math.hypot(s.vx, s.vz) < 1.5 && s.phase !== 'takeoff') {
      s.landed = true; s.phase = 'landed'; s.rthStage = null; s.vx = s.vy = s.vz = 0;
    }
  }
  s.x = nx; s.y = ny; s.z = nz;

  // ---- battery + telemetry
  const hsp = Math.hypot(s.vx, s.vz);
  s.drainRate = drainPerSec(s.mode, hsp, s.vy, windSpeed);
  s.battery = clamp(s.battery - s.drainRate * dt, 0, 1);
  s.flightTime += dt;
  const thr = s.landed ? 0.15 : clamp(0.52 + 0.2 * s.vy / M.vup + 0.25 * Math.hypot(s.tiltF, s.tiltR) / 0.6 + 0.05 * windSpeed / 10, 0.25, 1);
  s.throttle += (thr - s.throttle) * Math.min(1, dt * 5);
  s.agl = s.y - nTerrain;
  s.dist = Math.hypot(s.x - s.home.x, s.z - s.home.z);
  if (s.battery < 0.2) s.warnings.push(s.battery < 0.1 ? 'CRITICAL BATTERY' : 'LOW BATTERY');
  if (s.phase === 'rth') s.warnings.push('RETURNING HOME' + (s.rthReason === 'low battery' ? ' (LOW BATTERY)' : ''));
  if (windSpeed > 9) s.warnings.push('STRONG WIND');
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'yawRate', 'tiltF', 'tiltR', 'battery', 'throttle']) if (!Number.isFinite(s[key])) s[key] = key === 'battery' ? 0 : key === 'x' || key === 'z' || key === 'y' ? s.home[key] : 0;
  return s;
}

/** Values shown on the FPV HUD (single source of truth for the overlay and its tests). */
function hud(s) {
  const hsp = Math.hypot(s.vx, s.vz);
  const rate = s.drainRate > 0 ? s.drainRate : drainPerSec(s.mode, 0, 0, 0);
  return {
    battery: Math.round(s.battery * 100), timeLeftS: Math.max(0, Math.round(Math.max(0, s.battery - LIMITS.rthReserve) / rate)),
    agl: +s.agl.toFixed(1), hSpeed: +hsp.toFixed(1), vSpeed: +s.vy.toFixed(1), dist: Math.round(s.dist),
    heading: Math.round(((-s.yaw * 180 / Math.PI) % 360 + 360) % 360), mode: (MODES[s.mode] || MODES.normal).label,
    phase: s.phase, warnings: s.warnings.slice(), tiltF: s.tiltF, tiltR: s.tiltR, flightTime: s.flightTime,
  };
}

/* ------------------------------------------------------------------ autopilot paths */
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return { x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) };
}
/** Arc-length-parameterised Catmull–Rom spline through `points` [{x,y,z,...}]. */
function buildPath(points, closed) {
  const P = points.slice(), n = P.length;
  if (n < 2) return { samples: P.map((p) => ({ x: p.x, y: p.y, z: p.z, s: 0, seg: 0 })), length: 0, points: P, closed: !!closed };
  const at = (i) => (closed ? P[(i + n) % n] : P[clamp(i, 0, n - 1)]);
  const segs = closed ? n : n - 1, samples = []; let s = 0, prev = null;
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < 24; k++) {
      const q = catmull(at(i - 1), at(i), at(i + 1), at(i + 2), k / 24);
      if (prev) s += Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
      samples.push({ x: q.x, y: q.y, z: q.z, s, seg: i }); prev = q;
    }
  }
  const last = closed ? P[0] : P[n - 1]; s += Math.hypot(last.x - prev.x, last.y - prev.y, last.z - prev.z);
  samples.push({ x: last.x, y: last.y, z: last.z, s, seg: segs - 1 });
  return { samples, length: s, points: P, closed: !!closed };
}
function pathPoint(path, d) {
  const S = path.samples; if (!S.length) return { x: 0, y: 0, z: 0, seg: 0 };
  if (path.closed && path.length > 0) d = ((d % path.length) + path.length) % path.length; else d = clamp(d, 0, path.length);
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= d) lo = m; else hi = m; }
  const a = S[lo], b = S[hi], f = b.s > a.s ? (d - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, seg: a.seg };
}
/** Pure-pursuit along a path. Returns { auto, d (new progress), done }. `look` optional {x,z} to face. */
function followPath(s, path, d, speed, look) {
  const near = pathPoint(path, d);
  const lag = Math.hypot(near.x - s.x, near.y - s.y, near.z - s.z);
  const ahead = pathPoint(path, d + 10);
  const v = seekVel(s, ahead.x, ahead.y, ahead.z, speed, 6);
  const yaw = look ? headingToPoint(look.x - s.x, look.z - s.z) : headingToPoint(ahead.x - s.x, ahead.z - s.z);
  return { auto: { vx: v.vx, vy: v.vy, vz: v.vz, yaw }, lag, seg: near.seg };
}
/** Advance the path progress by the drone's own progress (projected), never ahead of where it can fly. */
function advanceOnPath(s, path, d, dt, speed) {
  const near = pathPoint(path, d), lag = Math.hypot(near.x - s.x, near.y - s.y, near.z - s.z);
  const rate = speed * (lag < 5 ? 1 : lag < 12 ? 0.5 : 0.1);
  const nd = d + rate * clamp(fin(dt, 0), 0, 0.1);
  return path.closed ? nd : Math.min(nd, path.length);
}
function orbitInput(s, c, radius, speed, dir) {
  const dx = s.x - c.x, dz = s.z - c.z, d = Math.hypot(dx, dz) || 1e-3, ux = dx / d, uz = dz / d;
  const sgn = dir < 0 ? -1 : 1, tx = -uz * sgn, tz = ux * sgn;
  const radial = clamp((radius - d) * 0.8, -4, 4);
  return { vx: tx * speed + ux * radial, vy: clamp(((c.y != null ? c.y : s.y) - s.y) * 0.6, -2, 2), vz: tz * speed + uz * radial, yaw: headingToPoint(c.x - s.x, c.z - s.z) };
}
function seekInput(s, target, speed, yaw) { const v = seekVel(s, target.x, target.y, target.z, speed, 8); return { vx: v.vx, vy: v.vy, vz: v.vz, yaw: yaw == null ? undefined : yaw, d: v.d }; }
/** Follow-me: hold a point `back` metres behind and `up` above the subject {x,y,z,yaw}, camera facing the subject. */
function followInput(s, subj, back, up) {
  const bx = subj.x + Math.sin(subj.yaw) * back, bz = subj.z + Math.cos(subj.yaw) * back, by = subj.y + up;
  const v = seekVel(s, bx, by, bz, 12, 6);
  return { vx: v.vx, vy: v.vy, vz: v.vz, yaw: headingToPoint(subj.x - s.x, subj.z - s.z) };
}

module.exports = {
  MODES, MODE_ORDER, LIMITS, createDroneState, stepDrone, setMode, cycleMode, startRTH, cancelRTH, rthNeeded, drainPerSec, hud,
  buildPath, pathPoint, followPath, advanceOnPath, orbitInput, seekInput, followInput, headingToPoint, wrapAngle,
};
