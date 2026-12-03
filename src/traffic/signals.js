'use strict';
/**
 * Traffic-signal timing (B4, pure — no THREE, no DOM). Shared by the district geometry (B4: signal heads light up)
 * and the traffic AI (B5: vehicles stop at red / amber, pedestrians cross on 'walk').
 *
 *   const S = createSignals(layout)          // layout = src/world/layout.js (ROADS, ROUNDABOUT) or {junctions:[...]}
 *   S.junctions  → [{ id, pos:[x,z], groups:['ns','ew','ped'], cycle, offset }]
 *   S.list       → [{ id, junction, group, pos:[x,z], heading, phase(t) → 'green'|'amber'|'red' }]
 *                  one head per approach; `heading` = direction of travel (radians, 0 = +Z) of the traffic it controls;
 *                  `pos` sits at the kerb to the right of the approach, ~1 m before the stop line.
 *   S.phase(signalId, t), S.groupPhase(junctionId, group, t), S.walk(junctionId, t) → bool (pedestrian green)
 *
 * Timing per junction: [group A green G_A][amber 3][all-red 2][group B green G_B][amber 3][all-red 2][ped walk P][all-red 2].
 * At most one group is ever non-red at a junction (tested in test/signals.test.js).
 */
const AMBER = 3, ALLRED = 2;

function junctionCycle(j) {
  const segs = []; let t = 0;
  for (const g of j.groups) {
    const G = j.green[g];
    segs.push({ group: g, from: t, to: t + G, state: 'green' }); t += G;
    if (g !== 'ped') { segs.push({ group: g, from: t, to: t + AMBER, state: 'amber' }); t += AMBER; }
    else { segs.push({ group: g, from: t, to: t + AMBER, state: 'amber' }); t += AMBER; } // flashing "don't start"
    t += ALLRED;
  }
  j.cycle = t; j.segs = segs; return j;
}

/** Junctions derived from the shared road data: every crossing / T of two road polylines. */
function deriveJunctions(layout) {
  const roads = (layout && layout.ROADS) || [];
  const out = [];
  const segsOf = (r) => { const s = []; for (let i = 0; i + 1 < r.pts.length; i++) s.push([r.pts[i], r.pts[i + 1]]); return s; };
  const inter = (a, b, c, d) => {
    const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]]; const den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
    return [a[0] + r[0] * t, a[1] + r[1] * t];
  };
  for (let i = 0; i < roads.length; i++) for (let k = i + 1; k < roads.length; k++) {
    for (const [a, b] of segsOf(roads[i])) for (const [c, d] of segsOf(roads[k])) {
      const p = inter(a, b, c, d); if (!p) continue;
      if (out.some((j) => Math.hypot(j.pos[0] - p[0], j.pos[1] - p[1]) < 3)) continue;
      out.push({ id: 'J' + (out.length + 1) + ':' + roads[i].id + '-' + roads[k].id, pos: [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100], roads: [roads[i], roads[k]] });
    }
  }
  // the main gate forecourt crossing on the main road (pedestrian + gate traffic)
  const main = roads.find((r) => r.id === 'main');
  if (main && main.pts.length) out.push({ id: 'JG:gate', pos: [0, main.pts[0][1]], roads: [main], gate: true });
  return out;
}

/** Approach headings at a junction: directions of travel INTO the junction from each road arm. */
function approaches(j) {
  const res = [];
  for (const r of j.roads) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1]; const dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz);
      const ux = dx / L, uz = dz / L;
      const t = ((j.pos[0] - a[0]) * ux + (j.pos[1] - a[1]) * uz);
      if (t < -1 || t > L + 1) continue;
      const off = Math.abs(-(j.pos[0] - a[0]) * uz + (j.pos[1] - a[1]) * ux); if (off > 1) continue;
      // arm before the junction (traffic heading +u) exists when t > 1; arm after (heading −u) when t < L − 1
      const vertical = Math.abs(uz) > Math.abs(ux);
      const group = vertical ? 'ns' : 'ew';
      if (t > 1 && !res.some((q) => Math.abs(q.ux - ux) < 1e-3 && Math.abs(q.uz - uz) < 1e-3)) res.push({ ux, uz, road: r, group });
      if (t < L - 1 && !res.some((q) => Math.abs(q.ux + ux) < 1e-3 && Math.abs(q.uz + uz) < 1e-3)) res.push({ ux: -ux, uz: -uz, road: r, group });
    }
  }
  return res;
}

function createSignals(layout, opts = {}) {
  const raw = (layout && layout.junctions) || deriveJunctions(layout);
  const junctions = []; const list = [];
  raw.forEach((j, idx) => {
    const aps = j.approaches || approaches(j);
    const groups = [...new Set(aps.map((a) => a.group))];
    if (j.gate) { groups.length = 0; groups.push('ew'); } // gate crossing: main-road traffic vs pedestrians only
    groups.push('ped');
    const green = Object.assign({ ns: 14, ew: 20, ped: 9 }, j.green || {});
    const J = junctionCycle({ id: j.id, pos: j.pos, groups, green, offset: j.offset != null ? j.offset : (idx * 7.3) % 40 });
    junctions.push(J);
    for (const a of aps) {
      if (!groups.includes(a.group)) continue;
      const w = (a.road.width || 9) / 2 + (a.road.median || 0) / 2;
      // right-hand kerb of the approach (Pakistan drives on the LEFT: the near kerb is on the traveller's left)
      const lx = -a.uz, lz = a.ux; // left of the travel direction
      const back = w + 1.5;
      const pos = [j.pos[0] - a.ux * back + lx * (w + 1.2), j.pos[1] - a.uz * back + lz * (w + 1.2)];
      const id = J.id + ':' + a.group + ':' + Math.round(Math.atan2(a.ux, a.uz) * 100);
      const rec = { id, junction: J.id, group: a.group, pos, heading: Math.atan2(a.ux, a.uz), stopLine: [j.pos[0] - a.ux * (w + 2), j.pos[1] - a.uz * (w + 2)] };
      rec.phase = (t) => groupPhase(J, a.group, t);
      list.push(rec);
    }
  });
  const byId = new Map(list.map((s) => [s.id, s])), jById = new Map(junctions.map((j) => [j.id, j]));
  return {
    junctions, list,
    phase(id, t) { const s = byId.get(id); return s ? s.phase(t) : 'red'; },
    groupPhase(jid, group, t) { const J = jById.get(jid); return J ? groupPhase(J, group, t) : 'red'; },
    walk(jid, t) { const J = jById.get(jid); return !!J && groupPhase(J, 'ped', t) === 'green'; },
    nearest(x, z, maxD = 40) { let best = null, bd = maxD; for (const J of junctions) { const d = Math.hypot(J.pos[0] - x, J.pos[1] - z); if (d < bd) { bd = d; best = J; } } return best; },
  };
}

function groupPhase(J, group, t) {
  const c = J.cycle; let u = ((t + J.offset) % c + c) % c;
  for (const s of J.segs) if (s.group === group && u >= s.from && u < s.to) return s.state;
  return 'red';
}

module.exports = { createSignals, deriveJunctions, groupPhase, AMBER, ALLRED };
