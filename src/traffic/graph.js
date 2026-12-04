'use strict';
/**
 * Lane graph (B5, PURE — no THREE, no DOM). Built from the same data as the road geometry (src/world/layout.js
 * ROADS + ROUNDABOUT) so lanes always line up with B4's asphalt.
 *
 * TRAFFIC DRIVES ON THE LEFT (Pakistan). For a road polyline with forward direction f = (fx, fz) the LEFT normal is
 * (fz, −fx) (Y-up, 0 rad = +Z). Lane i of a direction (0 = next to the median / centre line, lanes−1 = kerbside) has
 * its centre at  median/2 + (i + 0.5)·laneW  to the LEFT of the centre line, laneW = (width − median) / (2·lanes).
 * Turning rules (left-hand traffic): the kerbside lane may go straight or turn LEFT (the short turn), the median
 * lane may go straight or turn RIGHT (across oncoming traffic); single-lane approaches may do all three.
 * Roundabouts circulate CLOCKWISE seen from above (+X → +Z → −X), island on the driver's right.
 *
 *   const net = buildNetwork(layout, { signals })
 *   net.paths[]     {id, kind:'lane'|'conn'|'ring', pts:[[x,z]..], cum[], len, speed, next:[id], prev:[id],
 *                    road, dir, li, seg, sib:{in:id|null,out:id|null}, ctl, conflicts:[id], yieldTo:[{path,extra}], src, dst}
 *   net.junctions[] {id, x, z, arms:[{ux,uz,road,cl,group}], signalId|null, kind:'signal'|'priority'}
 *   net.crossings[] {id, a:[x,z], b:[x,z], width, junction|null, kind:'signal'|'zebra'}
 *   net.sidewalk    {width, edges:[{id,a,b,pts,len,cum,kind:'walk'|'cross',crossing}], nodes:[{id,x,z,edges:[]}]}
 *   pointAt(path, s) → {x, z, yaw, dx, dz}
 *
 * The district has no road to the roundabout in layout.ROADS, so a spur road 'chowkN' (main road → ring, width 9,
 * 1 lane each way) is added here (net.spurs) for the geometry owner; the chowk works as a turnaround.
 */
const SW = 4;                   // sidewalk width (m) — matches B4 roads.js SIDEWALK (centre line at road half-width + SW/2)
const RING_LANE_INSET = 3.5;    // ring lane centre radius = ROUNDABOUT.radius − inset (carriageway outer edge = radius)
const SPEED = { main: 13.9, minor: 11.1, ring: 7.5, turn: 6.0, straightConn: 10 };

function spurRoads(layout) {
  const R = layout.ROUNDABOUT; if (!R) return [];
  const roads = layout.ROADS || [];
  const main = roads.find((r) => r.id === 'main'), back = roads.find((r) => r.id === 'back');
  const out = [];
  const cx = R.center[0], cz = R.center[1];
  if (main) { const z0 = main.pts[0][1]; if (z0 < cz - R.radius) out.push({ id: 'chowkN', lanes: 1, width: 9, median: 0, pts: [[cx, z0], [cx, cz - R.radius]], ring: 'end' }); }
  // a southern spur to the back road only when there is room for a junction (≥ 30 m); otherwise the chowk is a turnaround
  if (back) { const z1 = back.pts[0][1]; if (z1 - (cz + R.radius) >= 30) out.push({ id: 'chowkS', lanes: 1, width: 9, median: 0, pts: [[cx, cz + R.radius], [cx, z1]], ring: 'start' }); }
  return out;
}

/* ---------------------------------------------------------------- polyline helpers */
function cumul(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; }
function mkPath(o) { o.cum = cumul(o.pts); o.len = o.cum[o.cum.length - 1]; o.next = o.next || []; o.prev = o.prev || []; o.conflicts = o.conflicts || []; o.yieldTo = o.yieldTo || []; return o; }
function pointAt(p, s) {
  const pts = p.pts, cum = p.cum; s = Math.max(0, Math.min(p.len, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], L = cum[hi] - cum[lo] || 1e-9, f = (s - cum[lo]) / L;
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, dx, dz, yaw: Math.atan2(dx, dz) };
}
function offsetPolyline(pts, off) { // offset to the LEFT of travel by `off`
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    out.push([p[0] + dz * off, p[1] - dx * off]);
  }
  return out;
}
function subPolyline(pts, s0, s1) {
  const p = mkPath({ pts }); const out = [];
  const a = pointAt(p, s0); out.push([a.x, a.z]);
  for (let i = 1; i < pts.length - 1; i++) if (p.cum[i] > s0 + 0.01 && p.cum[i] < s1 - 0.01) out.push(pts[i]);
  const b = pointAt(p, s1); out.push([b.x, b.z]);
  return out;
}
function bezier(p0, d0, p3, d1, n) {
  const D = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]); const k = D * 0.45;
  const p1 = [p0[0] + d0[0] * k, p0[1] + d0[1] * k], p2 = [p3[0] - d1[0] * k, p3[1] - d1[1] * k];
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}
function arc(cx, cz, r, a0, a1, step = 0.12) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step)); const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
function minDist(A, B) {
  let m = Infinity;
  for (const a of A) for (const b of B) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < m) m = d; }
  return m;
}
function resample(pts, step) { const p = mkPath({ pts: pts.slice() }); const out = []; for (let s = 0; s <= p.len; s += step) { const q = pointAt(p, s); out.push([q.x, q.z]); } const e = pointAt(p, p.len); out.push([e.x, e.z]); return out; }
function segInter(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]]; const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}
function projectS(pts, x, z) { // arc length of the closest point on the polyline
  const c = cumul(pts); let best = 0, bd = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); const px = a[0] + dx * t, pz = a[1] + dz * t;
    const d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = c[i] + Math.sqrt(L2) * t; }
  }
  return { s: best, d: bd };
}
const isMajor = (r) => r.lanes >= 2;

/* ---------------------------------------------------------------- network */
function buildNetwork(layout, opts = {}) {
  const roads = (layout.ROADS || []).map((r) => Object.assign({}, r)).concat(spurRoads(layout));
  const signals = opts.signals || null;
  const R = layout.ROUNDABOUT;
  const paths = []; const add = (o) => { o.id = paths.length; paths.push(mkPath(o)); return o; };

  // 1. junctions = intersections between road polylines (crossings and T's)
  const junctions = [];
  for (let i = 0; i < roads.length; i++) for (let k = i + 1; k < roads.length; k++) {
    const A = roads[i], B = roads[k];
    for (let a = 0; a + 1 < A.pts.length; a++) for (let b = 0; b + 1 < B.pts.length; b++) {
      const p = segInter(A.pts[a], A.pts[a + 1], B.pts[b], B.pts[b + 1]); if (!p) continue;
      let J = junctions.find((j) => Math.hypot(j.x - p[0], j.z - p[1]) < 3);
      if (!J) { J = { id: 'J' + junctions.length, x: p[0], z: p[1], roads: [], arms: [] }; junctions.push(J); }
      for (const r of [A, B]) if (!J.roads.includes(r)) J.roads.push(r);
    }
  }
  for (const J of junctions) {
    for (const r of J.roads) {
      const pr = projectS(r.pts, J.x, J.z); const rp = mkPath({ pts: r.pts });
      const q = pointAt(rp, pr.s);
      if (pr.s > 1) J.arms.push({ ux: -q.dx, uz: -q.dz, road: r, sOnRoad: pr.s, side: -1 });   // arm pointing back along the road
      if (pr.s < rp.len - 1) J.arms.push({ ux: q.dx, uz: q.dz, road: r, sOnRoad: pr.s, side: +1 });
    }
    for (const a of J.arms) {
      const others = J.arms.filter((b) => b.road !== a.road).map((b) => b.road.width / 2);
      a.box = Math.max(4.5, ...others);               // half-size of the junction box seen from this arm
      a.cross = a.box + SW / 2 + 2.5;                  // crosswalk centre line distance from the junction centre
      a.cl = a.cross + 3.2;                            // stop line / lane end distance from the centre
      a.group = Math.abs(a.uz) > Math.abs(a.ux) ? 'ns' : 'ew';
      a.ang = Math.atan2(a.ux, a.uz);
    }
    J.arms.sort((p, q) => p.ang - q.ang);
    // map onto B4's signal junction (same derivation → same position), if any
    J.signalJ = null;
    if (signals && signals.junctions) {
      const sj = signals.junctions.find((s) => Math.hypot(s.pos[0] - J.x, s.pos[1] - J.z) < 3);
      if (sj) J.signalJ = sj;
    }
    for (const a of J.arms) a.signalled = !!(J.signalJ && J.signalJ.groups.includes(a.group));
    J.kind = J.arms.some((a) => a.signalled) ? 'signal' : 'priority';
    // priority junction (no signal): the major road (more lanes) has priority, minor arms yield
    // (the through road — the one with two arms here — has priority; a road that ends here yields)
    for (const a of J.arms) a.priority = a.signalled || (J.kind === 'priority' && J.arms.filter((b) => b.road === a.road).length >= 2);
    if (J.kind === 'signal') for (const a of J.arms) if (!a.signalled) a.priority = false;
  }

  // 2. road segments between cut points → lanes
  const ringR = R ? R.radius - RING_LANE_INSET : 0;
  const segLanes = []; // {road, s0, s1, j0, j1, lanes:{in:[...], out:[...]}}
  for (const r of roads) {
    const rp = mkPath({ pts: r.pts });
    const cuts = [{ s: 0, J: null, end: 'edge' }];
    for (const J of junctions) if (J.roads.includes(r)) cuts.push({ s: projectS(r.pts, J.x, J.z).s, J });
    cuts.push({ s: rp.len, J: null, end: 'edge' });
    cuts.sort((a, b) => a.s - b.s);
    const uniq = cuts.filter((c, i) => i === 0 || c.s - cuts[i - 1].s > 0.5 || c.J);
    const clean = []; for (const c of uniq) { if (clean.length && Math.abs(clean[clean.length - 1].s - c.s) < 0.5) { if (c.J) clean[clean.length - 1] = c; } else clean.push(c); }
    const laneW = (r.width - r.median) / (2 * r.lanes);
    const speed = r.ring ? SPEED.minor : isMajor(r) ? SPEED.main : SPEED.minor;
    for (let i = 0; i + 1 < clean.length; i++) {
      const c0 = clean[i], c1 = clean[i + 1];
      const arm0 = c0.J && c0.J.arms.find((a) => a.road === r && a.side === +1);
      const arm1 = c1.J && c1.J.arms.find((a) => a.road === r && a.side === -1);
      let t0 = c0.s + (arm0 ? arm0.cl : 0), t1 = c1.s - (arm1 ? arm1.cl : 0);
      const ringStart = r.ring === 'start' && i === 0, ringEnd = r.ring === 'end' && i + 1 === clean.length - 1;
      if (ringStart) t0 = c0.s + 6.5; if (ringEnd) t1 = c1.s - 6.5;
      if (t1 - t0 < 4) continue;
      const centre = subPolyline(r.pts, t0, t1);
      const seg = { road: r, j0: c0.J, j1: c1.J, ringStart, ringEnd, fwd: [], bwd: [], centre, laneW, edge0: !c0.J && !ringStart, edge1: !c1.J && !ringEnd };
      for (let li = 0; li < r.lanes; li++) {
        const off = r.median / 2 + (li + 0.5) * laneW;
        seg.fwd.push(add({ kind: 'lane', road: r.id, dir: +1, li, lanes: r.lanes, pts: offsetPolyline(centre, off), speed, src: c0.J, dst: c1.J, laneW }));
        seg.bwd.push(add({ kind: 'lane', road: r.id, dir: -1, li, lanes: r.lanes, pts: offsetPolyline(centre.slice().reverse(), off), speed, src: c1.J, dst: c0.J, laneW }));
      }
      for (const L of [seg.fwd, seg.bwd]) for (let li = 0; li < L.length; li++) L[li].sib = { in: li > 0 ? L[li - 1].id : null, out: li + 1 < L.length ? L[li + 1].id : null };
      seg.fwd.forEach((p) => { p.seg = segLanes.length; }); seg.bwd.forEach((p) => { p.seg = segLanes.length; });
      // sources (map edge entries) and sinks (map edge exits)
      if (seg.edge0) { seg.fwd.forEach((p) => { p.source = true; }); seg.bwd.forEach((p) => { p.sink = true; }); }
      if (seg.edge1) { seg.fwd.forEach((p) => { p.sink = true; }); seg.bwd.forEach((p) => { p.source = true; }); }
      segLanes.push(seg);
    }
  }

  // 3. junction connectors
  const conns = [];
  for (const J of junctions) {
    const inc = [], out = [];
    for (const seg of segLanes) {
      if (seg.j1 === J) { seg.fwd.forEach((p) => inc.push(p)); seg.bwd.forEach((p) => out.push(p)); }
      if (seg.j0 === J) { seg.bwd.forEach((p) => inc.push(p)); seg.fwd.forEach((p) => out.push(p)); }
    }
    J.inLanes = inc.map((p) => p.id); J.outLanes = out.map((p) => p.id);
    J.conns = [];
    for (const a of inc) {
      const ea = pointAt(a, a.len);
      const armA = nearestArm(J, ea.x, ea.z);
      a.arm = armA; a.junction = J.id;
      for (const b of out) {
        const sb = pointAt(b, 0); const armB = nearestArm(J, sb.x, sb.z);
        if (armA === armB) continue; // no U-turns
        const cr = ea.dx * sb.dz - ea.dz * sb.dx, dot = ea.dx * sb.dx + ea.dz * sb.dz;
        const turn = dot > 0.85 ? 'straight' : cr > 0 ? 'right' : 'left';
        const inner = a.li === 0, outer = a.li === a.lanes - 1;
        if (turn === 'straight' && b.li !== Math.min(a.li, b.lanes - 1)) continue;
        if (turn === 'left' && (!outer || b.li !== b.lanes - 1)) continue;
        if (turn === 'right' && (!inner || b.li !== 0)) continue;
        const pts = turn === 'straight' ? [[ea.x, ea.z], [sb.x, sb.z]] : bezier([ea.x, ea.z], [ea.dx, ea.dz], [sb.x, sb.z], [sb.dx, sb.dz], 14);
        const c = add({ kind: 'conn', turn, pts, speed: turn === 'straight' ? SPEED.straightConn : SPEED.turn, junction: J.id, from: a.id, to: b.id, managed: true });
        c.ctl = armA.signalled ? { type: 'signal', jid: J.signalJ.id, group: armA.group } : armA.priority ? { type: 'priority' } : { type: 'yield' };
        c.armIndex = J.arms.indexOf(armA);
        a.next.push(c.id); c.prev.push(a.id); c.next.push(b.id); b.prev.push(c.id);
        J.conns.push(c.id); conns.push(c);
      }
    }
    // conflicts between connectors of the same junction (sampled geometry)
    const cs = J.conns.map((id) => paths[id]);
    const samp = cs.map((c) => resample(c.pts, 1));
    for (let i = 0; i < cs.length; i++) for (let k = i + 1; k < cs.length; k++) {
      // same approach lane: diverging movements still conflict (a long bus sweeps across the neighbour's path)
      // turning movements get a wider margin: a long vehicle's rear swings out of its lane on a curve
      const thr = cs[i].turn === 'straight' && cs[k].turn === 'straight' ? 2.9 : 3.7;
      if (cs[i].from === cs[k].from || minDist(samp[i], samp[k]) < thr) { cs[i].conflicts.push(cs[k].id); cs[k].conflicts.push(cs[i].id); }
    }
    // yielding connectors watch the priority approach lanes whose connectors they conflict with
    for (const c of cs) {
      if (c.ctl.type !== 'yield') continue;
      const watch = new Set();
      for (const o of c.conflicts) { const oc = paths[o]; if (oc.ctl.type !== 'yield') watch.add(oc.from); }
      c.yieldTo = [...watch].map((id) => ({ path: id, extra: 6 }));
    }
  }

  // 4. roundabout (clockwise ring with entry / exit connectors at every spur)
  const ring = { arcs: [], entries: [], exits: [] };
  if (R) {
    const cx = R.center[0], cz = R.center[1];
    const nodes = [];
    for (const seg of segLanes) {
      if (seg.ringEnd) nodes.push({ seg, inbound: seg.fwd, outbound: seg.bwd, ang: Math.atan2(seg.centre[seg.centre.length - 1][1] - cz, seg.centre[seg.centre.length - 1][0] - cx) });
      if (seg.ringStart) nodes.push({ seg, inbound: seg.bwd, outbound: seg.fwd, ang: Math.atan2(seg.centre[0][1] - cz, seg.centre[0][0] - cx) });
    }
    nodes.sort((a, b) => a.ang - b.ang);
    const D = 0.42; // rad either side of a spur
    if (nodes.length) {
      // pass arcs (across each spur mouth) and main arcs (between spurs), clockwise = increasing angle
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i], m = nodes[(i + 1) % nodes.length];
        let a1 = m.ang - D; while (a1 <= n.ang + D) a1 += Math.PI * 2;
        n.pass = add({ kind: 'ring', pts: arc(cx, cz, ringR, n.ang - D, n.ang + D), speed: SPEED.ring, ringPass: true });
        n.main = add({ kind: 'ring', pts: arc(cx, cz, ringR, n.ang + D, a1), speed: SPEED.ring });
        ring.arcs.push(n.pass.id, n.main.id);
      }
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i], prevN = nodes[(i - 1 + nodes.length) % nodes.length];
        n.pass.next.push(n.main.id); n.main.prev.push(n.pass.id);
        prevN.main.next.push(n.pass.id); n.pass.prev.push(prevN.main.id);
        // entry: inbound spur lane end → start of the main arc (merging after the pass arc)
        for (const inL of n.inbound) {
          const e = pointAt(inL, inL.len), m0 = pointAt(n.main, 0);
          const c = add({ kind: 'conn', turn: 'left', pts: bezier([e.x, e.z], [e.dx, e.dz], [m0.x, m0.z], [m0.dx, m0.dz], 12), speed: SPEED.turn, from: inL.id, to: n.main.id, managed: true, ringEntry: true });
          c.ctl = { type: 'yield' };
          c.yieldTo = [{ path: n.pass.id, extra: 0 }, { path: prevN.main.id, extra: n.pass.len }];
          c.conflicts.push(n.pass.id);
          inL.next.push(c.id); c.prev.push(inL.id); c.next.push(n.main.id); n.main.prev.push(c.id);
          inL.junction = 'ring'; ring.entries.push(c.id);
        }
        // exit: end of the previous main arc → outbound spur lane
        for (const outL of n.outbound) {
          const e = pointAt(prevN.main, prevN.main.len), s0 = pointAt(outL, 0);
          const c = add({ kind: 'conn', turn: 'left', pts: bezier([e.x, e.z], [e.dx, e.dz], [s0.x, s0.z], [s0.dx, s0.dz], 12), speed: SPEED.turn, from: prevN.main.id, to: outL.id });
          prevN.main.next.push(c.id); c.prev.push(prevN.main.id); c.next.push(outL.id); outL.prev.push(c.id);
          ring.exits.push(c.id);
        }
      }
    }
    ring.nodes = nodes.map((n) => ({ ang: n.ang, road: n.seg.road.id }));
    ring.laneRadius = ringR;
  }

  // 5. crossings (zebra / signalised) + sidewalk graph
  const sidewalk = buildSidewalks(roads, junctions, segLanes, R, signals);

  return { roads, spurs: roads.filter((r) => r.ring), paths, junctions, ring, sidewalk, crossings: sidewalk.crossings, pointAt, SW, bounds: layout.DISTRICT && layout.DISTRICT.bounds };
}

function nearestArm(J, x, z) {
  let best = null, bd = -Infinity;
  for (const a of J.arms) { const d = (x - J.x) * a.ux + (z - J.z) * a.uz - Math.abs(-(x - J.x) * a.uz + (z - J.z) * a.ux) * 0.5; if (d > bd) { bd = d; best = a; } }
  return best;
}

/* ---------------------------------------------------------------- sidewalks */
function buildSidewalks(roads, junctions, segLanes, R, signals) {
  const nodes = [], edges = [], crossings = [];
  const node = (x, z, tag) => { let n = nodes.find((q) => Math.hypot(q.x - x, q.z - z) < 0.6); if (!n) { n = { id: nodes.length, x, z, edges: [], tag }; nodes.push(n); } return n; };
  const edge = (a, b, pts, kind, crossing) => { if (a === b) return null; const e = mkPath({ id: edges.length, a: a.id, b: b.id, pts, kind, crossing: crossing == null ? null : crossing }); edges.push(e); a.edges.push(e.id); b.edges.push(e.id); return e; };
  // junction corners: between consecutive arms (sorted by angle)
  for (const J of junctions) {
    J.corners = [];
    const n = J.arms.length;
    for (let i = 0; i < n; i++) {
      const a = J.arms[i], b = J.arms[(i + 1) % n];
      let da = b.ang - a.ang; if (i === n - 1) da += Math.PI * 2; if (n === 1) da = Math.PI * 2;
      const wa = a.road.width / 2 + SW / 2, wb = b.road.width / 2 + SW / 2;
      let x, z;
      if (Math.abs(da - Math.PI) < 0.15 || da > Math.PI * 1.15) {
        // straight-through side (T junction): corner points on the kerb of arm a and b at the box edge
        const bx = Math.sin(a.ang + da / 2), bz = Math.cos(a.ang + da / 2);
        x = J.x + bx * wa; z = J.z + bz * wa;
      } else {
        // intersection of the two offset lines: arm a offset towards b, arm b offset towards a
        const la = [-a.uz, a.ux], lb = [b.uz, -b.ux]; // la = side of a facing b (CCW in ang order), lb = side of b facing a
        const sgnA = (la[0] * b.ux + la[1] * b.uz) > 0 ? 1 : -1, sgnB = (lb[0] * a.ux + lb[1] * a.uz) > 0 ? 1 : -1;
        const p0 = [J.x + la[0] * wa * sgnA, J.z + la[1] * wa * sgnA], p1 = [J.x + lb[0] * wb * sgnB, J.z + lb[1] * wb * sgnB];
        const q = lineInter(p0, [a.ux, a.uz], p1, [b.ux, b.uz]) || p0; x = q[0]; z = q[1];
      }
      J.corners.push({ armA: i, armB: (i + 1) % n, n: node(x, z, 'corner') });
    }
    // crosswalk across every arm, between the two corners that flank it
    J.armCross = [];
    for (let i = 0; i < n; i++) {
      const a = J.arms[i]; const cA = J.corners.find((c) => c.armB === i), cB = J.corners.find((c) => c.armA === i);
      if (!cA || !cB) continue;
      const lx = -a.uz, lz = a.ux; const hw = a.road.width / 2;
      const mid = [J.x + a.ux * a.cross, J.z + a.uz * a.cross];
      const pA = [mid[0] - lx * (hw + SW / 2), mid[1] - lz * (hw + SW / 2)], pB = [mid[0] + lx * (hw + SW / 2), mid[1] + lz * (hw + SW / 2)];
      const sideA = ((pA[0] - cA.n.x) * (pA[0] - cA.n.x) + (pA[1] - cA.n.z) * (pA[1] - cA.n.z)) < ((pB[0] - cA.n.x) * (pB[0] - cA.n.x) + (pB[1] - cA.n.z) * (pB[1] - cA.n.z));
      const kA = node(...(sideA ? pA : pB), 'kerb'), kB = node(...(sideA ? pB : pA), 'kerb');
      const signalled = a.signalled || (J.signalJ && J.signalJ.groups.includes('ped'));
      const cr = { id: crossings.length, a: [kA.x, kA.z], b: [kB.x, kB.z], width: 3, kind: signalled ? 'signal' : 'zebra', junction: J.id, signalJ: signalled && J.signalJ ? J.signalJ.id : null, roadHalf: hw, ux: a.ux, uz: a.uz };
      crossings.push(cr);
      edge(cA.n, kA, [[cA.n.x, cA.n.z], [kA.x, kA.z]], 'walk');
      edge(kB, cB.n, [[kB.x, kB.z], [cB.n.x, cB.n.z]], 'walk');
      edge(kA, kB, [[kA.x, kA.z], [kB.x, kB.z]], 'cross', cr.id);
      J.armCross[i] = { kA, kB, cr };
    }
  }
  // side walks along every road segment; mid-block zebras on long segments
  for (const seg of segLanes) {
    const r = seg.road, w = r.width / 2 + SW / 2;
    const full = seg.centre; const P = mkPath({ pts: full });
    for (const side of [+1, -1]) { // +1 = left of the forward direction
      const sidePts = offsetPolyline(full, w * side);
      const ends = [];
      for (const [which, J] of [[0, seg.j0], [1, seg.j1]]) {
        const p = sidePts[which === 0 ? 0 : sidePts.length - 1];
        if (J && J.armCross) {
          // attach to the kerb node of this arm's crosswalk on this side
          const ai = J.arms.findIndex((a) => a.road === r && a.side === (which === 0 ? +1 : -1));
          const ac = J.armCross[ai];
          if (ac) { const k = Math.hypot(ac.kA.x - p[0], ac.kA.z - p[1]) < Math.hypot(ac.kB.x - p[0], ac.kB.z - p[1]) ? ac.kA : ac.kB; ends.push(k); continue; }
        }
        ends.push(node(p[0], p[1], seg.ringStart && which === 0 || seg.ringEnd && which === 1 ? 'ring' : 'end'));
      }
      // split into pieces at zebra positions
      const zs = zebraPositions(seg, P.len);
      let prevNode = ends[0], prevS = 0; const sideP = mkPath({ pts: sidePts });
      for (const zz of zs) {
        const q = pointAt(sideP, zz.s * sideP.len / P.len); const nn = node(q.x, q.z, 'kerb');
        const e1 = edge(prevNode, nn, subPolyline(sidePts, prevS, zz.s * sideP.len / P.len), 'walk'); if (e1) { e1.outward = side; e1.road = r.id; }
        zz.nodes = zz.nodes || {}; zz.nodes[side] = nn; prevNode = nn; prevS = zz.s * sideP.len / P.len;
      }
      const e2 = edge(prevNode, ends[1], subPolyline(sidePts, prevS, sideP.len), 'walk'); if (e2) { e2.outward = side; e2.road = r.id; }
    }
    for (const zz of zebraPositions(seg, P.len)) {
      const a = zz.nodes && zz.nodes[1], b = zz.nodes && zz.nodes[-1]; if (!a || !b) continue;
      const q = pointAt(P, zz.s);
      const cr = { id: crossings.length, a: [a.x, a.z], b: [b.x, b.z], width: 3, kind: 'zebra', junction: null, roadHalf: r.width / 2, ux: q.dx, uz: q.dz, road: r.id };
      crossings.push(cr);
      edge(a, b, [[a.x, a.z], [b.x, b.z]], 'cross', cr.id);
    }
  }
  // roundabout footway: circle outside the carriageway joining the spur sidewalks
  if (R) {
    const cx = R.center[0], cz = R.center[1], rr = R.radius + SW / 2;
    const ringNodes = nodes.filter((n) => n.tag === 'ring').map((n) => ({ n, ang: Math.atan2(n.z - cz, n.x - cx) })).sort((a, b) => a.ang - b.ang);
    // connect each ring-end node radially to the circle, then circle arcs between consecutive points
    const pts = ringNodes.map((q) => { const p = node(cx + Math.cos(q.ang) * rr, cz + Math.sin(q.ang) * rr, 'circle'); edge(q.n, p, [[q.n.x, q.n.z], [p.x, p.z]], 'walk'); return { p, ang: q.ang }; });
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      let a1 = b.ang; while (a1 <= a.ang) a1 += Math.PI * 2;
      if (a1 - a.ang < 0.9) continue; // across a spur mouth: the spur zebra handles it
      edge(a.p, b.p, arc(cx, cz, rr, a.ang, a1, 0.15), 'walk');
    }
  }
  // drop dangling duplicates; mark crossings of each edge
  return { width: SW, nodes, edges, crossings };
}
function zebraPositions(seg, len) {
  const r = seg.road; const out = [];
  if (r.ring) { // spur: zebra 3 m before the ring mouth
    if (seg.ringEnd) out.push({ s: len + 6.5 - 3.5 - 2.6 }); if (seg.ringStart) out.push({ s: 6.5 - 3.5 + 0.6 });
    return out.filter((q) => q.s > 1 && q.s < len - 1);
  }
  if (len < 120) return out;
  const n = Math.floor(len / 110);
  for (let i = 1; i <= n; i++) out.push({ s: len * i / (n + 1) });
  return out;
}
function lineInter(p, d, q, e) {
  const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den; return [p[0] + d[0] * t, p[1] + d[1] * t];
}

/** Distance from (x, z) to the nearest sidewalk / crossing surface (≤ 0 means on it). */
function sidewalkDistance(net, x, z) {
  let best = Infinity;
  for (const e of net.sidewalk.edges) {
    const half = e.kind === 'cross' ? 1.6 : SW / 2;
    const d = projectS(e.pts, x, z).d - half; if (d < best) best = d;
  }
  for (const n of net.sidewalk.nodes) { const d = Math.hypot(n.x - x, n.z - z) - SW * 0.75; if (d < best) best = d; }
  return best;
}

module.exports = { buildNetwork, pointAt, offsetPolyline, mkPath, projectS, sidewalkDistance, spurRoads, SW, SPEED, RING_LANE_INSET };
