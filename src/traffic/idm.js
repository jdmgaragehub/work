'use strict';
/**
 * Traffic AI (B5, PURE — no THREE, no DOM).
 * Intelligent Driver Model (Treiber, Hennecke & Helbing 2000, Phys. Rev. E 62:1805):
 *   a_IDM = a·[1 − (v/v0)^δ − (s_star / s)^2],  s_star = s0 + max(0, v·T + v·Δv / (2·√(a·b))),  δ = 4.
 * plus: simple MOBIL-style lane changes (incentive + safety), signalised junctions (B4's signals.js), priority
 * junctions and roundabout entries with gap acceptance, junction "claims" (a connector may only be entered when no
 * conflicting connector is claimed / occupied and the exit lane has room → no box blocking, no crossing paths),
 * obstacles (player, pedestrians on crossings, zebra requests) → brake + honk, ambulance sirens (others pull aside).
 * Left-hand traffic throughout (see graph.js).
 *
 *   const T = createTrafficSim(net, { signals, seed, tier, maxVehicles, clock })
 *   T.update(dt, { focus:{x,z}|null, obstacles:[{x,z,r,kind}], hour, rain, storm })
 *   T.vehicles (live array), T.stats(), T.setDensity(f), T.events (drained by the caller: honk / siren)
 */
const { pointAt } = require('./graph.js');

const TYPES = {
  hatchback: { len: 3.7, wid: 1.68, h: 1.5, v0: 14, a: 1.4, b: 2.2, w: 13 },
  sedan:     { len: 4.5, wid: 1.76, h: 1.45, v0: 15, a: 1.3, b: 2.2, w: 11 },
  suv:       { len: 4.7, wid: 1.88, h: 1.8, v0: 15, a: 1.2, b: 2.1, w: 6 },
  pickup:    { len: 5.1, wid: 1.82, h: 1.8, v0: 14, a: 1.1, b: 2.0, w: 5 },
  minivan:   { len: 3.8, wid: 1.5, h: 1.9, v0: 12, a: 1.0, b: 2.0, w: 5 },
  bus:       { len: 10.5, wid: 2.5, h: 3.2, v0: 11, a: 0.8, b: 1.6, w: 3 },
  truck:     { len: 9.2, wid: 2.45, h: 3.7, v0: 10, a: 0.6, b: 1.5, w: 3 },
  rickshaw:  { len: 2.75, wid: 1.32, h: 1.8, v0: 9, a: 1.0, b: 2.0, w: 12 },
  chingchi:  { len: 3.1, wid: 1.35, h: 1.75, v0: 8, a: 0.9, b: 2.0, w: 5 },
  motorbike: { len: 1.95, wid: 0.75, h: 1.6, v0: 13, a: 1.8, b: 2.6, w: 15 },
  scooter:   { len: 1.8, wid: 0.72, h: 1.55, v0: 11, a: 1.6, b: 2.5, w: 5 },
  bicycle:   { len: 1.75, wid: 0.6, h: 1.7, v0: 5, a: 0.8, b: 2.0, w: 5 },
  tonga:     { len: 4.9, wid: 1.6, h: 2.4, v0: 4.2, a: 0.6, b: 1.8, w: 2 },
  ambulance: { len: 5.1, wid: 1.92, h: 2.35, v0: 15, a: 1.3, b: 2.2, w: 1 },
};
const TYPE_IDS = Object.keys(TYPES);
const TIER_N = { low: 0.45, medium: 0.7, high: 1, ultra: 1.3 };
const BASE_VEHICLES = 72; // High tier, daytime
const B_MAX = 9;          // emergency braking limit (m/s²)

/** IDM acceleration. gap = bumper-to-bumper distance to the leader (Infinity = free road), dv = v − vLeader. */
function idmAccel(v, v0, gap, dv, p) {
  const a = p.a, b = p.b, s0 = p.s0 != null ? p.s0 : 2, T = p.T != null ? p.T : 1.4;
  const free = 1 - Math.pow(Math.max(0, v) / Math.max(0.1, v0), 4);
  if (!(gap < 1e6)) return Math.max(-B_MAX, a * free);
  if (gap <= 0.05) return -B_MAX;
  const ss = s0 + Math.max(0, v * T + (v * dv) / (2 * Math.sqrt(a * b)));
  return Math.max(-B_MAX, Math.min(a, a * (free - (ss / gap) * (ss / gap))));
}

function hourFactor(h) {
  h = ((h % 24) + 24) % 24;
  if (h < 5) return 0.3; if (h < 7) return 0.55; if (h < 10) return 1.0; if (h < 16) return 0.86; if (h < 20) return 1.0; if (h < 23) return 0.6; return 0.4;
}

function rngOf(seed) {
  let a = [...String(seed == null ? 'traffic' : seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function createTrafficSim(net, opts = {}) {
  const rng = rngOf(opts.seed || 'traffic');
  const signals = opts.signals || null;
  const P = net.paths;
  for (const p of P) { p.vehicles = []; p.ghosts = []; p.claims = new Set(); }
  const feeders = P.map(() => []); for (const p of P) for (const n of p.next) feeders[n].push(p.id);
  const vehicles = []; const pool = [];
  const events = [];
  let nextId = 1, time = 0, density = 1, maxV = opts.maxVehicles || Math.round(BASE_VEHICLES * (TIER_N[opts.tier] || 1));
  const st = { spawned: 0, despawned: 0, honks: 0, maxStill: 0, emergency: 0 };
  let spawnAvoid = [];
  let env = { hour: 12, rain: 0, storm: false, speedF: 1 };
  const clock = () => (opts.clock ? opts.clock() : time);
  const totalW = TYPE_IDS.reduce((s, k) => s + TYPES[k].w, 0);
  const pickType = () => { let r = rng() * totalW; for (const k of TYPE_IDS) { r -= TYPES[k].w; if (r <= 0) return k; } return 'sedan'; };
  const spawnable = P.filter((p) => (p.kind === 'lane' && p.len > 45) || (p.kind === 'ring' && !p.ringPass && p.len > 25));
  const spawnW = spawnable.reduce((s, p) => s + p.len, 0);

  function pickNext(pid) {
    const p = P[pid]; if (!p.next.length) return null;
    if (p.next.length === 1) return p.next[0];
    let tot = 0; const w = p.next.map((n) => { const q = P[n]; const x = (q.turn === 'straight' ? 3 : q.turn === 'left' ? 1.6 : q.turn === 'right' ? 1.1 : q.kind === 'ring' ? 1.2 : 1) * (q.to != null && P[q.to].road === 'chowkN' ? 0.35 : 1); tot += x; return x; });
    let r = rng() * tot; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return p.next[i]; } return p.next[0];
  }
  function fillRoute(v) { while (v.route.length < 3) { const last = v.route.length ? v.route[v.route.length - 1] : v.path; if (last == null) break; const n = pickNext(last); if (n == null) { v.route.push(null); break; } v.route.push(n); } }

  function place(v) {
    const q = pointAt(P[v.path], v.s);
    let x = q.x, z = q.z;
    if (v.lc) { const k = v.lc.t / v.lc.T; const e = k * k * (3 - 2 * k); x += q.dz * v.lc.off * e; z += -q.dx * v.lc.off * e; }
    if (v.pull) { x += q.dz * v.pull; z += -q.dx * v.pull; }
    v.x = x; v.z = z; v.hx = q.dx; v.hz = q.dz;
    let dy = q.yaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    v.yawRate = v.yaw == null ? 0 : dy;
    v.yaw = q.yaw + (v.lc ? -Math.sign(v.lc.off) * 0.12 * Math.sin(Math.PI * v.lc.t / v.lc.T) : 0);
  }

  function spawn(focus, minR, maxR) {
    if (!spawnable.length) return null;
    let r = rng() * spawnW, path = spawnable[0];
    for (const p of spawnable) { r -= p.len; if (r <= 0) { path = p; break; } }
    const type = pickType(), T = TYPES[type];
    const s = 12 + rng() * Math.max(1, path.len - 45);
    const q = pointAt(path, s);
    if (focus) { const d = Math.hypot(q.x - focus.x, q.z - focus.z); if (d < minR || d > maxR) return null; }
    for (const o of spawnAvoid) if (Math.abs(o.x - q.x) < 25 && Math.abs(o.z - q.z) < 25) return null;
    for (const u of path.vehicles.concat(path.ghosts)) if (Math.abs(u.s - s) < (u.T.len + T.len) / 2 + 14) return null;
    const v = pool.pop() || {};
    Object.assign(v, { id: nextId++, type, T, path: path.id, s, v: 0, acc: 0, route: [], committed: false, claim: null, lc: null, lcCd: 3 + rng() * 4,
      still: 0, honkCd: 2 + rng() * 6, pull: 0, siren: type === 'ambulance' && rng() < 0.6, drv: 0.86 + rng() * 0.26, alive: true,
      yaw: null, yawRate: 0, spin: rng() * 6, steer: 0, brake: false, ind: 0, blocked: null, seed: rng(), dirt: rng(), color: Math.floor(rng() * 1e6) });
    v.p = { a: T.a, b: T.b, s0: 2, T: 1.3 + rng() * 0.4 };
    const lead = leaderOnPath(path, s, v, null);
    v.v = Math.max(0, Math.min(T.v0, path.speed) * 0.7 * Math.min(1, lead ? Math.max(0, lead.gap - 4) / 30 : 1));
    path.vehicles.push(v); fillRoute(v); place(v);
    vehicles.push(v); st.spawned++;
    return v;
  }
  function despawn(v) {
    v.alive = false;
    const p = P[v.path]; const i = p.vehicles.indexOf(v); if (i >= 0) p.vehicles.splice(i, 1);
    if (v.lc) { const g = P[v.lc.from].ghosts; const k = g.indexOf(v); if (k >= 0) g.splice(k, 1); }
    if (v.claim != null) P[v.claim].claims.delete(v);
    const j = vehicles.indexOf(v); if (j >= 0) vehicles.splice(j, 1);
    pool.push(v); st.despawned++;
  }

  // nearest vehicle ahead of s on path p (vehicles + lane-change ghosts)
  function leaderOnPath(p, s, self, sOffsetForGhost) {
    let best = null, bs = Infinity;
    for (const u of p.vehicles) if (u !== self && u.s > s - 1e-6 && u.s < bs && !(u.s === s && u.id < (self ? self.id : 0))) { bs = u.s; best = u; }
    for (const u of p.ghosts) if (u !== self && u.s > s && u.s < bs) { bs = u.s; best = u; }
    if (!best) return null;
    return { u: best, gap: best.s - s - (best.T.len + (self ? self.T.len : 0)) / 2 };
  }
  function followerOnPath(p, s, self) {
    let best = null, bs = -Infinity;
    for (const u of p.vehicles.concat(p.ghosts)) if (u !== self && u.s <= s && u.s > bs) { bs = u.s; best = u; }
    return best ? { u: best, gap: s - best.s - (best.T.len + self.T.len) / 2 } : null;
  }

  /** Leader along the planned route, merging feeders included. Returns {gap, vL} (gap Infinity when free). */
  function leader(v) {
    const p = P[v.path];
    let gap = Infinity, vL = 0;
    const L = leaderOnPath(p, v.s, v);
    if (L) { gap = L.gap; vL = L.u.v; }
    let dist = p.len - v.s; // distance from our centre to the end of the current path
    let cur = p;
    for (let k = 0; k < v.route.length && dist < 110; k++) {
      const nid = v.route[k]; if (nid == null) break;
      const n = P[nid];
      if (dist - v.T.len / 2 < gap) {
        for (const u of n.vehicles.concat(n.ghosts)) { const g = dist + u.s - (u.T.len + v.T.len) / 2; if (g < gap) { gap = g; vL = u.v; } }
        // other vehicles about to merge into n ahead of us (closer to the merge point)
        if (dist < 60) for (const fid of feeders[nid]) {
          if (fid === cur.id) continue; const f = P[fid];
          for (const u of f.vehicles) { const r = f.len - u.s; if (r < dist - 0.01 || (Math.abs(r - dist) < 0.01 && u.id < v.id)) { const g = dist - r - (u.T.len + v.T.len) / 2; if (g < gap) { gap = g; vL = u.v; } } }
        }
        // diverging siblings: vehicles just past the fork on another branch still occupy the fork
        if (k === 0) for (const alt of cur.next) { if (alt === nid) continue; for (const u of P[alt].vehicles) if (u.s < u.T.len + 3) { const g = dist + u.s - (u.T.len + v.T.len) / 2; if (g < gap) { gap = g; vL = u.v; } } }
      }
      dist += n.len; cur = n;
    }
    return { gap, vL };
  }

  function busy(pid, self) { const q = P[pid]; for (const u of q.claims) if (u !== self) return true; for (const u of q.vehicles) if (u !== self) return true; return false; }
  function signalOk(v, c) {
    if (!(c.ctl && c.ctl.type === 'signal' && signals)) return true;
    const rem = P[v.path].len - v.s - v.T.len / 2;
    const ph = signals.groupPhase(c.ctl.jid, c.ctl.group, clock());
    if (ph === 'red') return false;
    if (ph === 'amber' && rem > (v.v * v.v) / (2 * 4) + 1) return false;
    return true;
  }
  function permitted(v, c) {
    if (!signalOk(v, c)) return false;
    for (const id of c.conflicts) if (busy(id, v)) return false;
    // fairness: a vehicle that has waited longer at the line for a conflicting movement goes first
    for (const id of c.conflicts) { const r = P[id].req; if (r && r !== v && r.alive && r.path === P[id].from && r.holdT > 3 && r.holdT > (v.holdT || 0) && signalOk(r, P[id])) return false; }
    if (c.ctl && c.ctl.type === 'yield') {
      for (const y of c.yieldTo) {
        const q = P[y.path];
        // a priority vehicle matters when it is moving or already committed (a stopped, uncommitted one cannot go:
        // it would need a claim, and ours blocks it)
        for (const u of q.vehicles) { const d = q.len - u.s + y.extra; if (d < Math.max(16, u.v * 4.5) && (u.v > 0.5 || u.committed)) return false; }
        for (const fid of feeders[y.path]) { const f = P[fid]; if (f.kind === 'ring') for (const u of f.vehicles) { const d = f.len - u.s + q.len + y.extra; if (d < Math.max(16, u.v * 4.5)) return false; } }
      }
    }
    // exit room (no blocking the box)
    const exitId = c.next[0]; if (exitId != null) {
      const ex = P[exitId]; let minS = ex.len;
      for (const u of ex.vehicles.concat(ex.ghosts)) minS = Math.min(minS, u.s - u.T.len / 2);
      let need = v.T.len + 3;
      for (const fid of feeders[exitId]) for (const u of P[fid].claims) if (u !== v) need += u.T.len + 3;
      for (const fid of feeders[exitId]) for (const u of P[fid].vehicles) if (u !== v && !P[fid].claims.has(u)) need += u.T.len + 3;
      if (minS < need && ex.kind !== 'ring') return false;
      if (ex.kind === 'ring' && minS < v.T.len + 4) return false;
    }
    return true;
  }

  function obstacleGap(v, obstacles) {
    let gap = Infinity, kind = null;
    const look = Math.max(30, v.v * 3.6);
    for (const o of obstacles) {
      const dx = o.x - v.x, dz = o.z - v.z; if (dx * dx + dz * dz > (look + 8) * (look + 8)) continue;
      const f = dx * v.hx + dz * v.hz, lat = Math.abs(-dx * v.hz + dz * v.hx);
      if (lat > v.T.wid / 2 + o.r + (o.kind === 'ped' ? 1.6 : 0.45)) continue;
      const front = f - v.T.len / 2;
      if (o.kind === 'zebra' && front < 0.3) continue;
      // beside the body: on a straight the pedestrian waits for us to pass; while turning the rear sweeps → stop
      if (o.kind === 'ped' && front < -0.3 && !(P[v.path].kind === 'conn' && P[v.path].turn !== 'straight' && lat < v.T.wid / 2 + 1.6)) continue;
      if (front < -v.T.len - o.r || front > look) continue;
      const g = Math.max(0, front - o.r);
      if (g < gap) { gap = g; kind = o.kind; }
    }
    return { gap, kind };
  }

  function tryLaneChange(v, dt) {
    v.lcCd -= dt; if (v.lcCd > 0 || v.lc) return;
    v.lcCd = 0.8 + rng() * 0.6;
    const p = P[v.path]; if (p.kind !== 'lane' || !p.sib || v.committed) return;
    if (v.s < 15 || p.len - v.s < 55) return;
    const cur = leader(v); const v0 = targetSpeed(v);
    const aCur = idmAccel(v.v, v0, cur.gap, v.v - cur.vL, v.p);
    const siren = sirenBehind(v);
    for (const [side, tid] of [['out', p.sib.out], ['in', p.sib.in]]) {
      if (tid == null) continue;
      const t = P[tid]; const s2 = v.s * t.len / p.len;
      const L = leaderOnPath(t, s2, v), F = followerOnPath(t, s2, v);
      if (L && L.gap < 3 + v.v * 0.5) continue;
      if (F && (F.gap < 3 + F.u.v * 0.9 || idmAccel(F.u.v, F.u.T.v0, F.gap, F.u.v - v.v, F.u.p) < -2.5)) continue;
      const aNew = idmAccel(v.v, v0, L ? L.gap : Infinity, v.v - (L ? L.u.v : 0), v.p);
      const bias = side === 'out' ? -0.15 : 0.25; // keep left (kerbside) when nothing to gain — left-hand traffic
      if (aNew - aCur > 0.45 + bias || (siren && side === 'out' && !(siren.path === tid))) {
        // execute: move to the sibling lane, keep a ghost on the old one while the car slides across
        const off = (side === 'out' ? -1 : 1) * (p.laneW || 3.25); // lateral offset (left +) from the new lane back to the old
        p.vehicles.splice(p.vehicles.indexOf(v), 1); t.vehicles.push(v);
        v.path = tid; v.s = s2; v.lc = { from: p.id, t: 2.6, T: 2.6, off: -off * -1 };
        v.lc.off = side === 'out' ? (p.laneW || 3.25) * -1 : (p.laneW || 3.25);
        p.ghosts.push(v);
        v.ind = side === 'out' ? -1 : 1; // indicator: −1 left, +1 right
        v.route = []; fillRoute(v); v.committed = false;
        return;
      }
    }
  }
  function sirenBehind(v) {
    const p = P[v.path];
    for (const u of p.vehicles) if (u.siren && u.s < v.s && v.s - u.s < 45) return u;
    for (const fid of feeders[v.path]) for (const u of P[fid].vehicles) if (u.siren && P[fid].len - u.s + v.s < 45) return u;
    return null;
  }
  function targetSpeed(v) {
    const p = P[v.path];
    let v0 = Math.min(v.T.v0, p.speed) * v.drv * env.speedF;
    // anticipate a slower next path (turns, ring)
    const n = v.route[0] != null ? P[v.route[0]] : null;
    if (n) { const vn = Math.min(v.T.v0, n.speed) * v.drv * env.speedF; if (vn < v0) { const rem = Math.max(0, p.len - v.s); v0 = Math.min(v0, Math.sqrt(vn * vn + 2 * 1.4 * rem)); } }
    if (v.pull > 0.3) v0 *= 0.5;
    return Math.max(1, v0);
  }

  function step(dt, ctx) {
    time += dt;
    const obstacles = ctx.obstacles || [];
    for (const p of P) if (p.vehicles.length > 1) p.vehicles.sort((a, b) => a.s - b.s);
    // 1. decisions + accelerations (simultaneous update)
    for (const v of vehicles) {
      const p = P[v.path];
      tryLaneChange(v, dt);
      // roundabout: if the exit lane is jammed, go round again instead of stopping on the ring
      if (p.kind === 'ring' && p.len - v.s < 18 && v.route[0] != null && P[v.route[0]].kind === 'conn') {
        const ex = P[P[v.route[0]].to]; let minS = ex.len; for (const u of ex.vehicles) minS = Math.min(minS, u.s - u.T.len / 2);
        if (minS < v.T.len + 4) { const alt = p.next.find((n) => P[n].kind === 'ring'); if (alt != null) { v.route = [alt]; fillRoute(v); } }
      }
      const c = v.route[0] != null ? P[v.route[0]] : null;
      let { gap, vL } = leader(v);
      v.holding = false;
      if (c && c.managed && !v.committed) {
        const rem = p.len - v.s - v.T.len / 2;
        // only the first uncommitted vehicle of the queue may claim (claims held while queued → circular waits)
        let first = true; for (const u of p.vehicles) if (u !== v && u.s > v.s && !u.committed) { first = false; break; }
        if (first && rem < Math.max(22, (v.v * v.v) / (2 * 2) + 10)) {
          if (permitted(v, c)) { v.committed = true; v.claim = c.id; c.claims.add(v); }
        }
        if (!v.committed) {
          const g = rem - 0.4; if (g < gap) { gap = g; vL = 0; v.holding = true; }
          if (first && rem < 4) { if (signalOk(v, c)) { v.holdT = (v.holdT || 0) + dt; c.req = v; } } else v.holdT = 0;
        } else v.holdT = 0;
      } else v.holdT = 0;
      if (v.committed && c && c.req === v) c.req = null;
      const ob = obstacleGap(v, obstacles);
      if (ob.gap < gap) { gap = ob.gap; vL = 0; }
      v.blocked = ob.gap < 18 ? ob.kind : null;
      v.acc = idmAccel(v.v, targetSpeed(v), gap, v.v - vL, env.rain > 0.3 ? Object.assign({}, v.p, { T: v.p.T * 1.3, s0: 2.6 }) : v.p);
      v._gap = gap;
      if (gap < 0.3 && v.v > 0) { st.emergency++; v.acc = -1e9; if (opts.debug) opts.debug(v, P[v.path], gap); }
      // honks: blocked by a person / the player, or stuck behind a slow vehicle for a while
      v.honkCd -= dt;
      if (v.honkCd <= 0 && ((ob.kind === 'player' && ob.gap < 16) || (ob.kind === 'ped' && ob.gap < 7 && rng() < 0.3) || (gap < 10 && v.still > 7 && !v.holding && rng() < 0.15))) {
        events.push({ type: 'honk', id: v.id, vtype: v.type, x: v.x, z: v.z }); st.honks++; v.honkCd = 5 + rng() * 6;
      }
      // siren ahead? pull aside towards the kerb (left) and slow
      const sb = v.siren ? null : sirenBehind(v);
      const pullT = sb && p.kind === 'lane' && p.li === p.lanes - 1 && p.len - v.s > 25 ? Math.max(0, Math.min(0.9, ((p.laneW || 3.25) - v.T.wid) / 2 + 0.35)) : 0; v.pull += (pullT - v.pull) * Math.min(1, dt * 1.5);
    }
    // 2. integrate + advance along the route
    for (const v of vehicles.slice()) {
      const nv = Math.max(0, v.v + v.acc * dt);
      const ds = v.acc < -1e8 ? 0 : (nv > 0 ? Math.max(0, v.v * dt + 0.5 * v.acc * dt * dt) : (v.v * v.v) / (2 * Math.max(1e-6, -v.acc)));
      v.brake = v.acc < -0.6 || (v.v < 0.3 && nv < 0.3);
      v.v = nv; v.s += Math.min(ds, Math.max(0, v._gap - 0.05) + (v._gap === Infinity ? 1e9 : 0));
      v.still = v.v < 0.15 ? v.still + dt : 0; if (v.still > st.maxStill) st.maxStill = v.still;
      if (v.lc) { v.lc.t -= dt; if (v.lc.t <= 0) { const g = P[v.lc.from].ghosts; const k = g.indexOf(v); if (k >= 0) g.splice(k, 1); v.lc = null; v.ind = 0; } }
      let p = P[v.path];
      while (v.s > p.len) {
        const over = v.s - p.len;
        const nid = v.route.shift();
        if (nid == null) { despawn(v); break; }
        p.vehicles.splice(p.vehicles.indexOf(v), 1);
        if (v.claim === p.id) { p.claims.delete(v); v.claim = null; }
        if (v.lc) { const g = P[v.lc.from].ghosts; const k = g.indexOf(v); if (k >= 0) g.splice(k, 1); v.lc = null; }
        const n = P[nid]; n.vehicles.push(v); v.path = nid; v.s = over; p = n;
        if (v.claim != null && v.claim !== nid) { P[v.claim].claims.delete(v); v.claim = null; }
        v.committed = false; fillRoute(v);
        v.ind = 0;
      }
      if (!v.alive) continue;
      // indicators: next turn within 40 m
      if (!v.lc) { const n = v.route[0] != null ? P[v.route[0]] : null; const cur = P[v.path]; const turn = cur.kind === 'conn' ? cur.turn : n && n.kind === 'conn' && cur.len - v.s < 40 ? n.turn : null; v.ind = turn === 'left' ? -1 : turn === 'right' ? 1 : 0; }
      place(v);
      v.steer = Math.max(-0.5, Math.min(0.5, (v.yawRate / Math.max(dt, 1e-3)) * (v.T.len * 0.6) / Math.max(1, v.v)));
      v.spin += (v.v * dt) / 0.32;
    }
  }

  function update(dt, ctx = {}) {
    if (!(dt > 0)) return;
    env.hour = ctx.hour != null ? ctx.hour : env.hour; env.rain = ctx.rain || 0; env.storm = !!ctx.storm;
    env.speedF = ctx.storm ? 0.7 : env.rain > 0.3 ? 0.82 : 1;
    const focus = ctx.focus || null;
    const n = Math.max(1, Math.ceil(dt / 0.1)); const h = dt / n;
    for (let i = 0; i < n; i++) step(h, ctx);
    // population control: density by hour + weather, pooled spawn / despawn by distance
    const target = Math.round(maxV * density * hourFactor(env.hour) * (env.rain > 0.3 ? 0.85 : 1) * (ctx.storm ? 0.85 : 1));
    st.target = target;
    const minR = focus ? (ctx.spawnMin != null ? ctx.spawnMin : 80) : 0, maxR = focus ? (ctx.spawnMax || 300) : Infinity, desR = focus ? (ctx.despawn || 340) : Infinity;
    if (focus) for (const v of vehicles.slice()) if (Math.hypot(v.x - focus.x, v.z - focus.z) > desR && v.claim == null) despawn(v);
    if (ctx.breakDeadlocks) for (const v of vehicles.slice()) if (v.still > 180 && v.claim == null && (!focus || Math.hypot(v.x - focus.x, v.z - focus.z) > 60)) despawn(v);
    spawnAvoid = ctx.obstacles || [];
    let tries = ctx.spawnBurst || 6;
    while (vehicles.length < target && tries-- > 0) spawn(focus, minR, maxR);
    if (vehicles.length > target + 6) { const far = vehicles.filter((v) => v.claim == null && (!focus || Math.hypot(v.x - focus.x, v.z - focus.z) > 120)); if (far.length) despawn(far[0]); }
  }

  return {
    vehicles, events, net, TYPES,
    update,
    get time() { return time; },
    setDensity(f) { density = Math.max(0, Math.min(2, +f || 0)); },
    setMax(n) { maxV = Math.max(0, n | 0); },
    stats() {
      const counts = {}; for (const k of TYPE_IDS) counts[k] = 0; for (const v of vehicles) counts[v.type]++;
      return { active: vehicles.length, target: st.target || 0, counts, stuck: vehicles.filter((v) => v.still > 120).length, maxStill: Math.round(st.maxStill), spawned: st.spawned, despawned: st.despawned, honks: st.honks, emergency: st.emergency, time: Math.round(time) };
    },
    clear() { for (const v of vehicles.slice()) despawn(v); },
  };
}

/** Oriented-box overlap test (separating axis) for two vehicles {x, z, yaw, T:{len, wid}}. */
function overlap(a, b, shrink = 0.05) {
  const ax = [Math.sin(a.yaw), Math.cos(a.yaw)], ay = [Math.cos(a.yaw), -Math.sin(a.yaw)];
  const bx = [Math.sin(b.yaw), Math.cos(b.yaw)], by = [Math.cos(b.yaw), -Math.sin(b.yaw)];
  const d = [b.x - a.x, b.z - a.z];
  const ha = [a.T.len / 2 - shrink, a.T.wid / 2 - shrink], hb = [b.T.len / 2 - shrink, b.T.wid / 2 - shrink];
  for (const ax0 of [ax, ay, bx, by]) {
    const ra = ha[0] * Math.abs(ax[0] * ax0[0] + ax[1] * ax0[1]) + ha[1] * Math.abs(ay[0] * ax0[0] + ay[1] * ax0[1]);
    const rb = hb[0] * Math.abs(bx[0] * ax0[0] + bx[1] * ax0[1]) + hb[1] * Math.abs(by[0] * ax0[0] + by[1] * ax0[1]);
    if (Math.abs(d[0] * ax0[0] + d[1] * ax0[1]) > ra + rb) return false;
  }
  return true;
}

module.exports = { createTrafficSim, idmAccel, overlap, TYPES, TYPE_IDS, hourFactor, TIER_N, BASE_VEHICLES };
