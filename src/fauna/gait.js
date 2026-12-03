'use strict';
/**
 * Pure gait state machine + horse ride control (V2 WS5.1/5.4, owner B6). No THREE, no DOM — unit-tested.
 *
 *   const g = createGait(speeds, {legLen, hop})   // speeds {walk, trot, canter, gallop} m/s
 *   g.update(speed, dt) → { gait, phase, freq, legs:[{stance, u, phase}×4 (LF,RF,LH,RH)], bob, pitch }
 *   gaitFor(speed, speeds, current) → gait id with hysteresis (no flicker at thresholds)
 *   createRideControl({speeds, calm}) → { up(), down(), steer(-1..1), step(dt, env) → {gait, speed, yawRate} }
 *   riderOffset(gait, phase) → { y, pitch } — saddle motion the seated rider follows (rider-sync).
 */
const GAITS = ['stand', 'walk', 'trot', 'canter', 'gallop'];

// Phase offsets per leg [LF, RF, LH, RH] (fraction of the cycle) and duty factor (stance fraction).
const PATTERN = {
  stand: { off: [0, 0, 0, 0], duty: 1 },
  walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.64 },     // lateral-sequence 4-beat walk
  trot: { off: [0, 0.5, 0.5, 0], duty: 0.46 },         // diagonal pairs
  canter: { off: [0.55, 0.3, 0.3, 0], duty: 0.4 },      // 3-beat, left lead
  gallop: { off: [0.62, 0.5, 0.1, 0], duty: 0.3 },      // 4-beat transverse gallop
  bound: { off: [0.5, 0.55, 0, 0.02], duty: 0.35 },     // rabbit / squirrel hop: hinds together, fronts together
};
// Stride length as a multiple of leg length per gait.
const STRIDE = { stand: 1, walk: 1.35, trot: 2.1, canter: 2.9, gallop: 3.8, bound: 2.6 };

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function frac(x) { return x - Math.floor(x); }

/** Gait for a speed, with ±12 % hysteresis around each threshold (threshold = midpoint between gait speeds). */
function gaitFor(speed, speeds, current = 'stand') {
  const s = Math.max(0, speed || 0);
  const th = {
    walk: Math.min(0.12, speeds.walk * 0.25),
    trot: (speeds.walk + speeds.trot) / 2,
    canter: (speeds.trot + speeds.canter) / 2,
    gallop: (speeds.canter + speeds.gallop) / 2,
  };
  const order = GAITS;
  const ci = Math.max(0, order.indexOf(current));
  // raw target
  let ti = 0;
  if (s >= th.walk) ti = 1; if (s >= th.trot) ti = 2; if (s >= th.canter) ti = 3; if (s >= th.gallop) ti = 4;
  if (ti === ci) return current;
  // hysteresis: only leave the current gait once past its boundary by 12 %
  if (ti > ci) { const b = th[order[ci + 1]]; return s >= b * 1.12 || ti > ci + 1 ? order[ti] : current; }
  const b = th[order[ci]]; return s <= b * 0.88 || ti < ci - 1 ? order[ti] : current;
}

function createGait(speeds, opts = {}) {
  const legLen = opts.legLen || 0.5; const hop = !!opts.hop;
  const st = { gait: 'stand', phase: 0, freq: 0, legs: [0, 1, 2, 3].map(() => ({ stance: true, u: 0, phase: 0 })), bob: 0, pitch: 0, blend: 1 };
  function update(speed, dt) {
    const g = gaitFor(speed, speeds, st.gait);
    if (g !== st.gait) { st.gait = g; st.blend = 0; }
    st.blend = Math.min(1, st.blend + dt * 4);
    const key = g === 'stand' ? 'stand' : hop && g !== 'walk' ? 'bound' : g;
    const stride = legLen * STRIDE[key];
    st.freq = g === 'stand' ? 0 : clamp(speed / stride, 0.3, 6);
    st.phase = frac(st.phase + st.freq * dt);
    const pat = PATTERN[key];
    for (let i = 0; i < 4; i++) {
      const p = frac(st.phase + pat.off[i]); const L = st.legs[i]; L.phase = p;
      if (g === 'stand') { L.stance = true; L.u = 0; continue; }
      if (p < pat.duty) { L.stance = true; L.u = p / pat.duty; } else { L.stance = false; L.u = (p - pat.duty) / (1 - pat.duty); }
    }
    const r = riderOffset(g, st.phase);
    st.bob = r.y * legLen; st.pitch = r.pitch; st.key = key; st.duty = pat.duty; st.stride = stride;
    return st;
  }
  return { state: st, update };
}

/** Saddle (and body) motion per gait: vertical offset (fraction of leg length) and pitch (rad). */
function riderOffset(gait, phase) {
  const s2 = Math.sin(phase * Math.PI * 4), s1 = Math.sin(phase * Math.PI * 2);
  switch (gait) {
    case 'walk': return { y: 0.012 * s2, pitch: 0.012 * s1 };
    case 'trot': return { y: 0.035 * Math.abs(s2) - 0.01, pitch: 0.01 * s2 };
    case 'canter': return { y: 0.05 * s1, pitch: 0.06 * Math.cos(phase * Math.PI * 2) };
    case 'gallop': return { y: 0.045 * s1, pitch: 0.08 * Math.cos(phase * Math.PI * 2) };
    default: return { y: 0, pitch: 0 };
  }
}

/**
 * Horse ride control: W/S step the requested gait, A/D steer. Calm assist (default on) limits acceleration, caps
 * the top gait at canter, and slows the horse automatically before obstacles and the paddock fence. No whip exists.
 */
function createRideControl(o = {}) {
  const speeds = o.speeds || { walk: 1.6, trot: 3.6, canter: 6, gallop: 10 };
  const st = { req: 0, speed: 0, gait: 'stand', steer: 0, calm: o.calm !== false, yawRate: 0 };
  const top = () => (st.calm ? 3 : 4);
  const target = (i) => [0, speeds.walk, speeds.trot, speeds.canter, speeds.gallop][i];
  return {
    state: st,
    up() { st.req = Math.min(top(), st.req + 1); return st.req; },
    down() { st.req = Math.max(0, st.req - 1); return st.req; },
    setCalm(v) { st.calm = !!v; st.req = Math.min(st.req, top()); },
    steer(v) { st.steer = clamp(v, -1, 1); },
    /** env {obstacle: distance m ahead or Infinity, boundary: 0..1 closeness to habitat edge} */
    step(dt, env = {}) {
      let want = target(st.req);
      const obs = env.obstacle == null ? Infinity : env.obstacle;
      if (obs < 12) want = Math.min(want, Math.max(0, (obs - 1.5) * 0.6));
      if (env.boundary > 0.7) want = Math.min(want, speeds.walk);
      const acc = st.calm ? 1.2 : 2.4, dec = st.calm ? 2.5 : 3.5;
      const dv = want - st.speed;
      st.speed += clamp(dv, -dec * dt, acc * dt);
      if (st.speed < 0.02 && want === 0) st.speed = 0;
      st.gait = gaitFor(st.speed, speeds, st.gait);
      // turning rate falls with speed (a galloping horse turns wide); calm assist smooths it
      const maxRate = 1.4 / (1 + st.speed * 0.18);
      const tgt = st.steer * maxRate;
      st.yawRate += (tgt - st.yawRate) * Math.min(1, dt * (st.calm ? 3 : 6));
      return { gait: st.gait, speed: st.speed, yawRate: st.yawRate, req: GAITS[st.req] };
    },
  };
}

/** Two-bone IK in a plane: thigh a, shin b, target distance d → [hipAngle, kneeAngle] (rad, knee 0 = straight). */
function twoBoneIK(a, b, dx, dy, bendSign = 1) {
  const d = clamp(Math.hypot(dx, dy), Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const cosK = clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1);
  const knee = Math.PI - Math.acos(cosK);
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const base = Math.atan2(dx, -dy); // angle from straight down
  const hip = base - bendSign * Math.acos(cosA);
  return [hip, bendSign * knee];
}

module.exports = { GAITS, PATTERN, STRIDE, gaitFor, createGait, riderOffset, createRideControl, twoBoneIK };
