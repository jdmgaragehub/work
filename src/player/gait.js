'use strict';
/**
 * Player locomotion + camera maths (B9, WS8.1). PURE: no THREE, no DOM — unit-tested in test/player.test.js.
 *
 *   selectGait({speed, crouch, grounded, turnRate, sitting}) → 'idle'|'walk'|'run'|'crouch'|'crouch_walk'|'turn'|'sit'|'air'
 *   stepLength(speed) → metres per step ; advancePhase(phase, speed, dt) → phase (π per step, distance-synced = no foot sliding)
 *   gaitPose(gait, phase, speed, crouch, t) → { root:[x,y,z], hips:[..], ..., ftR:[..] } joint Euler offsets (humanoid joints)
 *   legFK(L1, L2, thigh, knee) → {y, z} ankle relative to hip ; legIK(L1, L2, y, z) → {thigh, knee}
 *   plantFeet(o) → pelvis drop + per-leg IK so ankles never sink below (and, when planted, sit on) the ground
 *   rayBoxDist(origin, dir, box, maxT) → distance or Infinity ; springArm(o) → collision-shortened arm length
 *   damp(cur, target, lambda, dt) → frame-rate-independent exponential smoothing
 *   VIEWS: the four walk-mode camera views (cycled with V)
 */

const VIEWS = ['pov_body', 'pov_hands', 'third', 'shoulder'];
const VIEW_LABELS = { pov_body: 'POV + body', pov_hands: 'POV (hands)', third: 'Third person', shoulder: 'Over shoulder' };
const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'thL', 'knL', 'ftL', 'thR', 'knR', 'ftR'];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fin = (x, d) => (Number.isFinite(x) ? x : d);

function selectGait(o) {
  o = o || {};
  const speed = Math.max(0, fin(o.speed, 0)), crouch = fin(o.crouch, 0), turn = Math.abs(fin(o.turnRate, 0));
  if (o.sitting) return 'sit';
  if (o.grounded === false && fin(o.airTime, 1) > 0.15) return 'air';
  if (crouch > 0.5) return speed > 0.3 ? 'crouch_walk' : 'crouch';
  if (speed > 4.6) return 'run';
  if (speed > 0.3) return 'walk';
  if (turn > 1.2) return 'turn';
  return 'idle';
}

/** Step length grows with speed (≈0.62 m at 1.4 m/s, ≈1.6 m when sprinting). */
function stepLength(speed) { return clamp(0.42 + 0.17 * Math.max(0, fin(speed, 0)), 0.45, 1.65); }
function advancePhase(phase, speed, dt) { return fin(phase, 0) + Math.max(0, fin(speed, 0)) * fin(dt, 0) / stepLength(speed) * Math.PI; }

function blankPose() { const P = { root: [0, 0, 0] }; for (const j of JOINTS) P[j] = [0, 0, 0]; return P; }

/**
 * Locomotion pose for the humanoid rig (rotation.x < 0 swings a thigh forward, knee > 0 flexes).
 * `phase` advances π per step. `speed` m/s. `crouch` 0..1 lowers the pelvis (legs are then solved by plantFeet).
 */
function gaitPose(gait, phase, speed, crouch, t) {
  const P = blankPose();
  speed = Math.max(0, fin(speed, 0)); crouch = clamp(fin(crouch, 0), 0, 1); t = fin(t, 0); phase = fin(phase, 0);
  const s = Math.sin(phase), c2 = Math.cos(2 * phase);
  const run = clamp((speed - 3.6) / 2.4, 0, 1);
  const moving = gait === 'walk' || gait === 'run' || gait === 'crouch_walk' || gait === 'turn';
  // relaxed arms baseline
  P.shL[2] = 0.08; P.shR[2] = -0.08; P.elL[0] = -0.16; P.elR[0] = -0.16; P.haL[2] = -0.05; P.haR[2] = 0.05;
  if (moving) {
    const amp = gait === 'turn' ? 0.12 : clamp(0.16 + 0.075 * speed, 0.2, 0.62) * (gait === 'crouch_walk' ? 0.75 : 1);
    P.thL[0] = -amp * s; P.thR[0] = amp * s;
    const kneeLift = 0.75 + 0.75 * run;
    P.knL[0] = 0.06 + kneeLift * Math.pow(Math.max(0, Math.cos(phase - 0.35)), 2);
    P.knR[0] = 0.06 + kneeLift * Math.pow(Math.max(0, Math.cos(phase - 0.35 + Math.PI)), 2);
    P.ftL[0] = -0.22 * Math.max(0, -Math.sin(phase + 0.5)) + 0.12 * Math.max(0, s) - P.knL[0] * 0.25;
    P.ftR[0] = -0.22 * Math.max(0, Math.sin(phase + 0.5)) - 0.12 * Math.max(0, s) - P.knR[0] * 0.25;
    const bounce = (0.012 + 0.03 * run) * (gait === 'turn' ? 0.3 : 1);
    P.root[1] = -0.018 - 0.02 * run + bounce * c2;
    P.root[0] = 0.014 * s * (1 - run * 0.5);
    P.hips[1] = -0.08 * s; P.hips[2] = 0.03 * s;
    P.chest[1] = 0.11 * s; P.head[1] = -0.05 * s;
    P.spine[0] = 0.04 + 0.16 * run; P.neck[0] = -0.03 - 0.1 * run;
    const arm = 0.22 + 0.5 * run;
    P.shL[0] = arm * s; P.shR[0] = -arm * s;
    const elb = 0.2 + 1.05 * run;
    P.elL[0] = -(elb + 0.25 * Math.max(0, -s) * (1 + run)); P.elR[0] = -(elb + 0.25 * Math.max(0, s) * (1 + run));
    P.shL[2] = 0.1; P.shR[2] = -0.1;
  } else {
    // idle: weight shift + breathing
    const w = Math.sin(t * 0.42), br = Math.sin(t * Math.PI * 2 * 0.23);
    P.root[0] = 0.014 * w; P.hips[2] = 0.03 * w; P.spine[2] = -0.022 * w;
    P.chest[0] = -0.02 - 0.012 * br; P.shL[0] = 0.02 * br; P.shR[0] = 0.02 * br;
    P.knL[0] = 0.06 * Math.max(0, w); P.knR[0] = 0.06 * Math.max(0, -w);
    P.head[1] = 0.05 * Math.sin(t * 0.17);
  }
  if (crouch > 0) {
    P.root[1] -= 0.36 * crouch; P.root[2] -= 0.05 * crouch;
    P.spine[0] += 0.32 * crouch; P.chest[0] += 0.12 * crouch; P.neck[0] -= 0.25 * crouch; P.head[0] -= 0.12 * crouch;
    P.shL[0] -= 0.35 * crouch; P.shR[0] -= 0.35 * crouch; P.elL[0] -= 0.5 * crouch; P.elR[0] -= 0.5 * crouch;
    // pre-bend so the IK starts from a natural squat (knees forward)
    P.thL[0] -= 0.9 * crouch; P.thR[0] -= 0.9 * crouch; P.knL[0] += 1.5 * crouch; P.knR[0] += 1.5 * crouch;
    P.ftL[0] -= 0.55 * crouch; P.ftR[0] -= 0.55 * crouch;
  }
  return P;
}

/** Ankle position relative to the hip joint in the sagittal plane (y up, z forward). */
function legFK(L1, L2, thigh, knee) {
  const a = thigh, b = thigh + knee;
  return { y: -L1 * Math.cos(a) - L2 * Math.cos(b), z: -L1 * Math.sin(a) - L2 * Math.sin(b) };
}

/** Two-bone IK, knee bending forward. Returns thigh/knee angles that place the ankle at (y, z) (clamped to reach). */
function legIK(L1, L2, y, z) {
  let d = Math.hypot(y, z);
  const maxD = (L1 + L2) * 0.9995, minD = Math.abs(L1 - L2) + 1e-4;
  if (!(d > 1e-6)) { y = -minD; z = 0; d = minD; }
  const k = clamp(d, minD, maxD) / d; y *= k; z *= k; d = clamp(d, minD, maxD);
  const psi = Math.atan2(-z, -y);
  const A = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const K = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
  return { thigh: psi - A, knee: Math.PI - K };
}

/**
 * Foot planting. o = { L1, L2, hipH (hip height above the body's ground when root offset is 0), rootY (pose root offset),
 *   ankleH (ankle height above the sole), legs: [{thigh, knee, ground: height under this foot rel. to body ground}],
 *   plant 0..1 (1 = pull feet down onto the ground too, e.g. idle) }
 * → { pelvis (extra root y offset), legs: [{thigh, knee, ankleY (world rel. body ground)}] }
 */
function plantFeet(o) {
  const L1 = o.L1, L2 = o.L2, hipH = o.hipH, ankleH = o.ankleH || 0, plant = clamp(fin(o.plant, 0), 0, 1);
  const g = o.legs.map((l) => fin(l.ground, 0));
  // pelvis drops when a foot must reach lower than the body's ground (down a step); never rises.
  const pelvis = Math.min(0, Math.min.apply(null, g)) * (o.dropPelvis === false ? 0 : 1);
  const hip = hipH + fin(o.rootY, 0) + pelvis;
  const legs = o.legs.map((l, i) => {
    const fk = legFK(L1, L2, l.thigh, l.knee);
    const ankleY = hip + fk.y;
    const want = g[i] + ankleH;
    let target = ankleY;
    if (ankleY < want) target = want;                              // never sink into the ground / step
    else if (plant > 0) target = ankleY + (want - ankleY) * plant;   // planted feet: settle onto it
    if (Math.abs(target - ankleY) < 1e-5) return { thigh: l.thigh, knee: l.knee, ankleY };
    const ik = legIK(L1, L2, target - hip, fk.z);
    const res = legFK(L1, L2, ik.thigh, ik.knee);
    return { thigh: ik.thigh, knee: ik.knee, ankleY: hip + res.y };
  });
  return { pelvis, legs };
}

/** Slab test: distance along unit `dir` from `origin` to AABB `box` ({min:{x,y,z}, max:{x,y,z}}), or Infinity. */
function rayBoxDist(o, d, b, maxT) {
  let t0 = 0, t1 = maxT == null ? Infinity : maxT;
  for (const ax of ['x', 'y', 'z']) {
    const inv = 1 / d[ax];
    let ta = (b.min[ax] - o[ax]) * inv, tb = (b.max[ax] - o[ax]) * inv;
    if (Number.isNaN(ta) || Number.isNaN(tb)) { if (o[ax] < b.min[ax] || o[ax] > b.max[ax]) return Infinity; continue; }
    if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return Infinity;
  }
  return t0 > 0 ? t0 : Infinity; // start inside a box → ignore it (the body is never inside a wall)
}

/**
 * Spring arm: pivot + dir (unit, pointing from the pivot toward the camera) × len, shortened so the camera keeps
 * `pad` metres from any collider box and stays `groundPad` above the ground (groundAt(x, z) → height). Returns length.
 */
function springArm(o) {
  const p = o.pivot, d = o.dir, len = Math.max(0, fin(o.len, 3)), pad = o.pad == null ? 0.25 : o.pad, minLen = o.minLen == null ? 0.35 : o.minLen;
  let best = len;
  for (const b of o.boxes || []) {
    // inflate by pad so the near plane never enters the wall
    const B = { min: { x: b.min.x - pad, y: b.min.y - pad, z: b.min.z - pad }, max: { x: b.max.x + pad, y: b.max.y + pad, z: b.max.z + pad } };
    if (p.x > B.min.x && p.x < B.max.x && p.y > B.min.y && p.y < B.max.y && p.z > B.min.z && p.z < B.max.z) continue;
    const t = rayBoxDist(p, d, B, best);
    if (t < best) best = t;
  }
  if (o.groundAt) {
    // march the arm and stop above the ground
    const n = 8;
    for (let i = 1; i <= n; i++) {
      const t = best * i / n, x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t;
      const g = fin(o.groundAt(x, z), 0) + (o.groundPad == null ? 0.3 : o.groundPad);
      if (y < g) { const prevT = best * (i - 1) / n, py = p.y + d.y * prevT; const f = (py - g) / Math.max(1e-6, py - y); best = Math.max(0, prevT + (t - prevT) * clamp(f, 0, 1)); break; }
    }
  }
  return clamp(best, Math.min(minLen, len), len);
}

function damp(cur, target, lambda, dt) { return target + (cur - target) * Math.exp(-Math.max(0, lambda) * Math.max(0, fin(dt, 0))); }
/** Shortest signed angle a→b. */
function angleDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }

module.exports = { VIEWS, VIEW_LABELS, JOINTS, selectGait, stepLength, advancePhase, gaitPose, blankPose, legFK, legIK, plantFeet, rayBoxDist, springArm, damp, angleDiff, clamp };
