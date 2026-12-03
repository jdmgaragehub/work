'use strict';
/**
 * Flora textures (B3) — all drawn on canvases at runtime (no image assets).
 *   leafAtlas(size)  → generator yielding per cell; result { canvas } : 4×4 alpha-tested card atlas (species.ATLAS)
 *   barkLayers(size) → generator; result { data: Uint8Array RGBA×layers (alpha = height), size, layers }
 *   flowerAtlas(size) → canvas, 4 wildflower cells in a row (daisy, clover, buttercup, violet)
 *   carpetTex(size)  → canvas: scattered petals / leaf litter (white-ish, tinted per instance)
 * Generators let index.js time-slice the work (yield ≈ every cell).
 */
const SP = require('./species.js');

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function hsl(h, s, l, a) { return `hsla(${((h % 1) + 1) % 1 * 360},${clamp(s, 0, 1) * 100}%,${clamp(l, 0, 1) * 100}%,${a == null ? 1 : a})`; }

/* ------------------------------------------------------------ leaf primitives (local frame: base (0,0), tip (0,-L)) */
function leafPath(g, L, W, opts) {
  opts = opts || {}; const serr = opts.serr || 0, tipK = opts.tip || 0.45, n = serr ? 14 : 0;
  g.beginPath(); g.moveTo(0, 0);
  if (!serr) {
    g.bezierCurveTo(W * 1.05, -L * 0.18, W * 0.9 * (1 + (opts.round || 0)), -L * (1 - tipK), 0, -L);
    g.bezierCurveTo(-W * 0.9 * (1 + (opts.round || 0)), -L * (1 - tipK), -W * 1.05, -L * 0.18, 0, 0);
  } else {
    const side = (s) => { for (let i = 1; i <= n; i++) { const t = i / n; const w = W * Math.sin(Math.PI * Math.pow(t, 0.8)) * (1 - 0.15 * t); const tt = (i - 0.5) / n; const wo = W * Math.sin(Math.PI * Math.pow(tt, 0.8)) * (1 - 0.15 * tt) + serr; g.lineTo(s * wo, -L * tt); g.lineTo(s * w, -L * t); } };
    side(1); g.lineTo(0, -L); for (let i = n; i >= 1; i--) { const t = i / n; const w = W * Math.sin(Math.PI * Math.pow(t, 0.8)) * (1 - 0.15 * t); g.lineTo(-w, -L * t); const tt = (i - 0.5) / n; const wo = W * Math.sin(Math.PI * Math.pow(tt, 0.8)) * (1 - 0.15 * tt) + serr; g.lineTo(-wo, -L * tt); } g.lineTo(0, 0);
  }
  g.closePath();
}
function fillLeaf(g, L, W, col, opts) {
  opts = opts || {};
  const gr = g.createLinearGradient(-W, 0, W, -L * 0.3);
  gr.addColorStop(0, col.dark); gr.addColorStop(0.5, col.mid); gr.addColorStop(1, col.light);
  leafPath(g, L, W, opts); g.fillStyle = gr; g.fill();
  if (opts.edge) { g.strokeStyle = opts.edge; g.lineWidth = Math.max(0.6, W * 0.06); g.stroke(); }
  // midrib + veins
  g.strokeStyle = col.vein; g.lineWidth = Math.max(0.5, W * 0.08);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L * 0.96); g.stroke();
  if (opts.veins) { g.lineWidth = Math.max(0.35, W * 0.035); for (let i = 1; i < opts.veins; i++) { const t = i / opts.veins; const y = -L * t * 0.9; g.beginPath(); g.moveTo(0, y); g.lineTo(W * 0.75 * Math.sin(Math.PI * t), y - L * 0.08); g.moveTo(0, y); g.lineTo(-W * 0.75 * Math.sin(Math.PI * t), y - L * 0.08); g.stroke(); } }
}
function stem(g, pts, w, col) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke(); }
function leafCol(r, h, s, l) { const dh = (r() - 0.5) * 0.03, dl = (r() - 0.5) * 0.08; return { dark: hsl(h + dh, s, l * 0.72 + dl), mid: hsl(h + dh, s, l + dl), light: hsl(h + dh - 0.01, s * 0.95, l * 1.22 + dl), vein: hsl(h + dh + 0.02, s * 0.6, l * 1.45 + dl) }; }

/** Five-petal flower (petal shape by `kind`) at the origin, radius R. */
function flower5(g, R, r, o) {
  const n = o.n || 5; const rot = r() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.15;
    g.save(); g.rotate(a);
    const pr = R * (o.unequal && i === 0 ? 1.15 : 1) * (0.9 + r() * 0.2);
    const gr = g.createRadialGradient(0, 0, 0, 0, -pr * 0.6, pr);
    const c0 = o.colors[0], c1 = o.colors[1];
    gr.addColorStop(0, c0); gr.addColorStop(1, (o.standard && i === 0) ? o.standard : c1);
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0);
    const w = pr * (o.wide || 0.55);
    if (o.notch) { g.bezierCurveTo(w, -pr * 0.3, w * 0.9, -pr * 0.95, w * 0.2, -pr); g.lineTo(0, -pr * 0.86); g.lineTo(-w * 0.2, -pr); g.bezierCurveTo(-w * 0.9, -pr * 0.95, -w, -pr * 0.3, 0, 0); }
    else if (o.spoon) { g.bezierCurveTo(w * 0.25, -pr * 0.4, w * 1.1, -pr * 0.6, 0, -pr); g.bezierCurveTo(-w * 1.1, -pr * 0.6, -w * 0.25, -pr * 0.4, 0, 0); }
    else { g.bezierCurveTo(w, -pr * 0.25, w, -pr * 0.95, 0, -pr); g.bezierCurveTo(-w, -pr * 0.95, -w, -pr * 0.25, 0, 0); }
    g.fill();
    if (o.veinCol && (!o.veinOnlyStd || i === 0)) { g.strokeStyle = o.veinCol; g.lineWidth = Math.max(0.4, R * 0.04); for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(0, -pr * 0.1); g.quadraticCurveTo(k * w * 0.2, -pr * 0.5, k * w * 0.35, -pr * 0.85); g.stroke(); } }
    if (o.fleck && i === 0) { g.fillStyle = o.fleck; for (let k = 0; k < 9; k++) { g.beginPath(); g.arc((r() - 0.5) * w, -pr * (0.3 + r() * 0.55), R * 0.05, 0, 7); g.fill(); } }
    g.restore();
  }
  if (o.stamens) { g.strokeStyle = o.stamens[0]; g.lineWidth = Math.max(0.4, R * 0.04); for (let i = 0; i < (o.nStamen || 10); i++) { const a = r() * Math.PI * 2, l = R * (o.stamenLen || 0.45) * (0.7 + r() * 0.5); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke(); g.fillStyle = o.stamens[1]; g.beginPath(); g.arc(Math.cos(a) * l, Math.sin(a) * l, Math.max(0.6, R * 0.05), 0, 7); g.fill(); } }
  g.fillStyle = o.center || '#c8a23a'; g.beginPath(); g.arc(0, 0, R * 0.13, 0, 7); g.fill();
}

/* ------------------------------------------------------------ atlas cells: draw in a C×C cell, stem base at (C/2, C) */
const CELLS = {
  neem(g, C, r) { // spray of 3 pinnately compound leaves, serrated falcate leaflets
    const twig = [[C * 0.5, C], [C * 0.5, C * 0.72]]; stem(g, twig, C * 0.018, '#4d4a2c');
    for (const [ang, Lk] of [[-0.85, 0.72], [-0.4, 0.88], [0.05, 0.98], [0.45, 0.86], [0.88, 0.7]]) {
      g.save(); g.translate(C * 0.5, C * 0.72); g.rotate(ang);
      const L = C * 0.74 * Lk; stem(g, [[0, 0], [L * 0.04, -L * 0.5], [0, -L]], C * 0.009, '#6f7f3a');
      const pairs = 6 + Math.floor(r() * 3);
      for (let i = 0; i < pairs; i++) {
        const t = 0.12 + (i / pairs) * 0.85; const y = -L * t; const ll = C * 0.115 * (1 - 0.35 * Math.abs(t - 0.5));
        for (const s of [-1, 1]) { g.save(); g.translate(0, y); g.rotate(s * (1.0 + r() * 0.2)); g.scale(1, 1); fillLeaf(g, ll, ll * 0.26, leafCol(r, 0.24, 0.55, 0.3), { serr: ll * 0.035, tip: 0.3 }); g.restore(); }
      }
      g.save(); g.translate(0, -L); fillLeaf(g, C * 0.1, C * 0.022, leafCol(r, 0.24, 0.55, 0.3), { serr: C * 0.004 }); g.restore();
      g.restore();
    }
    // small white flower panicle + a yellow fruit or two
    g.fillStyle = 'rgba(250,248,232,0.95)'; for (let i = 0; i < 10; i++) { g.beginPath(); g.arc(C * (0.38 + r() * 0.12), C * (0.62 + r() * 0.1), C * 0.008, 0, 7); g.fill(); }
    g.fillStyle = '#d6b833'; g.beginPath(); g.ellipse(C * 0.62, C * 0.66, C * 0.012, C * 0.018, 0.3, 0, 7); g.fill();
  },
  gulmohar_leaf(g, C, r) { // bipinnate: rachis with pinnae, each with many tiny leaflets (feathery)
    for (const [ang, Lk] of [[-0.35, 0.85], [0.3, 0.9], [0, 1]]) {
      g.save(); g.translate(C * 0.5, C); g.rotate(ang); const L = C * 0.92 * Lk;
      stem(g, [[0, 0], [0, -L]], C * 0.008, '#5e7a2a');
      const pinnae = 11;
      for (let i = 0; i < pinnae; i++) {
        const t = 0.1 + (i / pinnae) * 0.86; const pl = C * 0.17 * Math.sin(Math.PI * Math.min(1, t * 1.05)) + C * 0.03;
        for (const s of [-1, 1]) {
          g.save(); g.translate(0, -L * t); g.rotate(s * 1.15);
          stem(g, [[0, 0], [0, -pl]], C * 0.004, '#6f8f33');
          const nl = 12; const col = leafCol(r, 0.27, 0.6, 0.38);
          for (let k = 0; k < nl; k++) { const y = -pl * (k + 0.5) / nl; g.fillStyle = k % 2 ? col.mid : col.light; for (const q of [-1, 1]) { g.beginPath(); g.ellipse(q * C * 0.011, y, C * 0.011, C * 0.0045, q * 0.5, 0, 7); g.fill(); } }
          g.restore();
        }
      }
      g.restore();
    }
  },
  maple(g, C, r) { // palmate crimson leaves on thin red petioles
    const pts = [[0.5, 0.25, 0], [0.28, 0.38, -0.5], [0.72, 0.36, 0.5], [0.38, 0.6, -0.3], [0.64, 0.58, 0.35], [0.5, 0.46, 0.1], [0.22, 0.62, -0.8], [0.8, 0.6, 0.8]];
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.78]], C * 0.012, '#4a2220');
    for (const [x, y, a] of pts) {
      stem(g, [[C * 0.5, C * 0.78], [C * x, C * y + C * 0.08]], C * 0.006, '#7d1d1d');
      g.save(); g.translate(C * x, C * y + C * 0.08); g.rotate(a + (r() - 0.5) * 0.4); const R = C * (0.12 + r() * 0.03);
      const h = 0.99 + (r() - 0.5) * 0.03, l = 0.3 + (r() - 0.5) * 0.08; const lobes = 7;
      g.beginPath();
      for (let i = 0; i <= lobes * 2; i++) { const t = i / (lobes * 2); const ang = -Math.PI * 0.95 + t * Math.PI * 1.9 - Math.PI / 2; const rr = i % 2 ? R * 0.42 : R * (1 - 0.25 * Math.abs(t - 0.5) * 2); if (i % 2 === 0) { const a1 = ang - 0.12, a2 = ang + 0.12; g.lineTo(Math.cos(a1) * rr * 0.85, Math.sin(a1) * rr * 0.85); g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr); g.lineTo(Math.cos(a2) * rr * 0.85, Math.sin(a2) * rr * 0.85); } else g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr); }
      g.closePath();
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, R); gr.addColorStop(0, hsl(h, 0.7, l * 0.75)); gr.addColorStop(1, hsl(h + 0.01, 0.85, l * 1.3)); g.fillStyle = gr; g.fill();
      g.strokeStyle = hsl(h, 0.6, l * 0.6); g.lineWidth = Math.max(0.4, C * 0.003);
      for (let i = 0; i < lobes; i++) { const ang = -Math.PI * 0.95 + ((i * 2) / (lobes * 2)) * Math.PI * 1.9 - Math.PI / 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(ang) * R * 0.85, Math.sin(ang) * R * 0.85); g.stroke(); }
      g.restore();
    }
  },
  cherry(g, C, r) { // dense pink-white five-petal clusters with a few bronze young leaves
    stem(g, [[C * 0.5, C], [C * 0.48, C * 0.55], [C * 0.52, C * 0.15]], C * 0.014, '#4b2a24');
    for (let i = 0; i < 4; i++) { g.save(); g.translate(C * (0.35 + r() * 0.3), C * (0.5 + r() * 0.35)); g.rotate((r() - 0.5) * 2.4); fillLeaf(g, C * 0.16, C * 0.045, leafCol(r, 0.12, 0.5, 0.36), { serr: C * 0.003 }); g.restore(); }
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * C * 0.36; const x = C * 0.5 + Math.cos(a) * d, y = C * 0.42 + Math.sin(a) * d * 1.05;
      stem(g, [[C * 0.5 + (x - C * 0.5) * 0.3, C * 0.5 + (y - C * 0.5) * 0.3], [x, y]], C * 0.004, '#6b3a2c');
      g.save(); g.translate(x, y); const pink = r();
      flower5(g, C * (0.06 + r() * 0.02), r, { colors: [hsl(0.95, 0.6, 0.93), hsl(0.94 + pink * 0.03, 0.55 + pink * 0.2, 0.8 - pink * 0.08)], notch: true, wide: 0.62, center: '#b0476a', stamens: ['#f7e4ea', '#e2b64b'], nStamen: 9, stamenLen: 0.38 });
      g.restore();
    }
  },
  kachnar(g, C, r) { // orchid-like 5 unequal petals, pink-purple with a veined standard petal + bilobed leaves
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.6]], C * 0.012, '#4a3a2a');
    for (let i = 0; i < 4; i++) { g.save(); g.translate(C * (0.3 + r() * 0.4), C * (0.62 + r() * 0.3)); g.rotate((r() - 0.5) * 2.2); const R = C * 0.09;
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(R * 1.3, -R * 0.2, R * 1.1, -R * 1.8, R * 0.15, -R * 1.5); g.lineTo(0, -R * 1.2); g.lineTo(-R * 0.15, -R * 1.5); g.bezierCurveTo(-R * 1.1, -R * 1.8, -R * 1.3, -R * 0.2, 0, 0); g.fillStyle = leafCol(r, 0.25, 0.45, 0.32).mid; g.fill();
      g.strokeStyle = 'rgba(200,220,170,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -R * 1.2); g.stroke(); g.restore(); }
    for (let i = 0; i < 9; i++) {
      const x = C * (0.5 + (r() - 0.5) * 0.66), y = C * (0.38 + (r() - 0.5) * 0.5);
      g.save(); g.translate(x, y); const purple = r() < 0.6;
      flower5(g, C * (0.1 + r() * 0.025), r, { colors: purple ? ['#f3d6ee', '#c76bb3'] : ['#fbeaf5', '#e3a4cf'], standard: purple ? '#9b3f8f' : '#d27fb8', unequal: true, wide: 0.5, veinCol: 'rgba(110,30,90,0.75)', veinOnlyStd: true, center: '#e9e0b0', stamens: ['#f0e6f0', '#d8c060'], nStamen: 5, stamenLen: 0.75 });
      g.restore();
    }
  },
  plum(g, C, r) { // white blossom smothering dark twigs
    stem(g, [[C * 0.5, C], [C * 0.45, C * 0.6], [C * 0.35, C * 0.2]], C * 0.013, '#3a2a24');
    stem(g, [[C * 0.46, C * 0.62], [C * 0.7, C * 0.25]], C * 0.009, '#3a2a24');
    for (let i = 0; i < 34; i++) {
      const t = r(); const br = r() < 0.5; const x = br ? C * (0.45 - 0.1 * t) : C * (0.46 + 0.24 * t), y = br ? C * (0.6 - 0.4 * t) : C * (0.62 - 0.37 * t);
      g.save(); g.translate(x + (r() - 0.5) * C * 0.16, y + (r() - 0.5) * C * 0.14);
      flower5(g, C * (0.045 + r() * 0.015), r, { colors: ['#ffffff', r() < 0.3 ? '#f6e7ec' : '#f1f0ec'], wide: 0.75, center: '#c99a4a', stamens: ['#fbf6ea', '#d9a93c'], nStamen: 12, stamenLen: 0.42 });
      g.restore();
    }
  },
  semal(g, C, r) { // bare twig with big cup-shaped red flowers and buds
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.55], [C * 0.42, C * 0.15]], C * 0.022, '#5a4b40');
    stem(g, [[C * 0.5, C * 0.58], [C * 0.75, C * 0.32]], C * 0.014, '#5a4b40'); stem(g, [[C * 0.5, C * 0.7], [C * 0.25, C * 0.48]], C * 0.012, '#5a4b40');
    const spots = [[0.42, 0.18], [0.75, 0.3], [0.25, 0.46], [0.56, 0.42], [0.62, 0.15], [0.33, 0.3]];
    for (const [x, y] of spots) {
      g.save(); g.translate(C * x, C * y);
      // cup: dark calyx + 5 thick petals seen 3/4
      g.fillStyle = '#3d4a24'; g.beginPath(); g.ellipse(0, C * 0.03, C * 0.025, C * 0.03, 0, 0, 7); g.fill();
      flower5(g, C * 0.085, r, { colors: ['#f05a2a', '#b3140f'], wide: 0.7, center: '#5a1010', stamens: ['#f0c070', '#2a1a10'], nStamen: 16, stamenLen: 0.55 });
      g.restore();
    }
    g.fillStyle = '#7a2a1a'; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(C * (0.3 + r() * 0.4), C * (0.2 + r() * 0.45), C * 0.015, C * 0.024, r(), 0, 7); g.fill(); }
  },
  gulmohar_flower(g, C, r) { // flame-red clusters, spoon petals, one white/yellow-flecked standard, long stamens
    for (let i = 0; i < 3; i++) { g.save(); g.translate(C * (0.3 + i * 0.2), C * 0.95); g.rotate(-0.4 + i * 0.4); fillLeaf(g, C * 0.3, C * 0.05, leafCol(r, 0.27, 0.6, 0.36), { serr: C * 0.004, veins: 8 }); g.restore(); }
    for (let i = 0; i < 10; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * C * 0.33; const x = C * 0.5 + Math.cos(a) * d, y = C * 0.42 + Math.sin(a) * d * 0.9;
      g.save(); g.translate(x, y);
      const orange = r() < 0.35;
      flower5(g, C * (0.085 + r() * 0.02), r, { colors: orange ? ['#ffb24a', '#f2581c'] : ['#ff7a3a', '#d11d0e'], standard: '#f7e9c8', fleck: '#c0130f', spoon: true, wide: 0.9, center: '#7a1a0a', stamens: ['#c42010', '#f2c050'], nStamen: 10, stamenLen: 0.95 });
      g.restore();
    }
  },
  peepal(g, C, r) { // heart-shaped leaves with long drip tips on long petioles
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.66]], C * 0.012, '#6a5a3a');
    for (const [a, k] of [[-0.9, 0.7], [-0.45, 0.85], [0, 0.95], [0.45, 0.85], [0.9, 0.7], [-0.2, 0.6], [0.25, 0.62]]) {
      g.save(); g.translate(C * 0.5, C * 0.66); g.rotate(a); const L = C * 0.36 * k; stem(g, [[0, 0], [0, -L * 0.35]], C * 0.005, '#8a8a3a'); g.translate(0, -L * 0.33);
      const W = L * 0.42; const col = leafCol(r, 0.25, 0.55, 0.34);
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(W * 0.6, L * 0.08, W * 1.3, -L * 0.2, W * 0.7, -L * 0.55); g.quadraticCurveTo(W * 0.25, -L * 0.72, 0, -L * 1.05); g.quadraticCurveTo(-W * 0.25, -L * 0.72, -W * 0.7, -L * 0.55); g.bezierCurveTo(-W * 1.3, -L * 0.2, -W * 0.6, L * 0.08, 0, 0); g.closePath();
      const gr = g.createLinearGradient(-W, 0, W, -L); gr.addColorStop(0, col.dark); gr.addColorStop(0.5, col.mid); gr.addColorStop(1, col.light); g.fillStyle = gr; g.fill();
      g.strokeStyle = col.vein; g.lineWidth = Math.max(0.5, C * 0.004); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L * 0.95); g.stroke();
      for (let i = 1; i < 7; i++) { const y = -L * i * 0.11; g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(W * 0.5, y - L * 0.05, W * 0.85 * Math.sin(Math.PI * (0.2 + i * 0.1)), y - L * 0.14); g.moveTo(0, y); g.quadraticCurveTo(-W * 0.5, y - L * 0.05, -W * 0.85 * Math.sin(Math.PI * (0.2 + i * 0.1)), y - L * 0.14); g.stroke(); }
      g.restore();
    }
  },
  pencil(g, C, r) { // long narrow wavy-edged drooping leaves
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.1]], C * 0.012, '#4a4030');
    for (let i = 0; i < 16; i++) { const t = 0.08 + (i / 16) * 0.85; const s = i % 2 ? 1 : -1;
      g.save(); g.translate(C * 0.5, C * (1 - t)); g.rotate(s * (0.25 + r() * 0.25)); const L = C * (0.42 - 0.18 * t);
      const col = leafCol(r, 0.27, 0.6, 0.26); g.beginPath(); g.moveTo(0, 0);
      for (let k = 1; k <= 16; k++) { const u = k / 16; g.lineTo(C * 0.028 * Math.sin(Math.PI * u) * (1 + 0.25 * Math.sin(u * 30)), -L * u); }
      for (let k = 16; k >= 0; k--) { const u = k / 16; g.lineTo(-C * 0.028 * Math.sin(Math.PI * u) * (1 + 0.25 * Math.sin(u * 30 + 1)), -L * u); }
      g.fillStyle = col.mid; g.fill(); g.strokeStyle = col.light; g.lineWidth = Math.max(0.4, C * 0.003); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L); g.stroke(); g.restore(); }
  },
  willow(g, C, r) { // hanging strands with narrow leaves (card hangs: base at bottom of cell = attach)
    for (let s = 0; s < 6; s++) {
      const x0 = C * (0.2 + s * 0.12 + (r() - 0.5) * 0.05);
      stem(g, [[C * 0.5, C], [x0, C * 0.6], [x0 + (r() - 0.5) * C * 0.05, C * 0.02]], C * 0.004, '#7a7a40');
      for (let i = 0; i < 18; i++) { const t = i / 18; const y = C * (0.95 - t * 0.92); const x = x0 + (C * 0.5 - x0) * Math.max(0, (y / C - 0.6) / 0.4); const sd = i % 2 ? 1 : -1;
        g.save(); g.translate(x, y); g.rotate(Math.PI + sd * 0.45); fillLeaf(g, C * 0.08, C * 0.016, leafCol(r, 0.2, 0.5, 0.4)); g.restore(); }
    }
  },
  palm(g, C, r) { // one pinnate frond: rachis vertical, linear leaflets angled up on both sides
    const col = leafCol(r, 0.22, 0.42, 0.36);
    stem(g, [[C * 0.5, C], [C * 0.5, 0]], C * 0.016, '#9c9a60');
    for (let i = 0; i < 46; i++) { const t = 0.04 + (i / 46) * 0.95; const y = C * (1 - t); const L = C * 0.47 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.92));
      for (const s of [-1, 1]) { g.save(); g.translate(C * 0.5, y); g.rotate(s * (1.0 - 0.25 * t) + (r() - 0.5) * 0.12); const c2 = leafCol(r, 0.22, 0.42, 0.34 + r() * 0.08);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(C * 0.012, -L * 0.5, 0, -L); g.quadraticCurveTo(-C * 0.006, -L * 0.5, 0, 0); g.fillStyle = c2.mid; g.fill(); g.strokeStyle = c2.dark; g.lineWidth = Math.max(0.6, C * 0.004); g.stroke(); g.restore(); } }
    void col;
  },
  bamboo(g, C, r) { // sprays of narrow lanceolate leaves from a thin twig
    stem(g, [[C * 0.5, C], [C * 0.52, C * 0.3]], C * 0.008, '#8a9a40');
    for (let i = 0; i < 14; i++) { const t = 0.15 + (i / 14) * 0.8; g.save(); g.translate(C * (0.5 + 0.02 * t), C * (1 - t * 0.7)); g.rotate((i % 2 ? 1 : -1) * (0.5 + r() * 0.6)); fillLeaf(g, C * (0.25 + r() * 0.08), C * 0.032, leafCol(r, 0.22, 0.55, 0.4), { tip: 0.6 }); g.restore(); }
  },
  banyan(g, C, r) { // oval leathery leaves with pale veins + a few red figs
    stem(g, [[C * 0.5, C], [C * 0.5, C * 0.45]], C * 0.012, '#6a5a40');
    for (let i = 0; i < 9; i++) { const t = i / 9; g.save(); g.translate(C * 0.5, C * (0.95 - t * 0.5)); g.rotate((i % 2 ? 1 : -1) * (0.6 + r() * 0.5) + (r() - 0.5) * 0.3); fillLeaf(g, C * (0.26 + r() * 0.06), C * 0.085, leafCol(r, 0.26, 0.5, 0.26), { round: 0.25, veins: 7, tip: 0.35 }); g.restore(); }
    g.fillStyle = '#b8342a'; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(C * (0.42 + r() * 0.16), C * (0.55 + r() * 0.3), C * 0.018, 0, 7); g.fill(); }
  },
  bougainvillea(g, C, r) { // magenta papery bract triples + leaves
    stem(g, [[C * 0.5, C], [C * 0.45, C * 0.5], [C * 0.55, C * 0.1]], C * 0.01, '#5a4a30');
    for (let i = 0; i < 6; i++) { g.save(); g.translate(C * (0.3 + r() * 0.4), C * (0.5 + r() * 0.4)); g.rotate((r() - 0.5) * 2.5); fillLeaf(g, C * 0.14, C * 0.06, leafCol(r, 0.27, 0.5, 0.3), { round: 0.2 }); g.restore(); }
    for (let i = 0; i < 13; i++) { const x = C * (0.5 + (r() - 0.5) * 0.7), y = C * (0.38 + (r() - 0.5) * 0.55); g.save(); g.translate(x, y); const hue = 0.88 + (r() - 0.5) * 0.04;
      for (let k = 0; k < 3; k++) { g.rotate((Math.PI * 2) / 3); const R = C * 0.06; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(R * 0.9, -R * 0.2, R * 0.8, -R * 1.2, 0, -R * 1.3); g.bezierCurveTo(-R * 0.8, -R * 1.2, -R * 0.9, -R * 0.2, 0, 0); const gr = g.createLinearGradient(0, 0, 0, -R); gr.addColorStop(0, hsl(hue, 0.7, 0.42)); gr.addColorStop(1, hsl(hue, 0.85, 0.58)); g.fillStyle = gr; g.fill(); g.strokeStyle = hsl(hue, 0.6, 0.35); g.lineWidth = 0.6; g.stroke(); }
      g.fillStyle = '#f5f0d8'; g.beginPath(); g.arc(0, 0, C * 0.008, 0, 7); g.fill(); g.restore(); }
  },
  petals(g, C, r) { // 2×2 sub-cells: cherry petal, gulmohar petal, white petal, dry leaf
    const h = C / 2;
    const petal = (cx, cy, c0, c1, notch) => { g.save(); g.translate(cx, cy + h * 0.38); const R = h * 0.4; const gr = g.createLinearGradient(0, 0, 0, -R * 2); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(R * 0.9, -R * 0.4, R * 0.8, -R * 1.9, notch ? R * 0.15 : 0, -R * 2); if (notch) { g.lineTo(0, -R * 1.78); g.lineTo(-R * 0.15, -R * 2); } g.bezierCurveTo(-R * 0.8, -R * 1.9, -R * 0.9, -R * 0.4, 0, 0); g.fill(); g.restore(); };
    petal(h * 0.5, h * 0.5, '#f4c6d4', '#fdeef3', true); petal(h * 1.5, h * 0.5, '#d01a0c', '#ff6a2a', false); petal(h * 0.5, h * 1.5, '#f2eee6', '#ffffff', false);
    g.save(); g.translate(h * 1.5, h * 1.5); g.rotate(0.6); fillLeaf(g, h * 0.8, h * 0.2, { dark: '#7a5a2a', mid: '#a07a3a', light: '#c09a52', vein: '#6a4a22' }, { veins: 5 }); g.restore(); void r;
  },
};

/** Fill fully transparent pixels with the cell's mean opaque colour (mip-safe edges for alpha-tested cards). */
function bleedEdges(ctx, x0, y0, w, h) {
  const img = ctx.getImageData(x0, y0, w, h), d = img.data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  if (!n) return; r /= n; g /= n; b /= n;
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a < 250) { const k = a / 255; d[i] = d[i] * k + r * (1 - k); d[i + 1] = d[i + 1] * k + g * (1 - k); d[i + 2] = d[i + 2] * k + b * (1 - k); } }
  ctx.putImageData(img, x0, y0);
}

function* leafAtlas(size, out) {
  const G = SP.ATLAS_GRID, C = size / G; const c = mk(size, size); const g = c.getContext('2d', { willReadFrequently: true });
  out.canvas = c;
  for (const name of Object.keys(SP.ATLAS)) {
    const idx = SP.ATLAS[name]; const col = idx % G, row = Math.floor(idx / G);
    g.save(); g.beginPath(); g.rect(col * C, row * C, C, C); g.clip(); g.translate(col * C, row * C);
    try { CELLS[name](g, C, rng(1000 + idx * 7919)); } catch (e) { /* a broken cell must not kill flora */ }
    g.restore();
    bleedEdges(g, col * C, row * C, C, C);
    yield name;
  }
}

/* ------------------------------------------------------------ bark (RGB colour + A height) */
function valueNoise(size, cells, r) {
  const gr = new Float32Array(cells * cells); for (let i = 0; i < gr.length; i++) gr[i] = r();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cells, fy = (y / size) * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = gr[(iy % cells) * cells + (ix % cells)], b = gr[(iy % cells) * cells + ((ix + 1) % cells)], c = gr[((iy + 1) % cells) * cells + (ix % cells)], d = gr[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
    out[y * size + x] = a + (b - a) * sx + (c - a + (a - b + d - c) * sx) * sy;
  }
  return out;
}
/** Anisotropic noise (stretched along v = trunk axis) for fissures. */
function aniso(size, cx, cy, r) {
  const gr = new Float32Array(cx * cy); for (let i = 0; i < gr.length; i++) gr[i] = r();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cx, fy = (y / size) * cy, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = gr[(iy % cy) * cx + (ix % cx)], b = gr[(iy % cy) * cx + ((ix + 1) % cx)], c = gr[((iy + 1) % cy) * cx + (ix % cx)], d = gr[((iy + 1) % cy) * cx + ((ix + 1) % cx)];
    out[y * size + x] = a + (b - a) * sx + (c - a + (a - b + d - c) * sx) * sy;
  }
  return out;
}

const BARKS = {
  cherry(N, r, put) { // reddish-brown, glossy, horizontal lenticels + peeling bands
    const n1 = valueNoise(N, 8, r), n2 = valueNoise(N, 32, r), bands = aniso(N, 2, 24, r);
    const len = []; for (let i = 0; i < 90; i++) len.push([r() * N, r() * N, 4 + r() * 14]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; let h = 0.55 + 0.25 * n1[i] + 0.15 * n2[i] - 0.25 * Math.max(0, bands[(x * N + y) % (N * N)] - 0.7);
      let R = 92 + 40 * n1[i], G = 46 + 18 * n1[i], B = 38 + 14 * n2[i];
      for (const [lx, ly, ll] of len) { const dy = Math.abs(((y - ly + N * 1.5) % N) - N / 2), dx = Math.abs(((x - lx + N * 1.5) % N) - N / 2); if (dy < 1.4 && dx < ll) { R = 168; G = 128; B = 104; h = 0.35; } }
      put(i, R, G, B, h);
    }
  },
  neem(N, r, put) { // grey-brown, deep vertical fissures, corky plates
    const f = aniso(N, 9, 3, r), f2 = aniso(N, 17, 5, r), n = valueNoise(N, 32, r);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; const fis = Math.abs(f[i] - 0.5) * 2, fis2 = Math.abs(f2[i] - 0.5) * 2; const plate = Math.min(1, Math.min(fis, fis2 + 0.25) * 2.6);
      const h = plate * (0.7 + 0.3 * n[i]); const v = 50 + 70 * h + 18 * n[i];
      put(i, v * 1.0, v * 0.93, v * 0.84, h);
    }
  },
  gulmohar(N, r, put) { // smooth light grey-brown, mottled
    const n1 = valueNoise(N, 6, r), n2 = valueNoise(N, 24, r), n3 = valueNoise(N, 64, r);
    for (let i = 0; i < N * N; i++) { const h = 0.6 + 0.2 * n1[i] + 0.15 * n3[i]; const v = 120 + 40 * n1[i] + 20 * n2[i] - 25 * (n3[i] > 0.75 ? 1 : 0); put(i, v * 0.98, v * 0.92, v * 0.82, h); }
  },
  maple(N, r, put) { // smooth grey-green-brown with faint vertical striations
    const s = aniso(N, 40, 3, r), n = valueNoise(N, 10, r);
    for (let i = 0; i < N * N; i++) { const h = 0.6 + 0.2 * s[i] + 0.1 * n[i]; const v = 92 + 30 * s[i] + 20 * n[i]; put(i, v * 0.9, v * 0.92, v * 0.8, h); }
  },
  semal(N, r, put) { // grey with conical prickles
    const n = valueNoise(N, 12, r), n2 = valueNoise(N, 48, r); const pr = []; for (let k = 0; k < 40; k++) pr.push([r() * N, r() * N, 3 + r() * 5]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; let h = 0.45 + 0.2 * n[i] + 0.1 * n2[i]; let v = 112 + 36 * n[i] + 14 * n2[i]; let R = v, G = v * 0.97, B = v * 0.9;
      for (const [px, py, pr0] of pr) { const dx = ((x - px + N * 1.5) % N) - N / 2, dy = ((y - py + N * 1.5) % N) - N / 2; const d = Math.hypot(dx, dy) / pr0; if (d < 1) { h = Math.max(h, 1 - d); const k = 1 - d; R = 120 + 50 * k; G = 112 + 40 * k; B = 100 + 30 * k; } }
      put(i, R, G, B, h);
    }
  },
  kachnar(N, r, put) { // dark brown, rough, small scales
    const n = valueNoise(N, 20, r), n2 = valueNoise(N, 60, r), f = aniso(N, 14, 6, r);
    for (let i = 0; i < N * N; i++) { const sc = Math.abs(f[i] - 0.5) * 2; const h = 0.4 + 0.35 * Math.min(1, sc * 2) + 0.2 * n2[i]; const v = 52 + 40 * h + 16 * n[i]; put(i, v * 1.0, v * 0.82, v * 0.68, h); }
  },
  palm(N, r, put) { // ring scars + diamond leaf-base texture
    const n = valueNoise(N, 16, r), n2 = valueNoise(N, 64, r);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; const ring = Math.abs(Math.sin((y / N) * Math.PI * 7)); const dia = Math.abs(Math.sin((x / N) * Math.PI * 6 + (y / N) * Math.PI * 7)) * Math.abs(Math.sin((x / N) * Math.PI * 6 - (y / N) * Math.PI * 7));
      const h = 0.35 + 0.4 * Math.pow(ring, 0.4) * (0.6 + 0.4 * dia) + 0.15 * n2[i]; const v = 92 + 60 * h + 14 * n[i]; put(i, v * 0.98, v * 0.9, v * 0.76, h);
    }
  },
  bamboo(N, r, put) { // green-yellow culm with node rings (2 per tile)
    const n = valueNoise(N, 8, r), s = aniso(N, 50, 2, r);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x; const vv = (y / N) * 2 % 1; const node = Math.exp(-Math.pow((vv - 0.02) / 0.02, 2)) + Math.exp(-Math.pow((vv - 0.98) / 0.02, 2));
      const h = 0.6 + 0.35 * node + 0.05 * s[i]; const g0 = 120 + 40 * n[i] + 10 * s[i];
      put(i, g0 * 0.72 + node * 40, g0 * 0.95 + node * 20, g0 * 0.38, h);
    }
  },
  ficus(N, r, put) { // smooth pale grey, lumpy blotches
    const n = valueNoise(N, 5, r), n2 = valueNoise(N, 18, r), n3 = valueNoise(N, 70, r);
    for (let i = 0; i < N * N; i++) { const h = 0.5 + 0.3 * n[i] + 0.15 * n2[i] + 0.05 * n3[i]; const v = 118 + 44 * n2[i] + 12 * n3[i]; put(i, v * 0.96, v * 0.95, v * 0.9, h); }
  },
  willow(N, r, put) { // dark furrowed, interlacing ridges
    const f = aniso(N, 12, 4, r), f2 = aniso(N, 7, 2, r), n = valueNoise(N, 30, r);
    for (let i = 0; i < N * N; i++) { const rid = 1 - Math.abs(f[i] - f2[i]) * 3; const h = Math.max(0, Math.min(1, 0.3 + rid * 0.6 + 0.1 * n[i])); const v = 48 + 60 * h; put(i, v, v * 0.92, v * 0.82, h); }
  },
};

function* barkLayers(size, out) {
  const N = size; const L = SP.BARK_LAYERS; const data = new Uint8Array(N * N * 4 * L);
  out.data = data; out.size = N; out.layers = L;
  for (const name of Object.keys(SP.BARK)) {
    const layer = SP.BARK[name]; const base = layer * N * N * 4;
    const put = (i, R, G, B, h) => { const o = base + i * 4; data[o] = clamp(R, 0, 255); data[o + 1] = clamp(G, 0, 255); data[o + 2] = clamp(B, 0, 255); data[o + 3] = clamp(h * 255, 0, 255); };
    try { BARKS[name](N, rng(7000 + layer * 131), put); } catch (e) { /* ignore */ }
    yield name;
  }
}

/** Wildflowers (side view cards): daisy, clover, buttercup, violet — 4 cells in a row (stem base at bottom). */
function flowerAtlas(C) {
  const c = mk(C * 4, C), g = c.getContext('2d', { willReadFrequently: true }); const r = rng(4242);
  const plant = (i, draw) => { g.save(); g.translate(i * C, 0); g.beginPath(); g.rect(0, 0, C, C); g.clip(); draw(); g.restore(); };
  const st = (x, y, col) => stem(g, [[C * 0.5, C], [x, y]], C * 0.025, col || '#5a7a2a');
  const leaves = (n, col) => { for (let k = 0; k < n; k++) { g.save(); g.translate(C * 0.5, C); g.rotate((k / (n - 1) - 0.5) * 1.6); fillLeaf(g, C * 0.32, C * 0.06, leafCol(r, 0.26, 0.5, 0.32), {}); g.restore(); } void col; };
  plant(0, () => { leaves(4); st(C * 0.52, C * 0.3); g.save(); g.translate(C * 0.52, C * 0.3); g.scale(1, 0.55); flower5(g, C * 0.2, r, { n: 18, colors: ['#ffffff', '#f4f0ff'], wide: 0.22, center: '#f0c020' }); g.restore(); });
  plant(1, () => { for (let k = 0; k < 3; k++) { g.save(); g.translate(C * (0.3 + k * 0.2), C * 0.85); for (let q = 0; q < 3; q++) { g.rotate(2.09); g.fillStyle = '#4f7a2a'; g.beginPath(); g.ellipse(0, -C * 0.06, C * 0.05, C * 0.065, 0, 0, 7); g.fill(); } g.restore(); } st(C * 0.5, C * 0.35); g.fillStyle = '#f2e6ee'; for (let k = 0; k < 40; k++) { const a = r() * 6.28, d = r() * C * 0.12; g.beginPath(); g.ellipse(C * 0.5 + Math.cos(a) * d, C * 0.33 + Math.sin(a) * d, C * 0.02, C * 0.035, a, 0, 7); g.fillStyle = r() < 0.4 ? '#e8b8cc' : '#fbf3f6'; g.fill(); } });
  plant(2, () => { leaves(3); st(C * 0.45, C * 0.32); st(C * 0.62, C * 0.45); for (const [x, y] of [[0.45, 0.32], [0.62, 0.45]]) { g.save(); g.translate(C * x, C * y); g.scale(1, 0.7); flower5(g, C * 0.13, r, { colors: ['#ffe95a', '#f2c418'], wide: 0.85, center: '#d8a010' }); g.restore(); } });
  plant(3, () => { leaves(4); st(C * 0.5, C * 0.38, '#4a6a2a'); g.save(); g.translate(C * 0.5, C * 0.38); g.scale(1, 0.8); flower5(g, C * 0.14, r, { colors: ['#b08ae0', '#6a3ab0'], unequal: true, wide: 0.75, center: '#f0e060', veinCol: 'rgba(60,20,90,0.6)', veinOnlyStd: true }); g.restore(); });
  for (let i = 0; i < 4; i++) bleedEdges(g, i * C, 0, C, C);
  return c;
}

/** Ground carpet: scattered petals (white-ish, tinted per instance), denser at the centre. */
function carpetTex(N) {
  const c = mk(N, N), g = c.getContext('2d'); const r = rng(9191);
  for (let i = 0; i < 700; i++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.6) * N * 0.48; const x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d;
    if (r() > 1.15 - d / (N * 0.48)) continue; // sparser towards the rim
    const R = N * (0.004 + r() * 0.005); const l = 0.7 + r() * 0.3;
    g.save(); g.translate(x, y); g.rotate(r() * 6.28); g.fillStyle = `rgb(${Math.round(235 * l)},${Math.round(232 * l)},${Math.round(228 * l)})`;
    g.beginPath(); g.ellipse(0, 0, R, R * 1.6, 0, 0, 7); g.fill(); g.restore();
  }
  return c;
}

module.exports = { leafAtlas, barkLayers, flowerAtlas, carpetTex, CELLS, BARKS };
