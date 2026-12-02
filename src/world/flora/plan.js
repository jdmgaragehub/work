'use strict';
/**
 * Hand-composed planting plan (B3). PURE: no THREE / DOM — unit-tested.
 *
 *   planTrees(ctx) → [{ x, z, species, scale, rot, hero, planter, role }]
 *   campusPredicates(layout) → { onPath, inZone, pathEnds, ringRadius } (same formulas as campus.js; used by tests
 *       and as a fallback when the world does not expose them)
 *
 * Composition (not random scatter): the courtyard planters, a gulmohar avenue (with pencil trees and royal palms at
 * the gate) along the gate avenue, cherry / kachnar / plum avenues on both sides of the ring promenade, specimen
 * pairs framing every zone entrance, groves (neem, peepal, semal, bamboo, a banyan landmark) between the zones and
 * the wall, and a far forest belt outside the wall. Every candidate is rejected if it touches a path, a zone
 * footprint, a collider, the plaza, or crowds another crown.
 */
const SP = require('./species.js');

function rng(seed) { let a = SP.hash32(seed >>> 0); return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Same geometry rules as src/world/campus.js (paths 5 m wide, gate avenue 7 m, ring promenade r = 54, 3.2 m wide). */
function campusPredicates(layout) {
  const pathEnds = [];
  for (const id of layout.ORDER) {
    const c = layout.ZONES[id].center; const L = Math.hypot(c[0], c[2]); const dx = c[0] / L, dz = c[2] / L;
    pathEnds.push({ id, dx, dz, r0: 30 / Math.max(Math.abs(dx), Math.abs(dz)), r1: L - 19.5, ry: Math.atan2(dx, dz) });
  }
  pathEnds.push({ id: 'gate', dx: 0, dz: 1, r0: 30, r1: 116, ry: 0 });
  const RR = 54;
  const onPath = (x, z, margin) => {
    for (const p of pathEnds) { const t = x * p.dx + z * p.dz; if (t > p.r0 - 2 && t < p.r1 + 2) { const off = Math.abs(-x * p.dz + z * p.dx); if (off < margin + (p.id === 'gate' ? 3.5 : 2.5)) return true; } }
    return Math.abs(Math.hypot(x, z) - RR) < margin + 1.6;
  };
  const inZone = (x, z, m) => layout.ORDER.some((id) => { const c = layout.ZONES[id].center; return Math.max(Math.abs(x - c[0]), Math.abs(z - c[2])) < 21 + m && Math.hypot(x - c[0], z - c[2]) < 29 + m; });
  return { onPath, inZone, pathEnds, ringRadius: RR };
}

/** Approximate crown radius (m) at scale 1 (mid height). */
function crownRadius(species) { const s = SP.SPECIES[species]; const H = (s.height[0] + s.height[1]) / 2; return s.shape === 'palm' ? s.frondLen * 0.8 : (s.crownW * H) / 2; }
function trunkRadius(species) { const s = SP.SPECIES[species]; const H = (s.height[0] + s.height[1]) / 2; return s.shape === 'clump' ? 1.0 : Math.max(0.12, s.trunkR * H * (1 + (s.flare || 0) * 0.5)); }

const ZONE_SPECIMEN = { wundt: 'neem', explab: 'maple', neuro: 'semal', sleep: 'plum', learning: 'kachnar', childdev: 'cherry', clinic: 'plum', mohalla: 'gulmohar', library: 'peepal' };

/**
 * ctx: { layout, onPath, inZone, hitsCollider(x,z,r)→bool, noTree(x,z)→bool, planters:[{x,z}], wallR, tier, seed }
 */
function planTrees(ctx) {
  const layout = ctx.layout; const tier = SP.tierOf(ctx.tier);
  const pred = campusPredicates(layout);
  const onPath = ctx.onPath || pred.onPath, inZone = ctx.inZone || pred.inZone;
  const hits = ctx.hitsCollider || (() => false); const noTree = ctx.noTree || (() => false);
  const WR = ctx.wallR || 116; const RR = ctx.ringRadius || pred.ringRadius;
  const r = rng(ctx.seed == null ? 0x2b3 : ctx.seed);
  const counts = SP.TREE_COUNTS[tier];
  const out = [];
  const crowd = (x, z, rad, k) => out.some((t) => Math.hypot(t.x - x, t.z - z) < (rad + t.crown) * k);
  function ok(x, z, species, scale, o) {
    o = o || {};
    const tr = trunkRadius(species) * scale;
    if (!o.planter) {
      if (onPath(x, z, tr + 0.6)) return false;
      if (inZone(x, z, o.zm == null ? 1.5 : o.zm)) return false;
      if (Math.max(Math.abs(x), Math.abs(z)) < 32.5) return false; // plaza + seat walls
      if (hits(x, z, tr + 0.4)) return false;
      if (noTree(x, z)) return false;
      const rr = Math.hypot(x, z); if (rr > WR - 2.2 && rr < WR + 3.5) return false; // wall band
    }
    if (crowd(x, z, crownRadius(species) * scale, o.space == null ? 0.55 : o.space)) return false;
    return true;
  }
  function add(x, z, species, scale, role, o) {
    o = o || {};
    if (!ok(x, z, species, scale, o)) return false;
    out.push({ x, z, species, scale, rot: r() * Math.PI * 2, hero: o.hero !== false, planter: !!o.planter, role, crown: crownRadius(species) * scale });
    return true;
  }

  // 1. courtyard planters (shade + blossom showcase)
  const planters = ctx.planters || [];
  planters.forEach((p, i) => {
    const inner = Math.hypot(p.x, p.z) < 22;
    const sp = inner ? (i % 2 ? 'kachnar' : 'cherry') : (i % 2 ? 'neem' : 'gulmohar');
    add(p.x, p.z, sp, inner ? 0.92 : (sp === 'neem' ? 0.78 : 0.82), 'courtyard', { planter: true, space: 0.2 });
  });

  // 2. gate avenue: gulmohar canopy tunnel, pencil-tree second row, royal palms at the gate
  for (let z = 40; z <= 104; z += 11) {
    for (const s of [-1, 1]) {
      add(s * 7.6, z + (s > 0 ? 0 : 0.8), 'gulmohar', 0.85 + r() * 0.15, 'avenue', { space: 0.18 }) ||
        add(s * 5.9, z + (s > 0 ? 0 : 0.8), 'gulmohar', 0.72 + r() * 0.1, 'avenue', { space: 0.15, zm: -1.6 });
      add(s * 12.5, z + 5.5, 'pencil', 0.9 + r() * 0.2, 'avenue', { space: 0.2 }) || add(s * 5.9, z + 5.5, 'pencil', 0.85 + r() * 0.15, 'avenue', { space: 0.15, zm: -1.6 });
    }
  }
  for (const s of [-1, 1]) for (const z of [108.5, 112]) add(s * 6.5, z, 'royal_palm', 0.95 + r() * 0.1, 'gate', { space: 0.1 });

  // 3. ring promenade avenues (inner edge cherry ↔ kachnar, outer edge plum / maple between zone mouths)
  const ringSpecies = ['cherry', 'cherry', 'kachnar', 'cherry', 'plum', 'kachnar'];
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2 + 0.03;
    const spIn = ringSpecies[k % ringSpecies.length];
    add(Math.sin(a) * (RR - 6.2), -Math.cos(a) * (RR - 6.2), spIn, 0.85 + r() * 0.2, 'ring', { space: 0.32 });
    if (k % 2 === 0) add(Math.sin(a + 0.05) * (RR + 6.0), -Math.cos(a + 0.05) * (RR + 6.0), k % 4 ? 'maple' : 'plum', 0.9 + r() * 0.2, 'ring', { space: 0.3 });
  }

  // 4. specimen pairs framing each zone entrance (+ a smaller accent maple)
  for (const id of layout.ORDER) {
    const Z = layout.ZONES[id]; const c = Z.center; const L = Math.hypot(c[0], c[2]); const dx = c[0] / L, dz = c[2] / L; const px = -dz, pz = dx;
    const sp = ZONE_SPECIMEN[id] || 'neem';
    for (const s of [-1, 1]) {
      for (const [lat, back] of [[9.5, 30], [11.5, 33], [8, 36]]) { // try a few framing spots
        const x = c[0] - dx * back + px * lat * s, z = c[2] - dz * back + pz * lat * s;
        if (add(x, z, sp, 0.9 + r() * 0.12, 'specimen', { space: 0.25 })) break;
      }
    }
  }

  // 5. groves between zones and wall + landmark banyan + bamboo + palms + willows
  add(-33.5, -94, 'banyan', 1.0, 'landmark', { space: 0.3 }) || add(-40, -90, 'banyan', 0.9, 'landmark', { space: 0.3 });
  const groveSets = [
    { a: 20, sp: ['neem', 'neem', 'peepal'] }, { a: 60, sp: ['semal', 'neem', 'semal'] }, { a: 100, sp: ['bamboo', 'bamboo', 'neem'] },
    { a: 140, sp: ['gulmohar', 'neem', 'gulmohar'] }, { a: 220, sp: ['gulmohar', 'semal', 'neem'] }, { a: 260, sp: ['date_palm', 'date_palm', 'neem'] },
    { a: 300, sp: ['peepal', 'neem', 'bamboo'] }, { a: 340, sp: ['neem', 'peepal', 'neem'] }, { a: 0, sp: ['neem', 'semal', 'peepal'] },
    { a: 180 + 26, sp: ['willow', 'plum', 'kachnar'] },
  ];
  for (const g of groveSets) {
    for (let k = 0; k < 26; k++) {
      const a = ((g.a + (r() - 0.5) * 30) * Math.PI) / 180; const rr = 92 + r() * 20;
      const sp = g.sp[k % g.sp.length];
      add(Math.sin(a) * rr, -Math.cos(a) * rr, sp, 0.8 + r() * 0.35, 'grove', { space: 0.45 });
    }
  }
  // fill remaining hero quota inside the wall with mixed planting
  const mix = ['neem', 'gulmohar', 'peepal', 'semal', 'kachnar', 'cherry', 'pencil', 'date_palm', 'plum', 'maple'];
  let guard = 0;
  while (out.filter((t) => t.hero).length < counts.hero && guard++ < 6000) {
    const a = r() * Math.PI * 2, rr = 34 + r() * (WR - 38);
    add(Math.sin(a) * rr, Math.cos(a) * rr, mix[Math.floor(r() * mix.length)], 0.8 + r() * 0.35, 'fill', { space: 0.5 });
  }

  // 6. far forest belt outside the wall (LOD'd, mostly impostors)
  const farMix = ['neem', 'neem', 'peepal', 'semal', 'gulmohar', 'date_palm', 'pencil', 'neem', 'peepal', 'neem', 'gulmohar', 'bamboo'];
  let nFar = 0; guard = 0;
  while (nFar < counts.far && guard++ < 20000) {
    const a = r() * Math.PI * 2; const rr = 150 + Math.pow(r(), 0.8) * 110;
    const x = Math.sin(a) * rr, z = Math.cos(a) * rr;
    if (Math.abs(x) < 26 && z > 100) continue; // keep the approach to the main gate open
    if (add(x, z, farMix[Math.floor(r() * farMix.length)], 0.9 + r() * 0.45, 'far', { hero: false, space: 0.55 })) nFar++;
  }
  return out;
}

/** Shrub / bed / pot placements (pure): returns { shrubs:[{x,z,species,scale}], beds:[{x,z,w,d,ry,kind}], pots:[{x,z}] }. */
function planGarden(ctx) {
  const layout = ctx.layout; const pred = campusPredicates(layout);
  const onPath = ctx.onPath || pred.onPath, inZone = ctx.inZone || pred.inZone; const hits = ctx.hitsCollider || (() => false);
  const r = rng((ctx.seed || 7) + 991);
  const trees = ctx.trees || [];
  const near = (x, z, d) => trees.some((t) => Math.hypot(t.x - x, t.z - z) < d);
  const shrubs = [], beds = [], pots = [];
  const okS = (x, z, rad) => !onPath(x, z, rad + 0.25) && !inZone(x, z, 1) && Math.max(Math.abs(x), Math.abs(z)) > 31.5 && !hits(x, z, rad) && !near(x, z, 1.2) && !shrubs.some((s) => Math.hypot(s.x - x, s.z - z) < rad * 1.6);
  // shrub borders along the gate avenue (between the gulmohars)
  for (let z = 36; z <= 106; z += 1.9) for (const s of [-1, 1]) { const x = s * (4.9 + r() * 0.3); if (okS(x, z, 0.55)) shrubs.push({ x, z, species: 'shrub', scale: 0.75 + r() * 0.3 }); }
  // bougainvillea clumps against the inside of the perimeter wall + at the plaza corners
  const WR = ctx.wallR || 116;
  for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2 + 0.05; const x = Math.sin(a) * (WR - 2.6), z = Math.cos(a) * (WR - 2.6); if (okS(x, z, 1.4)) shrubs.push({ x, z, species: 'bougainvillea', scale: 0.9 + r() * 0.3 }); }
  for (const [x, z] of [[-33, -33], [33, -33], [-33, 33], [33, 33]]) if (okS(x, z, 1.4)) shrubs.push({ x, z, species: 'bougainvillea', scale: 1.0 });
  // flower beds flanking every zone path mouth (marigold one side, roses the other)
  for (const id of layout.ORDER) {
    const c = layout.ZONES[id].center; const L = Math.hypot(c[0], c[2]); const dx = c[0] / L, dz = c[2] / L; const px = -dz, pz = dx; const ry = Math.atan2(dx, dz);
    for (const s of [-1, 1]) {
      const back = 26; const lat = 4.6; const x = c[0] - dx * back + px * lat * s, z = c[2] - dz * back + pz * lat * s;
      if (!inZone(x, z, 0.5) && !onPath(x, z, 0.6) && !hits(x, z, 1.2)) beds.push({ x, z, w: 1.4, d: 5.5, ry, kind: s < 0 ? 'marigold' : 'rose' });
    }
  }
  // circular marigold beds along the ring promenade inner side (between trees)
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2 + 0.17; const R = (ctx.ringRadius || pred.ringRadius) - 3.6; const x = Math.sin(a) * R, z = -Math.cos(a) * R;
    if (!onPath(x, z, 1.4) && !near(x, z, 1.8) && !hits(x, z, 1.2)) beds.push({ x, z, w: 2.2, d: 2.2, ry: 0, kind: k % 3 === 0 ? 'rose' : 'marigold', round: true });
  }
  // potted plants on the plaza around the benches
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; const R = k % 2 ? 11.2 : 13.6; const x = Math.sin(a) * R, z = Math.cos(a) * R; if (!hits(x, z, 0.5) && Math.abs(x) > 1.6) pots.push({ x, z, plant: k % 3 === 0 ? 'bougainvillea' : 'shrub' }); }
  return { shrubs, beds, pots };
}

module.exports = { planTrees, planGarden, campusPredicates, crownRadius, trunkRadius, ZONE_SPECIMEN };
