'use strict';
/**
 * Procedural tree generator (B3). PURE: no THREE, no DOM — returns typed arrays, unit-tested.
 *
 *   const sk = growSkeleton('neem', seed)          → { branches, height, crown, perches }
 *   const lods = buildLODs('neem', seed, 'high')    → [lod0, lod1, lod2] mesh data, each ≤ its triangle budget
 *
 * Mesh data: { position, normal, uv, color, wind(vec4), kind(vec2), index, tris, verts, height, radius, perches }
 *   wind = (trunk bend weight, branch sway weight, phase 0..1, leaf flutter weight)
 *   kind = (0 bark | 1 leaf card | 2 flower card, bark layer)
 * Branches are tapered generalized cylinders (parallel-transport frames) grown by a parametric L-system
 * (per-level child count, spread, length ratio, gravitropism, curvature) shaped by a crown envelope; the
 * trunk has a root flare and optional buttress lobes. All LODs come from ONE skeleton (no shape popping);
 * lower LODs drop twigs, use fewer sides and fewer, larger leaf cards with the same canopy coverage.
 */
const S = require('./species.js');

/* ------------------------------------------------------------ rng */
function mulberry(seed) {
  let a = (typeof seed === 'number' ? seed : S.hash32(strHash(String(seed)))) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function strHash(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }

/* ------------------------------------------------------------ vec3 helpers (arrays) */
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function anyPerp(d) { const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; return norm(cross(d, a)); }
/** Rotate v around unit axis k by angle a (Rodrigues). */
function rot(v, k, a) { const c = Math.cos(a), s = Math.sin(a); const kv = cross(k, v), kd = dot(k, v); return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)]; }

/* ------------------------------------------------------------ skeleton */
const LEADER = { round: 0.82, tiered: 0.97, columnar: 0.98, weeping: 0.55 };
function envelope(shape, t) {
  switch (shape) {
    case 'round': return 0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1));
    case 'umbrella': return 0.75 + 0.35 * t;
    case 'tiered': return 1.25 - 0.85 * t;
    case 'columnar': return 1.0 - 0.75 * t * t;
    case 'layered': return 1.0 - 0.25 * t;
    default: return 1;
  }
}

/**
 * Grow a branch skeleton. Each branch: { pts:[[x,y,z]], rad:[r], level, phase, w0 (sway weight at base), w1, len, tip }.
 */
function growSkeleton(id, seed) {
  const sp = S.SPECIES[id]; if (!sp) throw new Error('unknown species ' + id);
  const r = mulberry(S.hash32(strHash(id + ':' + seed)));
  const H = sp.height[0] + (sp.height[1] - sp.height[0]) * r();
  const branches = [];
  const perches = [];
  if (sp.shape === 'palm') return growPalm(sp, r, H, branches, perches);
  if (sp.shape === 'clump') return growClump(sp, r, H, branches, perches);

  const leaderK = LEADER[sp.shape] || Math.max(0.12, sp.trunkFrac * 1.1);
  const trunkLen = H * leaderK;
  const R0 = sp.trunkR * H;
  // trunk polyline with dense rings near the base (flare)
  const leanA = r() * Math.PI * 2, lean = sp.lean || 0;
  const tpts = [], trad = [];
  const baseYs = [-0.18, 0.04, 0.22, 0.5, 0.95];
  let dir = norm([Math.cos(leanA) * lean, 1, Math.sin(leanA) * lean]);
  const nT = 7;
  const ys = baseYs.filter((y) => y < trunkLen * 0.35);
  for (let i = 1; i <= nT; i++) ys.push(Math.max(ys[ys.length - 1] + 0.2, trunkLen * (0.25 + 0.75 * (i / nT))));
  let p = [0, ys[0], 0];
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    if (i > 0) { const step = y - ys[i - 1]; const wob = sp.shape === 'columnar' ? 0.02 : 0.08; dir = norm(add(dir, [(r() - 0.5) * wob, 0, (r() - 0.5) * wob])); p = add(p, mul(dir, step / Math.max(0.3, dir[1]))); p[1] = y; }
    tpts.push(p.slice());
    const t = Math.max(0, y) / trunkLen;
    const taper = sp.shape === 'columnar' || sp.shape === 'tiered' ? 1 - 0.85 * t : 1 - 0.45 * t;
    const flare = 1 + (sp.flare || 0) * Math.exp(-Math.max(0, y) / (0.35 + R0 * 1.5));
    trad.push(R0 * taper * flare);
  }
  const trunk = { pts: tpts, rad: trad, level: 0, phase: r(), w0: 0, w1: 0.05, len: trunkLen, tip: false, buttress: sp.buttress || 0, lobes: 4 + Math.floor(r() * 3) };
  branches.push(trunk);

  const levels = sp.levels;
  const queue = [trunk];
  let golden = r() * Math.PI * 2;
  while (queue.length) {
    const par = queue.shift(); const L = levels[par.level]; if (!L) { par.tip = true; continue; }
    const n = Math.max(1, Math.round(L.n * (0.85 + r() * 0.3)));
    const whorl = L.whorl || 1;
    for (let k = 0; k < n; k++) {
      // position along parent
      let t;
      if (whorl > 1) { const nw = Math.ceil(n / whorl); const wi = Math.floor(k / whorl); t = L.start + (L.end - L.start) * (nw > 1 ? wi / (nw - 1) : 0.5) + (r() - 0.5) * 0.02; }
      else t = L.start + (L.end - L.start) * (n > 1 ? (k + r() * 0.6) / n : 0.5 + r() * 0.3);
      t = Math.min(0.995, Math.max(0, t));
      const at = samplePoly(par, t);
      const pd = at.dir;
      golden += whorl > 1 ? (k % whorl === 0 ? 0.9 : (Math.PI * 2) / whorl) : 2.39996 + (r() - 0.5) * 0.5;
      const spread = L.spread[0] + (L.spread[1] - L.spread[0]) * r();
      const perp = anyPerp(pd);
      let d = rot(perp, pd, golden); // azimuth around parent
      d = norm(add(mul(pd, Math.cos(spread)), mul(d, Math.sin(spread))));
      const envT = par.level === 0 ? (t - L.start) / Math.max(0.01, L.end - L.start) : t;
      const lenK = L.len * envelope(par.level === 0 ? sp.shape : 'flat', envT) * (0.8 + r() * 0.4) * (L.taperLen ? 1 - L.taperLen * envT : 1);
      const parLen = par.level === 0 && !LEADER[sp.shape] ? Math.max(par.len, H * (1 - sp.trunkFrac) * 0.85) : par.len;
      const blen = Math.max(0.15, parLen * lenK * (par.level === 0 ? 1 : (1 - t * 0.35)));
      const rad0 = Math.min(at.rad * 0.92, at.rad * L.rad * (0.9 + r() * 0.2));
      const segs = par.level === 0 ? 6 : par.level === 1 ? 4 : 3;
      const pts = [at.p], rad = [rad0];
      let q = at.p, cd = d;
      for (let s = 1; s <= segs; s++) {
        const u = s / segs;
        // gravitropism (+up / −droop) increasing along the branch, plus random curvature
        const g = L.up * 0.55 * u;
        cd = norm(add(cd, [(r() - 0.5) * L.curve, g, (r() - 0.5) * L.curve]));
        if (sp.shape === 'umbrella' && par.level === 0 && u > 0.55) cd = norm(add(cd, [0, -0.12, 0]));
        q = add(q, mul(cd, blen / segs));
        pts.push(q); rad.push(rad0 * (1 - u * 0.68));
      }
      const ch = { pts, rad, level: par.level + 1, phase: (par.phase + r() * 0.35) % 1, w0: par.w0 + (par.w1 - par.w0) * t, len: blen, tip: false, parentT: t };
      ch.w1 = ch.w0 + Math.min(0.9, 0.25 + 1.6 * blen / H);
      branches.push(ch); queue.push(ch);
      if (ch.level <= 2 && Math.abs(cd[1]) < 0.55 && pts[pts.length - 1][1] > H * 0.4) perches.push(lerp(pts[0], pts[pts.length - 1], 0.55 + r() * 0.3));
    }
    if (par.level > 0 && par.level >= levels.length) par.tip = true;
  }
  for (const b of branches) if (b.level === levels.length) b.tip = true;
  // aerial roots (banyan)
  if (sp.aerialRoots) {
    const l1 = branches.filter((b) => b.level === 1);
    for (let i = 0; i < sp.aerialRoots; i++) {
      const b = l1[i % l1.length]; const at = samplePoly(b, 0.35 + r() * 0.6);
      const top = at.p, rr = 0.03 + r() * 0.05 + (i < 6 ? 0.08 : 0);
      branches.push({ pts: [top, [top[0] + (r() - 0.5) * 0.3, top[1] * 0.5, top[2] + (r() - 0.5) * 0.3], [top[0] + (r() - 0.5) * 0.4, -0.1, top[2] + (r() - 0.5) * 0.4]], rad: [rr * 0.7, rr, rr * 1.4], level: 1, phase: r(), w0: 0, w1: 0, len: top[1], tip: false, root: true });
    }
  }
  // fit crown width
  const tips = branches.filter((b) => b.tip);
  let maxR = 0; for (const b of tips) { const e = b.pts[b.pts.length - 1]; maxR = Math.max(maxR, Math.hypot(e[0], e[2])); }
  const want = (sp.crownW * H) / 2 * 0.86; const k = maxR > 0.1 ? Math.max(0.6, Math.min(1.9, want / maxR)) : 1;
  if (Math.abs(k - 1) > 0.02) for (const b of branches) { if (b.level === 0) continue; for (const q of b.pts) { q[0] *= k; q[2] *= k; } }
  for (const q of perches) { q[0] *= k; q[2] *= k; }
  // keep the total height inside the species range (uniform scale; radii too)
  let top0 = 0; for (const b of branches) for (const q of b.pts) top0 = Math.max(top0, q[1]);
  const Hmax = sp.height[1] * 1.04;
  if (top0 > Hmax) { const f = Hmax / top0; for (const b of branches) { for (const q of b.pts) { q[0] *= f; q[1] *= f; q[2] *= f; } for (let i = 0; i < b.rad.length; i++) b.rad[i] *= f; b.len *= f; } for (const q of perches) { q[0] *= f; q[1] *= f; q[2] *= f; } }
  if (!perches.length) { const l1 = branches.filter((b) => b.level === 1); for (let i = 0; i < Math.min(4, l1.length); i++) perches.push(samplePoly(l1[i], 0.6).p); }
  // crown ellipsoid (for card normals + AO)
  let cy = 0, cn = 0, top = 0; for (const b of tips) for (const q of b.pts) { cy += q[1]; cn++; top = Math.max(top, q[1]); }
  cy = cn ? cy / cn : H * 0.7;
  const crown = { c: [0, cy, 0], rx: Math.max(1, want / 0.86), ry: Math.max(1, (top - cy) * 1.1 + 0.6) };
  return { id, seed, height: Math.max(H, top), branches, crown, perches: perches.slice(0, 10), sp };
}

function samplePoly(b, t) {
  const n = b.pts.length - 1; const f = Math.max(0, Math.min(n - 1e-6, t * n)); const i = Math.floor(f), u = f - i;
  const p = lerp(b.pts[i], b.pts[i + 1], u); const dir = norm(sub(b.pts[i + 1], b.pts[i]));
  const rad = b.rad[i] + (b.rad[i + 1] - b.rad[i]) * u; return { p, dir, rad };
}

function growPalm(sp, r, H, branches, perches) {
  const R0 = sp.trunkR * H; const n = 9; const pts = [], rad = [];
  const ca = r() * Math.PI * 2, curve = sp.trunkCurve || 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n; const y = -0.15 + t * (H + 0.15);
    const off = curve * H * t * t; pts.push([Math.cos(ca) * off, y, Math.sin(ca) * off]);
    let rr = R0 * (1 + (sp.flare || 0) * Math.exp(-y / 0.4)) * (1 - 0.15 * t);
    if (sp.bulge) rr *= 1 + sp.bulge * Math.exp(-Math.pow((t - 0.35) / 0.25, 2));
    if (sp.crownshaft && t > 0.86) rr *= 0.92;
    rad.push(rr);
  }
  branches.push({ pts, rad, level: 0, phase: r(), w0: 0, w1: 0.1, len: H, tip: false, palm: true, crownshaft: sp.crownshaft ? 0.86 : 0 });
  const top = pts[n];
  const F = sp.fronds; const fronds = [];
  for (let i = 0; i < F; i++) {
    const az = i * 2.39996 + r() * 0.3; const ring = i / F; // older fronds lower and more drooped
    const elev = 0.95 - ring * 1.25 + (r() - 0.5) * 0.2; const L = sp.frondLen * (0.75 + r() * 0.35);
    const d0 = norm([Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)]);
    const fp = [add(top, [0, -ring * 0.5, 0])]; let d = d0; const segs = 6;
    for (let s = 1; s <= segs; s++) { d = norm(add(d, [0, -(sp.frondArch || 0.5) * 0.35 * (s / segs), 0])); fp.push(add(fp[fp.length - 1], mul(d, L / segs))); }
    fronds.push({ pts: fp, az, len: L, phase: r() });
    if (i % 4 === 0) perches.push(lerp(fp[1], fp[2], 0.5));
  }
  return { id: sp.name, height: H + 1, branches, fronds, crown: { c: [top[0], top[1], top[2]], rx: sp.frondLen, ry: 2 }, perches, sp };
}

function growClump(sp, r, H, branches, perches) {
  const n = sp.culms; const tips = [];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.9; const base = [Math.cos(a) * rr, -0.1, Math.sin(a) * rr];
    const h = H * (0.65 + r() * 0.4); const lean = 0.08 + rr * 0.22 + r() * 0.1;
    const pts = [base], rad = []; const segs = 7; const R = 0.035 + r() * 0.025;
    for (let s = 1; s <= segs; s++) { const t = s / segs; pts.push([base[0] + Math.cos(a) * lean * h * t * t, base[1] + h * t, base[2] + Math.sin(a) * lean * h * t * t]); }
    for (let s = 0; s <= segs; s++) rad.push(R * (1 - 0.55 * (s / segs)));
    const b = { pts, rad, level: 1, phase: r(), w0: 0.0, w1: 0.9, len: h, tip: true, culm: true };
    branches.push(b); tips.push(b);
    if (i % 5 === 0) perches.push(pts[5].slice());
  }
  return { id: sp.name, height: H, branches, crown: { c: [0, H * 0.7, 0], rx: H * 0.35, ry: H * 0.4 }, perches, sp };
}

/* ------------------------------------------------------------ mesh builder */
class MeshData {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.w = []; this.k = []; this.i = []; }
  get vcount() { return this.p.length / 3; }
  v(pos, nor, uv, col, wind, kind) { this.p.push(pos[0], pos[1], pos[2]); this.n.push(nor[0], nor[1], nor[2]); this.u.push(uv[0], uv[1]); this.c.push(col, col, col); this.w.push(wind[0], wind[1], wind[2], wind[3]); this.k.push(kind[0], kind[1]); return this.vcount - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  finish(extra) {
    const vc = this.vcount;
    return Object.assign({
      position: new Float32Array(this.p), normal: new Float32Array(this.n), uv: new Float32Array(this.u), color: new Float32Array(this.c),
      wind: new Float32Array(this.w), kind: new Float32Array(this.k), index: vc > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i),
      tris: this.i.length / 3, verts: vc,
    }, extra || {});
  }
}

/** Tapered tube along a branch polyline (parallel-transport frames). */
function tube(md, b, sides, H, barkLayer, opts) {
  opts = opts || {};
  const pts = b.pts, n = pts.length; if (n < 2) return;
  const tang = []; for (let i = 0; i < n; i++) tang.push(norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let nrm = anyPerp(tang[0]);
  let acc = 0; const rings = [];
  const circ = 2 * Math.PI * Math.max(b.rad[0], 0.02); const uRep = Math.max(1, Math.min(4, Math.round(circ / 0.45)));
  for (let i = 0; i < n; i++) {
    if (i > 0) { acc += len(sub(pts[i], pts[i - 1])); const t0 = tang[i - 1], t1 = tang[i]; const ax = cross(t0, t1); const al = len(ax); if (al > 1e-6) nrm = rot(nrm, mul(ax, 1 / al), Math.asin(Math.min(1, al))); }
    const bin = cross(tang[i], nrm);
    const row = [];
    const t = i / (n - 1);
    const ww = b.w0 + (b.w1 - b.w0) * t;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2; const ca = Math.cos(a), sa = Math.sin(a);
      let rr = b.rad[i];
      if (b.buttress && pts[i][1] < 1.6) rr *= 1 + b.buttress * Math.pow(Math.max(0, Math.cos(a * b.lobes * 0.5)), 6) * Math.exp(-Math.max(0, pts[i][1]) / 0.55);
      const dn = add(mul(nrm, ca), mul(bin, sa));
      const pos = add(pts[i], mul(dn, rr));
      const h = Math.max(0, pos[1]) / H;
      const ao = Math.min(1, 0.62 + 0.38 * Math.min(1, Math.max(0, pos[1]) / 1.2)) * (b.root ? 0.85 : 1);
      row.push(md.v(pos, dn, [(j / sides) * uRep, acc / 1.1], ao, [Math.min(1, h * h), b.root ? 0 : ww, b.phase, 0], [0, barkLayer]));
    }
    rings.push(row);
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) {
    const a = rings[i][j], bb = rings[i][j + 1], c = rings[i + 1][j], d = rings[i + 1][j + 1];
    md.tri(a, c, bb); md.tri(bb, c, d);
  }
  if (opts.cap) { // close the tip with a cone point
    const e = pts[n - 1], tip = add(e, mul(tang[n - 1], b.rad[n - 1] * 1.5));
    const t = md.v(tip, tang[n - 1], [0, acc / 1.1 + 0.1], 1, [Math.min(1, (tip[1] / H) ** 2), b.w1, b.phase, 0], [0, barkLayer]);
    for (let j = 0; j < sides; j++) md.tri(rings[n - 1][j], t, rings[n - 1][j + 1]);
  }
}

function cellUV(cellName) {
  const c = S.ATLAS[cellName] || 0, G = S.ATLAS_GRID; const col = c % G, row = Math.floor(c / G);
  const pad = 0.004;
  return { u0: col / G + pad, u1: (col + 1) / G - pad, v0: 1 - (row + 1) / G + pad, v1: 1 - row / G - pad };
}

/** One leaf/flower card: base at p, extends along A, width along Sd. folded → V cross-section (4 tris). */
function card(md, p, A, Sd, w, l, cell, kindId, sk, H, wind, folded, tint) {
  const uv = cellUV(cell);
  let N = norm(cross(Sd, A)); if (N[1] < 0) N = mul(N, -1);
  const cc = sk.crown.c, rx = sk.crown.rx, ry = sk.crown.ry;
  const bend = (q) => { const d = [(q[0] - cc[0]) / rx, (q[1] - cc[1]) / ry, (q[2] - cc[2]) / rx]; const dl = len(d); const o = norm([d[0], d[1] + 0.25, d[2]]); return { n: norm(add(mul(N, 0.4), mul(o, 0.6))), ao: Math.min(1, 0.5 + 0.55 * Math.min(1, dl)) * (0.82 + 0.18 * Math.min(1, q[1] / H + 0.2)) }; };
  const cols = folded ? [0, 0.5, 1] : [0, 1];
  const fold = folded ? w * 0.16 : 0;
  const ids = [[], []];
  for (let r = 0; r < 2; r++) for (const cu of cols) {
    const off = (cu - 0.5) * w; const lift = cu === 0.5 ? fold : 0;
    const q = add(add(add(p, mul(Sd, off)), mul(A, r * l)), mul(N, lift));
    const b = bend(q);
    const h = Math.max(0, q[1]) / H;
    const flutter = r === 0 ? 0.15 : 1;
    ids[r].push(md.v(q, b.n, [uv.u0 + (uv.u1 - uv.u0) * cu, uv.v0 + (uv.v1 - uv.v0) * r], b.ao * tint, [Math.min(1, h * h), wind[0], wind[1], flutter], [kindId, 0]));
  }
  for (let j = 0; j < cols.length - 1; j++) { const a = ids[0][j], b = ids[0][j + 1], c = ids[1][j], d = ids[1][j + 1]; md.tri(a, b, c); md.tri(b, d, c); }
}

/** Card slots along terminal branches (deterministic, shared by all LODs). */
function cardSlots(sk, seed) {
  const sp = sk.sp; const r = mulberry(S.hash32(strHash('cards:' + sk.id + ':' + seed)));
  const slots = [];
  const tips = sk.branches.filter((b) => b.tip);
  const per = sp.leaf.perTip;
  for (const b of tips) {
    for (let k = 0; k < per; k++) {
      const t = b.culm ? 0.45 + 0.55 * (k + r()) / per : 0.25 + 0.75 * ((k + r()) / per);
      const at = samplePoly(b, Math.min(0.999, t));
      const flower = sp.flower && sp.flower.cell && r() < (sp.flower.frac || 0);
      slots.push({ p: at.p, dir: at.dir, w0: b.w0 + (b.w1 - b.w0) * t, phase: (b.phase + r() * 0.2) % 1, rnd: r(), rnd2: r(), rnd3: r(), flower, order: r() });
    }
  }
  slots.sort((a, b) => a.order - b.order); // stable random order → LOD subsets are prefixes
  return slots;
}

function buildCards(md, sk, slots, count, sizeMul, folded, H) {
  const sp = sk.sp; const L = sp.leaf;
  const n = Math.min(slots.length, count);
  for (let i = 0; i < n; i++) {
    const s = slots[i];
    const out = norm([s.p[0] - sk.crown.c[0], 0.0001, s.p[2] - sk.crown.c[2]]);
    let A = norm(add(mul(s.dir, 0.6), mul(out, 0.5)));
    A = norm(add(A, [0, -(L.droop || 0) * (0.6 + 0.6 * s.rnd), 0]));
    if (L.flat) A = norm([A[0], A[1] * (1 - L.flat), A[2]]);
    if (L.hang) A = norm([A[0] * 0.15, -1, A[2] * 0.15]);
    let Sd = norm(cross(A, [0, 1, 0])); if (!isFinite(Sd[0]) || len(cross(A, [0, 1, 0])) < 1e-3) Sd = anyPerp(A);
    Sd = rot(Sd, A, (s.rnd2 - 0.5) * (L.flat ? 0.5 : 1.4));
    const flower = s.flower;
    const base = flower ? (sp.flower.size || 0.8) : L.size;
    const sz = base * sizeMul * (0.8 + 0.4 * s.rnd3) * Math.min(1.25, Math.max(0.75, H / 10));
    const w = sz * (L.hang ? 0.55 : 0.9), l = sz * (L.hang ? 2.2 : 1.0);
    const p = add(s.p, mul(A, -l * 0.12));
    const tint = (1 - (L.var || 0.03) * 2) + s.rnd * (L.var || 0.03) * 4;
    card(md, p, A, Sd, w, l, flower ? sp.flower.cell : L.cell, flower ? 2 : 1, sk, H, [Math.min(1.2, s.w0 + 0.2), s.phase], folded, tint);
  }
  return n;
}

function buildFronds(md, sk, segs, H, w0) {
  const uv = cellUV('palm');
  for (const f of sk.fronds) {
    const pts = f.pts; const n = pts.length - 1; const step = Math.max(1, Math.round(n / segs));
    const idx = []; for (let i = 0; i <= n; i += step) idx.push(i); if (idx[idx.length - 1] !== n) idx.push(n);
    const side = norm(cross(norm(sub(pts[n], pts[0])), [0, 1, 0]));
    const rows = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k], t = i / n, q = pts[i];
      const wv = f.len * 0.32 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.95)) + 0.05;
      const up = [0, 1, 0];
      const row = [];
      for (const cu of [0, 0.5, 1]) {
        const off = (cu - 0.5) * wv; const lift = cu === 0.5 ? -wv * 0.12 : wv * 0.06;
        const pos = add(add(q, mul(side, off)), mul(up, lift));
        const nn = norm(add([0, 1, 0], mul(side, (cu - 0.5) * 0.8)));
        const h = Math.max(0, pos[1]) / H;
        row.push(md.v(pos, nn, [uv.u0 + (uv.u1 - uv.u0) * cu, uv.v0 + (uv.v1 - uv.v0) * t], 0.75 + 0.25 * t, [Math.min(1, h * h), w0 + 0.9 * t, f.phase, 0.35 + 0.65 * t], [1, 0]));
      }
      rows.push(row);
    }
    for (let k = 0; k < rows.length - 1; k++) for (let j = 0; j < 2; j++) { const a = rows[k][j], b = rows[k][j + 1], c = rows[k + 1][j], d = rows[k + 1][j + 1]; md.tri(a, b, c); md.tri(b, d, c); }
  }
}

/** LOD geometry settings for a (tier, lod) pair, before budget fitting. */
function lodSettings(lod) {
  return [
    { sides: [10, 7, 5, 4], minLevelRad: 0, folded: true, frondSegs: 6, twigs: true },
    { sides: [7, 5, 4, 3], minLevelRad: 0, folded: false, frondSegs: 3, twigs: true },
    { sides: [5, 4, 3, 3], minLevelRad: 0, folded: false, frondSegs: 2, twigs: false },
  ][lod];
}

/** Build one LOD of a grown skeleton within a triangle budget. */
function buildLOD(sk, lod, budget, slots) {
  const sp = sk.sp; const H = sk.height; const barkLayer = S.BARK[sp.bark] || 0;
  const set = Object.assign({}, lodSettings(lod));
  const maxLevel = Math.max(...sk.branches.map((b) => b.level));
  let sideScale = 1, drop = set.twigs ? 0 : 1, stride = lod === 0 ? 1 : lod === 1 ? 2 : 3;
  let md, cardsTried = 0;
  const barkShare = sp.shape === 'palm' || sp.shape === 'clump' ? 0.7 : 0.5;
  for (let attempt = 0; attempt < 14; attempt++) {
    md = new MeshData();
    for (const b of sk.branches) {
      if (b.level > 0 && !b.culm && !b.root && b.level > maxLevel - drop) continue;
      if (b.root && (lod === 2 || drop > 0) && b.rad[2] < 0.1) continue;
      const base = set.sides[Math.min(3, b.level)];
      const sides = Math.max(3, Math.round(base * sideScale));
      let bb = b;
      if (stride > 1 && b.pts.length > 3) {
        const keep = [0]; for (let i = stride; i < b.pts.length - 1; i += stride) keep.push(i); keep.push(b.pts.length - 1);
        if (b.level === 0) { for (let i = 1; i < Math.min(4, b.pts.length - 1); i++) if (!keep.includes(i)) keep.push(i); keep.sort((x, y) => x - y); }
        bb = Object.assign({}, b, { pts: keep.map((i) => b.pts[i]), rad: keep.map((i) => b.rad[i]) });
      }
      tube(md, bb, sides, H, barkLayer, { cap: b.level === 0 && !b.palm });
    }
    const barkTris = md.i.length / 3;
    if (barkTris > budget * barkShare && attempt < 13) {
      if (sideScale > 0.5) sideScale *= 0.75; else if (drop < Math.min(2, maxLevel - 1)) { drop++; sideScale = 0.8; } else stride++;
      continue;
    }
    if (sp.shape === 'palm') {
      buildFronds(md, sk, set.frondSegs, H, 0.15);
      if (md.i.length / 3 > budget && attempt < 13) { sideScale *= 0.75; set.frondSegs = Math.max(1, set.frondSegs - 1); continue; }
      break;
    }
    const triPer = set.folded ? 4 : 2;
    const remain = Math.max(0, budget - barkTris);
    const full = slots.length;
    // LOD0 may densify up to 2.4x (smaller cards); lower LODs use a fraction with larger cards (same coverage)
    const maxMul = lod === 0 ? 2.4 : lod === 1 ? 0.75 : 0.3;
    let count = Math.min(Math.floor(remain / triPer), Math.round(full * maxMul));
    count = Math.max(1, count);
    cardsTried = count;
    const covMul = Math.sqrt(full / Math.max(1, count));
    const slotsX = count > full ? densify(slots, count, sk) : slots;
    buildCards(md, sk, slotsX, count, Math.min(2.8, Math.max(0.55, covMul)), set.folded, H);
    break;
  }
  return md.finish({ height: H, radius: Math.max(sk.crown.rx, 1), lod, cards: cardsTried, perches: sk.perches, crown: sk.crown });
}

/** More slots than tips×perTip: jitter copies of existing slots along their branch neighbourhood. */
function densify(slots, count, sk) {
  const out = slots.slice(); const r = mulberry(S.hash32(strHash('dens:' + sk.id + slots.length)));
  let i = 0;
  while (out.length < count) { const s = slots[i++ % slots.length]; const j = 0.35; out.push(Object.assign({}, s, { p: [s.p[0] + (r() - 0.5) * j, s.p[1] + (r() - 0.5) * j * 0.6, s.p[2] + (r() - 0.5) * j], rnd: r(), rnd2: r(), rnd3: r(), flower: s.flower && r() < 0.9 })); }
  return out;
}

/** Budget multiplier: hero species 1, supporting 0.8, the single landmark banyan 1.6. */
function budgetScale(id) { const sp = S.SPECIES[id]; return sp.landmark ? 1.6 : sp.hero ? 1 : 0.8; }

/** All three LODs for (species, seed, tier). Budgets: S.lodBudget(tier, lod) × species scale. */
function buildLODs(id, seed, tier, opts) {
  opts = opts || {};
  const sk = growSkeleton(id, seed);
  const slots = cardSlots(sk, seed);
  const scale = opts.budgetScale == null ? budgetScale(id) : opts.budgetScale;
  const out = [];
  for (let lod = 0; lod < 3; lod++) out.push(buildLOD(sk, lod, Math.floor(S.lodBudget(tier, lod) * scale), slots));
  return out;
}

module.exports = { budgetScale, growSkeleton, buildLODs, buildLOD, cardSlots, mulberry, strHash, cellUV };
