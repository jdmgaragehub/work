'use strict';
/**
 * Pedestrian simulation on the sidewalk graph (B5, PURE — no THREE, no DOM).
 * Pedestrians stay on sidewalk edges, junction corners and crossings. Behaviours: walk, chat (pairs face each other),
 * shop (window-shopping, facing the shop fronts), phone, wait & cross (signal 'walk' phase at junctions; at zebras
 * they wait for a gap and make a request that traffic yields to), sit at chai stalls, vendors hawking, children
 * playing near a parent, umbrellas in rain, hurrying in a storm.
 *
 *   const S = createPedSim(net, { seed, count, signals, clock })
 *   S.update(dt, { vehicles, hour, rain, storm, focus })
 *   S.peds[]  { id, x, z, yaw, state, anim:'walk'|'idle'|'sit'|'talk', active, kid, female, umbrella, phone, speed }
 *   S.obstacles() → [{x, z, r, kind:'ped'|'zebra'}]  (for the traffic sim)
 *   S.spots → { chai:[{x,z,yaw,seats:[...]}], vendors:[{x,z,yaw}] }
 */
const { pointAt } = require('./graph.js');

function rngOf(seed) {
  let a = [...String(seed == null ? 'peds' : seed)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const LAT_MAX = 1.25; // lateral range on a 3.5 m sidewalk (keeps 0.5 m from the kerb / shop line)

function createPedSim(net, opts = {}) {
  const rng = rngOf(opts.seed || 'peds');
  const SWK = net.sidewalk; const E = SWK.edges, N = SWK.nodes, C = net.crossings;
  const signals = opts.signals || null;
  let time = 0; const clock = () => (opts.clock ? opts.clock() : time);
  const walkEdges = E.filter((e) => e.kind === 'walk' && e.len > 8);
  const totalLen = walkEdges.reduce((s, e) => s + e.len, 0);
  const crossState = C.map(() => ({ request: 0, peds: 0 }));

  // fixed spots: chai stalls (seated customers) and vendors, on the shop side of long sidewalks
  const spots = { chai: [], vendors: [], play: [] };
  const longEdges = walkEdges.filter((e) => e.len > 40 && e.outward);
  for (let i = 0; i < longEdges.length; i++) {
    const e = longEdges[i];
    const n = Math.max(1, Math.floor(e.len / 70));
    for (let k = 0; k < n; k++) {
      const s = e.len * (k + 0.5) / n; const q = pointAt(e, s);
      const ox = q.dz * e.outward, oz = -q.dx * e.outward; // outward (towards the shops)
      const yawIn = Math.atan2(-ox, -oz);                   // facing the road
      const kind = (i + k) % 3;
      if (kind === 0) {
        const cx = q.x + ox * 1.0, cz = q.z + oz * 1.0;
        spots.chai.push({ x: cx, z: cz, yaw: yawIn, edge: e.id, s, seats: [-1.1, 0, 1.1].map((d) => ({ x: cx + q.dx * d, z: cz + q.dz * d, yaw: yawIn, taken: -1 })) });
      } else if (kind === 1) spots.vendors.push({ x: q.x + ox * 0.9, z: q.z + oz * 0.9, yaw: yawIn, edge: e.id, s, taken: -1 });
      else spots.play.push({ x: q.x + ox * 0.2, z: q.z + oz * 0.2, edge: e.id, s, r: 1.0 });
    }
  }

  const count = opts.count || 100;
  const peds = [];
  function placeOnEdge(p, e, s, dir) { p.edge = e.id; p.s = s; p.dir = dir; p.lat = (0.3 + rng() * 0.9) * (rng() < 0.75 ? 1 : -1); }
  for (let i = 0; i < count; i++) {
    const female = rng() < 0.45, kid = rng() < 0.12;
    const p = { id: i, x: 0, z: 0, yaw: rng() * 6.28, state: 'walk', anim: 'walk', active: true, kid, female, umbrella: false, umbrellaP: rng(), phone: false,
      base: kid ? 1.5 + rng() * 0.4 : 1.15 + rng() * 0.35, speed: 1.3, timer: 0, edge: 0, s: 0, dir: 1, lat: 0.6, seat: null, cross: -1, wait: 0, rank: rng(), look: Math.floor(rng() * 1e6) };
    // stationary roles
    const freeSeat = spots.chai.flatMap((c) => c.seats).find((q) => q.taken < 0);
    const freeVendor = spots.vendors.find((q) => q.taken < 0);
    if (!kid && i % 9 === 1 && freeSeat) { freeSeat.taken = i; p.state = 'sit'; p.anim = 'sit'; p.seat = freeSeat; p.x = freeSeat.x; p.z = freeSeat.z; p.yaw = freeSeat.yaw; p.role = 'chai'; }
    else if (!kid && i % 13 === 2 && freeVendor) { freeVendor.taken = i; p.state = 'vendor'; p.anim = 'talk'; p.seat = freeVendor; p.x = freeVendor.x; p.z = freeVendor.z; p.yaw = freeVendor.yaw; p.role = 'vendor'; p.female = false; }
    else if (kid && spots.play.length && rng() < 0.5) { const sp = spots.play[i % spots.play.length]; p.state = 'play'; p.anim = 'walk'; p.seat = sp; p.ang = rng() * 6.28; p.role = 'play'; }
    else {
      let r = rng() * totalLen, e = walkEdges[0]; for (const w of walkEdges) { r -= w.len; if (r <= 0) { e = w; break; } }
      placeOnEdge(p, e, rng() * e.len, rng() < 0.5 ? 1 : -1); p.role = 'walker'; poseOnEdge(p); p.yaw = Math.atan2(p.hx, p.hz);
    }
    peds.push(p);
  }

  function poseOnEdge(p) {
    const e = E[p.edge]; const q = pointAt(e, p.s);
    const lx = q.dz * p.dir, lz = -q.dx * p.dir; // left of the walking direction
    const lat = e.kind === 'cross' ? Math.max(-1, Math.min(1, p.lat)) : p.lat;
    p.x = q.x + lx * lat; p.z = q.z + lz * lat;
    p.hx = q.dx * p.dir; p.hz = q.dz * p.dir;
  }
  function crossingSafe(cr, vehicles) {
    if (cr.kind === 'signal' && signals && cr.signalJ && !signals.walk(cr.signalJ, clock())) return false;
    const ax = cr.a[0], az = cr.a[1], dx = cr.b[0] - ax, dz = cr.b[1] - az, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    for (const v of vehicles || []) {
      const rx = v.x - ax, rz = v.z - az; const t = rx * ux + rz * uz; if (t < -2 || t > L + 2) continue;
      const dist = Math.abs(rx * uz - rz * ux); // distance from the crossing line
      if (dist < v.T.len / 2 + 3) return false;
      const toward = ((rx * uz - rz * ux) > 0 ? -1 : 1) * (v.hx * uz - v.hz * ux) > 0.3;
      if (toward && dist < 34 && v.v > 0.8) return false;
    }
    return true;
  }
  function vehicleAhead(p, vehicles) {
    const x = p.x + p.hx * 0.9, z = p.z + p.hz * 0.9;
    for (const v of vehicles) {
      const dx = x - v.x, dz = z - v.z; if (dx * dx + dz * dz > 64) continue;
      const f = Math.abs(dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)), l = Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw));
      const m = v.v > 0.5 ? 0.7 : 0.25;
      if (f < v.T.len / 2 + m && l < v.T.wid / 2 + m) return true;
    }
    return false;
  }
  function chooseNext(p, nodeId, cameFrom) {
    const n = N[nodeId];
    const opts2 = n.edges.filter((id) => id !== cameFrom);
    const list = opts2.length ? opts2 : n.edges;
    let tot = 0; const w = list.map((id) => { const x = E[id].kind === 'cross' ? 0.45 : 1; tot += x; return x; });
    let r = rng() * tot; for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; } return list[0];
  }

  function update(dt, ctx = {}) {
    if (!(dt > 0)) return; dt = Math.min(dt, 0.5); time += dt;
    const rain = ctx.rain || 0, storm = !!ctx.storm, vehicles = ctx.vehicles || [];
    const hour = ctx.hour != null ? ctx.hour : 12;
    const activeFrac = hour < 5 ? 0.25 : hour < 7 ? 0.5 : hour < 21 ? 1 : 0.55;
    for (const c of crossState) { c.request = Math.max(0, c.request - dt); c.peds = 0; }
    for (const p of peds) {
      p.active = p.role !== 'walker' ? (p.role === 'play' ? !storm && rain < 0.3 && activeFrac > 0.6 : activeFrac > 0.4 || p.role === 'chai') : p.rank < activeFrac;
      p.umbrella = rain > 0.25 && p.umbrellaP < 0.75 && p.role !== 'chai';
      if (!p.active && p.state !== 'cross') continue;
      const hurry = storm ? 1.5 : rain > 0.25 ? 1.15 : 1;
      if (p.role === 'chai' || p.role === 'vendor') { p.anim = p.role === 'chai' ? 'sit' : (Math.sin(time * 0.4 + p.id) > 0.2 ? 'talk' : 'idle'); continue; }
      if (p.role === 'play') { p.ang += dt * 1.6 * (p.id % 2 ? 1 : -1); p.x = p.seat.x + Math.cos(p.ang) * p.seat.r; p.z = p.seat.z + Math.sin(p.ang) * p.seat.r; p.yaw = Math.atan2(-Math.sin(p.ang), Math.cos(p.ang)) * (p.id % 2 ? 1 : -1); p.anim = 'walk'; continue; }
      const e = E[p.edge];
      if (p.state === 'wait') {
        const cr = C[e.crossing]; p.anim = 'idle'; p.wait += dt;
        if (cr.kind === 'zebra' && p.wait > 1.2) crossState[cr.id].request = 1.5;
        if (crossingSafe(cr, vehicles)) { p.state = 'cross'; p.wait = 0; }
        poseOnEdge(p); if (p.hx != null) p.yaw = Math.atan2(p.hx, p.hz);
        continue;
      }
      if (p.state === 'chat' || p.state === 'shop' || p.state === 'phone') {
        p.timer -= dt; p.anim = p.state === 'chat' ? 'talk' : 'idle';
        if (storm) p.timer = Math.min(p.timer, 0.5);
        if (p.timer <= 0) { p.state = 'walk'; p.phone = false; }
        continue;
      }
      // walking / crossing
      let sp = p.base * hurry * (p.state === 'cross' ? 1.25 : 1) * (p.phone ? 0.75 : 1);
      if (p.state === 'cross' && p.hx != null && vehicleAhead(p, vehicles)) { // never walk into a car body
        sp = 0; p.blockT = (p.blockT || 0) + dt;
        if (p.blockT > 3) { p.dir = -p.dir; p.blockT = 0; poseOnEdge(p); } // give way: step back to the kerb
      } else p.blockT = 0;
      p.speed = sp; p.anim = sp > 0 ? 'walk' : 'idle';
      p.s += sp * dt * p.dir;
      if (e.kind === 'cross') crossState[e.crossing].peds++;
      if (p.s < 0 || p.s > e.len) {
        const nodeId = p.s < 0 ? e.a : e.b;
        const nid = chooseNext(p, nodeId, e.id); const ne = E[nid];
        const dir = ne.a === nodeId ? 1 : -1;
        p.edge = nid; p.dir = dir; p.s = dir > 0 ? 0 : ne.len;
        p.state = ne.kind === 'cross' ? 'wait' : 'walk'; p.wait = 0;
        if (ne.kind !== 'cross' && e.kind === 'cross') p.lat = (0.3 + rng() * 0.8) * (rng() < 0.8 ? 1 : -1);
        if (ne.kind === 'cross') p.lat = (rng() - 0.5) * 1.4;
      } else if (e.kind === 'walk' && !storm && rng() < dt * 0.02) {
        // occasional behaviours mid-block
        const r = rng();
        if (r < 0.35) { p.state = 'shop'; p.timer = 4 + rng() * 9; if (e.outward) { const q = pointAt(e, p.s); p.yaw = Math.atan2(q.dz * e.outward, -q.dx * e.outward); p.lat = LAT_MAX * e.outward * p.dir; poseOnEdge(p); } continue; }
        if (r < 0.6) { p.state = 'phone'; p.phone = true; p.timer = 4 + rng() * 8; continue; }
        // chat with someone close by
        const o = peds.find((q) => q !== p && q.active && q.role === 'walker' && q.state === 'walk' && Math.abs(q.x - p.x) < 2.2 && Math.abs(q.z - p.z) < 2.2);
        if (o) { p.state = o.state = 'chat'; p.timer = o.timer = 6 + rng() * 10; p.yaw = Math.atan2(o.x - p.x, o.z - p.z); o.yaw = p.yaw + Math.PI; continue; }
      }
      poseOnEdge(p);
      const want = Math.atan2(p.hx, p.hz); let dy = want - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 6);
    }
  }

  function obstacles() {
    const out = [];
    for (const p of peds) {
      if (!(p.active || p.state === 'cross')) continue;
      const e = E[p.edge];
      if (p.role === 'walker' && e && e.kind === 'cross' && (p.state === 'cross' || p.state === 'wait')) {
        // a pedestrian on (or stepping onto) the carriageway
        const cr = C[e.crossing]; const along = p.dir > 0 ? p.s : e.len - p.s;
        if (p.state === 'cross' || along > 0.5) out.push({ x: p.x, z: p.z, r: 0.45, kind: 'ped', id: p.id });
        void cr;
      }
    }
    C.forEach((cr, i) => {
      if (crossState[i].request <= 0) return;
      const L = Math.hypot(cr.b[0] - cr.a[0], cr.b[1] - cr.a[1]); const n = Math.max(2, Math.ceil(L / 2.2));
      for (let k = 1; k < n; k++) out.push({ x: cr.a[0] + (cr.b[0] - cr.a[0]) * k / n, z: cr.a[1] + (cr.b[1] - cr.a[1]) * k / n, r: 1.2, kind: 'zebra' });
    });
    return out;
  }

  return { peds, spots, update, obstacles, crossState, get time() { return time; } };
}

module.exports = { createPedSim };
