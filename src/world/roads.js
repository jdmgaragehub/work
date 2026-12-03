'use strict';
/**
 * District roads (B4). Builds the road surface for the outside district EXACTLY from the shared layout data
 * (layout.ROADS polylines, lanes, width, median; layout.ROUNDABOUT) so B5's traffic, which drives the same data,
 * always lines up:
 *   lane centre (lane index i, 0 = nearest the centre line / median) = polyline offset by
 *   median/2 + (i + 0.5) * laneWidth, laneWidth = (width − median) / (2 · lanes).  (`laneOffset` below.)
 *
 * Asphalt with procedural aggregate, cracks, patches and tyre polish; lane, edge and stop lines; zebra crossings;
 * manholes, drain grates and speed bumps; black-and-yellow painted kerbs; paved sidewalks with tactile strips at the
 * crossings; the chowk (roundabout) carriageway with its connectors. Everything is merged into a handful of meshes.
 *
 *   const R = buildRoads(dk)   // dk: district kit from district.js
 *   R.segments  [{road, a:[x,z], b:[x,z], ux, uz, L, hw}]   R.inRoad(x, z, margin)   R.inSidewalk(x, z)
 *   R.crossings [{pos:[x,z], ry, len, junction}]           R.sidewalkLines [{a, b, side}] (building frontage lines)
 */
const layout = require('./layout.js');

const SIDEWALK = 4, KERB = 0.3, CURB_H = 0.18, ROAD_Y = 0.03;
const PRIORITY = { main: 5, east: 4, back: 3, cross: 2, cross2: 2 };

function laneOffset(road, laneIdx) { const lw = (road.width - (road.median || 0)) / (2 * road.lanes); return (road.median || 0) / 2 + (laneIdx + 0.5) * lw; }

/** All road segments plus the roundabout connectors (added only when ROADS has none reaching the chowk). */
function roadSegments(L) {
  L = L || layout;
  const segs = [];
  for (const r of L.ROADS) for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const len = Math.hypot(dx, dz);
    segs.push({ road: r, a, b, ux: dx / len, uz: dz / len, L: len, hw: r.width / 2, pri: PRIORITY[r.id] || 1 });
  }
  const RB = L.ROUNDABOUT;
  if (RB) {
    const reaches = L.ROADS.some((r) => r.pts.some((p) => Math.hypot(p[0] - RB.center[0], p[1] - RB.center[1]) < RB.radius + 3));
    if (!reaches) {
      // north connector from the main road, south connector to the back road (geometry only — see report to B5)
      const main = L.ROADS.find((r) => r.id === 'main'), back = L.ROADS.find((r) => r.id === 'back');
      const conn = { id: 'chowk', lanes: 1, width: 9, median: 0, pts: [], synthetic: true };
      if (main) segs.push({ road: conn, a: [RB.center[0], main.pts[0][1]], b: [RB.center[0], RB.center[1] - RB.radius + 1], ux: 0, uz: 1, L: RB.center[1] - RB.radius + 1 - main.pts[0][1], hw: 4.5, pri: 1 });
      if (back) segs.push({ road: conn, a: [RB.center[0], RB.center[1] + RB.radius - 1], b: [RB.center[0], back.pts[0][1]], ux: 0, uz: 1, L: back.pts[0][1] - (RB.center[1] + RB.radius - 1), hw: 4.5, pri: 1 });
    }
  }
  return segs;
}

function localOf(s, x, z) { const dx = x - s.a[0], dz = z - s.a[1]; return [dx * s.ux + dz * s.uz, -dx * s.uz + dz * s.ux]; }
function inSegRect(s, x, z, extra) { const [t, o] = localOf(s, x, z); return t >= -extra && t <= s.L + extra && Math.abs(o) <= s.hw + extra; }

function buildRoads(dk) {
  const { THREE, GB, PAL } = dk;
  const segs = roadSegments(layout);
  const RB = layout.ROUNDABOUT;
  const inRB = (x, z, m) => RB && Math.hypot(x - RB.center[0], z - RB.center[1]) < RB.radius + (m || 0);
  const inRoad = (x, z, margin = 0, exclude) => segs.some((s) => s !== exclude && inSegRect(s, x, z, margin)) || inRB(x, z, margin);
  const inBand = (s, x, z, extra) => { const [t, o] = localOf(s, x, z); return t >= -extra && t <= s.L + extra && Math.abs(o) <= s.hw + extra; };

  /* ---------------- materials (canvas PBR) */
  const asphaltMat = dk.surfaceMat('asphalt', { repeat: 1 });
  const paveMat = dk.surfaceMat('pavers', {});
  const paintMat = dk.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const kerbMat = dk.vc('concrete', { roughness: 0.8 });
  const ironMat = dk.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));

  const asphalt = new GB({ uvScale: 1 / 9 }), paint = new GB(), pave = new GB({ uvScale: 0.5 }), kerb = new GB({ uvScale: 0.5 }), iron = new GB();
  const rng = dk.rng;
  const C = (h) => new THREE.Color(h);
  const WHITE = C(0xe9e6dc), YELLOW = C(0xe0b43a), BLACK = C(0x1d1d1f);

  /** Intervals along segment s covered by higher-priority carriageways (asphalt is trimmed there). */
  function covered(s, extraOther) {
    const out = [];
    for (const o of segs) {
      if (o === s) continue;
      const den = s.ux * o.uz - s.uz * o.ux; if (Math.abs(den) < 1e-6) continue;
      const wx = o.a[0] - s.a[0], wz = o.a[1] - s.a[1];
      const t = (wx * o.uz - wz * o.ux) / den, u = (wx * s.uz - wz * s.ux) / den;
      if (u < -s.hw - 1 || u > o.L + s.hw + 1 || t < -o.hw - 1 || t > s.L + o.hw + 1) continue;
      const half = (o.hw + (extraOther || 0)) / Math.abs(den);
      out.push({ t0: t - half, t1: t + half, o });
    }
    return out;
  }
  const minus = (a0, a1, cuts) => { let parts = [[a0, a1]]; for (const c of cuts) { const n = []; for (const [p, q] of parts) { if (c.t1 <= p || c.t0 >= q) { n.push([p, q]); continue; } if (c.t0 > p) n.push([p, c.t0]); if (c.t1 < q) n.push([c.t1, q]); } parts = n; } return parts.filter(([p, q]) => q - p > 0.05); };
  const P = (s, t, o) => [s.a[0] + s.ux * t - s.uz * o, s.a[1] + s.uz * t + s.ux * o];
  const ryOf = (s) => Math.atan2(s.ux, s.uz);

  /* ---------------- carriageways */
  const crossings = []; const sidewalkLines = []; const lampSpots = []; const medianSpots = [];
  for (const s of segs) {
    const cuts = covered(s).filter((c) => c.o.pri > s.pri || (c.o.pri === s.pri && c.o.road.id > s.road.id));
    const ry = ryOf(s);
    // asphalt: full width, trimmed where a higher-priority road passes
    for (const [t0, t1] of minus(0, s.L, cuts.concat(inRB(...s.a, 0) ? [{ t0: -1, t1: Math.max(0, RB.radius - Math.hypot(s.a[0] - RB.center[0], s.a[1] - RB.center[1])) + 0.5 }] : []))) {
      const m = P(s, (t0 + t1) / 2, 0);
      const shade = 0.9 + rng.random() * 0.12;
      asphalt.box(s.hw * 2, 0.08, t1 - t0, m[0], ROAD_Y - 0.08, m[1], new THREE.Color(shade, shade, shade * 1.01), ry);
    }
    // markings — skip near every junction / roundabout
    const allCuts = covered(s, 6);
    const markParts = minus(0, s.L, allCuts.concat(inRB(...s.a, 2) ? [{ t0: -1, t1: 6 }] : []).concat(inRB(...s.b, 2) ? [{ t0: s.L - 6, t1: s.L + 1 }] : []));
    const r = s.road; const lw = (r.width - (r.median || 0)) / (2 * r.lanes);
    for (const [t0, t1] of markParts) {
      // edge lines
      for (const sd of [-1, 1]) { const m = P(s, (t0 + t1) / 2, sd * (s.hw - 0.35)); paint.box(0.14, 0.006, t1 - t0, m[0], ROAD_Y, m[1], WHITE, ry); }
      // lane dashes
      for (let k = 1; k < r.lanes; k++) for (const sd of [-1, 1]) {
        const off = sd * ((r.median || 0) / 2 + k * lw);
        for (let t = t0 + 1; t + 3 < t1; t += 9) { const m = P(s, t + 1.5, off); paint.box(0.13, 0.006, 3, m[0], ROAD_Y, m[1], WHITE, ry); }
      }
      if (!(r.median > 0)) { for (let t = t0 + 1; t + 4 < t1; t += 8) { const m = P(s, t + 2, 0); paint.box(0.13, 0.006, 4, m[0], ROAD_Y, m[1], r.synthetic ? YELLOW : WHITE, ry); } }
      // wear: patched repairs, oil stains, tyre polish in each lane
      for (let t = t0 + 4; t < t1 - 4; t += 11 + rng.random() * 18) {
        const o = (rng.random() * 2 - 1) * (s.hw - 1.5); const m = P(s, t, o);
        const kind = rng.random();
        if (kind < 0.35) paint.box(1.2 + rng.random() * 2.5, 0.004, 1 + rng.random() * 3, m[0], ROAD_Y - 0.001, m[1], C(0x2a2a2c).multiplyScalar(0.8 + rng.random() * 0.35), ry + (rng.random() - 0.5) * 0.2);
        else if (kind < 0.55) { const rr = 0.5 + rng.random() * 0.6; paint.cyl(rr, rr, 0.004, m[0], ROAD_Y - 0.002, m[1], C(0x161617), 10); }
        else if (kind < 0.7) { const mm = P(s, t, Math.sign(o || 1) * (s.hw - 0.6)); iron.box(0.5, 0.01, 0.9, mm[0], ROAD_Y - 0.004, mm[1], C(0x2e2f31), ry); for (let q = 0; q < 5; q++) { const gq = P(s, t - 0.36 + q * 0.18, Math.sign(o || 1) * (s.hw - 0.6)); iron.box(0.52, 0.012, 0.04, gq[0], ROAD_Y - 0.002, gq[1], C(0x111113), ry); } }
        else if (kind < 0.82) { iron.cyl(0.33, 0.33, 0.012, m[0], ROAD_Y - 0.006, m[1], C(0x3a3a3c), 16); iron.cyl(0.27, 0.27, 0.014, m[0], ROAD_Y - 0.006, m[1], C(0x2b2b2d), 16); }
      }
      // median: raised, black/yellow kerb, shrubs and lamp spots
      if (r.median > 0) {
        for (let t = t0; t < t1 - 0.01; t += 3) {
          const e = Math.min(t1, t + 3), m = P(s, (t + e) / 2, 0); const odd = Math.floor(t / 3) % 2;
          kerb.box(r.median, CURB_H + 0.04, e - t, m[0], 0, m[1], odd ? YELLOW : BLACK, ry);
          dk.soil.box(r.median - 0.4, 0.02, e - t, m[0], CURB_H + 0.04, m[1], C(0x5a4632), ry);
        }
        for (let t = t0 + 6; t < t1 - 6; t += 30) medianSpots.push(P(s, t, 0).concat([ry]));
        for (let t = t0 + 2; t < t1 - 2; t += 2.2 + rng.random() * 1.6) dk.shrubSpots.push(P(s, t, (rng.random() - 0.5) * 0.6).concat([CURB_H + 0.04]));
      }
    }
    // speed bumps on the minor roads near junctions
    if (s.pri <= 2) for (const c of allCuts) for (const tt of [c.t0 - 6, c.t1 + 6]) {
      if (tt < 2 || tt > s.L - 2) continue; const m = P(s, tt, 0);
      for (let q = 0; q < 6; q++) { const mm = P(s, tt, -s.hw + 0.6 + q * (s.hw * 2 - 1.2) / 6 + (s.hw * 2 - 1.2) / 12); paint.boxC((s.hw * 2 - 1.2) / 6, 0.08, 0.6, mm[0], ROAD_Y + 0.02, mm[1], q % 2 ? YELLOW : BLACK, 0, ry + Math.PI / 2, 0); }
      void m;
    }
    // zebra crossings + stop lines on every arm next to a junction or the roundabout
    const zebraAt = (t, junction) => {
      if (t < 1 || t > s.L - 1) return;
      const n = Math.floor((s.hw * 2 - 0.8) / 1.0);
      for (let q = 0; q < n; q++) { const m = P(s, t, -s.hw + 0.4 + (q + 0.5) * (s.hw * 2 - 0.8) / n); paint.box(0.55, 0.006, 3.2, m[0], ROAD_Y + 0.0005, m[1], WHITE, ry + Math.PI / 2); }
      crossings.push({ pos: P(s, t, 0), ry, len: s.hw * 2, junction, road: s.road.id });
    };
    for (const c of covered(s, SIDEWALK + 2.5)) { zebraAt(c.t0, c.o.road.id); zebraAt(c.t1, c.o.road.id); }
    if (RB && inRB(...s.b, 1)) zebraAt(s.L - Math.max(0, RB.radius - Math.hypot(s.b[0] - RB.center[0], s.b[1] - RB.center[1])) - 3.5 - 1, 'chowk');
    if (RB && inRB(...s.a, 1)) zebraAt(Math.max(0, RB.radius - Math.hypot(s.a[0] - RB.center[0], s.a[1] - RB.center[1])) + 3.5 + 1, 'chowk');
    if (s.road.id === 'main' && Math.abs(s.a[0]) < 0.01) zebraAt(9, 'gate'); // pedestrian crossing beside the main-gate driveway

    // sidewalks + kerbs (both sides), with gaps where another carriageway or a higher-priority sidewalk band is
    for (const sd of [-1, 1]) {
      let lineStart = null;
      const flush = (tEnd) => { if (lineStart != null && tEnd - lineStart > 6) sidewalkLines.push({ a: P(s, lineStart, sd * (s.hw + SIDEWALK + KERB)), b: P(s, tEnd, sd * (s.hw + SIDEWALK + KERB)), side: sd, seg: s, t0: lineStart, t1: tEnd, ry: ryOf(s) + (sd > 0 ? Math.PI / 2 : -Math.PI / 2) }); lineStart = null; };
      for (let t = -SIDEWALK; t < s.L + SIDEWALK; t += 3) {
        const e = Math.min(s.L + SIDEWALK, t + 3); const tm = (t + e) / 2;
        const mid = P(s, tm, sd * (s.hw + KERB + SIDEWALK / 2));
        const blocked = segs.some((o) => o !== s && inSegRect(o, mid[0], mid[1], 0.2)) || inRB(mid[0], mid[1], 0.3)
          || segs.some((o) => o !== s && (o.pri > s.pri || (o.pri === s.pri && o.road.id > s.road.id)) && inBand(o, mid[0], mid[1], KERB + SIDEWALK))
          || (tm < 0 || tm > s.L) && !segs.some((o) => o !== s && inBand(o, ...P(s, tm, 0), 0.5));
        if (blocked) { flush(t); continue; }
        if (lineStart == null) lineStart = t;
        const k = P(s, tm, sd * (s.hw + KERB / 2)); const odd = Math.floor(t / 3) % 2;
        kerb.box(KERB, CURB_H + 0.02, e - t + 0.01, k[0], 0, k[1], odd ? YELLOW : BLACK, ry);
        pave.box(SIDEWALK, CURB_H, e - t + 0.01, mid[0], 0, mid[1], new THREE.Color().setHSL(0.08, 0.1, 0.74 + rng.random() * 0.08), ry);
        if (Math.floor(t / 3) % 9 === 4) lampSpots.push(P(s, tm, sd * (s.hw + KERB + 0.6)).concat([ryOf(s) + (sd > 0 ? -Math.PI / 2 : Math.PI / 2), sd]));
      }
      flush(s.L + SIDEWALK);
    }
  }
  // tactile paving (yellow blister strips) at both ends of every crossing
  for (const c of crossings) for (const sd of [-1, 1]) {
    const ux = Math.sin(c.ry), uz = Math.cos(c.ry); const px = c.pos[0] + uz * sd * (c.len / 2 + KERB + 0.7), pz = c.pos[1] - ux * sd * (c.len / 2 + KERB + 0.7);
    dk.tactile.box(3.2, 0.012, 1.2, px, CURB_H, pz, 0xffffff, c.ry);
  }
  // roundabout carriageway + island kerb + outer sidewalk ring
  if (RB) {
    const [cx, cz] = RB.center, n = 64, rIn = RB.radius - 9;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
      const rm = (RB.radius + rIn) / 2, w = RB.radius - rIn, L = rm * (a1 - a0) + 0.08;
      asphalt.box(w + 0.4, 0.08, L * (RB.radius / rm), cx + Math.sin(am) * rm, ROAD_Y - 0.08, cz + Math.cos(am) * rm, new THREE.Color(0.93, 0.93, 0.94), am + Math.PI / 2);
      const odd = i % 2 ? YELLOW : BLACK;
      kerb.box(KERB, CURB_H + 0.1, rIn * (a1 - a0) + 0.05, cx + Math.sin(am) * (rIn - KERB / 2), 0, cz + Math.cos(am) * (rIn - KERB / 2), odd, am + Math.PI / 2);
      if (i % 4 === 1) for (let q = 0; q < 2; q++) { const rr = rIn + 3 + q * 3; const aa = am + (q ? 0.02 : -0.02); paint.box(0.13, 0.006, 2, cx + Math.sin(aa) * rr, ROAD_Y, cz + Math.cos(aa) * rr, WHITE, aa + Math.PI / 2); }
      const ox = cx + Math.sin(am) * (RB.radius + KERB + SIDEWALK / 2), oz = cz + Math.cos(am) * (RB.radius + KERB + SIDEWALK / 2);
      if (!segs.some((o) => inSegRect(o, ox, oz, 0.3))) {
        kerb.box(KERB, CURB_H + 0.02, (RB.radius + KERB / 2) * (a1 - a0) + 0.06, cx + Math.sin(am) * (RB.radius + KERB / 2), 0, cz + Math.cos(am) * (RB.radius + KERB / 2), odd, am + Math.PI / 2);
        pave.box(SIDEWALK, CURB_H, (RB.radius + SIDEWALK) * (a1 - a0) + 0.1, ox, 0, oz, new THREE.Color().setHSL(0.08, 0.1, 0.78), am + Math.PI / 2);
      }
    }
  }

  const meshes = [
    dk.addMesh(asphalt, asphaltMat, { cast: false, name: 'district:asphalt' }),
    dk.addMesh(paint, paintMat, { cast: false, name: 'district:markings' }),
    dk.addMesh(pave, paveMat, { cast: false, name: 'district:sidewalks' }),
    dk.addMesh(kerb, kerbMat, { cast: false, name: 'district:kerbs' }),
    dk.addMesh(iron, ironMat, { cast: false, name: 'district:ironwork' }),
  ];
  for (const m of meshes) if (m) { m.userData.floor = true; }
  // sidewalks are walkable steps: one thin collider per straight run (so the player steps up onto them)
  for (const L of sidewalkLines) {
    const s = L.seg; const a = P(s, L.t0, L.side * (s.hw)), b = P(s, L.t1, L.side * (s.hw + KERB + SIDEWALK));
    dk.addCollider([Math.min(a[0], b[0]), -0.1, Math.min(a[1], b[1])], [Math.max(a[0], b[0]), CURB_H, Math.max(a[1], b[1])]);
  }
  return { segments: segs, crossings, sidewalkLines, lampSpots, medianSpots, inRoad, inSidewalk: (x, z) => !inRoad(x, z) && inRoad(x, z, KERB + SIDEWALK), meshes, laneOffset };
}

module.exports = { buildRoads, roadSegments, laneOffset, SIDEWALK, KERB, CURB_H, ROAD_Y };
