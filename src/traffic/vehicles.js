'use strict';
/**
 * Procedural vehicles (B5). ORIGINAL designs only — no real makes, badges or logos; number plates are invented.
 * 14 types × 3 LODs, each LOD merged into ONE body geometry (+ one emissive lamp geometry, + a glass geometry at
 * LOD0) and drawn with InstancedMesh. Wheels (tyre + rim + hub) are one shared InstancedMesh so they spin and steer.
 *
 * Materials: one patched MeshPhysicalMaterial reads per-vertex [roughness, metalness, clearcoat, mask] so paint gets
 * clear-coat + metallic flake sparkle while tyres, trim, chrome and cloth do not. mask 1 = per-instance paint colour,
 * mask 2 = per-instance cloth colour (drivers, riders, canopies). Grime (aDirt) darkens sills / arches per instance.
 * Lamps: per-vertex lamp type (head, tail, indicator L/R, siren red/blue, marker, destination board) lit per instance
 * by aLight = [lightsOn, brake, indicatorL, indicatorR].
 *
 *   const lib = buildVehicleLibrary(THREE, { tier })   // geometries + materials (+ the procedural paint atlas)
 *   lib.types[type] = { lods:[{body, lamps, glass}], wheels:[{x,y,z,r,w,steer}], wipers:[...], exhaust:[x,y,z]|null, horse }
 */
const { TYPES } = require('./idm.js');

/* ------------------------------------------------------------------ atlas (canvas, 1024²) */
const REG = {}; // name → [u0, v0, u1, v1] in UV space (v up)
function atlasRegion(name, x, y, w, h, S) { REG[name] = [x / S, 1 - (y + h) / S, (x + w) / S, 1 - y / S]; }
const PLATES = ['ZHN 4821', 'MDL 307', 'QRS 1942', 'IBS 615', 'KRT 2290', 'NWA 74', 'SDF 5108', 'ABH 862'];

function paintAtlas(T) {
  const S = 1024;
  const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!cv) return null;
  cv.width = cv.height = S; const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  atlasRegion('white', 0, 0, 32, 32, S);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const PAL = ['#d7263d', '#f4a300', '#1b998b', '#2e86de', '#ff6f91', '#f9f871', '#00a896', '#8e44ad', '#ff8c42', '#3a86ff'];
  const flower = (x, y, r, c1, c2, n = 8) => {
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; g.fillStyle = c1; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.42, r * 0.22, a, 0, 7); g.fill(); g.strokeStyle = '#1a1a1a'; g.lineWidth = Math.max(1, r * 0.06); g.stroke(); }
    g.fillStyle = c2; g.beginPath(); g.arc(x, y, r * 0.28, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#fff6'; g.beginPath(); g.arc(x - r * 0.08, y - r * 0.08, r * 0.09, 0, 7); g.fill();
  };
  const chevronBorder = (x, y, w, h, s, c1, c2) => {
    for (let i = 0; i * s < w; i++) { g.fillStyle = i % 2 ? c1 : c2; g.beginPath(); g.moveTo(x + i * s, y); g.lineTo(x + i * s + s / 2, y + h); g.lineTo(x + i * s + s, y); g.fill(); g.beginPath(); g.moveTo(x + i * s, y + h * 2); g.lineTo(x + i * s + s / 2, y + h); g.lineTo(x + i * s + s, y + h * 2); g.fill(); }
  };
  const bird = (x, y, s, c) => { // stylised peacock-like bird (abstract, outlined)
    g.save(); g.translate(x, y); g.scale(s, s);
    g.fillStyle = c; g.strokeStyle = '#111'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, 22, 12, -0.2, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(16, -6); g.quadraticCurveTo(26, -30, 22, -36); g.lineTo(28, -38); g.quadraticCurveTo(32, -26, 22, -2); g.fill(); g.stroke();
    for (let i = 0; i < 5; i++) { g.fillStyle = PAL[(i + 2) % PAL.length]; g.beginPath(); g.ellipse(-26 - i * 6, -10 + i * 7, 12, 5, 0.6 + i * 0.25, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#1f3a93'; g.beginPath(); g.arc(-30 - i * 6, -12 + i * 7, 2.6, 0, 7); g.fill(); }
    g.restore();
  };
  const frame = (x, y, w, h, c) => { g.strokeStyle = c; g.lineWidth = 6; g.strokeRect(x + 4, y + 4, w - 8, h - 8); g.strokeStyle = '#111'; g.lineWidth = 2; g.strokeRect(x + 8, y + 8, w - 16, h - 16); };
  const dots = (x, y, w, h, n, c) => { for (let i = 0; i < n; i++) { g.fillStyle = c[i % c.length]; g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, 2 + rnd() * 3, 0, 7); g.fill(); } };
  // truck side (512×256) — bands of chevrons, a landscape medallion, flowers and birds
  {
    const x = 0, y = 32, w = 512, h = 256; atlasRegion('truckSide', x, y, w, h, S);
    g.fillStyle = '#f2c14e'; g.fillRect(x, y, w, h);
    chevronBorder(x, y, w, 14, 18, '#d7263d', '#1b998b'); chevronBorder(x, y + h - 28, w, 14, 18, '#2e86de', '#d7263d');
    for (let i = 0; i < 4; i++) { const cx = x + 64 + i * 128, cy = y + 128; g.fillStyle = PAL[i % 4 + 3]; g.beginPath(); g.ellipse(cx, cy, 54, 74, 0, 0, 7); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 3; g.stroke(); }
    // landscape medallion (sky, mountain, lake) — a classic truck-art panel
    { const cx = x + 192, cy = y + 128; g.save(); g.beginPath(); g.ellipse(cx, cy, 50, 70, 0, 0, 7); g.clip();
      const sky = g.createLinearGradient(0, cy - 70, 0, cy + 70); sky.addColorStop(0, '#5ec8f2'); sky.addColorStop(0.55, '#fde2a7'); sky.addColorStop(1, '#1b6fa8'); g.fillStyle = sky; g.fillRect(cx - 60, cy - 80, 120, 160);
      g.fillStyle = '#3d6b35'; g.beginPath(); g.moveTo(cx - 60, cy + 20); g.lineTo(cx - 20, cy - 30); g.lineTo(cx + 10, cy + 5); g.lineTo(cx + 35, cy - 18); g.lineTo(cx + 60, cy + 20); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx - 28, cy - 20); g.lineTo(cx - 20, cy - 30); g.lineTo(cx - 12, cy - 20); g.fill(); g.restore(); }
    flower(x + 64, y + 128, 34, '#d7263d', '#f9f871'); flower(x + 320, y + 128, 34, '#ff6f91', '#f4a300'); bird(x + 452, y + 140, 1.3, '#1b998b');
    dots(x + 10, y + 34, w - 20, 20, 60, ['#fff', '#111', '#d7263d']); dots(x + 10, y + h - 54, w - 20, 20, 60, ['#fff', '#111', '#2e86de']);
    frame(x, y, w, h, '#8e1a2e');
  }
  // truck rear (256×256)
  {
    const x = 512, y = 32, w = 256, h = 256; atlasRegion('truckRear', x, y, w, h, S);
    g.fillStyle = '#1b998b'; g.fillRect(x, y, w, h);
    chevronBorder(x, y, w, 12, 16, '#f9f871', '#d7263d');
    g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(x + 128, y + 128, 80, 0, 7); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 3; g.stroke();
    flower(x + 128, y + 128, 56, '#d7263d', '#f9f871', 10);
    for (let i = 0; i < 4; i++) flower(x + 30 + (i % 2) * 196, y + 40 + Math.floor(i / 2) * 176, 22, PAL[i + 3], '#fff');
    g.fillStyle = '#111'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.fillText('PAK SAFAR', x + 128, y + 236);
    frame(x, y, w, h, '#f4a300');
  }
  // truck crown (taj) 256×128
  {
    const x = 768, y = 32, w = 256, h = 128; atlasRegion('truckCrown', x, y, w, h, S);
    g.fillStyle = '#d7263d'; g.fillRect(x, y, w, h);
    for (let i = 0; i < 7; i++) { g.fillStyle = PAL[(i * 3) % PAL.length]; g.beginPath(); g.moveTo(x + i * 37, y + h); g.lineTo(x + i * 37 + 18, y + 16); g.lineTo(x + i * 37 + 37, y + h); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke(); }
    bird(x + 70, y + 70, 0.9, '#f9f871'); bird(x + 190, y + 70, 0.9, '#2e86de');
    flower(x + 128, y + 60, 26, '#f9f871', '#d7263d');
    frame(x, y, w, h, '#f4a300');
  }
  // mudflap (128×128)
  { const x = 768, y = 160, w = 128, h = 128; atlasRegion('mudflap', x, y, w, h, S); g.fillStyle = '#7a1022'; g.fillRect(x, y, w, h); flower(x + 64, y + 54, 30, '#f9f871', '#2e86de'); dots(x + 8, y + 96, w - 16, 24, 30, ['#fff', '#f4a300']); frame(x, y, w, h, '#f9f871'); }
  // truck door (128×128)
  { const x = 896, y = 160, w = 128, h = 128; atlasRegion('truckDoor', x, y, w, h, S); g.fillStyle = '#2e86de'; g.fillRect(x, y, w, h); flower(x + 64, y + 64, 36, '#ff6f91', '#f9f871'); frame(x, y, w, h, '#f2c14e'); }
  // rickshaw rear panel (256×128)
  { const x = 0, y = 300, w = 256, h = 128; atlasRegion('rickshawBack', x, y, w, h, S); g.fillStyle = '#111'; g.fillRect(x, y, w, h);
    chevronBorder(x, y + 4, w, 10, 14, '#f4a300', '#d7263d'); flower(x + 60, y + 72, 30, '#ff6f91', '#f9f871'); flower(x + 196, y + 72, 30, '#1b998b', '#f9f871');
    g.fillStyle = '#f9f871'; g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.fillText('SAFAR', x + 128, y + 80); dots(x + 8, y + 104, w - 16, 18, 40, ['#fff', '#2e86de', '#d7263d']); }
  // bus livery stripe (512×64)
  { const x = 256, y = 300, w = 512, h = 64; atlasRegion('busLivery', x, y, w, h, S);
    const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, '#0e7490'); gr.addColorStop(0.5, '#f59e0b'); gr.addColorStop(1, '#be123c'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#fff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'left'; g.fillText('SHAHRAH COACH', x + 24, y + 43); g.fillStyle = '#fff8'; for (let i = 0; i < 10; i++) g.fillRect(x + 300 + i * 20, y + 8, 8, 48); }
  // ambulance side (512×96)
  { const x = 256, y = 364, w = 512, h = 96; atlasRegion('ambSide', x, y, w, h, S); g.fillStyle = '#f8fafc'; g.fillRect(x, y, w, h);
    g.fillStyle = '#dc2626'; g.fillRect(x, y + 6, w, 16); g.fillRect(x, y + h - 22, w, 16);
    g.fillStyle = '#1d4ed8'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText('AMBULANCE', x + 300, y + 63);
    g.fillStyle = '#dc2626'; g.fillRect(x + 60, y + 30, 50, 14); g.fillRect(x + 78, y + 22, 14, 50); }
  // ambulance front (mirrored text) 256×48
  { const x = 768, y = 300, w = 256, h = 48; atlasRegion('ambFront', x, y, w, h, S); g.fillStyle = '#f8fafc'; g.fillRect(x, y, w, h); g.save(); g.translate(x + w / 2, y + 34); g.scale(-1, 1); g.fillStyle = '#dc2626'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('AMBULANCE', 0, 0); g.restore(); }
  // bus destination board (256×48, amber LEDs)
  { const x = 768, y = 348, w = 256, h = 48; atlasRegion('dest', x, y, w, h, S); g.fillStyle = '#111'; g.fillRect(x, y, w, h); g.fillStyle = '#ffb020'; g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.fillText('7  SADDAR CHOWK', x + 128, y + 33); }
  // plates (8 × 128×40)
  PLATES.forEach((t, i) => {
    const x = (i % 4) * 128, y = 470 + Math.floor(i / 4) * 40; atlasRegion('plate' + i, x, y, 128, 40, S);
    g.fillStyle = '#f5f5f0'; g.fillRect(x + 1, y + 1, 126, 38); g.fillStyle = '#0b6b3a'; g.fillRect(x + 1, y + 1, 18, 38);
    g.strokeStyle = '#111'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, 124, 36); g.fillStyle = '#111'; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.fillText(t, x + 73, y + 28);
  });
  // tonga side panel (256×96)
  { const x = 512, y = 470, w = 256, h = 96; atlasRegion('tongaPanel', x, y, w, h, S); g.fillStyle = '#5b2a12'; g.fillRect(x, y, w, h); for (let i = 0; i < 4; i++) flower(x + 32 + i * 64, y + 48, 22, PAL[i], '#f9f871', 6); frame(x, y, w, h, '#c9a227'); }
  // rickshaw side band (256×64)
  { const x = 768, y = 470, w = 256, h = 64; atlasRegion('rickSide', x, y, w, h, S); g.fillStyle = '#f4f4f4'; g.fillRect(x, y, w, h); chevronBorder(x, y + 8, w, 12, 16, '#d7263d', '#1b998b'); dots(x, y + 36, w, 22, 50, ['#2e86de', '#f4a300', '#d7263d']); }
  // radial glow for headlight pools (128×128)
  { const x = 896, y = 576, w = 128, h = 128; atlasRegion('glow', x, y, w, h, S); }
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter;
  return tex;
}
function glowTexture(T) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 40, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(255,240,210,0.9)'); gr.addColorStop(0.5, 'rgba(255,225,170,0.35)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; return t;
}

/* ------------------------------------------------------------------ geometry builder */
const LAMP = { head: 0, tail: 1, indL: 2, indR: 3, sirenR: 4, sirenB: 5, marker: 6, board: 7, reflector: 8 };
function makeBuilder(T, lod) {
  const body = [], lamps = [], glass = [];
  const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), Sc = new T.Vector3();
  const col = new T.Color();
  function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { E.set(rx, ry, rz); Q.setFromEuler(E); V.set(x, y, z); Sc.set(sx, sy, sz); return M.clone().compose(V, Q, Sc); }
  function prep(g, o) {
    g = g.index ? g.toNonIndexed() : g;
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    const uv = new Float32Array(n * 2);
    const R = o.uv && REG[o.uv] ? REG[o.uv] : null;
    if (R && g.attributes.uv) { const s = g.attributes.uv.array; for (let i = 0; i < n; i++) { let u = s[i * 2], v = s[i * 2 + 1]; if (o.flipU) u = 1 - u; uv[i * 2] = R[0] + (R[2] - R[0]) * u; uv[i * 2 + 1] = R[1] + (R[3] - R[1]) * v; } }
    else { const W = REG.white || [0, 0.99, 0.01, 1]; for (let i = 0; i < n; i++) { uv[i * 2] = (W[0] + W[2]) / 2; uv[i * 2 + 1] = (W[1] + W[3]) / 2; } }
    const c = new Float32Array(n * 3); col.set(o.c || '#ffffff');
    for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    const m = new Float32Array(n * 4); const mm = [o.r != null ? o.r : 0.55, o.mt || 0, o.cc || 0, o.m || 0];
    for (let i = 0; i < n; i++) m.set(mm, i * 4);
    const d = new Float32Array(n); const dirt = o.dirt === false ? 0 : 1;
    const pos = g.attributes.position.array;
    for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1]; d[i] = dirt * Math.max(0, Math.min(1, (0.75 - y) / 0.55)); }
    const out = new T.BufferGeometry();
    out.setAttribute('position', g.attributes.position); out.setAttribute('normal', g.attributes.normal);
    out.setAttribute('uv', new T.BufferAttribute(uv, 2)); out.setAttribute('color', new T.BufferAttribute(c, 3));
    out.setAttribute('aMat', new T.BufferAttribute(m, 4)); out.setAttribute('aDirt', new T.BufferAttribute(d, 1));
    if (o.lamp != null) { const l = new Float32Array(n).fill(o.lamp); out.setAttribute('aLamp', new T.BufferAttribute(l, 1)); }
    return out;
  }
  function add(g, o, m) {
    if (o.min != null && lod > o.min) { g.dispose(); return; }   // detail only up to LOD `min`
    if (o.only != null && lod !== o.only) { g.dispose(); return; }
    if (m) g.applyMatrix4(m);
    if (o.lamp != null) { lamps.push(prep(g, o)); return; }
    if (o.glass && lod === 0) { glass.push(prep(g, Object.assign({}, o, { dirt: false }))); return; }
    if (o.glass) o = Object.assign({ c: '#1c2a33', r: 0.08, cc: 1 }, o, { c: o.cOpaque || '#22313a' });
    body.push(prep(g, o));
  }
  return { add, mat, body, lamps, glass, lod, T };
}
function rbox(T, w, h, d, r = 0.05, seg = 3) {
  const g = new T.BoxGeometry(w, h, d, seg, seg, seg);
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  if (r <= 0.002) return g;
  const p = g.attributes.position, n = g.attributes.normal; const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ix = Math.max(-hx, Math.min(hx, x)), iy = Math.max(-hy, Math.min(hy, y)), iz = Math.max(-hz, Math.min(hz, z));
    let dx = x - ix, dy = y - iy, dz = z - iz; const L = Math.hypot(dx, dy, dz);
    if (L > 1e-6) { dx /= L; dy /= L; dz /= L; p.setXYZ(i, ix + dx * r, iy + dy * r, iz + dz * r); n.setXYZ(i, dx, dy, dz); }
  }
  return g;
}
function warp(g, fn) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const r = fn(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, r[0], r[1], r[2]); } g.computeVertexNormals(); return g; }
function bar(T, B, a, b, t, o) { // box from point a to point b, thickness t
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const L = Math.hypot(dx, dy, dz);
  const g = new T.BoxGeometry(t, L, t);
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / L, dy / L, dz / L));
  const m = new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new T.Vector3(1, 1, 1));
  B.add(g, o, m);
}
function tube(T, B, a, b, r, o, seg = 6) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const L = Math.hypot(dx, dy, dz);
  const g = new T.CylinderGeometry(r, r, L, seg, 1);
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / L, dy / L, dz / L));
  B.add(g, o, new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new T.Vector3(1, 1, 1)));
}

/* material presets */
const P = {
  paint: { m: 1, r: 0.34, mt: 0, cc: 1 },
  paintFlat: { m: 1, r: 0.55, mt: 0.05, cc: 0.4 },
  cloth: { m: 2, r: 0.9, mt: 0, dirt: false },
  black: { c: '#16171a', r: 0.6 },
  plastic: { c: '#232428', r: 0.75 },
  rubber: { c: '#141414', r: 0.92 },
  chrome: { c: '#d9dde2', r: 0.12, mt: 1, dirt: false },
  steel: { c: '#8f959c', r: 0.38, mt: 0.9 },
  glass: { glass: true, c: '#3a5560', r: 0.04, cc: 1, dirt: false },
  interior: { c: '#2a2724', r: 0.85, dirt: false },
  skin: { c: '#9c6b4e', r: 0.7, dirt: false },
  hair: { c: '#1d1714', r: 0.8, dirt: false },
  wood: { c: '#7a4b28', r: 0.7 },
  white: { c: '#f1f2f0', r: 0.3, mt: 0.1, cc: 1 },
};
const L = (type, c) => ({ lamp: LAMP[type], c, r: 0.15, dirt: false });

/* seated low-detail figure (driver / passenger / rider). Faces +Z. */
function figure(T, B, x, y, z, o = {}) {
  const lod = B.lod; if (lod > (o.maxLod != null ? o.maxLod : 1)) return;
  const seg = lod === 0 ? 8 : 5;
  const lean = o.lean || 0;
  B.add(rbox(T, 0.38, 0.5, 0.24, 0.1, 2), Object.assign({}, P.cloth, o.fixed ? { m: 0, c: o.fixed } : {}), B.mat(x, y + 0.27, z, lean));                 // torso
  B.add(new T.SphereGeometry(0.105, seg, seg - 2), P.skin, B.mat(x, y + 0.64, z + Math.sin(lean) * 0.25, 0, 0, 0, 0.92, 1.06, 1));                       // head
  if (o.helmet) B.add(new T.SphereGeometry(0.135, seg, seg - 2, 0, Math.PI * 2, 0, Math.PI * 0.62), Object.assign({}, P.paint), B.mat(x, y + 0.65, z + Math.sin(lean) * 0.25 - 0.01, 0, 0, 0, 1, 1.05, 1.15));
  else if (o.topi) B.add(new T.CylinderGeometry(0.1, 0.105, 0.07, seg), { c: o.topi, r: 0.85, dirt: false }, B.mat(x, y + 0.72, z + Math.sin(lean) * 0.25));
  else B.add(new T.SphereGeometry(0.11, seg, seg - 2, 0, Math.PI * 2, 0, Math.PI * 0.5), P.hair, B.mat(x, y + 0.665, z + Math.sin(lean) * 0.25 - 0.01));
  if (o.arms !== false) for (const s of [-1, 1]) { const hx = x + s * 0.2, hz = z + (o.reach || 0.32); tube(T, B, [hx, y + 0.45, z + 0.02], [x + s * (o.handW || 0.2), y + (o.handY != null ? o.handY : 0.32), hz], 0.045, Object.assign({}, P.cloth, o.fixed ? { m: 0, c: o.fixed } : {}), 5); }
  if (o.legs) for (const s of [-1, 1]) { tube(T, B, [x + s * 0.1, y + 0.02, z], [x + s * 0.12, y + 0.02, z + 0.42], 0.065, { c: o.legC || '#2b2a29', r: 0.9, dirt: false }, 5); tube(T, B, [x + s * 0.12, y + 0.02, z + 0.42], [x + s * 0.13, y - 0.42, z + 0.5], 0.055, { c: o.legC || '#2b2a29', r: 0.9, dirt: false }, 5); }
}

/* ------------------------------------------------------------------ cars (shared parametric body) */
function car(T, B, p) {
  const { len, W, gc, R, beltH, roofH } = p;
  const zF = p.zF, zR = p.zR; const lod = B.lod;
  const paint = p.paintFixed ? Object.assign({}, P.white, { c: p.paintFixed }) : P.paint;
  const archTop = Math.min(beltH - 0.12, 2 * R + 0.06), half = R + 0.1;
  const noseDrop = (z0) => (x, y, z) => [x, y - Math.max(0, z - z0) * (y > (gc + beltH) / 2 ? p.nose || 0.12 : 0), z];
  // lower body: sections between the wheel openings + an upper band above them
  if (lod < 2) {
    const cuts = [[-len / 2, zR - half], [zR + half, zF - half], [zF + half, len / 2]];
    for (const [a, b] of cuts) if (b - a > 0.05) B.add(warp(rbox(T, W, archTop - gc + 0.02, b - a, 0.07), noseDrop(len / 2 - 0.7 - (a + b) / 2)), paint, B.mat(0, (gc + archTop) / 2, (a + b) / 2));
    B.add(warp(rbox(T, W, beltH - archTop + 0.04, len, 0.11), noseDrop(len / 2 - 0.7)), paint, B.mat(0, (archTop + beltH) / 2 - 0.01, 0));
    // arch liners + flares
    for (const zw of [zF, zR]) {
      B.add(new T.BoxGeometry(W - 0.32, 0.08, half * 2), P.black, B.mat(0, archTop - 0.03, zw));
      for (const s of [-1, 1]) B.add(new T.TorusGeometry(R + 0.07, 0.035, 4, lod === 0 ? 14 : 8, Math.PI), P.plastic, B.mat(s * (W / 2 - 0.01), R + 0.02, zw, 0, Math.PI / 2, 0));
    }
    // sills
    B.add(new T.BoxGeometry(W + 0.02, 0.09, zF - zR - 2 * half), P.plastic, B.mat(0, gc + 0.04, (zF + zR) / 2));
  } else {
    B.add(rbox(T, W, beltH - gc, len, 0.1, 1), paint, B.mat(0, (gc + beltH) / 2, 0));
    for (const zw of [zF, zR]) for (const s of [-1, 1]) B.add(new T.CylinderGeometry(R, R, 0.2, 8), P.rubber, B.mat(s * (W / 2 - 0.12), R, zw, 0, 0, Math.PI / 2));
  }
  // greenhouse
  const cz0 = p.cabR, cz1 = p.cabF, cl = cz1 - cz0, ch = roofH - beltH, tw = p.taper || 0.8;
  const gh = warp(new T.BoxGeometry(W * 0.9, ch, cl, 1, 1, 1), (x, y, z) => { const t = (y + ch / 2) / ch; return [x * (1 - (1 - tw) * t), y, z + (z > 0 ? -p.rakeF : p.rakeR) * t]; });
  B.add(gh, Object.assign({}, P.glass, p.glassC ? { c: p.glassC } : {}), B.mat(0, beltH + ch / 2, (cz0 + cz1) / 2));
  // roof
  const rl = cl - p.rakeF - p.rakeR;
  B.add(rbox(T, W * 0.9 * tw + 0.05, 0.07, rl + 0.06, 0.03, 2), paint, B.mat(0, roofH + 0.02, (cz0 + p.rakeR + cz1 - p.rakeF) / 2));
  // pillars (A, B, C)
  if (lod < 2) {
    const yb = beltH, yt = roofH; const xb = W * 0.45, xt = W * 0.45 * tw;
    for (const s of [-1, 1]) {
      bar(T, B, [s * xb, yb, cz1], [s * xt, yt, cz1 - p.rakeF], 0.075, paint);
      bar(T, B, [s * xb, yb, cz0], [s * xt, yt, cz0 + p.rakeR], 0.1, paint);
      if (p.bPillar != null) bar(T, B, [s * (xb + 0.005), yb, p.bPillar], [s * (xt + 0.005), yt, p.bPillar], 0.08, paint);
    }
    // interior: dash, seats, drivers (RIGHT-hand drive: Pakistan drives on the left)
    B.add(new T.BoxGeometry(W * 0.84, 0.18, 0.4), P.interior, B.mat(0, beltH - 0.02, cz1 - 0.25));
    if (lod === 0) { for (const s of [-1, 1]) B.add(rbox(T, 0.48, 0.6, 0.15, 0.05, 2), P.interior, B.mat(s * 0.36, beltH + 0.05, (p.seatZ || 0) - 0.3, -0.15)); }
    figure(T, B, -W * 0.22, beltH - 0.35, p.seatZ || 0, { reach: 0.38, handY: 0.42, handW: 0.17, maxLod: 0 });
    if (p.passenger) figure(T, B, W * 0.22, beltH - 0.35, p.seatZ || 0, { arms: false, maxLod: 0 });
    // steering wheel (right side)
    B.add(new T.TorusGeometry(0.17, 0.02, 4, 12), P.black, B.mat(-W * 0.22, beltH + 0.08, (p.seatZ || 0) + 0.42, -1.1), undefined);
  }
  // bumpers, grille, lamps, plates
  const yb = gc + 0.18;
  B.add(rbox(T, W + 0.04, 0.22, 0.2, 0.08), P.plastic, B.mat(0, yb, len / 2 - 0.06));
  B.add(rbox(T, W + 0.04, 0.22, 0.2, 0.08), P.plastic, B.mat(0, yb, -len / 2 + 0.06));
  const yl = (p.lampY != null ? p.lampY : beltH - 0.14);
  B.add(rbox(T, W * 0.36, 0.14, 0.05, 0.02), P.black, B.mat(0, yl - 0.04, len / 2 - 0.02));
  if (lod === 0) for (let i = 0; i < 3; i++) B.add(new T.BoxGeometry(W * 0.34, 0.012, 0.02), P.chrome, B.mat(0, yl - 0.08 + i * 0.04, len / 2));
  for (const s of [-1, 1]) {
    B.add(rbox(T, 0.3, 0.13, 0.06, 0.03), L('head', '#fff7e8'), B.mat(s * (W / 2 - 0.22), yl, len / 2 - 0.035));
    B.add(rbox(T, 0.24, 0.12, 0.05, 0.02), L('tail', '#ff1a1a'), B.mat(s * (W / 2 - 0.16), yl + 0.02, -len / 2 + 0.03));
    B.add(new T.BoxGeometry(0.08, 0.06, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.05), yl - 0.02, len / 2 - 0.05));
    B.add(new T.BoxGeometry(0.07, 0.05, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.04), yl - 0.1, -len / 2 + 0.05));
    B.add(new T.BoxGeometry(0.1, 0.04, 0.03), L('reflector', '#b30000'), B.mat(s * (W / 2 - 0.15), yb, -len / 2 - 0.02));
  }
  const pl = 'plate' + (p.plate || 0);
  B.add(new T.BoxGeometry(0.42, 0.13, 0.012), { uv: pl, c: '#ffffff', r: 0.4, dirt: false }, B.mat(0, yb + 0.02, len / 2 + 0.05));
  B.add(new T.BoxGeometry(0.42, 0.13, 0.012), { uv: pl, c: '#ffffff', r: 0.4, dirt: false }, B.mat(0, yb + 0.1, -len / 2 - 0.01));
  // mirrors, handles, panel lines
  if (lod < 2) for (const s of [-1, 1]) {
    B.add(rbox(T, 0.16, 0.1, 0.06, 0.03), paint, B.mat(s * (W / 2 + 0.07), beltH + 0.08, cz1 - 0.15), undefined);
    B.add(new T.BoxGeometry(0.1, 0.02, 0.02), P.black, B.mat(s * (W / 2 + 0.01), beltH + 0.04, cz1 - 0.12));
  }
  if (lod === 0) {
    for (const s of [-1, 1]) {
      for (const zz of p.doors || []) B.add(new T.BoxGeometry(0.012, beltH - archTop + 0.2, 0.008), P.black, B.mat(s * (W / 2 + 0.002), (beltH + archTop) / 2 - 0.08, zz), undefined);
      for (const zz of p.handles || []) B.add(rbox(T, 0.03, 0.03, 0.15, 0.012), P.chrome, B.mat(s * (W / 2 + 0.012), beltH - 0.1, zz));
    }
    B.add(new T.BoxGeometry(W * 0.86, 0.01, 0.01), P.black, B.mat(0, beltH + 0.002, cz1 + 0.05)); // bonnet shut line
  }
}
const WIPER = (W, beltH, cz1) => [{ x: -W * 0.22, y: beltH + 0.03, z: cz1 + 0.02, len: 0.5 }, { x: W * 0.18, y: beltH + 0.03, z: cz1 + 0.02, len: 0.45 }];

function buildType(T, type, lod) {
  const B = makeBuilder(T, lod); const S = TYPES[type];
  const info = { wheels: [], wipers: [], exhaust: null, horse: null, seats: [] };
  const W4 = (R, w, zF, zR, track, steer = true, dual = false) => { info.wheels.push({ x: track, y: R, z: zF, r: R, w, steer }, { x: -track, y: R, z: zF, r: R, w, steer }, { x: track, y: R, z: zR, r: R, w: dual ? w * 1.8 : w, steer: false }, { x: -track, y: R, z: zR, r: R, w: dual ? w * 1.8 : w, steer: false }); };
  const len = S.len, W = S.wid;
  switch (type) {
    case 'hatchback': {
      const p = { len, W, gc: 0.2, R: 0.29, beltH: 0.92, roofH: 1.48, zF: 1.22, zR: -1.15, cabR: -len / 2 + 0.2, cabF: 0.62, rakeF: 0.5, rakeR: 0.22, taper: 0.8, bPillar: -0.2, seatZ: 0.0, doors: [0.62, -0.25], handles: [-0.05], plate: 1, nose: 0.16 };
      car(T, B, p); W4(0.29, 0.19, p.zF, p.zR, W / 2 - 0.15); info.wipers = WIPER(W, p.beltH, p.cabF); break;
    }
    case 'sedan': {
      const p = { len, W, gc: 0.19, R: 0.3, beltH: 0.9, roofH: 1.44, zF: 1.4, zR: -1.3, cabR: -1.35, cabF: 0.85, rakeF: 0.62, rakeR: 0.48, taper: 0.8, bPillar: 0.0, seatZ: 0.25, doors: [0.88, 0.0, -1.0], handles: [0.15, -0.8], plate: 2, passenger: true, nose: 0.13 };
      car(T, B, p); W4(0.3, 0.2, p.zF, p.zR, W / 2 - 0.15); info.wipers = WIPER(W, p.beltH, p.cabF);
      if (lod === 0) B.add(new T.BoxGeometry(W * 0.6, 0.015, 0.012), P.black, B.mat(0, p.beltH + 0.002, -1.45)); // boot line
      break;
    }
    case 'suv': {
      const p = { len, W, gc: 0.3, R: 0.37, beltH: 1.12, roofH: 1.78, zF: 1.42, zR: -1.42, cabR: -len / 2 + 0.12, cabF: 0.95, rakeF: 0.45, rakeR: 0.08, taper: 0.88, bPillar: 0.05, seatZ: 0.25, doors: [0.98, 0.05, -1.05], handles: [0.2, -0.85], plate: 3, passenger: true, nose: 0.08 };
      car(T, B, p); W4(0.37, 0.25, p.zF, p.zR, W / 2 - 0.17); info.wipers = WIPER(W, p.beltH, p.cabF);
      if (lod < 2) { for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.04, 0.04, 1.9), P.steel, B.mat(s * W * 0.33, p.roofH + 0.09, -0.4)); B.add(new T.CylinderGeometry(0.33, 0.33, 0.22, 14), P.rubber, B.mat(0, 0.95, -len / 2 - 0.12, Math.PI / 2)); B.add(new T.CylinderGeometry(0.2, 0.2, 0.235, 10), P.paint, B.mat(0, 0.95, -len / 2 - 0.12, Math.PI / 2)); }
      break;
    }
    case 'pickup': {
      const p = { len, W, gc: 0.3, R: 0.35, beltH: 1.08, roofH: 1.78, zF: 1.6, zR: -1.45, cabR: -0.15, cabF: 1.0, rakeF: 0.42, rakeR: 0.04, taper: 0.88, seatZ: 0.3, doors: [1.0, -0.12], handles: [0.05], plate: 4, nose: 0.06 };
      car(T, B, Object.assign({}, p, { cabR: -0.15 }));
      // open bed: cover the rear part of the band with walls; floor
      if (lod < 2) {
        B.add(new T.BoxGeometry(W - 0.12, 0.05, 2.25), P.black, B.mat(0, p.beltH - 0.02, -1.35));
        B.add(new T.BoxGeometry(W - 0.2, 0.32, 0.06), P.paint, B.mat(0, p.beltH + 0.14, -0.2));
        for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.06, 0.26, 2.3), P.paint, B.mat(s * (W / 2 - 0.03), p.beltH + 0.12, -1.38));
        B.add(new T.BoxGeometry(W, 0.26, 0.06), P.paint, B.mat(0, p.beltH + 0.12, -len / 2 + 0.03));
        if (lod === 0) for (let i = 0; i < 4; i++) B.add(rbox(T, 0.55, 0.3, 0.38, 0.12, 2), { c: ['#c9b48a', '#a68b5b', '#d8c9a3', '#9c7f52'][i], r: 0.95 }, B.mat((i % 2 ? -0.3 : 0.3), p.beltH + 0.18 + (i > 1 ? 0.25 : 0), -1.0 - (i % 2) * 0.5, 0, i * 0.4, 0));
      }
      W4(0.35, 0.24, p.zF, p.zR, W / 2 - 0.17); info.wipers = WIPER(W, p.beltH, p.cabF); break;
    }
    case 'minivan': {
      const p = { len, W, gc: 0.22, R: 0.26, beltH: 0.98, roofH: 1.88, zF: 1.25, zR: -1.12, cabR: -len / 2 + 0.06, cabF: len / 2 - 0.32, rakeF: 0.32, rakeR: 0.03, taper: 0.93, bPillar: 0.75, seatZ: 1.1, doors: [0.75, -0.6], handles: [0.6, -0.4], plate: 5, passenger: true, lampY: 0.78, nose: 0 };
      car(T, B, p); W4(0.26, 0.18, p.zF, p.zR, W / 2 - 0.13); info.wipers = WIPER(W, p.beltH, p.cabF);
      if (lod < 2) for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.02, 0.6, 0.02), P.black, B.mat(s * (W / 2 + 0.005), 0.75, -0.05));
      info.exhaust = [-0.4, 0.2, -len / 2]; break;
    }
    case 'ambulance': {
      const p = { len, W, gc: 0.24, R: 0.33, beltH: 1.05, roofH: 2.3, zF: 1.75, zR: -1.45, cabR: 0.95, cabF: len / 2 - 0.45, rakeF: 0.42, rakeR: 0.0, taper: 0.95, seatZ: 1.45, doors: [1.0], handles: [1.25], plate: 6, passenger: true, paintFixed: '#f4f5f2', lampY: 0.85, nose: 0.05 };
      car(T, B, p);
      // patient box behind the cab
      B.add(rbox(T, W, p.roofH - p.beltH, len - 1.6 - 0.15, 0.06), Object.assign({}, P.white, { c: '#f4f5f2' }), B.mat(0, (p.roofH + p.beltH) / 2, -len / 2 + (len - 1.75) / 2 + 0.02));
      for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.01, 0.45, 3.1), { uv: 'ambSide', c: '#ffffff', r: 0.35, cc: 0.8 }, B.mat(s * (W / 2 + 0.006), 1.55, -0.85));
      B.add(new T.BoxGeometry(0.9, 0.17, 0.01), { uv: 'ambFront', c: '#ffffff', r: 0.4 }, B.mat(0, p.beltH - 0.12, len / 2 + 0.005));
      if (lod < 2) for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.5, 0.5, 0.012), P.glass, B.mat(s * 0.42, 1.65, -len / 2 - 0.005));
      // light bar
      B.add(rbox(T, 1.2, 0.12, 0.24, 0.04), P.black, B.mat(0, p.roofH + 0.06, len / 2 - 0.9));
      B.add(rbox(T, 0.5, 0.11, 0.22, 0.04), L('sirenR', '#ff2020'), B.mat(0.3, p.roofH + 0.14, len / 2 - 0.9));
      B.add(rbox(T, 0.5, 0.11, 0.22, 0.04), L('sirenB', '#2050ff'), B.mat(-0.3, p.roofH + 0.14, len / 2 - 0.9));
      W4(0.33, 0.23, p.zF, p.zR, W / 2 - 0.16); info.wipers = WIPER(W, p.beltH, p.cabF); break;
    }
    case 'bus': {
      const gc = 0.36, top = 3.15, R = 0.5;
      const zF = len / 2 - 2.2, zR = -len / 2 + 2.6;
      if (lod < 2) {
        const half = R + 0.12, cuts = [[-len / 2, zR - half], [zR + half, zF - half], [zF + half, len / 2]];
        for (const [a, b] of cuts) B.add(rbox(T, W, 1.15 - gc, b - a, 0.08), P.paint, B.mat(0, (gc + 1.15) / 2, (a + b) / 2));
        B.add(rbox(T, W, 0.45, len, 0.1), P.paint, B.mat(0, 1.33, 0));
        for (const zw of [zF, zR]) for (const s of [-1, 1]) B.add(new T.TorusGeometry(R + 0.08, 0.04, 4, 12, Math.PI), P.black, B.mat(s * (W / 2 + 0.005), R + 0.03, zw, 0, Math.PI / 2, 0));
      } else B.add(rbox(T, W, 1.55 - gc, len, 0.1, 1), P.paint, B.mat(0, (gc + 1.55) / 2, 0));
      // window band + roof
      B.add(new T.BoxGeometry(W - 0.04, 1.05, len - 0.3), Object.assign({}, P.glass, { c: '#2a3d44' }), B.mat(0, 2.08, -0.1));
      B.add(rbox(T, W, 0.58, len, 0.16), P.paint, B.mat(0, top - 0.27, 0));
      B.add(new T.BoxGeometry(W - 0.2, 0.06, len - 0.4), { c: '#e8e8e4', r: 0.6 }, B.mat(0, top + 0.03, 0));
      if (lod < 2) {
        B.add(rbox(T, 1.4, 0.28, 2.0, 0.08), { c: '#d9dbd6', r: 0.5, mt: 0.2 }, B.mat(0, top + 0.17, -1.5)); // roof AC pod
        for (let z = -len / 2 + 0.9; z < len / 2 - 1.2; z += 1.15) for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.06, 1.05, 0.1), P.black, B.mat(s * (W / 2 - 0.0), 2.08, z));
        for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.012, 0.22, len - 0.4), { uv: 'busLivery', c: '#ffffff', r: 0.35, cc: 0.8 }, B.mat(s * (W / 2 + 0.006), 1.22, 0));
        // doors on the LEFT (+X) side = kerb side in left-hand traffic
        for (const zd of [len / 2 - 1.0, -0.6]) B.add(new T.BoxGeometry(0.02, 2.2, 1.0), Object.assign({}, P.glass, { c: '#24343a' }), B.mat(W / 2 + 0.01, 1.45, zd));
        // mirrors on arms ("rabbit ears")
        for (const s of [-1, 1]) { bar(T, B, [s * W / 2, 2.4, len / 2 - 0.2], [s * (W / 2 + 0.25), 2.55, len / 2 + 0.25], 0.04, P.black); B.add(rbox(T, 0.12, 0.32, 0.06, 0.03), P.black, B.mat(s * (W / 2 + 0.27), 2.35, len / 2 + 0.27)); }
        figure(T, B, -0.75, 1.15, len / 2 - 1.0, { reach: 0.4, handY: 0.45, maxLod: 0 });
        for (let i = 0; i < 6; i++) figure(T, B, (i % 2 ? -0.6 : 0.6), 1.25, len / 2 - 2.6 - i * 1.15, { arms: false, maxLod: 0 });
      }
      B.add(new T.BoxGeometry(W - 0.1, 1.2, 0.04), Object.assign({}, P.glass, { c: '#2c4048' }), B.mat(0, 2.05, len / 2 + 0.01));
      B.add(new T.BoxGeometry(1.6, 0.26, 0.05), Object.assign(L('board', '#ffffff'), { uv: 'dest' }), B.mat(0, top - 0.25, len / 2 + 0.02));
      B.add(rbox(T, W + 0.05, 0.35, 0.22, 0.08), P.plastic, B.mat(0, 0.55, len / 2 - 0.05)); B.add(rbox(T, W + 0.05, 0.35, 0.22, 0.08), P.plastic, B.mat(0, 0.55, -len / 2 + 0.05));
      for (const s of [-1, 1]) {
        B.add(rbox(T, 0.32, 0.18, 0.05, 0.04), L('head', '#fff7e8'), B.mat(s * (W / 2 - 0.3), 0.85, len / 2 + 0.01));
        B.add(rbox(T, 0.22, 0.32, 0.05, 0.04), L('tail', '#ff1a1a'), B.mat(s * (W / 2 - 0.2), 1.0, -len / 2 - 0.01));
        B.add(new T.BoxGeometry(0.1, 0.08, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.08), 0.85, len / 2 + 0.01));
        B.add(new T.BoxGeometry(0.1, 0.08, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.08), 1.25, -len / 2 - 0.01));
        for (let i = 0; i < 4; i++) B.add(new T.BoxGeometry(0.05, 0.05, 0.05), L('marker', '#ffb020'), B.mat(s * (W / 2 + 0.01), 1.05, -len / 2 + 1 + i * 2.6));
      }
      B.add(new T.BoxGeometry(0.42, 0.13, 0.012), { uv: 'plate7', r: 0.4, dirt: false }, B.mat(0, 0.6, len / 2 + 0.07));
      B.add(new T.BoxGeometry(0.42, 0.13, 0.012), { uv: 'plate7', r: 0.4, dirt: false }, B.mat(0, 0.6, -len / 2 - 0.07));
      info.wheels.push({ x: W / 2 - 0.25, y: R, z: zF, r: R, w: 0.3, steer: true }, { x: -W / 2 + 0.25, y: R, z: zF, r: R, w: 0.3, steer: true }, { x: W / 2 - 0.32, y: R, z: zR, r: R, w: 0.5, steer: false }, { x: -W / 2 + 0.32, y: R, z: zR, r: R, w: 0.5, steer: false });
      info.wipers = [{ x: -0.6, y: 1.48, z: len / 2 + 0.04, len: 0.9 }, { x: 0.4, y: 1.48, z: len / 2 + 0.04, len: 0.9 }];
      info.exhaust = [-W / 2 + 0.3, 0.3, -len / 2]; break;
    }
    case 'truck': {
      const R = 0.5, zF = len / 2 - 1.3, zR = -len / 2 + 2.0, cab0 = len / 2 - 2.35, cab1 = len / 2 - 1.0;
      // chassis + bonnet + cab
      B.add(new T.BoxGeometry(1.0, 0.25, len - 0.4), P.black, B.mat(0, 0.75, 0));
      B.add(warp(rbox(T, 1.5, 0.85, 1.05, 0.12), (x, y, z) => [x * (y > 0 ? 0.86 : 1), y, z]), P.paint, B.mat(0, 1.3, len / 2 - 0.52));
      B.add(rbox(T, W - 0.1, 1.45, cab1 - cab0, 0.1), P.paint, B.mat(0, 1.85, (cab0 + cab1) / 2));
      B.add(new T.BoxGeometry(W - 0.25, 0.62, 0.04), Object.assign({}, P.glass), B.mat(0, 2.15, cab1 + 0.01, -0.12));
      for (const s of [-1, 1]) {
        B.add(new T.BoxGeometry(0.01, 0.55, 0.62), Object.assign({}, P.glass), B.mat(s * (W / 2 - 0.04), 2.2, (cab0 + cab1) / 2 + 0.1));
        B.add(new T.BoxGeometry(0.012, 0.6, 0.75), { uv: 'truckDoor', r: 0.45, cc: 0.6 }, B.mat(s * (W / 2 - 0.04), 1.55, (cab0 + cab1) / 2));
      }
      // crown ("taj") over the cab — the iconic hand-painted headboard
      B.add(warp(new T.BoxGeometry(W - 0.05, 1.05, 0.08), (x, y, z) => [x * (1 - Math.max(0, y) * 0.25), y + (Math.abs(x) < 0.3 ? 0.12 * Math.max(0, y) * 2 : 0), z]), { uv: 'truckCrown', r: 0.5, cc: 0.5 }, B.mat(0, 3.15, cab1 - 0.15, -0.18));
      B.add(new T.BoxGeometry(W - 0.05, 0.1, 0.5), { c: '#c9a227', r: 0.3, mt: 0.8 }, B.mat(0, 2.6, cab1 - 0.3));
      // cargo body (wooden, painted panels)
      const c0 = -len / 2, c1 = cab0 - 0.1, cl = c1 - c0;
      B.add(new T.BoxGeometry(W, 0.18, cl), P.wood, B.mat(0, 1.0, (c0 + c1) / 2));
      for (const s of [-1, 1]) {
        B.add(new T.BoxGeometry(0.08, 1.55, cl), P.wood, B.mat(s * (W / 2 - 0.04), 1.85, (c0 + c1) / 2));
        B.add(new T.BoxGeometry(0.012, 1.35, cl - 0.3), { uv: 'truckSide', r: 0.5, cc: 0.4 }, B.mat(s * (W / 2 + 0.002), 1.85, (c0 + c1) / 2));
      }
      B.add(new T.BoxGeometry(W, 1.55, 0.08), P.wood, B.mat(0, 1.85, c0 + 0.04));
      B.add(new T.BoxGeometry(W - 0.2, 1.35, 0.012), { uv: 'truckRear', r: 0.5, cc: 0.4 }, B.mat(0, 1.85, c0 - 0.005));
      B.add(new T.BoxGeometry(W, 1.55, 0.08), P.wood, B.mat(0, 1.85, c1 - 0.04));
      if (lod === 0) { // tarpaulin-covered load
        B.add(warp(rbox(T, W - 0.2, 0.7, cl - 0.3, 0.3, 4), (x, y, z) => [x, y + Math.sin(z * 2.3) * 0.04, z]), { m: 2, r: 0.95 }, B.mat(0, 2.75, (c0 + c1) / 2));
        // bells & chain fringe ("chamak patti" danglers) along the bumper and cargo bottom
        for (let i = 0; i < 14; i++) { const x = -W / 2 + 0.1 + i * (W - 0.2) / 13; B.add(new T.ConeGeometry(0.03, 0.11, 6), { c: '#d4af37', r: 0.25, mt: 1 }, B.mat(x, 0.36, len / 2 + 0.12)); tube(T, B, [x, 0.42, len / 2 + 0.12], [x, 0.55, len / 2 + 0.12], 0.006, P.chrome, 3); }
        for (const s of [-1, 1]) for (let i = 0; i < 18; i++) { const z = c0 + 0.2 + i * (cl - 0.4) / 17; B.add(new T.BoxGeometry(0.01, 0.16, 0.05), { c: ['#d7263d', '#f9f871', '#1b998b', '#2e86de'][i % 4], r: 0.4, mt: 0.6 }, B.mat(s * (W / 2 + 0.02), 0.85, z)); }
      }
      if (lod < 2) {
        B.add(rbox(T, W + 0.1, 0.3, 0.25, 0.06), { c: '#cfd3d8', r: 0.2, mt: 0.9 }, B.mat(0, 0.6, len / 2 + 0.04));
        for (let i = 0; i < 5; i++) B.add(new T.BoxGeometry(1.0, 0.04, 0.03), P.chrome, B.mat(0, 1.05 + i * 0.1, len / 2 + 0.005));
        for (const s of [-1, 1]) for (const zz of [zF - 0.65, zR - 0.7]) B.add(new T.BoxGeometry(0.5, 0.55, 0.012), { uv: 'mudflap', r: 0.7 }, B.mat(s * (W / 2 - 0.3), 0.45, zz));
        for (const s of [-1, 1]) { bar(T, B, [s * (W / 2 - 0.05), 2.3, cab1 - 0.1], [s * (W / 2 + 0.2), 2.3, cab1 + 0.1], 0.04, P.chrome); B.add(rbox(T, 0.08, 0.34, 0.22, 0.03), P.chrome, B.mat(s * (W / 2 + 0.22), 2.2, cab1 + 0.12)); }
        figure(T, B, -0.5, 1.25, (cab0 + cab1) / 2 + 0.1, { reach: 0.4, handY: 0.45, maxLod: 0 });
      }
      for (const s of [-1, 1]) {
        B.add(new T.CylinderGeometry(0.13, 0.13, 0.06, 12), L('head', '#fff7e8'), B.mat(s * 0.55, 1.15, len / 2 + 0.01, Math.PI / 2));
        B.add(rbox(T, 0.2, 0.15, 0.05, 0.03), L('tail', '#ff1a1a'), B.mat(s * (W / 2 - 0.2), 0.95, -len / 2 - 0.02));
        B.add(new T.BoxGeometry(0.1, 0.08, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.1), 0.95, len / 2 + 0.05));
        B.add(new T.BoxGeometry(0.1, 0.08, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.42), 0.95, -len / 2 - 0.02));
        for (let i = 0; i < 6; i++) B.add(new T.SphereGeometry(0.035, 6, 4), L('marker', ['#ff3030', '#30ff60', '#ffd020', '#40a0ff'][i % 4]), B.mat(s * (W / 2 - 0.1) * (1 - i * 0.16), 3.7 - Math.abs(i - 2.5) * 0.04, cab1 - 0.12));
      }
      B.add(new T.BoxGeometry(0.42, 0.13, 0.012), { uv: 'plate0', r: 0.4, dirt: false }, B.mat(0, 0.85, -len / 2 - 0.02));
      info.wheels.push({ x: 0.85, y: R, z: zF, r: R, w: 0.3, steer: true }, { x: -0.85, y: R, z: zF, r: R, w: 0.3, steer: true }, { x: 0.82, y: R, z: zR, r: R, w: 0.55, steer: false }, { x: -0.82, y: R, z: zR, r: R, w: 0.55, steer: false }, { x: 0.82, y: R, z: zR - 1.1, r: R, w: 0.55, steer: false }, { x: -0.82, y: R, z: zR - 1.1, r: R, w: 0.55, steer: false });
      info.wipers = [{ x: -0.5, y: 1.85, z: cab1 + 0.05, len: 0.6 }, { x: 0.5, y: 1.85, z: cab1 + 0.05, len: 0.6 }];
      info.exhaust = [W / 2 - 0.1, 2.9, cab0 - 0.1]; break;
    }
    case 'rickshaw': case 'chingchi': {
      const ck = type === 'chingchi'; const R = 0.24;
      const zFw = ck ? len / 2 - 0.35 : len / 2 - 0.42, zRw = -len / 2 + 0.75;
      if (!ck) {
        // front cowl (tapered), floor tub, rear engine bay
        B.add(warp(rbox(T, 1.1, 0.95, 0.8, 0.15), (x, y, z) => [x * (0.62 + 0.38 * (0.5 - z / 0.8)), y, z]), P.paint, B.mat(0, 0.78, len / 2 - 0.55));
        B.add(rbox(T, W - 0.04, 0.42, len - 1.1, 0.08), P.paint, B.mat(0, 0.52, -0.5));
        for (const s of [-1, 1]) B.add(new T.BoxGeometry(0.01, 0.2, 1.4), { uv: 'rickSide', r: 0.4, cc: 0.6 }, B.mat(s * (W / 2 - 0.015), 0.6, -0.45));
        B.add(new T.BoxGeometry(0.55, 0.45, 0.04), Object.assign({}, P.glass), B.mat(0, 1.4, len / 2 - 0.62, -0.15));
        tube(T, B, [-0.35, 1.08, len / 2 - 0.85], [0.35, 1.08, len / 2 - 0.85], 0.02, P.chrome);
        B.add(rbox(T, 0.42, 0.12, 0.35, 0.05), { c: '#5b1520', r: 0.8 }, B.mat(0, 0.92, len / 2 - 1.15));
        B.add(rbox(T, W - 0.12, 0.16, 0.5, 0.05), { c: '#7a1d2a', r: 0.75 }, B.mat(0, 0.82, -0.75)); B.add(rbox(T, W - 0.12, 0.5, 0.12, 0.05), { c: '#7a1d2a', r: 0.75 }, B.mat(0, 1.08, -1.02));
        figure(T, B, 0, 0.88, len / 2 - 1.15, { reach: 0.32, handY: 0.22, handW: 0.32, maxLod: 1, legs: false });
        figure(T, B, -0.3, 0.88, -0.75, { arms: false, maxLod: 0 }); figure(T, B, 0.32, 0.88, -0.75, { arms: false, maxLod: 0, fixed: '#7c2d12' });
        info.wheels.push({ x: 0, y: R, z: zFw, r: R, w: 0.14, steer: true }, { x: 0.56, y: R, z: zRw, r: R, w: 0.15, steer: false }, { x: -0.56, y: R, z: zRw, r: R, w: 0.15, steer: false });
      } else {
        // motorcycle front half + rear cargo / passenger box
        B.add(rbox(T, 0.32, 0.22, 0.55, 0.1), P.paint, B.mat(0, 0.92, len / 2 - 0.85));
        tube(T, B, [0, 0.62, len / 2 - 0.35], [0, 1.08, len / 2 - 0.55], 0.03, P.chrome); tube(T, B, [-0.32, 1.1, len / 2 - 0.58], [0.32, 1.1, len / 2 - 0.58], 0.018, P.chrome);
        B.add(rbox(T, 0.3, 0.12, 0.45, 0.05), P.black, B.mat(0, 0.98, len / 2 - 1.25));
        B.add(rbox(T, 0.3, 0.35, 0.35, 0.05), P.steel, B.mat(0, 0.55, len / 2 - 1.0));
        figure(T, B, 0, 0.98, len / 2 - 1.3, { reach: 0.65, handY: 0.15, handW: 0.3, maxLod: 1, helmet: false, topi: '#f8fafc', legs: true, legC: '#e8e2d6', lean: 0.15 });
        B.add(new T.BoxGeometry(W, 0.1, 1.35), P.wood, B.mat(0, 0.62, -0.65));
        for (const s of [-1, 1]) { B.add(new T.BoxGeometry(0.05, 0.42, 1.35), P.paint, B.mat(s * (W / 2 - 0.025), 0.88, -0.65)); B.add(new T.BoxGeometry(0.01, 0.2, 1.2), { uv: 'rickSide', r: 0.4 }, B.mat(s * (W / 2 + 0.003), 0.88, -0.65)); }
        B.add(new T.BoxGeometry(W, 0.42, 0.05), P.paint, B.mat(0, 0.88, -len / 2 + 0.03));
        for (let i = 0; i < 2; i++) figure(T, B, i ? -0.3 : 0.3, 0.68, -0.65, { arms: false, maxLod: 0, fixed: i ? '#1e3a8a' : null });
        info.wheels.push({ x: 0, y: R, z: zFw, r: R, w: 0.12, steer: true }, { x: 0.6, y: R, z: zRw + 0.2, r: R, w: 0.14, steer: false }, { x: -0.6, y: R, z: zRw + 0.2, r: R, w: 0.14, steer: false });
      }
      // canopy (black vinyl, or tarpaulin in the cloth colour for the chingchi) on chrome posts, with fringe
      const c0 = ck ? -len / 2 + 0.05 : -len / 2 + 0.12, c1 = ck ? -0.05 : len / 2 - 0.4, top = 1.78;
      const can = ck ? { m: 2, r: 0.9, dirt: false } : { c: '#121212', r: 0.55, cc: 0.3, dirt: false };
      B.add(warp(rbox(T, W + 0.04, 0.16, c1 - c0, 0.06), (x, y, z) => [x, y + Math.cos(x * 1.6) * 0.05, z]), can, B.mat(0, top, (c0 + c1) / 2));
      for (const s of [-1, 1]) { B.add(new T.BoxGeometry(0.02, 0.28, c1 - c0 - 0.1), can, B.mat(s * (W / 2 + 0.01), top - 0.2, (c0 + c1) / 2)); for (const zz of [c0 + 0.08, c1 - 0.08]) tube(T, B, [s * (W / 2 - 0.04), ck ? 0.9 : 0.72, zz], [s * (W / 2 - 0.02), top - 0.05, zz], 0.018, P.chrome, 5); }
      B.add(new T.BoxGeometry(W + 0.02, 0.6, 0.02), ck ? can : { uv: 'rickshawBack', r: 0.6, cc: 0.4 }, B.mat(0, top - 0.32, c0 - 0.005));
      if (B.lod === 0) { // jhalar fringe
        const cols = ['#d7263d', '#f9f871', '#1b998b', '#ff6f91', '#2e86de', '#f4a300'];
        for (const s of [-1, 1]) for (let i = 0; i < 16; i++) B.add(new T.BoxGeometry(0.012, 0.09, 0.05), { c: cols[i % cols.length], r: 0.5, mt: 0.4, dirt: false }, B.mat(s * (W / 2 + 0.025), top - 0.38, c0 + 0.05 + i * (c1 - c0 - 0.1) / 15));
        for (let i = 0; i < 9; i++) B.add(new T.BoxGeometry(0.06, 0.09, 0.012), { c: cols[(i + 2) % cols.length], r: 0.5, mt: 0.4, dirt: false }, B.mat(-W / 2 + 0.08 + i * (W - 0.16) / 8, top - 0.12, c1 + 0.02));
      }
      B.add(new T.CylinderGeometry(0.09, 0.09, 0.06, 12), L('head', '#fff7e8'), B.mat(0, ck ? 1.0 : 1.05, len / 2 - (ck ? 0.4 : 0.15), Math.PI / 2));
      for (const s of [-1, 1]) {
        B.add(new T.BoxGeometry(0.06, 0.05, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (ck ? 0.22 : 0.4), 1.0, len / 2 - (ck ? 0.45 : 0.25)));
        B.add(new T.BoxGeometry(0.12, 0.08, 0.03), L('tail', '#ff1a1a'), B.mat(s * (W / 2 - 0.12), 0.72, -len / 2 - 0.01));
        B.add(new T.BoxGeometry(0.06, 0.05, 0.03), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * (W / 2 - 0.25), 0.72, -len / 2 - 0.01));
      }
      if (!ck) for (let i = 0; i < 5; i++) B.add(new T.SphereGeometry(0.025, 5, 4), L('marker', ['#ff3030', '#30ff60', '#ffd020', '#40a0ff', '#ff60e0'][i]), B.mat(-0.4 + i * 0.2, 0.36, -len / 2 - 0.02));
      B.add(new T.BoxGeometry(0.3, 0.1, 0.012), { uv: 'plate' + (ck ? 3 : 5), r: 0.4, dirt: false }, B.mat(0, 0.55, -len / 2 - 0.02));
      info.exhaust = [-0.3, 0.25, -len / 2]; break;
    }
    case 'motorbike': case 'scooter': case 'bicycle': {
      const sc = type === 'scooter', bi = type === 'bicycle';
      const R = bi ? 0.34 : sc ? 0.21 : 0.3; const zF = len / 2 - R - 0.05, zR = -len / 2 + R + 0.05;
      if (bi) {
        const fr = { m: 1, r: 0.35, mt: 0.5, cc: 0.5 };
        const bb = [0, 0.32, -0.05], seat = [0, 0.82, -0.25], head = [0, 0.85, zF - 0.15];
        tube(T, B, bb, seat, 0.02, fr); tube(T, B, bb, head, 0.022, fr); tube(T, B, seat, head, 0.02, fr); tube(T, B, bb, [0, R, zR], 0.015, fr); tube(T, B, seat, [0, R, zR], 0.015, fr);
        tube(T, B, head, [0, R, zF], 0.018, P.chrome); tube(T, B, [-0.28, 1.0, zF - 0.2], [0.28, 1.0, zF - 0.2], 0.014, P.chrome); tube(T, B, head, [0, 1.0, zF - 0.2], 0.016, P.chrome);
        B.add(rbox(T, 0.12, 0.05, 0.24, 0.02), P.black, B.mat(0, 0.86, -0.27));
        if (B.lod === 0) B.add(new T.BoxGeometry(0.36, 0.08, 0.28), { c: '#6b4a2b', r: 0.85 }, B.mat(0, R + 0.32, zR)); // rear carrier with a cloth bundle
        figure(T, B, 0, 0.8, -0.22, { reach: 0.55, handY: 0.2, handW: 0.27, lean: 0.35, maxLod: 1, legs: true, legC: '#ece6da', topi: '#f8fafc' });
      } else {
        const fr = P.paint;
        if (sc) {
          B.add(warp(rbox(T, 0.42, 0.75, 0.24, 0.1), (x, y, z) => [x * (1 - Math.max(0, y) * 0.5), y, z - Math.max(0, y) * 0.25]), fr, B.mat(0, 0.6, zF - 0.25));
          B.add(rbox(T, 0.34, 0.08, 0.6, 0.04), P.black, B.mat(0, 0.3, -0.05));
          B.add(rbox(T, 0.44, 0.38, 0.75, 0.16), fr, B.mat(0, 0.5, zR + 0.25));
          B.add(rbox(T, 0.3, 0.1, 0.55, 0.05), P.black, B.mat(0, 0.75, zR + 0.3));
          tube(T, B, [0, 0.5, zF - 0.05], [0, 1.0, zF - 0.25], 0.03, P.steel); tube(T, B, [-0.3, 1.02, zF - 0.27], [0.3, 1.02, zF - 0.27], 0.016, P.chrome);
        } else {
          tube(T, B, [0, 0.45, zR + 0.2], [0, 0.95, zF - 0.25], 0.035, P.black); tube(T, B, [0, 0.45, zR + 0.2], [0, 0.88, zR + 0.15], 0.03, P.black);
          B.add(warp(rbox(T, 0.3, 0.2, 0.48, 0.09), (x, y, z) => [x * (z > 0 ? 1 : 0.8), y, z]), fr, B.mat(0, 0.92, 0.05));
          B.add(rbox(T, 0.26, 0.09, 0.55, 0.04), P.black, B.mat(0, 0.86, -0.38));
          B.add(rbox(T, 0.26, 0.28, 0.34, 0.05), P.steel, B.mat(0, 0.45, 0.05));
          tube(T, B, [0.12, 0.35, 0.0], [0.15, 0.4, -0.75], 0.035, P.chrome);
          tube(T, B, [0, R, zF], [0, 1.0, zF - 0.2], 0.025, P.chrome); tube(T, B, [-0.33, 1.05, zF - 0.22], [0.33, 1.05, zF - 0.22], 0.016, P.chrome);
          B.add(rbox(T, 0.2, 0.06, 0.3, 0.03), P.paint, B.mat(0, R + 0.32, zR - 0.02)); // rear mudguard
        }
        figure(T, B, 0, sc ? 0.72 : 0.84, sc ? -0.2 : -0.28, { reach: 0.6, handY: sc ? 0.2 : 0.15, handW: 0.3, lean: 0.25, maxLod: 1, helmet: true, legs: true, legC: '#2f3440' });
        B.add(new T.CylinderGeometry(0.08, 0.08, 0.06, 10), L('head', '#fff7e8'), B.mat(0, sc ? 0.9 : 0.95, zF - (sc ? 0.12 : 0.15), Math.PI / 2));
        B.add(new T.BoxGeometry(0.1, 0.05, 0.03), L('tail', '#ff1a1a'), B.mat(0, sc ? 0.72 : 0.72, -len / 2 + 0.02));
        for (const s of [-1, 1]) { B.add(new T.BoxGeometry(0.05, 0.04, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * 0.15, 0.95, zF - 0.18)); B.add(new T.BoxGeometry(0.05, 0.04, 0.04), L(s > 0 ? 'indL' : 'indR', '#ffa21a'), B.mat(s * 0.12, 0.7, -len / 2 + 0.05)); }
        for (const s of [-1, 1]) { tube(T, B, [s * 0.28, 1.05, zF - 0.22], [s * 0.3, 1.25, zF - 0.24], 0.008, P.chrome, 3); B.add(new T.CylinderGeometry(0.04, 0.04, 0.015, 8), P.chrome, B.mat(s * 0.3, 1.27, zF - 0.24, Math.PI / 2)); }
        B.add(new T.BoxGeometry(0.22, 0.08, 0.012), { uv: 'plate' + (sc ? 2 : 4), r: 0.4, dirt: false }, B.mat(0, 0.55, -len / 2 + 0.02));
        info.exhaust = sc ? [0.15, 0.25, -len / 2 + 0.2] : [0.15, 0.4, -len / 2 + 0.15];
      }
      info.wheels.push({ x: 0, y: R, z: zF, r: R, w: bi ? 0.05 : 0.1, steer: true }, { x: 0, y: R, z: zR, r: R, w: bi ? 0.05 : 0.11, steer: false });
      break;
    }
    case 'tonga': {
      const R = 0.68, zA = -1.3;
      B.add(new T.BoxGeometry(1.35, 0.08, 1.7), P.wood, B.mat(0, 1.0, -1.25));
      for (const s of [-1, 1]) { B.add(new T.BoxGeometry(0.04, 0.3, 1.7), { uv: 'tongaPanel', r: 0.6 }, B.mat(s * 0.68, 1.15, -1.25)); }
      B.add(rbox(T, 1.2, 0.14, 0.5, 0.05), { m: 2, r: 0.85, dirt: false }, B.mat(0, 1.12, -0.75)); B.add(rbox(T, 1.2, 0.14, 0.5, 0.05), { m: 2, r: 0.85, dirt: false }, B.mat(0, 1.12, -1.75));
      B.add(rbox(T, 1.2, 0.4, 0.08, 0.04), P.wood, B.mat(0, 1.35, -1.25));
      // shafts to the horse
      for (const s of [-1, 1]) tube(T, B, [s * 0.55, 1.02, -0.4], [s * 0.42, 1.05, 1.9], 0.03, P.wood);
      // canopy on brass posts, with a fringe
      for (const s of [-1, 1]) for (const zz of [-0.55, -1.95]) tube(T, B, [s * 0.6, 1.0, zz], [s * 0.6, 2.25, zz], 0.022, { c: '#c9a227', r: 0.3, mt: 0.9 });
      B.add(warp(rbox(T, 1.42, 0.08, 1.7, 0.03, 4), (x, y, z) => [x, y + Math.cos(x * 2.0) * 0.07, z]), { m: 2, r: 0.9, dirt: false }, B.mat(0, 2.3, -1.25));
      if (B.lod === 0) for (const s of [-1, 1]) for (let i = 0; i < 12; i++) B.add(new T.BoxGeometry(0.012, 0.12, 0.08), { c: ['#d7263d', '#f9f871', '#1b998b'][i % 3], r: 0.6, dirt: false }, B.mat(s * 0.72, 2.18, -2.05 + i * 0.145));
      figure(T, B, 0, 1.1, -0.55, { reach: 0.5, handY: 0.25, handW: 0.15, maxLod: 1, topi: '#9b1b30', fixed: '#e8dcc4' });
      figure(T, B, -0.3, 1.1, -1.75, { arms: false, maxLod: 0 }); figure(T, B, 0.3, 1.1, -1.75, { arms: false, maxLod: 0, fixed: '#9f1239' });
      B.add(new T.BoxGeometry(0.1, 0.08, 0.03), L('reflector', '#ff1a1a'), B.mat(0.55, 0.95, -2.12)); B.add(new T.BoxGeometry(0.1, 0.08, 0.03), L('reflector', '#ff1a1a'), B.mat(-0.55, 0.95, -2.12));
      B.add(new T.SphereGeometry(0.06, 8, 6), L('marker', '#ffd8a0'), B.mat(0.62, 1.6, -0.5));
      info.wheels.push({ x: 0.75, y: R, z: zA, r: R, w: 0.07, steer: false, spoked: true }, { x: -0.75, y: R, z: zA, r: R, w: 0.07, steer: false, spoked: true });
      info.horse = { z: 1.35 };
      break;
    }
  }
  return { B, info };
}

/* ------------------------------------------------------------------ merging */
function mergeList(T, list) {
  if (!list.length) return null;
  const names = Object.keys(list[0].attributes);
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const out = new T.BufferGeometry();
  for (const name of names) {
    const size = list[0].attributes[name].itemSize; const arr = new Float32Array(n * size); let o = 0;
    for (const g of list) { const a = g.attributes[name]; if (a) arr.set(a.array, o); o += g.attributes.position.count * size; }
    out.setAttribute(name, new T.BufferAttribute(arr, size));
  }
  for (const g of list) g.dispose();
  out.computeBoundingSphere();
  return out;
}

/* wheel: tyre (with tread blocks) + rim with spokes + hub; radius 1, width 1 along X */
function wheelGeometry(T, lod, spoked) {
  const B = makeBuilder(T, 0);
  const seg = lod === 0 ? 22 : 12;
  const tyre = new T.TorusGeometry(0.78, 0.22, lod === 0 ? 8 : 5, seg); tyre.scale(1, 1, 2.0);
  if (lod === 0) warp(tyre, (x, y, z) => { const a = Math.atan2(y, x), r = Math.hypot(x, y); const tread = r > 0.9 ? (Math.sin(a * 22) > 0.3 ? 0.03 : 0) : 0; const k = (r + tread) / (r || 1); return [x * k, y * k, z]; });
  B.add(tyre, P.rubber, B.mat(0, 0, 0, 0, Math.PI / 2, 0));
  if (spoked) {
    B.add(new T.TorusGeometry(0.8, 0.05, 4, seg), P.wood, B.mat(0, 0, 0, 0, Math.PI / 2, 0));
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; tube(T, B, [0, 0, 0], [0, Math.sin(a) * 0.78, Math.cos(a) * 0.78], 0.025, P.wood, 4); }
    B.add(new T.CylinderGeometry(0.12, 0.12, 0.5, 8), P.wood, B.mat(0, 0, 0, 0, 0, Math.PI / 2));
  } else {
    B.add(new T.CylinderGeometry(0.62, 0.62, 0.5, seg), { c: '#9aa1a8', r: 0.3, mt: 0.9 }, B.mat(0.02, 0, 0, 0, 0, Math.PI / 2));
    if (lod === 0) for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; B.add(new T.BoxGeometry(0.06, 0.12, 0.5), P.black, B.mat(0.27, Math.sin(a) * 0.38, Math.cos(a) * 0.38, a, 0, 0)); }
    B.add(new T.CylinderGeometry(0.16, 0.16, 0.56, 8), P.chrome, B.mat(0.02, 0, 0, 0, 0, Math.PI / 2));
  }
  return mergeList(T, B.body);
}
function wiperGeometry(T) { const B = makeBuilder(T, 0); B.add(new T.BoxGeometry(0.02, 1, 0.015), P.black, B.mat(0, 0.5, 0)); B.add(new T.BoxGeometry(0.03, 0.9, 0.025), P.rubber, B.mat(0.012, 0.55, 0.012)); return mergeList(T, B.body); }
/* horse with leg ids (aLeg: 0 body, 1..4 legs) for the trot shader. Faces +Z, hooves at y = 0. */
function horseGeometry(T, lod) {
  const B = makeBuilder(T, lod); const seg = lod === 0 ? 10 : 6;
  const coat = { c: '#6b4226', r: 0.65, dirt: false }, dark = { c: '#2a1a10', r: 0.7, dirt: false };
  const parts = [];
  const push = (g, o, m, leg) => { const before = B.body.length; B.add(g, o, m); for (let i = before; i < B.body.length; i++) { const n = B.body[i].attributes.position.count; B.body[i].setAttribute('aLeg', new T.BufferAttribute(new Float32Array(n).fill(leg), 1)); } };
  push(new T.SphereGeometry(0.5, seg, seg - 2), coat, B.mat(0, 1.25, 0, 0, 0, 0, 0.62, 0.68, 1.35), 0);
  push(new T.CylinderGeometry(0.17, 0.26, 0.85, seg), coat, B.mat(0, 1.6, 0.68, -0.75), 0);
  push(new T.SphereGeometry(0.2, seg, seg - 2), coat, B.mat(0, 1.88, 1.05, -0.3, 0, 0, 0.75, 0.75, 1.45), 0);
  push(new T.BoxGeometry(0.05, 0.4, 0.5), dark, B.mat(0, 1.8, 0.66, -0.75), 0); // mane
  for (const s of [-1, 1]) push(new T.ConeGeometry(0.045, 0.14, 5), coat, B.mat(s * 0.08, 2.02, 0.92), 0);
  push(new T.CylinderGeometry(0.05, 0.02, 0.6, 5), dark, B.mat(0, 1.05, -0.78, 0.5), 0); // tail
  // harness + plume (traditional decoration, no whip)
  push(new T.TorusGeometry(0.36, 0.04, 5, 12), { c: '#7a1d2a', r: 0.6 }, B.mat(0, 1.42, 0.42, 0.9), 0);
  push(new T.ConeGeometry(0.06, 0.3, 6), { c: '#d7263d', r: 0.6 }, B.mat(0, 2.2, 0.85), 0);
  const legs = [[0.17, 0.48, 1], [-0.17, 0.48, 2], [0.17, -0.48, 3], [-0.17, -0.48, 4]];
  for (const [x, z, id] of legs) { push(new T.CylinderGeometry(0.07, 0.05, 1.0, 6), coat, B.mat(x, 0.55, z), id); push(new T.CylinderGeometry(0.06, 0.065, 0.1, 6), dark, B.mat(x, 0.05, z), id); }
  return mergeList(T, B.body);
}

/* ------------------------------------------------------------------ materials */
function bodyMaterial(T, atlas, globals, opts = {}) {
  const m = new T.MeshPhysicalMaterial({ vertexColors: true, map: atlas || null, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.06, transparent: !!opts.glass, opacity: opts.glass ? 0.5 : 1, depthWrite: !opts.glass });
  const uWet = (globals && globals.uWet) || { value: 0 };
  const uTime = (globals && globals.uTime) || { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uTrWet = uWet;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aMat; attribute float aDirt; attribute vec3 aPaint; attribute vec3 aCloth; attribute vec4 aInst;
${opts.horse ? 'attribute float aLeg;' : ''}
varying vec4 vMat; varying float vDirt; varying vec3 vWPos;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
vMat = aMat;
#ifdef USE_INSTANCING
  if (aMat.w > 0.5 && aMat.w < 1.5) vColor.rgb *= aPaint; else if (aMat.w > 1.5) vColor.rgb *= aCloth;
  vDirt = aDirt * aInst.x;
#else
  vDirt = 0.0;
#endif`)
      .replace('#include <begin_vertex>', opts.horse ? `#include <begin_vertex>
#ifdef USE_INSTANCING
if (aLeg > 0.5) { float ph = aInst.z + (aLeg < 2.5 ? 0.0 : 3.14159) + (mod(aLeg, 2.0) < 0.5 ? 3.14159 : 0.0); float sw = sin(ph) * 0.45 * aInst.w; float hip = 1.05; float dy = transformed.y - hip; transformed.z += dy * sin(sw); transformed.y = hip + dy * cos(sw); }
#endif` : '#include <begin_vertex>')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vWPos = (modelMatrix * ${'vec4(transformed, 1.0)'}).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTrWet; varying vec4 vMat; varying float vDirt; varying vec3 vWPos;
float vhash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.25, 0.19), clamp(vDirt * (0.6 + 0.4 * vhash(floor(vWPos * 9.0))), 0.0, 0.85));
if (vMat.w > 0.5 && vMat.w < 1.5) { float fl = vhash(floor(vWPos * 260.0)); diffuseColor.rgb += step(0.985, fl) * 0.22 * vMat.z; }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(vMat.x * mix(1.0, 0.55, uTrWet) + vDirt * 0.4, 0.04, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vMat.y;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= vMat.z * (1.0 - vDirt);
#endif`);
  };
  m.customProgramCacheKey = () => 'zehn-vehicle-' + (opts.glass ? 'g' : opts.horse ? 'h' : 'b');
  return m;
}
function lampMaterial(T, atlas) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, map: atlas || null, roughness: 0.18, metalness: 0, emissive: new T.Color('#ffffff') });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aLamp; attribute vec4 aLight; attribute vec4 aMat; attribute float aDirt; varying float vLampI;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
#ifdef USE_INSTANCING
  float on = aLight.x, br = aLight.y; float I = 0.0;
  if (aLamp < 0.5) I = on > 0.5 ? 3.2 : 0.12;
  else if (aLamp < 1.5) I = (on > 0.5 ? 1.1 : 0.08) + br * 3.0;
  else if (aLamp < 2.5) I = aLight.z * 3.5;
  else if (aLamp < 3.5) I = aLight.w * 3.5;
  else if (aLamp < 4.5) I = aLight.z * 6.0;
  else if (aLamp < 5.5) I = aLight.w * 6.0;
  else if (aLamp < 6.5) I = on > 0.5 ? 2.2 : 0.15;
  else if (aLamp < 7.5) I = 1.6;
  else I = on > 0.5 ? 0.6 : 0.05;
  vLampI = I;
#else
  vLampI = 0.3;
#endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vLampI;`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = diffuseColor.rgb * vLampI;`);
  };
  m.customProgramCacheKey = () => 'zehn-vehicle-lamp';
  return m;
}

/** Build every type at every LOD. */
function buildVehicleLibrary(THREE_, opts = {}) {
  const T = THREE_ || require('three');
  const atlas = paintAtlas(T);
  const globals = opts.globals || null;
  const types = {};
  for (const type of Object.keys(TYPES)) {
    const lods = [];
    let info = null;
    for (let lod = 0; lod < 3; lod++) {
      const { B, info: inf } = buildType(T, type, lod);
      if (lod === 0) info = inf;
      lods.push({ body: mergeList(T, B.body), lamps: mergeList(T, B.lamps), glass: mergeList(T, B.glass) });
    }
    types[type] = Object.assign({ lods }, info);
  }
  const mats = { body: bodyMaterial(T, atlas, globals), glass: bodyMaterial(T, atlas, globals, { glass: true }), lamp: lampMaterial(T, atlas), horse: bodyMaterial(T, atlas, globals, { horse: true }) };
  mats.glass.color.set('#9fb6bd'); mats.glass.roughness = 1; mats.glass.side = T.FrontSide;
  const wheel = [wheelGeometry(T, 0, false), wheelGeometry(T, 1, false)];
  const spoked = wheelGeometry(T, 0, true);
  const wiper = wiperGeometry(T);
  const horse = [horseGeometry(T, 0), horseGeometry(T, 1)];
  const glow = glowTexture(T);
  return {
    types, mats, atlas, wheel, spoked, wiper, horse, glow, LAMP,
    dispose() {
      for (const t of Object.values(types)) for (const l of t.lods) for (const g of [l.body, l.lamps, l.glass]) if (g) g.dispose();
      for (const g of [...wheel, spoked, wiper, ...horse]) if (g) g.dispose();
      for (const m of Object.values(mats)) m.dispose();
      if (atlas) atlas.dispose(); if (glow) glow.dispose();
    },
  };
}

module.exports = { buildVehicleLibrary, REG, PLATES, LAMP, makeBuilder, rbox, mergeList, bodyMaterial, P_PRESETS: P, tube };
