'use strict';
/**
 * Forest Garden & Mini Zoo — "Sanctuary" (B7, WS6, R14). WORLD_API zone builder: module.exports = { id, build(kit) }.
 * Local coords, entrance toward +Z, 120 × 120 m footprint (layout.ZONES.grove). Everything procedural.
 *
 *  - Lake (~40 m) with a channel to a wetland pond: Gerstner water (src/engine/water.js), carved bank + lake bed with
 *    caustics, shore foam, rain rings, ripples (player at the shore, drone downwash, koi, waterfall plunge, animals via
 *    world.water.ripple), lilies + lotus that bob on the waves, koi under the surface, reeds and cattails.
 *  - Waterfall from a mossy rock cliff: animated sheet, spray particles, mist sprites, roar (sim.services.audio).
 *  - Fantasy-calm forest: giant ancient banyan / peepal trees (flora tree generator), willows over the water, bamboo,
 *    maples; glowing moss and mushrooms (bioluminescent at night), hanging lanterns, fireflies at dusk / night, low mist,
 *    a stone arch bridge, stone arches, a wisteria tunnel, a treehouse with an accessible ramp.
 *  - Habitats (world.habitats, WORLD coords; B6 reads them): deer meadow, walk-through netted aviary, dog garden, cat
 *    garden, petting corner, horse paddock + bridle trail loop, wetland, storm shelters, shaded benches, species boards.
 *  - Paths are level or gently ramped (no step-only access). Habitat gates are open for the player.
 * Night and weather: lanterns / moss / mushrooms / water shimmer follow engine.globals.uDaylight; waves follow the
 * global wind; rain rings follow the weather service. Contract: docs/V2_CONTRACTS.md (Habitats, Water).
 */
const W = require('../../engine/water.js');

const ID = 'grove';
const WATER_Y = 0.4;
const LAKE_C = [4, -6];
const CH_A = [-9, -5], CH_B = [-25, -3.2], CH_R = 2.6;
const POND_C = [-31.5, -3], POND_R = 6.6;
const CLIFF = { x: 4, z: -26.5 };
const LIP = { x: 4, y: 6.3, z: -23.6 };
const PLUNGE = { x: 4, z: -21.2 };
const BRIDGE_X = -15.2, BR_Z0 = -13.6, BR_Z1 = 4.0; // stone bridge across the channel (loop path, along local Z)
const onBridge = (x, z, m) => Math.abs(x - BRIDGE_X) < 1.9 + (m || 0) && z > BR_Z0 - (m || 0) && z < BR_Z1 + (m || 0);

function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function smin(a, b, k) { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h); }
function segDist(px, pz, a, b) { const vx = b[0] - a[0], vz = b[1] - a[1]; const t = clamp(((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz), 0, 1); return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t); }
/** Lake shore radius at angle th (around LAKE_C). */
function shoreR(th) { return 15 + 2.2 * Math.sin(3 * th + 0.7) + 1.3 * Math.sin(5 * th + 2) + 0.6 * Math.sin(8 * th + 4.1); }
/** Signed distance to the water body (negative = water), LOCAL coords. Approximate but smooth. */
function lakeSDF(x, z) {
  const dx = x - LAKE_C[0], dz = z - LAKE_C[1]; const th = Math.atan2(dz, dx);
  const main = (Math.hypot(dx, dz) - shoreR(th)) * 0.9;
  const ch = segDist(x, z, CH_A, CH_B) - (CH_R + 0.4 * Math.sin(x * 0.7));
  const pth = Math.atan2(z - POND_C[1], x - POND_C[0]);
  const pond = Math.hypot(x - POND_C[0], z - POND_C[1]) - (POND_R + 0.9 * Math.sin(3 * pth + 1.3));
  return smin(smin(main, ch, 2.5), pond, 2.5);
}
/** Loop path radius around the lake (shore + 5.5 m, pushed back behind the waterfall cliff). */
function loopR(th) { const back = Math.exp(-Math.pow((th + Math.PI / 2) / 0.55, 2)); return shoreR(th) + 5.5 + back * 9.5; }

function build(kit) {
  const THREE = kit.THREE || require('three');
  const U8 = kit.util || {};
  const sim = kit.sim || {}; const engine = kit.engine || null;
  const tier = kit.tier || 'medium'; const TN = { low: 0, medium: 1, high: 2, ultra: 3 }[tier]; const T = TN == null ? 1 : TN;
  const group = kit.group; const detail = kit.detail || group;
  const world = (sim.services && sim.services.world) || null;
  const G = (engine && engine.globals) || {};
  const gl = (k, v) => G[k] || { value: v };
  const yaw = kit.zone && kit.zone.yaw != null ? kit.zone.yaw : 0;
  const rnd = mulberry(0x6a7e11);
  const rr = (a, b) => a + (b - a) * rnd();
  const owned = []; const own = (o) => { owned.push(o); return o; };
  const std = (o) => (U8.stdMat ? U8.stdMat(o) : own(new THREE.MeshStandardMaterial(o)));
  const vcm = (name, extra) => { try { return U8.vc ? U8.vc(name, extra) : std(Object.assign({ vertexColors: true, roughness: 0.85 }, extra || {})); } catch (e) { return std({ vertexColors: true, roughness: 0.85 }); } };
  const GB = U8.GeoBuilder;
  const updaters = [];
  const glowMats = []; // {u: uniform, day, night}
  const U_GLOW_LANTERN = { value: 0 }, U_GLOW_MUSH = { value: 0 }, U_GLOW_MOSS = { value: 0 };
  const toW = (x, z) => { const v = kit.toWorld([x, 0, z]); return [v.x, v.z]; };
  const fromW = (x, z) => { const dx = x - kit.zone.center.x, dz = z - kit.zone.center.z; const c = Math.cos(yaw), s = Math.sin(yaw); return [dx * c - dz * s, dx * s + dz * c]; };
  const canvasTex = (w, h, draw, o) => (U8.canvasTex ? U8.canvasTex(w, h, draw, o) : null);

  /* ================================================================ layout data (local) */
  const habitats = {
    deerMeadow: { c: [36, -25], r: 12 },
    aviary: { c: [-35, 25], r: 9 },
    dogGarden: { c: [35, 21], w: 16, d: 13 },
    catGarden: { c: [36, 41], w: 12, d: 9 },
    petting: { c: [-17, 41], w: 10, d: 8 },
    paddock: { c: [-31, -38], w: 22, d: 15 },
  };
  const shelters = [[31, 3], [-25, 13], [-9, -42]];
  const treehouse = { x: 17, z: 30 };
  const giants = [
    { x: -47, z: 6, sp: 'banyan', s: 1.55 }, { x: 47, z: 4, sp: 'peepal', s: 1.75 }, { x: 18, z: -42, sp: 'banyan', s: 1.45 },
    { x: -48, z: 47, sp: 'peepal', s: 1.6 }, { x: 50, z: 53, sp: 'banyan', s: 1.3 }, { x: treehouse.x, z: treehouse.z, sp: 'banyan', s: 1.25 },
    { x: -50, z: -16, sp: 'peepal', s: 1.5 }, { x: 52, z: -48, sp: 'peepal', s: 1.4 },
  ];
  // structures footprint (for ground-cover exclusion): [x, z, halfW, halfD]
  const blocks = [];
  const block = (x, z, hw, hd) => blocks.push([x, z, hw, hd]);
  block(habitats.aviary.c[0], habitats.aviary.c[1], 9.5, 9.5); block(treehouse.x, treehouse.z, 6, 6);
  for (const s of shelters) block(s[0], s[1], 3.4, 3.4);

  /* ================================================================ paths (polylines, local) */
  const paths = []; // {pts, w, kind}
  const loop = []; for (let i = 0; i <= 96; i++) { const th = (i / 96) * Math.PI * 2; const r = loopR(th); loop.push([LAKE_C[0] + Math.cos(th) * r, LAKE_C[1] + Math.sin(th) * r]); }
  paths.push({ pts: loop, w: 3, kind: 'stone' });
  const spine = [[0, 60], [0, 46], [0, 30], [0, LAKE_C[1] + loopR(Math.PI / 2) - 0.5]];
  paths.push({ pts: spine, w: 3.6, kind: 'stone' });
  const branch = (pts, w) => paths.push({ pts, w: w || 2.4, kind: 'gravel' });
  branch([[0, 44], [-8, 43], [habitats.petting.c[0] + 5.5, habitats.petting.c[1]]]);
  branch([[0, 36], [-14, 33], [-24, 28], [habitats.aviary.c[0] + 9.5, habitats.aviary.c[1]]]);
  branch([[0, 40], [9, 38], [treehouse.x - 2, treehouse.z + 6]]);
  branch([[treehouse.x - 2, treehouse.z + 6], [26, 36], [habitats.catGarden.c[0] - 6.5, habitats.catGarden.c[1]]]);
  branch([[0, 26], [14, 22], [habitats.dogGarden.c[0] - 8.5, habitats.dogGarden.c[1]]]);
  branch([[loop[0][0], loop[0][1]], [habitats.deerMeadow.c[0] - 3, habitats.deerMeadow.c[1] + 12.5]]);
  branch([[loop[60][0], loop[60][1]], [-24, -30], [habitats.paddock.c[0] + 4, habitats.paddock.c[1] + 7.5]]);
  branch([[-22, 9], [-25, 13]]); branch([[25.5, -1], [31, 3]]);
  const wetDeck = [[POND_C[0] + 2, POND_C[1] + 9.5], [POND_C[0] + 1, POND_C[1] + 6.2]];
  branch([[loop[39][0], loop[39][1]], [-24, 8], wetDeck[0]]);
  // bridle trail (closed loop through the back meadows, joins the lake loop behind the cliff)
  const trail = [[-21, -22], [-45, -24], [-52, -36], [-46, -52], [-20, -53], [6, -52], [30, -50], [50, -42], [53, -26], [49, -10], [27, -12]];
  for (let i = 4; i <= 44; i += 4) { const th = -(i / 48) * Math.PI; const r = loopR(th); trail.push([LAKE_C[0] + Math.cos(th) * r, LAKE_C[1] + Math.sin(th) * r]); }
  paths.push({ pts: trail.slice(0, 11), w: 3.2, kind: 'dirt' });

  function distToPaths(x, z) { let d = 1e9; for (const p of paths) for (let i = 0; i < p.pts.length - 1; i++) d = Math.min(d, segDist(x, z, p.pts[i], p.pts[i + 1]) - p.w / 2); return d; }
  function inBlock(x, z, m) { for (const b of blocks) if (Math.abs(x - b[0]) < b[2] + m && Math.abs(z - b[1]) < b[3] + m) return true; return false; }
  function inGrove(x, z, m) { return Math.abs(x) < 57 - (m || 0) && Math.abs(z) < 57 - (m || 0); }

  /* ================================================================ shared textures (one card atlas: 4 × 2 cells) */
  const ATL = { grass: 0, reed: 1, fern: 2, flowers: 3, wisteria: 4, ivy: 5, net: 6, mist: 7 };
  const atlas = canvasTex(1024, 512, (g, w, h) => {
    const cw = w / 4, ch = h / 2; const r = mulberry(99);
    const cell = (k) => [(k % 4) * cw, Math.floor(k / 4) * ch];
    g.clearRect(0, 0, w, h);
    // grass tuft
    { const [ox, oy] = cell(0); for (let i = 0; i < 70; i++) { const x = ox + 10 + r() * (cw - 20), hgt = ch * (0.45 + r() * 0.5); const lean = (r() - 0.5) * 50; const gcol = `hsl(${78 + r() * 30},${45 + r() * 25}%,${22 + r() * 22}%)`; g.strokeStyle = gcol; g.lineWidth = 2 + r() * 3; g.beginPath(); g.moveTo(x, oy + ch); g.quadraticCurveTo(x + lean * 0.3, oy + ch - hgt * 0.6, x + lean, oy + ch - hgt); g.stroke(); } }
    // reeds + cattails
    { const [ox, oy] = cell(1); for (let i = 0; i < 34; i++) { const x = ox + 8 + r() * (cw - 16), hgt = ch * (0.6 + r() * 0.38); const lean = (r() - 0.5) * 24; g.strokeStyle = `hsl(${70 + r() * 25},${35 + r() * 20}%,${26 + r() * 16}%)`; g.lineWidth = 2 + r() * 2; g.beginPath(); g.moveTo(x, oy + ch); g.quadraticCurveTo(x, oy + ch - hgt * 0.5, x + lean, oy + ch - hgt); g.stroke(); if (r() < 0.3) { g.fillStyle = '#5a3a22'; g.beginPath(); g.ellipse(x + lean * 0.85, oy + ch - hgt * 0.86, 4, 16, 0, 0, 7); g.fill(); } } }
    // fern
    { const [ox, oy] = cell(2); for (let f = 0; f < 7; f++) { const a = -Math.PI / 2 + (f - 3) * 0.32; const L = ch * (0.6 + r() * 0.3); const bx = ox + cw / 2, by = oy + ch; g.strokeStyle = '#2f5a24'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by); const ex = bx + Math.cos(a) * L, ey = by + Math.sin(a) * L; g.lineTo(ex, ey); g.stroke(); for (let k = 2; k < 22; k++) { const t = k / 22; const px = bx + (ex - bx) * t, py = by + (ey - by) * t; const lw = (1 - t) * 26 + 4; g.fillStyle = `hsl(${100 + r() * 20},45%,${24 + t * 14}%)`; for (const sgn of [-1, 1]) { g.beginPath(); g.ellipse(px + Math.cos(a + sgn * 1.25) * lw * 0.5, py + Math.sin(a + sgn * 1.25) * lw * 0.5, lw * 0.5, 3.4, a + sgn * 1.25, 0, 7); g.fill(); } } } }
    // wildflowers (on grass)
    { const [ox, oy] = cell(3); for (let i = 0; i < 40; i++) { const x = ox + 8 + r() * (cw - 16), hgt = ch * (0.3 + r() * 0.5); g.strokeStyle = '#3f6a2a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, oy + ch); g.lineTo(x + (r() - 0.5) * 10, oy + ch - hgt); g.stroke(); } const cols = ['#f2d14b', '#ffffff', '#c86fd6', '#5b8ff0', '#f28a4b', '#f5a3c0']; for (let i = 0; i < 26; i++) { const x = ox + 10 + r() * (cw - 20), y = oy + ch * (0.2 + r() * 0.5); g.fillStyle = cols[i % cols.length]; for (let p = 0; p < 5; p++) { const a = p * 1.256; g.beginPath(); g.ellipse(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 5, 3, a, 0, 7); g.fill(); } g.fillStyle = '#f7c531'; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); } }
    // wisteria raceme (hangs from the top of the cell)
    { const [ox, oy] = cell(4); for (let k = 0; k < 5; k++) { const cx = ox + cw * (0.15 + k * 0.175), L = ch * (0.55 + r() * 0.4); g.strokeStyle = '#4a5a2a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, oy); g.lineTo(cx, oy + L); g.stroke(); for (let i = 0; i < 46; i++) { const t = i / 46; const y = oy + 6 + t * L; const sp = (1 - t) * 20 + 3; const x = cx + (r() - 0.5) * sp * 2; g.fillStyle = `hsl(${268 + r() * 18 - t * 8},${50 + r() * 20}%,${48 + t * 30 + r() * 8}%)`; g.beginPath(); g.ellipse(x, y, 4.5 - t * 1.5, 3.4, r() * 3, 0, 7); g.fill(); } } }
    // ivy / vine curtain
    { const [ox, oy] = cell(5); for (let k = 0; k < 9; k++) { const cx = ox + 8 + k * (cw - 16) / 8; let x = cx; for (let y = oy; y < oy + ch * (0.5 + r() * 0.5); y += 7) { x += (r() - 0.5) * 6; g.fillStyle = `hsl(${95 + r() * 30},${40 + r() * 20}%,${20 + r() * 18}%)`; g.beginPath(); g.ellipse(x + (r() - 0.5) * 8, y, 6, 4, r() * 3, 0, 7); g.fill(); } } }
    // aviary net (fine diamond mesh)
    { const [ox, oy] = cell(6); g.strokeStyle = 'rgba(40,44,40,0.9)'; g.lineWidth = 1.4; for (let i = -16; i < 32; i++) { g.beginPath(); g.moveTo(ox + i * 16, oy); g.lineTo(ox + i * 16 + ch, oy + ch); g.stroke(); g.beginPath(); g.moveTo(ox + i * 16 + ch, oy); g.lineTo(ox + i * 16, oy + ch); g.stroke(); } g.clearRect(ox + cw, oy, 2, ch); }
    // mist puff (soft radial, alpha)
    { const [ox, oy] = cell(7); const gr = g.createRadialGradient(ox + cw / 2, oy + ch / 2, 2, ox + cw / 2, oy + ch / 2, cw / 2); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(ox, oy, cw, ch); }
  });
  if (atlas) { atlas.anisotropy = 4; atlas.generateMipmaps = true; }
  const cellUV = (k) => [(k % 4) / 4, 1 - (Math.floor(k / 4) + 1) / 2, 0.25, 0.5];
  function cardGeo(k, w, h, planes, hang) {
    const [u0, v0, du, dv] = cellUV(k); const pos = [], uv = [], nrm = [], idx = [];
    for (let p = 0; p < planes; p++) {
      const a = (p / planes) * Math.PI; const cx = Math.cos(a) * w / 2, cz = Math.sin(a) * w / 2; const b = pos.length / 3;
      const y0 = hang ? -h : 0, y1 = hang ? 0 : h;
      pos.push(-cx, y0, -cz, cx, y0, cz, cx, y1, cz, -cx, y1, -cz);
      uv.push(u0 + 0.004, v0 + 0.004, u0 + du - 0.004, v0 + 0.004, u0 + du - 0.004, v0 + dv - 0.004, u0 + 0.004, v0 + dv - 0.004);
      for (let i = 0; i < 4; i++) nrm.push(0, 1, 0);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return own(g);
  }
  /** Wind sway in the grove-local frame (instance offsets after the instance transform). */
  function swayPatch(mat, amp, hScale, key, hang) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = gl('uTime', 0); sh.uniforms.uWindDir = gl('uWindDir', new THREE.Vector2(1, 0)); sh.uniforms.uWindSpeed = gl('uWindSpeed', 2); sh.uniforms.uGust = gl('uGust', 0); sh.uniforms.uYaw = { value: yaw };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWindDir; uniform float uWindSpeed; uniform float uGust; uniform float uYaw;')
        .replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition; vec3 ip = vec3(instanceMatrix[3]);
#else
  vec3 ip = vec3(0.0);
#endif
float ph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
float hw = clamp(${hang ? '-' : ''}position.y * ${hScale.toFixed(3)}, 0.0, 1.0); hw *= hw;
float cy = cos(uYaw), sy = sin(uYaw); vec2 wd = vec2(uWindDir.x * cy - uWindDir.y * sy, uWindDir.x * sy + uWindDir.y * cy);
float wa = ${amp.toFixed(3)} * (0.35 + uWindSpeed * 0.09 + uGust * 0.7);
float trav = sin(dot(ip.xz, wd) * 0.35 - uTime * 1.9) * 0.5 + 0.5;
vec2 off = wd * wa * (0.55 + 0.45 * sin(uTime * 2.3 + ph)) * (0.6 + 0.6 * trav) + vec2(sin(uTime * 1.7 + ph), cos(uTime * 1.3 + ph * 1.3)) * wa * 0.3;
mvPosition.xz += off * hw;
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`);
      // cards are lit like the ground they grow from (no dark back faces)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.15, 1.0, 0.1, 0.0)).xyz);');
    };
    mat.customProgramCacheKey = () => 'grove-sway-' + key;
    return mat;
  }
  const cardMat = (key, amp, hs, hang, extra) => swayPatch(std(Object.assign({ map: atlas, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 }, extra || {})), amp, hs, key, hang);
  function glowPatch(mat, uni, key, teal) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = uni;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_COLOR
  totalEmissiveRadiance += mix(vColor.rgb, vec3(0.25, 0.95, 0.85), ${teal.toFixed(2)}) * uGlow;
#endif`);
    };
    mat.customProgramCacheKey = () => 'grove-glow-' + key;
    return mat;
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color();
  function inst(geo, mat, list, opt) {
    opt = opt || {}; if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length); im.name = 'grove:' + (opt.name || 'inst');
    list.forEach((o, i) => { E.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); Q.setFromEuler(E); M4.compose(V.set(o.x, o.y || 0, o.z), Q, S.set(o.sx || o.s || 1, o.sy || o.s || 1, o.sz || o.s || 1)); im.setMatrixAt(i, M4); if (o.c != null) { COL.set(o.c); if (o.k) COL.multiplyScalar(o.k); im.setColorAt(i, COL); } });
    im.castShadow = !!opt.cast; im.receiveShadow = opt.receive !== false; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    (opt.parent || group).add(im); return im;
  }

  /* ================================================================ materials */
  // flagstone texture (irregular pavers, mortar joints, lichen speckle) — paths, arches, bridge, piers
  const flagTex = canvasTex(256, 256, (g, w, h) => {
    const r = mulberry(707); g.fillStyle = '#8d8578'; g.fillRect(0, 0, w, h);
    const rows = 4; let y = 0;
    for (let j = 0; j < rows; j++) { const rh = h / rows; let x = -r() * 40; while (x < w) { const cw = 44 + r() * 52; const v = 175 + r() * 50; g.fillStyle = `rgb(${v},${v - 8 - r() * 10},${v - 22 - r() * 12})`; g.beginPath(); const j1 = r() * 3, j2 = r() * 3; g.moveTo(x + 2 + j1, y + 2); g.lineTo(x + cw - 2, y + 2 + j2); g.lineTo(x + cw - 2 - j2, y + rh - 2); g.lineTo(x + 2, y + rh - 2 - j1); g.closePath(); g.fill(); for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '60,70,40' : '255,250,235'},${0.05 + r() * 0.12})`; g.fillRect(x + r() * cw, y + r() * rh, 2 + r() * 5, 2 + r() * 4); } x += cw; } y += rh; }
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(110,140,60,${0.08 + r() * 0.15})`; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 6, 0, 7); g.fill(); }
  }, { repeat: true });
  const stoneM = flagTex ? std({ map: flagTex, vertexColors: true, roughness: 0.88, metalness: 0 }) : std({ vertexColors: true, roughness: 0.88 }); const woodM = vcm('wood'); const metalM = vcm('metal', { roughness: 0.5 });
  const plainM = std({ vertexColors: true, roughness: 0.82, metalness: 0 });
  const roofM = std({ vertexColors: true, roughness: 0.9, metalness: 0 });

  /* ================================================================ water + bank */
  const BOX = { minX: -42, minZ: -28, size: 68 };
  let water = null;
  try {
    water = W.createWater(engine, { tier, sdf: lakeSDF, box: BOX, waterY: WATER_Y, yaw, shallow: 0x3f8c80, deep: 0x0d3a44, fieldRes: T >= 2 ? 192 : 128 });
    group.add(water.mesh);
    water.uniforms.uSpot.value.set(PLUNGE.x, PLUNGE.z, 2.2, 0.9);
  } catch (e) { if (typeof console !== 'undefined') console.warn('[grove] water failed', e); water = null; }
  // bank + lake bed heightfield (covers the ground disc inside the lake area)
  const bankH = (sd) => (sd > 2.8 ? 0.004 : sd > 0.3 ? 0.004 + 0.5 * sstep(2.8, 0.3, sd) : Math.max(0.06, 0.5 - 0.44 * sstep(0.3, -2.4, sd)));
  {
    const step = T === 0 ? 0.8 : 0.55; const n = Math.round(BOX.size / step); const pos = [], col = [], wet = [], idx = []; const vid = new Int32Array((n + 1) * (n + 1)).fill(-1); const sdv = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) sdv[j * (n + 1) + i] = lakeSDF(BOX.minX + (i / n) * BOX.size, BOX.minZ + (j / n) * BOX.size);
    const c1 = new THREE.Color(), cg = new THREE.Color(0x5f7a38), cm = new THREE.Color(0x5b4a33), cs = new THREE.Color(0xa99470), cd = new THREE.Color(0x40463a);
    const vtx = (i, j) => { const k = j * (n + 1) + i; if (vid[k] >= 0) return vid[k]; const x = BOX.minX + (i / n) * BOX.size, z = BOX.minZ + (j / n) * BOX.size; const sd = sdv[k]; const nz = Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 1.3 - x * 0.4); const y = bankH(sd) + (sd < -2.4 ? nz * 0.03 : sd < 2.6 ? nz * 0.025 : 0); vid[k] = pos.length / 3; pos.push(x, y, z); wet.push(sstep(-0.1, -0.7, sd));
      if (sd > 0.5) c1.copy(cg).lerp(cm, sstep(1.6, 0.5, sd) * 0.7); else if (sd > -0.4) c1.copy(cm).lerp(cs, sstep(0.5, -0.4, sd) * 0.6); else c1.copy(cs).lerp(cd, sstep(-0.6, -5, sd));
      const v = 0.85 + 0.3 * (0.5 + 0.5 * nz); col.push(c1.r * v, c1.g * v, c1.b * v); return vid[k]; };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * (n + 1) + i; if (Math.min(sdv[k], sdv[k + 1], sdv[k + n + 1], sdv[k + n + 2]) > 2.9) continue; const a = vtx(i, j), b = vtx(i + 1, j), c = vtx(i, j + 1), d = vtx(i + 1, j + 1); idx.push(a, c, b, b, c, d); }
    const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aWet', new THREE.Float32BufferAttribute(wet, 1)); g.setIndex(idx); g.computeVertexNormals();
    const bedMat = water ? water.bedMaterial : std({ vertexColors: true, roughness: 0.92 });
    bedMat.polygonOffset = true; bedMat.polygonOffsetFactor = -1; bedMat.polygonOffsetUnits = -2;
    const bank = new THREE.Mesh(g, bedMat); bank.name = 'grove:lakebed'; bank.receiveShadow = true; group.add(bank);
    if (water) water.bedMaterial.userData.waterY = WATER_Y;
  }
  // shore barrier (player cannot walk into the water; gap only where the bridge crosses)
  {
    const st = 1.3;
    for (let x = BOX.minX; x < BOX.minX + BOX.size; x += st) for (let z = BOX.minZ; z < BOX.minZ + BOX.size; z += st) {
      const sd = lakeSDF(x + st / 2, z + st / 2); if (sd < -0.1 || sd > 1.0) continue;
      if (onBridge(x + st / 2, z + st / 2, 0.2)) continue;
      kit.addCollider([x, 0, z], [x + st, 0.95, z + st]);
    }
  }

  /* ================================================================ paths (geometry) */
  {
    const pave = GB ? new GB({ uvScale: 0.5 }) : null, grav = GB ? new GB({ uvScale: 0.6 }) : null, edge = GB ? new GB() : null, dirt = GB ? new GB() : null;
    if (pave) {
      for (const p of paths) {
        const b = p.kind === 'stone' ? pave : p.kind === 'dirt' ? dirt : grav; const col = p.kind === 'stone' ? 0xffffff : p.kind === 'dirt' ? 0x8a6c4c : 0xc8b898;
        for (let i = 0; i < p.pts.length - 1; i++) {
          const [ax, az] = p.pts[i], [bx, bz] = p.pts[i + 1]; const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue; const ry = Math.atan2(bx - ax, bz - az);
          // skip the part of the loop that is the bridge deck
          const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (p === paths[0] && i >= 41 && i <= 53) continue;
          b.box(p.w, 0.05, L + p.w * 0.5, mx, 0.0, mz, col, ry);
          if (p.kind === 'stone') { const ox = Math.cos(ry) * (p.w / 2 + 0.12), oz = -Math.sin(ry) * (p.w / 2 + 0.12); edge.box(0.22, 0.1, L + 0.1, mx + ox, 0, mz + oz, 0x8f877a, ry); edge.box(0.22, 0.1, L + 0.1, mx - ox, 0, mz - oz, 0x8f877a, ry); }
        }
      }
      const add = (b, m) => { const ms = b.mesh(m, { cast: false }); if (ms) { ms.name = 'grove:paths'; group.add(ms); } };
      add(pave, stoneM); add(grav, plainM); add(edge, stoneM); add(dirt, plainM);
    }
  }

  /* ================================================================ rocks (instanced, 3 variants) + cliff */
  function rockGeo(seed, detailN) {
    const g = new THREE.IcosahedronGeometry(1, detailN); const p = g.attributes.position; const r = mulberry(seed); const f = [r() * 6, r() * 6, r() * 6];
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i); const n = 1 + 0.22 * Math.sin(V.x * 2.3 + f[0]) * Math.sin(V.y * 2.9 + f[1]) + 0.12 * Math.sin(V.z * 5.1 + f[2]) + 0.06 * Math.sin((V.x + V.z) * 9.0);
      V.multiplyScalar(n); V.y *= 0.72; if (V.y < -0.25) V.y = -0.25 - (V.y + 0.25) * 0.2; p.setXYZ(i, V.x, V.y, V.z);
      const moss = sstep(0.15, 0.75, V.y / n) * (0.6 + 0.4 * Math.sin(V.x * 3 + V.z * 2)); const grey = 0.42 + 0.12 * Math.sin(V.x * 7 + V.y * 5);
      col[i * 3] = grey * (1 - moss) + 0.2 * moss; col[i * 3 + 1] = grey * 0.97 * (1 - moss) + 0.36 * moss; col[i * 3 + 2] = grey * 0.92 * (1 - moss) + 0.14 * moss;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return own(g);
  }
  const rockMat = std({ vertexColors: true, roughness: 0.93, metalness: 0 });
  const rockGeos = [rockGeo(11, T >= 2 ? 3 : 2), rockGeo(23, 2), rockGeo(37, T >= 1 ? 2 : 1)];
  const rocks = [[], [], []];
  const addRock = (x, y, z, s, sy, ry, c) => rocks[(rocks[0].length + rocks[1].length + rocks[2].length) % 3].push({ x, y, z, sx: s * rr(0.85, 1.2), sy: s * (sy || 1), sz: s * rr(0.85, 1.2), ry: ry == null ? rr(0, 6.28) : ry, c: c || 0xffffff });
  // cliff: stacked boulders in a horseshoe behind the plunge pool, taller in the middle
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + (i / 25 - 0.5) * 2.6; const ring = 2.5 + (i % 3) * 0.8; const x = CLIFF.x + Math.cos(a) * (5 + ring * 0.6), z = CLIFF.z + 2 + Math.sin(a) * (3.2 + ring * 0.4);
    const mid = 1 - Math.abs(i / 25 - 0.5) * 2; const hgt = 1.5 + mid * 5.5;
    for (let k = 0; k < Math.ceil(hgt / 1.6); k++) addRock(x + rr(-0.4, 0.4), k * 1.45 + 0.2, z + rr(-0.4, 0.4), 1.25 + rr(0, 0.6) + mid * 0.6, 1.1, null, 0xdedad0);
  }
  for (let i = 0; i < 7; i++) addRock(LIP.x + (i - 3) * 1.05, LIP.y - 0.6 + Math.abs(i - 3) * 0.25, LIP.z - 1.6 - rr(0, 0.6), 1.05, 0.8);
  for (const sx of [-1, 1]) addRock(LIP.x + sx * 2.8, LIP.y - 0.2, LIP.z - 0.6, 1.0, 0.9);
  kit.addCollider([CLIFF.x - 7.5, 0, CLIFF.z - 3.5], [CLIFF.x + 7.5, 6, CLIFF.z + 2.2]);
  // shore stones, stepping stones, boulders in the meadows
  for (let i = 0; i < 70; i++) { const th = rnd() * Math.PI * 2; const R = shoreR(th) + rr(-0.6, 1.6); const x = LAKE_C[0] + Math.cos(th) * R, z = LAKE_C[1] + Math.sin(th) * R; if (onBridge(x, z, 1)) continue; addRock(x, 0.2, z, rr(0.25, 0.75), 0.8); }
  for (let i = 0; i < 24; i++) { const a = rnd() * 6.28; const R = POND_R + rr(-0.3, 1.2); addRock(POND_C[0] + Math.cos(a) * R, 0.2, POND_C[1] + Math.sin(a) * R, rr(0.2, 0.55), 0.8); }
  for (let i = 0; i < 26; i++) { const x = rr(-55, 55), z = rr(-55, 55); if (lakeSDF(x, z) < 3 || distToPaths(x, z) < 1.2 || inBlock(x, z, 1)) continue; addRock(x, 0.15, z, rr(0.4, 1.3), 0.7); }
  rocks.forEach((l, i) => inst(rockGeos[i], rockMat, l, { name: 'rocks' + i, cast: true }));

  /* ================================================================ waterfall: sheet, spray, mist */
  const wfU = { uTime: gl('uTime', 0), uDay: gl('uDaylight', 1), uFlow: { value: 1 } };
  {
    const nu = 14, nv = 18; const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv; const Wd = 4.2 * (1 + 0.35 * v);
      const y = LIP.y - (LIP.y - WATER_Y + 0.05) * v; const z = LIP.z + 2.3 * Math.pow(v, 0.55) + 0.12 * Math.sin(u * 9.0);
      pos.push(LIP.x + (u - 0.5) * Wd, y, z); uv.push(u, v);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = std({ color: 0xe6f4f2, roughness: 0.25, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: 0x1a2c2c });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, wfU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWU;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvWU = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uDay; uniform float uFlow; varying vec2 vWU;
float wf_h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wf_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wf_h(i), wf_h(i + vec2(1, 0)), f.x), mix(wf_h(i + vec2(0, 1)), wf_h(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float sp = uTime * 1.9 * uFlow;
float st = wf_n(vec2(vWU.x * 26.0, vWU.y * 3.0 - sp * 2.2)) * 0.6 + wf_n(vec2(vWU.x * 61.0, vWU.y * 7.0 - sp * 3.4)) * 0.4;
float edge = smoothstep(0.0, 0.12, vWU.x) * smoothstep(1.0, 0.88, vWU.x);
float a = (0.35 + 0.65 * smoothstep(0.35, 0.8, st)) * edge * (0.55 + 0.45 * smoothstep(0.0, 0.1, vWU.y));
a = max(a, smoothstep(0.82, 1.0, vWU.y) * 0.9 * edge);
diffuseColor.rgb = mix(vec3(0.55, 0.74, 0.74), vec3(0.97, 0.99, 1.0), smoothstep(0.4, 0.9, st));
diffuseColor.a = a * 0.92;`);
    };
    m.customProgramCacheKey = () => 'grove-waterfall';
    const wf = new THREE.Mesh(g, m); wf.name = 'grove:waterfall'; wf.renderOrder = 3; group.add(wf);
  }
  // spray particles (GPU-animated parabolas)
  const fxU = { uTime: gl('uTime', 0), uDay: gl('uDaylight', 1), uNight: { value: 0 }, uMist: { value: 0.5 }, uScale: { value: 300 } };
  {
    const n = [140, 260, 420, 600][T]; const a = new Float32Array(n * 3), s = new Float32Array(n * 4); const r = mulberry(5);
    for (let i = 0; i < n; i++) { a[i * 3] = PLUNGE.x + (r() - 0.5) * 3.6; a[i * 3 + 1] = WATER_Y + 0.05; a[i * 3 + 2] = PLUNGE.z + (r() - 0.5) * 1.2; s[i * 4] = (r() - 0.5) * 2.6; s[i * 4 + 1] = 1.6 + r() * 2.6; s[i * 4 + 2] = 0.6 + r() * 2.4; s[i * 4 + 3] = r(); }
    const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(s, 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(PLUNGE.x, 2, PLUNGE.z), 8);
    const m = own(new THREE.ShaderMaterial({
      uniforms: fxU, transparent: true, depthWrite: false,
      vertexShader: `uniform float uTime; uniform float uScale; attribute vec4 aSeed; varying float vA;
        void main() { float t = fract(uTime * 0.55 * (0.8 + aSeed.w * 0.5) + aSeed.w); vec3 p = position + vec3(aSeed.x * t, aSeed.y * t - 3.2 * t * t, aSeed.z * t);
          p.y = max(p.y, position.y); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * (0.05 + 0.12 * t) / -mv.z, 1.0, 48.0); vA = (1.0 - t) * smoothstep(0.0, 0.08, t); }`,
      fragmentShader: `uniform float uDay; varying float vA; void main() { vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA * 0.55; gl_FragColor = vec4(vec3(0.85, 0.92, 0.95) * (0.25 + 0.75 * uDay), a); }`,
    }));
    const pts = new THREE.Points(g, m); pts.name = 'grove:spray'; pts.renderOrder = 4; detail.add(pts);
  }
  // mist sprites (billboards): waterfall plume + low drifting fog over the lake and meadows
  const mistMeshes = [];
  function mistLayer(list, key, base) {
    const n = list.length; if (!n) return null;
    const plane = new THREE.PlaneGeometry(1, 1); const g = own(new THREE.InstancedBufferGeometry()); g.index = plane.index; g.setAttribute('position', plane.attributes.position); g.setAttribute('uv', plane.attributes.uv); own(plane);
    const o = new Float32Array(n * 4), sd = new Float32Array(n * 2); list.forEach((m, i) => { o.set([m.x, m.y, m.z, m.s], i * 4); sd.set([m.seed, m.drift || 0.3], i * 2); });
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(o, 4)); g.setAttribute('aSd', new THREE.InstancedBufferAttribute(sd, 2)); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 90);
    const U = { uTime: gl('uTime', 0), uMap: { value: atlas }, uAmt: { value: base }, uCol: { value: new THREE.Color(0.85, 0.88, 0.9) }, uDay: gl('uDaylight', 1) };
    const m = own(new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false,
      vertexShader: `uniform float uTime; attribute vec4 aOff; attribute vec2 aSd; varying vec2 vUv; varying float vF;
        void main() { vec3 c = aOff.xyz + vec3(sin(uTime * 0.05 * aSd.y + aSd.x * 6.0) * 3.0 * aSd.y, sin(uTime * 0.2 + aSd.x * 9.0) * 0.12, cos(uTime * 0.04 * aSd.y + aSd.x * 4.0) * 3.0 * aSd.y);
          vec4 mv = modelViewMatrix * vec4(c, 1.0); float s = aOff.w * (0.9 + 0.1 * sin(uTime * 0.3 + aSd.x * 7.0)); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv;
          vUv = uv * vec2(0.25, 0.5) + vec2(0.75, 0.0); vF = smoothstep(2.0, 8.0, -mv.z) * (0.7 + 0.3 * sin(uTime * 0.11 + aSd.x * 13.0)); }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uAmt; uniform vec3 uCol; uniform float uDay; varying vec2 vUv; varying float vF;
        void main() { float a = texture2D(uMap, vUv).a * uAmt * vF; if (a < 0.004) discard; gl_FragColor = vec4(uCol * (0.35 + 0.65 * uDay), a); }`,
    }));
    const mesh = new THREE.Mesh(g, m); mesh.name = 'grove:mist-' + key; mesh.frustumCulled = false; mesh.renderOrder = 5; detail.add(mesh); mistMeshes.push({ mesh, U, base, key });
    return mesh;
  }
  {
    const plume = []; for (let i = 0; i < [6, 10, 14, 18][T]; i++) plume.push({ x: PLUNGE.x + rr(-2.5, 2.5), y: WATER_Y + rr(0.6, 2.6), z: PLUNGE.z + rr(-0.5, 2.0), s: rr(2.5, 4.5), seed: rnd(), drift: 0.04 });
    mistLayer(plume, 'plume', 0.32);
    const low = []; for (let i = 0; i < [14, 26, 38, 50][T]; i++) { const x = rr(-52, 52), z = rr(-52, 40); low.push({ x, y: rr(0.5, 1.3), z, s: rr(6, 11), seed: rnd(), drift: rr(0.2, 0.6) }); }
    mistLayer(low, 'low', 0.0);
  }

  /* ================================================================ lilies, lotus, koi */
  const pads = [], lotus = [], koi = [];
  {
    const padGeo = new THREE.CircleGeometry(0.5, 18, 0.25, Math.PI * 2 - 0.5); padGeo.rotateX(-Math.PI / 2); own(padGeo);
    const pg = GB ? new GB() : null; if (pg) { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; pg.boxC(0.09, 0.02, 0.26, Math.sin(a) * 0.1, 0.07, Math.cos(a) * 0.1, i % 2 ? 0xf7c9dc : 0xf39dc0, 0.6, a, 0); } for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; pg.boxC(0.07, 0.02, 0.2, Math.sin(a) * 0.06, 0.12, Math.cos(a) * 0.06, 0xfde4ee, 1.0, a, 0); } pg.sphere(0.05, 0, 0.12, 0, 0xf5c542, 8); }
    const lotusGeo = pg ? own(pg.geometry()) : null;
    const r = mulberry(77);
    for (let i = 0; i < [40, 70, 100, 130][T]; i++) { const x = BOX.minX + r() * BOX.size, z = BOX.minZ + r() * BOX.size; const sd = lakeSDF(x, z); if (sd > -1.2 || sd < -6.5) continue; if (Math.hypot(x - PLUNGE.x, z - PLUNGE.z) < 6) continue; if (onBridge(x, z, 1.5)) continue; const s = 0.5 + r() * 0.9; pads.push({ x, z, s, ry: r() * 6.28, c: new THREE.Color().setHSL(0.27 + r() * 0.06, 0.5, 0.22 + r() * 0.1).getHex(), ph: r() * 6.28 }); if (r() < 0.28) lotus.push({ x: x + 0.15, z: z + 0.1, s: 0.8 + r() * 0.5, ry: r() * 6.28, ph: r() * 6.28 }); }
    const padMat = std({ roughness: 0.45, metalness: 0, side: THREE.DoubleSide });
    const padIM = inst(padGeo, padMat, pads.map((p) => ({ x: p.x, y: WATER_Y + 0.02, z: p.z, s: p.s, ry: p.ry, c: p.c })), { name: 'lilypads' });
    const lotusIM = lotusGeo ? inst(lotusGeo, std({ vertexColors: true, roughness: 0.6, emissive: 0x220a14 }), lotus.map((p) => ({ x: p.x, y: WATER_Y + 0.02, z: p.z, s: p.s, ry: p.ry })), { name: 'lotus', parent: detail }) : null;
    // koi: body + tail fin, orange / white / gold
    const kg = GB ? new GB() : null; let koiGeo = null;
    if (kg) { kg.sphere(0.5, 0, 0, 0, 0xffffff, 10); koiGeo = kg.geometry(); const pp = koiGeo.attributes.position; for (let i = 0; i < pp.count; i++) { const z = pp.getZ(i); pp.setXYZ(i, pp.getX(i) * 0.16 * (1 - Math.max(0, z) * 0.5), pp.getY(i) * 0.12, z * 0.55); } const tail = new THREE.ConeGeometry(0.13, 0.22, 4); tail.rotateX(Math.PI / 2); tail.scale(1, 0.25, 1); tail.translate(0, 0, -0.36); const kb = new GB(); kb.add(koiGeo, new THREE.Matrix4(), 0xffffff); kb.add(tail, new THREE.Matrix4(), 0xffffff); koiGeo.dispose(); tail.dispose(); koiGeo = own(kb.geometry()); }
    const kr = mulberry(31); const KC = [0xff6a1a, 0xf2f0ea, 0xffb020, 0xe2401c, 0xfff4e0, 0xff8a3a];
    for (let i = 0; i < [8, 14, 18, 22][T]; i++) { let cx = 0, cz = 0; for (let k = 0; k < 20; k++) { cx = LAKE_C[0] + (kr() - 0.5) * 22; cz = LAKE_C[1] + (kr() - 0.5) * 20; if (lakeSDF(cx, cz) < -4.5) break; } koi.push({ cx, cz, r: 1.2 + kr() * 2.6, w: (0.15 + kr() * 0.25) * (kr() < 0.5 ? -1 : 1), ph: kr() * 6.28, d: 0.28 + kr() * 0.25, c: KC[i % KC.length], s: 0.8 + kr() * 0.6, x: cx, z: cz }); }
    const koiIM = koiGeo ? inst(koiGeo, std({ vertexColors: false, roughness: 0.35, metalness: 0.05 }), koi.map((k) => ({ x: k.cx, y: WATER_Y - k.d, z: k.cz, s: k.s, c: k.c })), { name: 'koi', parent: detail }) : null;
    if (koiIM) koiIM.renderOrder = 1;
    let rippleT = 0;
    updaters.push((dt, t, near) => {
      if (!near || !water) return;
      if (padIM) { pads.forEach((p, i) => { const h = water.heightAt(p.x, p.z, t); E.set(Math.sin(t * 0.9 + p.ph) * 0.04, p.ry + Math.sin(t * 0.13 + p.ph) * 0.15, Math.cos(t * 0.8 + p.ph) * 0.04, 'YXZ'); Q.setFromEuler(E); M4.compose(V.set(p.x, WATER_Y + h + 0.015, p.z), Q, S.set(p.s, 1, p.s)); padIM.setMatrixAt(i, M4); }); padIM.instanceMatrix.needsUpdate = true; }
      if (lotusIM) { lotus.forEach((p, i) => { const h = water.heightAt(p.x, p.z, t); E.set(0, p.ry, Math.sin(t * 0.7 + p.ph) * 0.05, 'YXZ'); Q.setFromEuler(E); M4.compose(V.set(p.x, WATER_Y + h + 0.02, p.z), Q, S.set(p.s, p.s, p.s)); lotusIM.setMatrixAt(i, M4); }); lotusIM.instanceMatrix.needsUpdate = true; }
      if (koiIM) {
        koi.forEach((k, i) => {
          const a = k.ph + t * k.w; let x = k.cx + Math.cos(a) * k.r + Math.sin(t * 0.21 + k.ph) * 1.4, z = k.cz + Math.sin(a) * k.r * 0.8 + Math.cos(t * 0.17 + k.ph) * 1.2;
          if (lakeSDF(x, z) > -1.5) { x = k.x; z = k.z; }
          const hd = Math.atan2(x - k.x, z - k.z); k.x = x; k.z = z;
          E.set(0, hd + Math.sin(t * 7 + k.ph) * 0.12, 0, 'YXZ'); Q.setFromEuler(E); M4.compose(V.set(x, WATER_Y - k.d + Math.sin(t * 0.5 + k.ph) * 0.06, z), Q, S.set(k.s, k.s, k.s)); koiIM.setMatrixAt(i, M4);
        });
        koiIM.instanceMatrix.needsUpdate = true;
        rippleT -= dt; if (rippleT <= 0) { rippleT = 2.5 + Math.random() * 4; const k = koi[Math.floor(Math.random() * koi.length)]; if (k && k.d < 0.38) water.ripple(k.x, k.z, 0.35); }
      }
    });
  }

  /* ================================================================ vegetation cards (grass tufts, ferns, flowers, reeds) */
  {
    const r = mulberry(4242);
    const nG = [2600, 5200, 8500, 12000][T]; const tufts = [], ferns = [], flowers = [], reeds = [];
    const exclusion = (x, z) => distToPaths(x, z) < 0.5 || inBlock(x, z, 0.3) || lakeSDF(x, z) < 1.2;
    for (let i = 0; i < nG * 1.4 && tufts.length < nG; i++) {
      const x = (r() - 0.5) * 114, z = (r() - 0.5) * 114; if (exclusion(x, z)) continue;
      const shade = giants.some((g) => Math.hypot(g.x - x, g.z - z) < 9);
      const k = r();
      if (shade && k < 0.35) ferns.push({ x, z, s: 0.7 + r() * 0.8, ry: r() * 6.28, c: new THREE.Color().setHSL(0.27 + r() * 0.05, 0.4, 0.55 + r() * 0.25).getHex() });
      else if (k < 0.09) flowers.push({ x, z, s: 0.5 + r() * 0.5, ry: r() * 6.28, c: 0xffffff });
      else tufts.push({ x, z, s: 0.55 + r() * 0.75, sy: 0.45 + r() * 0.6, ry: r() * 6.28, c: new THREE.Color().setHSL(0.2 + r() * 0.07, 0.35 + r() * 0.2, 0.62 + r() * 0.3).getHex() });
    }
    for (let i = 0; i < [500, 900, 1400, 1900][T]; i++) { const x = BOX.minX + r() * BOX.size, z = BOX.minZ + r() * BOX.size; const sd = lakeSDF(x, z); const wet = x < -8 ? 1.6 : 0.8; if (sd > wet || sd < -1.4) continue; if (onBridge(x, z, 0.6)) continue; if (Math.hypot(x - PLUNGE.x, z - PLUNGE.z) < 5) continue; if (x > -8 && r() < 0.55) continue; reeds.push({ x, y: sd < -0.3 ? WATER_Y - 0.2 : 0.1, z, s: 0.9 + r() * 0.6, sy: 1.2 + r() * 1.1, ry: r() * 6.28, c: new THREE.Color().setHSL(0.2 + r() * 0.05, 0.3, 0.7 + r() * 0.25).getHex() }); }
    inst(cardGeo(ATL.grass, 0.9, 0.7, 2), cardMat('grass', 0.16, 1.4), tufts, { name: 'tufts' });
    inst(cardGeo(ATL.flowers, 0.8, 0.55, 2), cardMat('flowers', 0.12, 1.6), flowers, { name: 'flowers' });
    inst(cardGeo(ATL.fern, 1.4, 1.0, 3), cardMat('fern', 0.08, 1.0), ferns, { name: 'ferns' });
    inst(cardGeo(ATL.reed, 1.0, 1.6, 2), cardMat('reed', 0.22, 0.6), reeds, { name: 'reeds' });
  }

  /* ================================================================ glowing moss + mushrooms (bioluminescent at night) */
  {
    const r = mulberry(808); const moss = [], caps = [], stems = [];
    const MC = [0x5fa83a, 0x6fbf4a, 0x4e9a46, 0x7cc25a];
    const GLOWC = [0x56e0ff, 0x8a7dff, 0x5dffc8, 0xff9be0, 0xffd27a];
    for (const g of giants) {
      for (let i = 0; i < [10, 16, 22, 28][T]; i++) { const a = r() * 6.28, R = 1.6 * g.s + r() * 3.2; const x = g.x + Math.cos(a) * R, z = g.z + Math.sin(a) * R; if (distToPaths(x, z) < 0.3) continue; moss.push({ x, y: 0.02, z, sx: 0.5 + r() * 1.1, sy: 0.12 + r() * 0.16, sz: 0.5 + r() * 1.0, ry: r() * 6.28, c: MC[i % 4] }); }
      for (let i = 0; i < [8, 14, 20, 26][T]; i++) { const a = r() * 6.28, R = 1.5 * g.s + r() * 4.0; const x = g.x + Math.cos(a) * R, z = g.z + Math.sin(a) * R; if (distToPaths(x, z) < 0.3) continue; const s = 0.18 + r() * 0.35; const c = GLOWC[Math.floor(r() * GLOWC.length)]; const lean = (r() - 0.5) * 0.3; stems.push({ x, y: 0, z, sx: s * 0.35, sy: s * 1.6, sz: s * 0.35, rz: lean, c: 0xe8e0d0 }); caps.push({ x: x - Math.sin(lean) * s * 1.6, y: s * 1.55, z, sx: s * 1.4, sy: s * 0.7, sz: s * 1.4, rz: lean, c }); }
    }
    for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 108, z = (r() - 0.5) * 108; if (lakeSDF(x, z) < 1 || distToPaths(x, z) < 0.6 || inBlock(x, z, 0.5)) continue; moss.push({ x, y: 0.02, z, sx: 0.6 + r(), sy: 0.1 + r() * 0.1, sz: 0.6 + r(), ry: r() * 6.28, c: MC[i % 4] }); }
    const sph = own(new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)); const cyl = own(new THREE.CylinderGeometry(0.4, 0.5, 1, 8, 1)); cyl.translate(0, 0.5, 0);
    inst(sph, glowPatch(std({ roughness: 1, metalness: 0 }), U_GLOW_MOSS, 'moss', 0.75), moss, { name: 'moss' });
    inst(cyl, std({ roughness: 0.8, color: 0xffffff }), stems, { name: 'mush-stems', parent: detail });
    const capMat = glowPatch(std({ roughness: 0.55, metalness: 0 }), U_GLOW_MUSH, 'mush', 0.1);
    const sph2 = own(new THREE.SphereGeometry(0.5, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2));
    inst(sph2, capMat, caps, { name: 'mush-caps', parent: detail });
  }

  /* ================================================================ structures (merged GeoBuilders) */
  const stone = GB ? new GB() : null, wood = GB ? new GB() : null, metal = GB ? new GB() : null, plain = GB ? new GB() : null, roof = GB ? new GB() : null;
  const lanterns = []; // {x, y, z, s, hang}
  const hangLine = (x, y, z, L) => { if (metal) metal.rod([x, y, z], [x, y + L, z], 0.012, 0x2b2a2e, 4); };
  /** Stone arch over a path: two piers + a segmental arch of voussoir blocks. */
  function stoneArch(x, z, ry, span, h, depth, signText, signUr) {
    if (!stone) return;
    const c = Math.cos(ry), s = Math.sin(ry); const P = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    for (const sx of [-1, 1]) { const [px, , pz] = P(sx * (span / 2 + 0.45), 0, 0); stone.box(0.9, h, depth, px, 0, pz, 0xd8cdb8, ry); stone.box(1.1, 0.25, depth + 0.2, px, 0, pz, 0xb9ae9c, ry); stone.box(1.05, 0.2, depth + 0.15, px, h, pz, 0xc9bea9, ry); kit.addCollider([px - 0.55, 0, pz - 0.55], [px + 0.55, h, pz + 0.55]); }
    const n = 13; const R = span / 2 + 0.45;
    for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, am = (a0 + a1) / 2; const lx = -Math.cos(am) * R, ly = h + Math.sin(am) * R * 0.75; const [bx, by, bz] = P(lx, ly, 0); stone.boxC(0.95, 0.55, depth, bx, by, bz, i % 2 ? 0xd3c6ad : 0xcabda4, 0, ry, Math.atan2(Math.cos(am) * 0.75, Math.sin(am))); }
    const [kx, ky, kz] = P(0, h + R * 0.75 + 0.3, 0); stone.boxC(0.7, 0.7, depth + 0.1, kx, ky, kz, 0xe2d6bf, 0, ry, 0);
    for (const sx of [-1, 1]) { const [lx, ly, lz] = P(sx * (span / 2 - 0.2), h + 0.6, depth / 2 + 0.35); lanterns.push({ x: lx, y: ly - 0.35, z: lz, s: 0.9, hang: true }); hangLine(lx, ly - 0.1, lz, 0.35); }
    if (signText && kit.label3d) { const lab = kit.label3d(signText + (signUr ? '\n' + signUr : ''), { size: 0.5, maxWidth: span * 0.95, bg: 'rgba(36,52,40,0.94)' }); const [sx2, sy2, sz2] = P(0, h + R * 0.42, depth / 2 + 0.06); lab.position.set(sx2, sy2, sz2); lab.rotation.y = ry; group.add(lab); }
  }
  // entrance arch (grand), plus garden arches over the loop
  stoneArch(0, 50, 0, 5.4, 3.4, 1.2, 'Forest Garden & Mini Zoo', 'باغ اور چڑیا گھر');
  for (const th of [0.55, 2.55, -2.2]) { const k = Math.round(((th + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 96) % 96; const p = loop[k], q = loop[k + 1]; stoneArch(p[0], p[1], Math.atan2(q[0] - p[0], q[1] - p[1]), 3.6, 2.6, 0.8); }

  // stone arch bridge over the channel (gently ramped deck, parapets, lanterns)
  {
    const z0 = BR_Z0, z1 = BR_Z1, L = z1 - z0, peak = 0.72; const deckY = (z) => peak * Math.sin(Math.PI * clamp((z - z0) / L, 0, 1));
    const nS = 30;
    for (let i = 0; i < nS; i++) {
      const za = z0 + (i / nS) * L, zb = z0 + ((i + 1) / nS) * L; const ya = deckY(za), yb = deckY(zb); const zm = (za + zb) / 2, ym = (ya + yb) / 2;
      if (stone) { stone.boxC(2.9, 0.22, zb - za + 0.04, BRIDGE_X, ym - 0.04, zm, 0xcfc3ac, Math.atan2(yb - ya, zb - za), 0, 0); for (const sx of [-1, 1]) stone.boxC(0.28, 0.7, zb - za + 0.04, BRIDGE_X + sx * 1.42, ym + 0.32, zm, 0xc2b59d, Math.atan2(yb - ya, zb - za), 0, 0); }
      kit.addCollider([BRIDGE_X - 1.35, ym - 0.4, za], [BRIDGE_X + 1.35, ym + 0.02, zb]);
    }
    for (const sx of [-1, 1]) kit.addLineCollider(BRIDGE_X + sx * 1.45, z0 + 0.5, BRIDGE_X + sx * 1.45, z1 - 0.5, 0.25, 2.2, 0);
    if (stone) { for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI; stone.boxC(2.9, 0.5, 0.6, BRIDGE_X, -0.1 + Math.sin(a) * 0.62, -3.75 - Math.cos(a) * 2.9, 0xb8ab93, -a + Math.PI / 2, 0, 0); } }
    for (const z of [z0 + 1.5, z1 - 1.5]) for (const sx of [-1, 1]) { if (stone) stone.box(0.42, 1.15, 0.42, BRIDGE_X + sx * 1.42, deckY(z), z, 0xd8cdb8); lanterns.push({ x: BRIDGE_X + sx * 1.42, y: deckY(z) + 1.35, z, s: 1 }); }
    if (stone) for (const z of [z0, z1]) stone.box(3.2, 0.06, 1.4, BRIDGE_X, 0, z + (z === z0 ? -0.6 : 0.6), 0xd9ccb4);
  }

  // wisteria tunnel over the spine (z 26..44): arched iron hoops, timber purlins, hanging racemes
  const wisteria = [];
  {
    const zA = 26, zB = 44, n = 9, R = 2.4, H = 2.2;
    for (let i = 0; i < n; i++) {
      const z = zA + (i / (n - 1)) * (zB - zA);
      for (let k = 0; k < 10; k++) { const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI; if (metal) metal.rod([-Math.cos(a0) * R, H + Math.sin(a0) * R * 0.55, z], [-Math.cos(a1) * R, H + Math.sin(a1) * R * 0.55, z], 0.05, 0x2f3a2c, 6); }
      for (const sx of [-1, 1]) { if (metal) metal.rod([sx * R, 0, z], [sx * R, H, z], 0.06, 0x2f3a2c, 6); kit.addCollider([sx * R - 0.1, 0, z - 0.1], [sx * R + 0.1, 2.5, z + 0.1]); }
    }
    for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI; const x = -Math.cos(a) * R, y = H + Math.sin(a) * R * 0.55 + 0.06; if (wood) wood.box(0.09, 0.09, zB - zA + 0.6, x, y - 0.045, (zA + zB) / 2, 0x6b4a2e); }
    const r = mulberry(1212);
    for (let i = 0; i < [160, 260, 380, 480][T]; i++) { const z = zA - 0.3 + r() * (zB - zA + 0.6); const a = 0.15 + r() * (Math.PI - 0.3); const x = -Math.cos(a) * (R + 0.05), y = H + Math.sin(a) * R * 0.55; wisteria.push({ x, y: y + 0.05, z, s: 0.45 + r() * 0.35, sy: 0.6 + r() * 0.7, ry: r() * 6.28, c: new THREE.Color().setHSL(0.74 + r() * 0.05, 0.25, 0.8 + r() * 0.2).getHex() }); }
    for (let i = 0; i < 6; i++) { const z = zA + 1 + i * 3.4; lanterns.push({ x: 0, y: H + R * 0.55 - 0.55, z, s: 1.1, hang: true }); hangLine(0, H + R * 0.55 - 0.3, z, 0.25); }
  }

  // treehouse: octagonal deck around the giant banyan at 1.5 m, hut, railing; accessible switch-back ramp
  {
    const cx = treehouse.x, cz = treehouse.z, DY = 1.5, R = 4.6;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; const x = cx + Math.cos(a) * R * 0.92, z = cz + Math.sin(a) * R * 0.92; if (wood) wood.cyl(0.13, 0.15, DY, x, 0, z, 0x5b3a22, 8); }
    if (wood) { for (let k = 0; k < 8; k++) { const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2; const ax = cx + Math.cos(a0) * R, az = cz + Math.sin(a0) * R, bx = cx + Math.cos(a1) * R, bz = cz + Math.sin(a1) * R; wood.quad([cx, DY, cz], [bx, DY, bz], [ax, DY, az], [cx, DY, cz], 0x8a6040); if (k !== 4) { wood.beam([ax, DY + 1.0, az], [bx, DY + 1.0, bz], 0.08, 0x6b4a2e); wood.rod([ax, DY, az], [ax, DY + 1.05, az], 0.05, 0x6b4a2e, 6); } } wood.cyl(R, R, 0.16, cx, DY - 0.16, cz, 0x7a5636, 8); }
    for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) { const x = cx - R + (i + 0.5) * (2 * R / 6), z = cz - R + (k + 0.5) * (2 * R / 6); if (Math.hypot(x - cx, z - cz) < R - 0.2 && Math.hypot(x - cx, z - cz) > 1.6) kit.addCollider([x - R / 6, DY - 0.3, z - R / 6], [x + R / 6, DY, z + R / 6]); }
    kit.addCollider([cx - 1.2, 0, cz - 1.2], [cx + 1.2, 6, cz + 1.2]);
    // hut on the deck (back half)
    if (wood && roof) { const hx = cx + 1.6, hz = cz - 1.2; wood.box(2.4, 2.0, 2.0, hx, DY, hz, 0x9a7048); roof.boxC(3.0, 0.12, 1.6, hx, DY + 2.45, hz - 0.55, 0x5b6e3a, 0.55, 0, 0); roof.boxC(3.0, 0.12, 1.6, hx, DY + 2.45, hz + 0.55, 0x5b6e3a, -0.55, 0, 0); wood.box(0.8, 1.5, 0.05, hx, DY, hz + 1.01, 0x3b2616); kit.addCollider([hx - 1.2, DY, hz - 1.0], [hx + 1.2, DY + 2.2, hz + 1.0]); lanterns.push({ x: hx - 1.3, y: DY + 1.9, z: hz + 1.05, s: 0.9 }); }
    // ramp: two flights (1:10) with a landing, handrails, sliced colliders
    const flight = (x0, z0, x1, z1, y0, y1) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 0.5); const ry = Math.atan2(x1 - x0, z1 - z0); for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n; const xm = x0 + (x1 - x0) * (a + b) / 2, zm = z0 + (z1 - z0) * (a + b) / 2, ym = y0 + (y1 - y0) * (a + b) / 2; if (wood) wood.boxC(1.5, 0.1, L / n + 0.03, xm, ym - 0.05, zm, 0x8a6040, -Math.atan2(y1 - y0, L), ry, 0); kit.addCollider([xm - 0.75, ym - 0.35, zm - 0.3], [xm + 0.75, ym, zm + 0.3]); } for (const sx of [-1, 1]) { const ox = Math.cos(ry) * 0.8 * sx, oz = -Math.sin(ry) * 0.8 * sx; if (metal) metal.rod([x0 + ox, y0 + 0.95, z0 + oz], [x1 + ox, y1 + 0.95, z1 + oz], 0.03, 0x3a3a36, 6); kit.addLineCollider(x0 + ox, z0 + oz, x1 + ox, z1 + oz, 0.12, y1 + 1, 0); } };
    const ex = cx - R - 0.2;
    flight(ex - 1.0, cz + 7.6, ex - 1.0, cz + 0.2, 0.0, 0.75);
    if (wood) wood.box(1.8, 0.1, 1.6, ex - 1.0, 0.65, cz - 0.6, 0x8a6040); kit.addCollider([ex - 1.9, 0.4, cz - 1.4], [ex - 0.1, 0.75, cz + 0.2]);
    flight(ex + 0.6, cz - 0.4, ex + 0.6, cz + 0.2, 0.75, 0.8);
    flight(ex - 1.0 + 1.8, cz - 0.6, cx - R * 0.7, cz - 0.6, 0.78, DY);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.5; lanterns.push({ x: cx + Math.cos(a) * 2.6, y: DY + 3.3 + (i % 2) * 0.6, z: cz + Math.sin(a) * 2.6, s: 1.2, hang: true }); hangLine(cx + Math.cos(a) * 2.6, DY + 3.6 + (i % 2) * 0.6, cz + Math.sin(a) * 2.6, 1.2); }
  }

  /* ---------- fences (posts + rails; chunked colliders; gates left open) */
  function fence(pts, o) {
    o = Object.assign({ h: 1.2, rails: 3, post: 2.2, col: 0x7a5636, net: false, gaps: [], closed: true }, o || {});
    const segs = o.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      const gate = o.gaps.includes(i);
      if (gate) { if (wood) for (const p of [a, b]) { wood.box(0.22, o.h + 0.9, 0.22, p[0], 0, p[1], 0x5b3a22); } if (wood) wood.beam([a[0], o.h + 0.8, a[1]], [b[0], o.h + 0.8, b[1]], 0.16, 0x5b3a22); continue; }
      const n = Math.max(1, Math.round(L / o.post));
      for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n; if (wood) wood.box(0.12, o.h + 0.1, 0.12, x, 0, z, o.col); }
      for (let r = 0; r < o.rails; r++) { const y = 0.25 + (o.h - 0.25) * (r + 1) / o.rails; if (wood) wood.beam([a[0], y, a[1]], [b[0], y, b[1]], 0.07, o.col, 0.11); }
      if (o.net && plain) { const ry = Math.atan2(b[0] - a[0], b[1] - a[1]); netPanels.push({ x: (a[0] + b[0]) / 2, y: 0.05, z: (a[1] + b[1]) / 2, sx: L, sy: o.h - 0.05, ry: ry + Math.PI / 2 }); }
      kit.addLineCollider(a[0], a[1], b[0], b[1], 0.2, Math.max(1.2, o.h), 0);
    }
  }
  const netPanels = [];
  const rect = (c, w, d) => [[c[0] - w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] + d / 2], [c[0] - w / 2, c[1] + d / 2]];
  const circ = (c, r, n) => { const o = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; o.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]); } return o; };
  const sign = (x, z, ry, title, body) => {
    if (wood) { const c = Math.cos(ry), s = Math.sin(ry); for (const sx of [-1, 1]) wood.box(0.12, 1.6, 0.12, x + sx * 0.75 * c, 0, z - sx * 0.75 * s, 0x5b3a22, ry); wood.boxC(1.75, 1.05, 0.08, x, 1.45, z, 0x6b4a2e, 0, ry, 0); }
    if (kit.label3d) { const lab = kit.label3d(title + '\n' + body, { size: 0.2, maxWidth: 1.6, bg: 'rgba(32,46,30,0.95)' }); lab.position.set(x + Math.sin(ry) * 0.05, 1.45 + 0.52, z + Math.cos(ry) * 0.05); lab.rotation.y = ry; group.add(lab); }
    kit.addCollider([x - 0.3, 0, z - 0.3], [x + 0.3, 2, z + 0.3]);
    kit.addInteractable({ id: 'sign-' + title.slice(0, 12).replace(/\W+/g, '-').toLowerCase(), pos: [x, 1.5, z], radius: 2.4, label: title, onUse: () => kit.act && kit.act.toast && kit.act.toast(title + ' — ' + body.replace(/\n/g, ' ')) });
  };
  const toCentre = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

  // deer meadow: low split-rail ring, two open gates, salt lick + hay rack
  {
    const h = habitats.deerMeadow; const pts = circ(h.c, h.r, 18); fence(pts, { h: 1.0, rails: 2, gaps: [4, 13], col: 0x8a6a48 });
    if (wood) { wood.box(1.6, 0.9, 0.8, h.c[0] + 3, 0, h.c[1] - 2, 0x7a5636); wood.box(1.8, 0.12, 1.0, h.c[0] + 3, 1.3, h.c[1] - 2, 0x5b3a22); }
    if (stone) stone.cyl(0.35, 0.4, 0.5, h.c[0] - 4, 0, h.c[1] + 3, 0xd9d4c8, 10);
    const sx = h.c[0] - 3, sz = h.c[1] + h.r + 1.8; sign(sx, sz, toCentre(sx, sz, sx, sz + 10), 'Deer Meadow · Chital (Axis axis)', 'Spotted deer graze at dawn and dusk.\nMove slowly and speak softly.\nFeed only at the keeper station.');
  }
  // aviary: walk-through netted dome on iron ribs, double-door vestibule, planted perches
  {
    const h = habitats.aviary; const R = h.r, Hh = 7.5; // entrance faces +X (toward the spine)
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; for (let j = 0; j < 8; j++) { const b0 = (j / 8) * Math.PI / 2, b1 = ((j + 1) / 8) * Math.PI / 2; if (metal) metal.rod([h.c[0] + Math.cos(a) * Math.cos(b0) * R, Math.sin(b0) * Hh, h.c[1] + Math.sin(a) * Math.cos(b0) * R], [h.c[0] + Math.cos(a) * Math.cos(b1) * R, Math.sin(b1) * Hh, h.c[1] + Math.sin(a) * Math.cos(b1) * R], 0.05, 0x2f3a33, 6); } }
    for (const y of [2.2, 4.4]) { const rr2 = R * Math.cos(Math.asin(y / Hh)); for (let k = 0; k < 24; k++) { const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2; if (metal) metal.rod([h.c[0] + Math.cos(a0) * rr2, y, h.c[1] + Math.sin(a0) * rr2], [h.c[0] + Math.cos(a1) * rr2, y, h.c[1] + Math.sin(a1) * rr2], 0.04, 0x2f3a33, 5); } }
    const ng = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2); const uvA = ng.attributes.uv; const [u0, v0] = cellUV(ATL.net); for (let i = 0; i < uvA.count; i++) uvA.setXY(i, u0 + ((uvA.getX(i) * 12) % 1) * 0.245, v0 + ((uvA.getY(i) * 5) % 1) * 0.49); own(ng);
    const netMat = std({ map: atlas, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9, color: 0x9aa39a });
    const net = new THREE.Mesh(ng, netMat); net.scale.set(R, Hh, R); net.position.set(h.c[0], 0, h.c[1]); net.name = 'grove:aviary-net'; group.add(net);
    // ring collider with an entrance gap toward +X; vestibule frame
    for (let k = 0; k < 28; k++) { const a0 = (k / 28) * Math.PI * 2, a1 = ((k + 1) / 28) * Math.PI * 2; const am = (a0 + a1) / 2; if (Math.abs(Math.atan2(Math.sin(am), Math.cos(am))) < 0.22) continue; kit.addLineCollider(h.c[0] + Math.cos(a0) * R, h.c[1] + Math.sin(a0) * R, h.c[0] + Math.cos(a1) * R, h.c[1] + Math.sin(a1) * R, 0.2, 3, 0); }
    const vx = h.c[0] + R; if (wood) { for (const sz of [-1.1, 1.1]) for (const dx of [0, 1.8]) wood.box(0.16, 2.5, 0.16, vx + dx, 0, h.c[1] + sz, 0x4a3a2a); wood.box(2.0, 0.15, 2.5, vx + 0.9, 2.5, h.c[1], 0x4a3a2a); }
    for (const sz of [-1.15, 1.15]) kit.addLineCollider(vx, h.c[1] + sz, vx + 1.8, h.c[1] + sz, 0.15, 2.5, 0);
    netPanels.push({ x: vx + 0.9, y: 0.02, z: h.c[1] - 1.15, sx: 1.8, sy: 2.4, ry: 0 }, { x: vx + 0.9, y: 0.02, z: h.c[1] + 1.15, sx: 1.8, sy: 2.4, ry: 0 });
    // inner planting: perch logs, a dead-branch perch tree, water bowl, feeding table
    if (wood) { wood.rod([h.c[0] - 3, 0, h.c[1] - 2], [h.c[0] - 2.4, 4.2, h.c[1] - 1.6], 0.18, 0x6b5039, 8); wood.rod([h.c[0] - 2.6, 3, h.c[1] - 1.75], [h.c[0] - 0.4, 3.6, h.c[1] - 2.8], 0.08, 0x6b5039, 6); wood.rod([h.c[0] - 2.5, 2.2, h.c[1] - 1.7], [h.c[0] - 4.6, 2.9, h.c[1] + 0.4], 0.08, 0x6b5039, 6); wood.rod([h.c[0] + 2, 1.6, h.c[1] + 3], [h.c[0] - 1, 1.9, h.c[1] + 4], 0.1, 0x6b5039, 6); wood.box(1.2, 0.9, 0.8, h.c[0] + 3, 0, h.c[1] - 3, 0x7a5636); }
    if (stone) stone.cyl(0.9, 0.7, 0.35, h.c[0] + 1, 0, h.c[1] + 1, 0xcfc6b6, 14);
    kit.addCollider([h.c[0] - 3.3, 0, h.c[1] - 2.3], [h.c[0] - 2.7, 4, h.c[1] - 1.7]);
    sign(vx + 3, h.c[1] + 2.4, Math.PI / 2, 'Walk-through Aviary', 'Rose-ringed parakeets & birds-of-paradise.\nNo cages: a planted, netted dome.\nClose the inner door; let birds come to you.');
    habitats.aviary.perches = [[h.c[0] - 2.4, 4.2, h.c[1] - 1.6], [h.c[0] - 0.4, 3.6, h.c[1] - 2.8], [h.c[0] - 4.6, 2.9, h.c[1] + 0.4], [h.c[0] + 2, 1.6, h.c[1] + 3]];
  }
  // dog garden: mesh fence with open gate, agility jumps, tunnel, ramp, balls, kennel, water bowls
  {
    const h = habitats.dogGarden; fence(rect(h.c, h.w, h.d), { h: 1.3, rails: 2, net: true, gaps: [3], col: 0x6b4a2e });
    const toys = [];
    for (let i = 0; i < 3; i++) { const x = h.c[0] - 4 + i * 3.5, z = h.c[1] - 3; if (wood) { wood.box(0.1, 0.8, 0.1, x - 0.7, 0, z, 0xf2f2f2); wood.box(0.1, 0.8, 0.1, x + 0.7, 0, z, 0xf2f2f2); } if (plain) plain.rod([x - 0.7, 0.45 + i * 0.08, z], [x + 0.7, 0.45 + i * 0.08, z], 0.03, i % 2 ? 0xd8432b : 0x2b6fd8, 6); }
    const tunnel = new THREE.CylinderGeometry(0.42, 0.42, 3.2, 14, 1, true); tunnel.rotateZ(Math.PI / 2); own(tunnel);
    const tm = new THREE.Mesh(tunnel, std({ color: 0x2a8a5a, roughness: 0.7, side: THREE.DoubleSide })); tm.position.set(h.c[0] + 3, 0.42, h.c[1] + 2.5); tm.name = 'grove:dog-tunnel'; detail.add(tm);
    if (wood) { wood.boxC(1.0, 0.08, 2.4, h.c[0] - 4, 0.35, h.c[1] + 3, 0xc9a46a, 0.28, Math.PI / 2, 0); wood.boxC(1.0, 0.08, 2.4, h.c[0] - 6, 0.35, h.c[1] + 3, 0xc9a46a, -0.28, Math.PI / 2, 0); wood.box(1.6, 1.1, 1.3, h.c[0] + 6, 0, h.c[1] - 4.5, 0xa56a3a); }
    if (roof) { roof.boxC(1.9, 0.08, 0.9, h.c[0] + 6, 1.35, h.c[1] - 4.8, 0x8a2f2a, 0.6, 0, 0); roof.boxC(1.9, 0.08, 0.9, h.c[0] + 6, 1.35, h.c[1] - 4.2, 0x8a2f2a, -0.6, 0, 0); }
    kit.addCollider([h.c[0] + 5.2, 0, h.c[1] - 5.2], [h.c[0] + 6.8, 1.6, h.c[1] - 3.8]);
    const BC = [0xf2c418, 0xe0402a, 0x2c79d8, 0x37b24a, 0xff7ab8];
    for (let i = 0; i < 7; i++) toys.push({ x: h.c[0] + rr(-6, 6), y: 0.12, z: h.c[1] + rr(-5, 5), s: 0.24, c: BC[i % 5] });
    inst(own(new THREE.SphereGeometry(0.5, 12, 8)), std({ roughness: 0.55 }), toys, { name: 'dog-balls', parent: detail, cast: true });
    if (metal) for (const dx of [-1, 1]) metal.cyl(0.22, 0.17, 0.12, h.c[0] + dx * 0.6 - 6.4, 0, h.c[1] - 5.4, 0x9aa0a6, 14);
    sign(h.c[0] - h.w / 2 - 1.5, h.c[1] - 3.2, -Math.PI / 2, 'Dog Garden', 'Indie dogs, a Retriever, a Corgi & friends.\nAsk before you pet; offer the back of your hand.\nThey can always walk away.');
    habitats.dogGarden.toys = toys.map((t) => [t.x, t.z]);
  }
  // cat garden: tall inward-leaning netted fence, cat trees, shelves, boxes, scratching posts
  {
    const h = habitats.catGarden; fence(rect(h.c, h.w, h.d), { h: 2.0, rails: 3, net: true, gaps: [3], col: 0x5b3a22 });
    const trees2 = [[h.c[0] - 3, h.c[1] - 2], [h.c[0] + 3.5, h.c[1] + 1.5]];
    for (const [x, z] of trees2) { if (wood) { wood.cyl(0.12, 0.12, 2.2, x, 0, z, 0xd9c6a2, 10); wood.box(0.9, 0.08, 0.9, x, 0.8, z, 0x8a6040); wood.box(0.9, 0.08, 0.9, x + 0.4, 1.5, z, 0x8a6040); wood.box(1.1, 0.08, 1.1, x, 2.2, z, 0x8a6040); } if (plain) plain.box(0.9, 0.05, 0.9, x, 2.28, z, 0xb96a8a); kit.addCollider([x - 0.25, 0, z - 0.25], [x + 0.25, 2.3, z + 0.25]); }
    if (plain) { plain.box(0.6, 0.45, 0.5, h.c[0] + 1, 0, h.c[1] - 2.5, 0xc9a070); plain.box(0.5, 0.4, 0.45, h.c[0] + 1.5, 0, h.c[1] - 1.8, 0xb98a5a); plain.sphere(0.12, h.c[0], 0.12, h.c[1] + 2, 0xd84a6a, 10); plain.sphere(0.1, h.c[0] - 2, 0.1, h.c[1] + 2.6, 0x4a8ad8, 10); }
    if (wood) for (let i = 0; i < 3; i++) wood.box(1.2, 0.06, 0.4, h.c[0] + h.w / 2 - 0.4, 0.7 + i * 0.5, h.c[1] - 2 + i * 1.4, 0x8a6040);
    sign(h.c[0] - h.w / 2 - 1.5, h.c[1] + 2.5, -Math.PI / 2, 'Cat Garden', 'Rescued cats live here by choice.\nLet them approach; slow blinks are friendly.\nPlease keep the gate area clear.');
  }
  // petting corner: low rail, hay bales, trough, small barn, hand-wash station
  {
    const h = habitats.petting; fence(rect(h.c, h.w, h.d), { h: 0.9, rails: 2, gaps: [1], col: 0x9a7048 });
    if (plain) { for (let i = 0; i < 4; i++) plain.box(1.0, 0.45, 0.55, h.c[0] - 3 + (i % 2) * 1.1, (i > 1 ? 0.45 : 0), h.c[1] - 2.2, 0xd8b85a); plain.box(1.6, 0.4, 0.5, h.c[0] + 2.5, 0, h.c[1] + 2.6, 0x7a5636); }
    if (wood && roof) { wood.box(3, 1.8, 2.2, h.c[0] - 2.5, 0, h.c[1] + 2, 0x9a3a2a); roof.boxC(3.4, 0.1, 1.5, h.c[0] - 2.5, 2.2, h.c[1] + 1.4, 0x4a4a42, 0.6, 0, 0); roof.boxC(3.4, 0.1, 1.5, h.c[0] - 2.5, 2.2, h.c[1] + 2.6, 0x4a4a42, -0.6, 0, 0); kit.addCollider([h.c[0] - 4, 0, h.c[1] + 0.9], [h.c[0] - 1, 2, h.c[1] + 3.1]); }
    const wx = h.c[0] + h.w / 2 + 1.2, wz = h.c[1] - 2; if (metal) { metal.box(0.7, 0.85, 0.5, wx, 0, wz, 0xb0b6bc); metal.rod([wx, 0.85, wz], [wx, 1.25, wz + 0.15], 0.025, 0x9aa0a6, 6); }
    sign(h.c[0] + h.w / 2 + 1.2, h.c[1] + 1.6, Math.PI / 2, 'Petting Corner', 'Goats, rabbits & a calm pony.\nPet gently along the back; wash hands after.\nAnimals rest when they choose.');
  }
  // horse paddock: post & three-rail fence, open gate to the bridle trail, stable shelter, trough, accessible mounting ramp
  {
    const h = habitats.paddock; fence(rect(h.c, h.w, h.d), { h: 1.4, rails: 3, gaps: [2], col: 0xe9e3d6 });
    if (wood && roof) { const sx = h.c[0] - h.w / 2 + 3, sz = h.c[1] - h.d / 2 + 2.5; wood.box(5, 2.6, 0.2, sx + 1, 0, sz - 1.4, 0x7a4a2a); for (const dx of [-1.4, 3.4]) wood.box(0.2, 2.6, 3, sx + dx, 0, sz, 0x7a4a2a); roof.boxC(5.6, 0.12, 3.6, sx + 1, 2.85, sz, 0x6a3a2a, 0.15, 0, 0); kit.addLineCollider(sx - 1.5, sz - 1.4, sx + 3.5, sz - 1.4, 0.25, 2.6, 0); }
    if (stone) stone.box(2.2, 0.55, 0.7, h.c[0] + 4, 0, h.c[1] - 4, 0xb9b2a4);
    if (wood) { const mx = h.c[0] + h.w / 2 - 3, mz = h.c[1] + h.d / 2 - 2; wood.box(1.4, 0.6, 1.4, mx, 0, mz, 0x8a6040); wood.boxC(1.2, 0.08, 4, mx, 0.3, mz - 2.6, 0x8a6040, 0.15, 0, 0); }
    sign(h.c[0] + 3, h.c[1] + h.d / 2 + 1.6, 0, 'Horse Paddock & Bridle Trail', 'Gentle trail horses (Marwari & Arabian cross).\nRides are walk-pace only, led by a keeper.\nApproach from the side, never from behind.');
  }
  // wetland: boardwalk viewing deck (level with the path), reeds already planted; flamingo & duck board
  {
    const [a, b] = wetDeck; if (wood) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ry = Math.atan2(b[0] - a[0], b[1] - a[1]); wood.box(2.2, 0.12, L + 1, (a[0] + b[0]) / 2, 0.0, (a[1] + b[1]) / 2, 0x8a6a48, ry); wood.box(3.2, 0.12, 2, b[0], 0.0, b[1] - 0.6, 0x8a6a48); for (const sx of [-1, 1]) wood.beam([b[0] + sx * 1.6, 1.0, b[1] - 1.6], [b[0] + sx * 1.6, 1.0, b[1] + 0.4], 0.07, 0x5b3a22); wood.beam([b[0] - 1.6, 1.0, b[1] - 1.6], [b[0] + 1.6, 1.0, b[1] - 1.6], 0.07, 0x5b3a22); }
    sign(a[0] + 2, a[1] + 0.5, 0.4, 'Wetland · Flamingos & Ducks', 'Greater flamingos filter-feed in the shallows;\nspot-billed ducks dabble at the reeds.\nPlease do not throw bread into the water.');
  }
  // storm shelters: open timber pavilions with green roofs, benches inside, lantern
  for (const [x, z] of shelters) {
    const ry = toCentre(x, z, LAKE_C[0], LAKE_C[1]);
    if (wood) for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]]) { wood.box(0.28, 2.9, 0.28, x + dx, 0, z + dz, 0x5b3a22); kit.addCollider([x + dx - 0.16, 0, z + dz - 0.16], [x + dx + 0.16, 2.9, z + dz + 0.16]); }
    if (roof) { roof.boxC(6.6, 0.16, 3.9, x, 3.35, z - 1.55, 0x4f6a35, 0.42, 0, 0); roof.boxC(6.6, 0.16, 3.9, x, 3.35, z + 1.55, 0x4f6a35, -0.42, 0, 0); roof.box(6.8, 0.1, 0.3, x, 3.95, z, 0x3e2a1a); }
    if (wood) { wood.box(5.6, 0.12, 5.6, x, 2.9, z, 0x6b4a2e); for (const s of [-1, 1]) { wood.box(3.6, 0.08, 0.5, x, 0.45, z + s * 1.8, 0x8a6040); wood.box(0.12, 0.45, 0.4, x - 1.6, 0, z + s * 1.8, 0x5b3a22); wood.box(0.12, 0.45, 0.4, x + 1.6, 0, z + s * 1.8, 0x5b3a22); } }
    if (stone) stone.box(6.2, 0.06, 6.2, x, 0, z, 0xcfc3ac);
    lanterns.push({ x, y: 2.5, z, s: 1.2, hang: true }); hangLine(x, 2.75, z, 0.15);
    void ry;
  }
  // benches along the lake loop facing the water (shaded under willows) and in the meadows
  {
    const bench = (x, z, ry) => { if (!wood) return; const c = Math.cos(ry), s = Math.sin(ry); const P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; for (const lx of [-0.75, 0.75]) { const [px, pz] = P(lx, 0); wood.box(0.08, 0.42, 0.5, px, 0, pz, 0x3b2a1e, ry); } const [sx, sz] = P(0, 0); wood.box(1.8, 0.07, 0.5, sx, 0.42, sz, 0x9a6a40, ry); const [bx, bz] = P(0, -0.24); wood.boxC(1.8, 0.4, 0.06, bx, 0.75, bz, 0x9a6a40, -0.18, ry, 0); kit.addCollider([sx - 0.8, 0, sz - 0.8], [sx + 0.8, 0.5, sz + 0.8]); };
    for (const th of [0.3, 1.1, 1.9, 2.3, -0.7, -1.2, -2.6, 0.75]) { const R = loopR(th) + 2.0; const x = LAKE_C[0] + Math.cos(th) * R, z = LAKE_C[1] + Math.sin(th) * R; bench(x, z, Math.atan2(LAKE_C[0] - x, LAKE_C[1] - z) + Math.PI); }
    bench(6, 48, Math.PI); bench(-6, 48, Math.PI);
  }
  // lantern posts along the loop and the spine (shepherd's crook, hanging lantern)
  {
    const crook = (x, z, ry) => { if (!metal) return; const c = Math.cos(ry), s = Math.sin(ry); metal.cyl(0.05, 0.07, 2.6, x, 0, z, 0x26282a, 6); metal.rod([x, 2.6, z], [x + c * 0.45, 2.75, z - s * 0.45], 0.035, 0x26282a, 5); lanterns.push({ x: x + c * 0.5, y: 2.3, z: z - s * 0.5, s: 0.95, hang: true }); hangLine(x + c * 0.5, 2.5, z - s * 0.5, 0.25); kit.addCollider([x - 0.12, 0, z - 0.12], [x + 0.12, 2.6, z + 0.12]); };
    for (let i = 0; i < 96; i += 8) { const p = loop[i], q = loop[i + 1]; const ry = Math.atan2(q[0] - p[0], q[1] - p[1]); const nx = Math.cos(ry), nz = -Math.sin(ry); const x = p[0] + nx * 2.1, z = p[1] + nz * 2.1; if (lakeSDF(x, z) < 1.4 || onBridge(x, z, 1.2)) continue; crook(x, z, ry + Math.PI); }
    for (const z of [48, 20, 12]) crook(2.3, z, Math.PI / 2);
    for (const g of giants) for (let i = 0; i < [2, 3, 4, 5][T]; i++) { const a = i * 2.4 + g.x; const R = 3.2 * g.s; const x = g.x + Math.cos(a) * R, z = g.z + Math.sin(a) * R, y = 4.5 + (i % 3) * 1.2; lanterns.push({ x, y, z, s: 1.15, hang: true }); hangLine(x, y + 0.3, z, 2.2); }
  }
  // giant trees: root buttresses (visible above ground around the generated trunks), colliders, moss rings
  for (const g of giants) {
    kit.addCollider([g.x - 1.3 * g.s, 0, g.z - 1.3 * g.s], [g.x + 1.3 * g.s, 5, g.z + 1.3 * g.s]);
    if (wood) for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2 + g.x; const L = 2.2 + (k % 3) * 0.9; wood.rod([g.x + Math.cos(a) * 0.7 * g.s, 0.9 * g.s, g.z + Math.sin(a) * 0.7 * g.s], [g.x + Math.cos(a) * (0.9 * g.s + L), -0.05, g.z + Math.sin(a) * (0.9 * g.s + L)], 0.22 * g.s, 0x5a4636, 7); }
    // aerial roots hanging from the banyans
    if (g.sp === 'banyan' && wood) for (let k = 0; k < 8; k++) { const a = k * 0.8 + g.z; const R = (2.5 + (k % 4)) * g.s; wood.rod([g.x + Math.cos(a) * R, 0, g.z + Math.sin(a) * R], [g.x + Math.cos(a) * R * 0.9, 8 * g.s, g.z + Math.sin(a) * R * 0.9], 0.05 + (k % 2) * 0.03, 0x6b5848, 5); }
  }
  // net panels (dog / cat fences, aviary vestibule)
  if (netPanels.length) {
    const pg = new THREE.PlaneGeometry(1, 1); pg.translate(0, 0.5, 0); const uvA = pg.attributes.uv; const [u0, v0, du, dv] = cellUV(ATL.net); for (let i = 0; i < uvA.count; i++) uvA.setXY(i, u0 + uvA.getX(i) * du * 0.98, v0 + uvA.getY(i) * dv * 0.98); own(pg);
    inst(pg, std({ map: atlas, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9, color: 0x8a948a }), netPanels, { name: 'net-panels' });
  }
  // map board at the entrance
  {
    const x = 4.4, z = 53.5; if (wood) { wood.box(0.14, 2.2, 0.14, x - 1.1, 0, z, 0x5b3a22); wood.box(0.14, 2.2, 0.14, x + 1.1, 0, z, 0x5b3a22); wood.box(2.5, 1.5, 0.1, x, 0.8, z, 0x6b4a2e); }
    if (roof) { roof.boxC(2.8, 0.06, 0.6, x, 2.35, z - 0.2, 0x4f6a35, 0.35, 0, 0); roof.boxC(2.8, 0.06, 0.6, x, 2.35, z + 0.2, 0x4f6a35, -0.35, 0, 0); }
    if (kit.label3d) { const lab = kit.label3d('Forest Garden & Mini Zoo — Map\nLake & Waterfall · Stone Bridge · Wisteria Tunnel\nAviary · Petting Corner · Treehouse\nDog Garden · Cat Garden · Deer Meadow\nHorse Paddock & Trail · Wetland\nShelters ⌂ · All paths step-free', { size: 0.16, maxWidth: 2.3, bg: 'rgba(30,44,30,0.96)' }); lab.position.set(x, 1.55, z + 0.06); group.add(lab); }
    kit.addCollider([x - 1.25, 0, z - 0.2], [x + 1.25, 2.2, z + 0.2]);
    kit.addInteractable({ id: 'map', pos: [x, 1.5, z + 0.4], radius: 2.6, label: 'Forest Garden map', onUse: () => kit.act && kit.act.toast && kit.act.toast('Forest Garden & Mini Zoo: lake + waterfall (centre), aviary (left), dog & cat gardens (right), deer meadow & horse paddock (back), wetland (west). Shelters at three corners.') });
  }
  // flush merged builders
  const flush = (b, m, name, par) => { if (!b) return null; const ms = b.mesh(m); if (ms) { ms.name = 'grove:' + name; (par || group).add(ms); } return ms; };
  flush(stone, stoneM, 'stone'); flush(wood, woodM, 'wood'); flush(metal, metalM, 'metal'); flush(plain, plainM, 'plain'); flush(roof, roofM, 'roof');

  // wisteria racemes + ivy curtains under the bridge & arches
  inst(cardGeo(ATL.wisteria, 0.5, 0.9, 2, true), cardMat('wisteria', 0.12, 1.1, true, { emissive: 0x120818 }), wisteria, { name: 'wisteria' });
  {
    const ivy = []; const r = mulberry(55);
    for (let i = 0; i < 24; i++) { const z = -10 + r() * 10; ivy.push({ x: BRIDGE_X + (r() < 0.5 ? -1.5 : 1.5), y: 0.72 * Math.sin(Math.PI * clamp((z - BR_Z0) / (BR_Z1 - BR_Z0), 0, 1)) + 0.55, z, s: 0.6, sy: 0.5 + r() * 0.5, ry: Math.PI / 2 }); }
    for (const g of giants) for (let i = 0; i < 6; i++) { const a = r() * 6.28; ivy.push({ x: g.x + Math.cos(a) * 3.5 * g.s, y: 6 + r() * 3, z: g.z + Math.sin(a) * 3.5 * g.s, s: 1.1, sy: 2.2 + r() * 2, ry: r() * 6.28 }); }
    inst(cardGeo(ATL.ivy, 0.7, 1.2, 2, true), cardMat('ivy', 0.1, 0.4, true), ivy, { name: 'ivy' });
  }

  // lanterns (instanced paper bodies glowing at night + dark caps)
  {
    const body = own(new THREE.CylinderGeometry(0.17, 0.2, 0.42, 10, 1)); const cap = own(new THREE.CylinderGeometry(0.06, 0.22, 0.12, 10, 1));
    const LC = [0xffc27a, 0xffb05a, 0xffd59a, 0xff9d6a];
    const bm = glowPatch(std({ roughness: 0.7, metalness: 0, color: 0xf3dcc0 }), U_GLOW_LANTERN, 'lantern', 0.0);
    inst(body, bm, lanterns.map((l, i) => ({ x: l.x, y: l.y, z: l.z, s: l.s, c: LC[i % 4] })), { name: 'lanterns' });
    inst(cap, std({ color: 0x2b2a2e, roughness: 0.5, metalness: 0.6 }), lanterns.map((l) => ({ x: l.x, y: l.y + 0.27 * l.s, z: l.z, s: l.s })), { name: 'lantern-caps' });
  }
  // fake light pools on the ground under lanterns + teal bioluminescent pools around the giant trees (additive, night only)
  let poolM = null;
  {
    const ptex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    if (ptex) {
      const pg = own(new THREE.PlaneGeometry(1, 1)); pg.rotateX(-Math.PI / 2);
      poolM = own(new THREE.MeshBasicMaterial({ map: ptex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      poolM.userData.noWeather = true;
      const list = [];
      for (const l of lanterns) { if (l.y > 4) continue; const dy = Math.max(0.6, l.y); const sz = 2.2 + dy * 1.6; list.push({ x: l.x, y: 0.07 + (l.y > 1.9 && Math.abs(l.x - treehouse.x) < 6 && Math.abs(l.z - treehouse.z) < 6 ? 1.5 : 0), z: l.z, sx: sz, sz, c: 0xffa040, k: 0.55 }); }
      for (const g of giants) for (let i = 0; i < 3; i++) { const a = i * 2.1 + g.z; const R = 2.2 * g.s + i; list.push({ x: g.x + Math.cos(a) * R, y: 0.06, z: g.z + Math.sin(a) * R, sx: 4 + i, sz: 4 + i, c: i === 1 ? 0x8a6dff : 0x30e0c0, k: 0.45 }); }
      inst(pg, poolM, list, { name: 'light-pools', receive: false });
    }
  }
  // a few real lights (tier budget) at the most important places: entrance, bridge, waterfall glow, treehouse
  const lights = [];
  {
    const n = [0, 2, 4, 5][T]; const spots = [[0, 2.8, 51, 0xffb066], [BRIDGE_X, 1.8, -3.5, 0xffb066], [PLUNGE.x, 1.0, PLUNGE.z + 2, 0x7fe8ff], [treehouse.x, 4, treehouse.z, 0xffb066], [0, 3.6, 35, 0xd9a0ff]];
    for (let i = 0; i < n; i++) { const s = spots[i]; const L = new THREE.PointLight(s[3], 0, 16, 2); L.position.set(s[0], s[1], s[2]); L.castShadow = false; group.add(L); lights.push(L); }
  }

  /* ================================================================ fireflies (dusk / night) */
  const ffU = { uTime: gl('uTime', 0), uNight: { value: 0 }, uScale: { value: 420 } };
  {
    const n = [320, 560, 800, 1000][T]; const a = new Float32Array(n * 3), sd = new Float32Array(n * 4); const r = mulberry(4321);
    for (let i = 0; i < n; i++) { let x, z; for (let k = 0; k < 8; k++) { x = (r() - 0.5) * 108; z = (r() - 0.5) * 108; if (lakeSDF(x, z) > -3 || r() < 0.3) break; } a[i * 3] = x; a[i * 3 + 1] = 0.4 + r() * 2.4; a[i * 3 + 2] = z; sd[i * 4] = r(); sd[i * 4 + 1] = 0.4 + r() * 0.9; sd[i * 4 + 2] = 0.6 + r() * 1.6; sd[i * 4 + 3] = r(); }
    const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aSd', new THREE.BufferAttribute(sd, 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 85);
    const m = own(new THREE.ShaderMaterial({
      uniforms: ffU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uTime; uniform float uScale; uniform float uNight; attribute vec4 aSd; varying float vB;
        void main() { float t = uTime * aSd.y + aSd.x * 40.0; vec3 p = position + vec3(sin(t * 0.37) * aSd.z + sin(t * 1.3) * 0.25, sin(t * 0.61) * 0.5, cos(t * 0.29) * aSd.z + cos(t * 1.1) * 0.25);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float bl = pow(max(0.0, sin(uTime * (0.9 + aSd.w) + aSd.x * 31.0)), 3.0);
          vB = bl * uNight * smoothstep(70.0, 25.0, -mv.z); gl_PointSize = clamp(uScale * (0.06 + 0.05 * bl) / -mv.z, 1.0, 22.0) * step(0.001, vB); }`,
      fragmentShader: `varying float vB; void main() { vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; float a = (smoothstep(0.5, 0.0, d) * 0.6 + smoothstep(0.12, 0.0, d)) * vB; gl_FragColor = vec4(vec3(0.85, 1.0, 0.45) * a, a); }`,
    }));
    const pts = new THREE.Points(g, m); pts.name = 'grove:fireflies'; pts.renderOrder = 6; detail.add(pts);
  }

  /* ================================================================ trees (flora generator, own instanced system, time-sliced) */
  let treeSys = null; let treeDone = false;
  const willowPos = [2.25, 0.85, -0.55, 2.95, -2.75].map((th) => { const R = shoreR(th) + 1.9; return { x: LAKE_C[0] + Math.cos(th) * R, z: LAKE_C[1] + Math.sin(th) * R, sp: 'willow', s: 1.0 + (th % 0.3) }; });
  const accents = [{ x: -12.5, z: -15.5, sp: 'maple', s: 1.0 }, { x: -21.5, z: 7.5, sp: 'maple', s: 0.9 }, { x: 9, z: 19, sp: 'cherry', s: 1.0 }, { x: -9, z: 21, sp: 'cherry', s: 0.95 }, { x: 10.5, z: 52, sp: 'cherry', s: 0.9 }, { x: -10.5, z: 52, sp: 'cherry', s: 0.9 }, { x: 23, z: -28, sp: 'maple', s: 1.1 }, { x: -4, z: -33, sp: 'maple', s: 0.9 }];
  const bamboo = []; for (const [bx, bz] of [[-52, -4], [-44, 36], [52, 30], [22, 52], [-26, 52], [44, -6]]) for (let i = 0; i < 4; i++) bamboo.push({ x: bx + (i % 2) * 1.8 - 0.9, z: bz + Math.floor(i / 2) * 1.8 - 0.9, sp: 'bamboo', s: 0.9 + (i % 3) * 0.12 });
  const fillers = []; { const r = mulberry(2024); for (let i = 0; i < [18, 26, 34, 40][T]; i++) { const x = (r() - 0.5) * 112, z = (r() - 0.5) * 112; if (lakeSDF(x, z) < 4 || distToPaths(x, z) < 3 || inBlock(x, z, 3)) continue; if (Object.values(habitats).some((h) => Math.hypot(h.c[0] - x, h.c[1] - z) < (h.r || Math.max(h.w, h.d) / 2) + 3)) continue; if (giants.some((g) => Math.hypot(g.x - x, g.z - z) < 9)) continue; fillers.push({ x, z, sp: r() < 0.5 ? 'neem' : r() < 0.5 ? 'peepal' : 'kachnar', s: 0.8 + r() * 0.3 }); } }
  const plantList = giants.concat(willowPos, accents, bamboo, fillers);
  const treeRecs = [];
  function* growTrees() {
    const THREEm = THREE; const SP = require('../flora/species.js'); const TG = require('../flora/treegen.js'); const TX = require('../flora/textures.js'); const TR = require('../flora/trees.js');
    const ftier = SP.tierOf ? SP.tierOf(tier) : tier;
    const cell = T === 0 ? 96 : T === 1 ? 128 : 192;
    const atlasOut = {}; yield* TX.leafAtlas(cell * SP.ATLAS_GRID, atlasOut); yield 'atlas';
    const barkOut = {}; yield* TX.barkLayers(T >= 2 ? 256 : 128, barkOut); yield 'bark';
    const parent = group.parent || group;
    treeSys = TR.createTreeSystem(THREEm, engine, { tier: ftier, parent, atlas: atlasOut.canvas, bark: barkOut });
    const protos = {}; const used = Array.from(new Set(plantList.map((p) => p.sp))).filter((s) => SP.SPECIES[s]);
    for (const sp of used) {
      const sk = TG.growSkeleton(sp, sp === 'banyan' ? 7 : 3); const slots = TG.cardSlots(sk, 3); yield 'sk';
      const sc = TG.budgetScale(sp); const lods = []; for (let l = 0; l < 3; l++) { lods.push(TG.buildLOD(sk, l, Math.floor(SP.lodBudget(ftier, l) * sc), slots)); yield 'lod'; }
      protos[sp] = treeSys.addPrototype(sp, lods);
    }
    const yAxis = new THREEm.Vector3(0, 1, 0);
    plantList.forEach((p, i) => {
      if (protos[p.sp] == null) return; const w = kit.toWorld([p.x, 0, p.z]); const rot = (i * 2.399) % 6.283;
      const tr = treeSys.addTree({ proto: protos[p.sp], x: w.x, y: 0, z: w.z, rot, scale: p.s, tint: new THREEm.Color(1 + ((i * 37) % 9 - 4) * 0.015, 1 + ((i * 53) % 7 - 3) * 0.02, 1) });
      treeRecs.push({ x: w.x, z: w.z, species: p.sp, height: tr.height, hero: !!p.sp.match(/banyan|peepal|willow/) });
      const pr = treeSys.protos[protos[p.sp]];
      if (pr && pr.perches && (p.sp === 'banyan' || p.sp === 'peepal' || p.sp === 'willow')) for (const q of pr.perches.slice(0, 3)) { const v = new THREEm.Vector3(q[0], q[1], q[2]).multiplyScalar(p.s).applyAxisAngle(yAxis, rot); v.x += w.x; v.z += w.z; perches.push(v); }
    });
    yield* treeSys.finalize();
    treeDone = true;
    // publish to the flora service (perches for birds, tree list for audio rustle)
    const fl = world && world.flora; if (fl && Array.isArray(fl.trees)) { for (const t of treeRecs) fl.trees.push(t); if (Array.isArray(fl.perches)) for (const p of perches) fl.perches.push(p); }
  }
  const perches = [];
  if (engine && engine.renderer && typeof document !== 'undefined') {
    let runSliced = null; try { runSliced = require('../flora/index.js').runSliced; } catch (e) { runSliced = null; }
    const start = () => { try { const it = growTrees(); if (runSliced) runSliced(it, 24, () => {}).catch((e) => console.warn('[grove] trees', e)); else { for (;;) { if (it.next().done) break; } } } catch (e) { console.warn('[grove] trees', e); } };
    setTimeout(start, 0);
  }

  /* ================================================================ habitats + water API (WORLD coords) */
  const wpt = (p) => toW(p[0], p[1]);
  const H = {};
  {
    const lc = toW(LAKE_C[0], LAKE_C[1]);
    H.lake = { center: lc, radius: 15.5, waterY: WATER_Y, contains: (x, z) => { const l = fromW(x, z); return lakeSDF(l[0], l[1]) < 0; } };
    H.deerMeadow = { center: wpt(habitats.deerMeadow.c), radius: habitats.deerMeadow.r - 1, fence: true };
    H.aviary = { center: wpt(habitats.aviary.c), radius: habitats.aviary.r - 0.8, fence: true, height: 7.5, perches: habitats.aviary.perches.map((p) => { const v = kit.toWorld(p); return [v.x, v.y, v.z]; }) };
    H.dogGarden = { center: wpt(habitats.dogGarden.c), radius: Math.min(habitats.dogGarden.w, habitats.dogGarden.d) / 2 - 0.8, fence: true, toys: (habitats.dogGarden.toys || []).map(wpt) };
    H.catGarden = { center: wpt(habitats.catGarden.c), radius: Math.min(habitats.catGarden.w, habitats.catGarden.d) / 2 - 0.6, fence: true };
    H.petting = { center: wpt(habitats.petting.c), radius: Math.min(habitats.petting.w, habitats.petting.d) / 2 - 0.6, fence: true };
    H.paddock = { center: wpt(habitats.paddock.c), radius: Math.min(habitats.paddock.w, habitats.paddock.d) / 2 - 0.8, fence: true, gate: wpt([habitats.paddock.c[0] + 4, habitats.paddock.c[1] + habitats.paddock.d / 2]) };
    H.wetland = { center: wpt(POND_C), radius: POND_R - 0.5, fence: false, waterY: WATER_Y };
    H.trail = trail.map(wpt);
    H.shelters = shelters.map(wpt);
    H.benches = []; H.entrance = wpt([0, 54]); H.zone = 'grove';
    H.waterfall = { pos: (() => { const v = kit.toWorld([PLUNGE.x, 1, PLUNGE.z]); return [v.x, v.y, v.z]; })() };
  }
  const waterAPI = {
    level: WATER_Y,
    heightAt(x, z, t) { if (!water) return WATER_Y; const l = fromW(x, z); return WATER_Y + water.heightAt(l[0], l[1], t); },
    ripple(x, z, s) { if (!water) return; const l = fromW(x, z); water.ripple(l[0], l[1], s); },
    contains(x, z) { const l = fromW(x, z); return lakeSDF(l[0], l[1]) < 0; },
  };
  if (world) {
    world.habitats = Object.assign(world.habitats || {}, H);
    world.water = waterAPI;
    const prev = world.noTree; world.noTree = (x, z) => { if (prev && prev(x, z)) return true; const l = fromW(x, z); return Math.abs(l[0]) < 61 && Math.abs(l[1]) < 61; };
    if (Array.isArray(world.minimap) && !world.minimap.some((m) => m.id === 'grove')) world.minimap.push({ id: 'grove', x: kit.zone.center.x, z: kit.zone.center.z, name: 'Forest Garden & Mini Zoo', ur: 'باغ اور چڑیا گھر' });
  }
  kit.anchor('inside', [0, 1.6, 15]); kit.anchor('exhibit', [PLUNGE.x, 1.6, PLUNGE.z + 6]); kit.anchor('lake', [LAKE_C[0], 1, LAKE_C[1]]);
  kit.addInteractable({ id: 'waterfall', pos: [PLUNGE.x, 1.4, PLUNGE.z + 7.5], radius: 4, label: 'Waterfall & koi pond', onUse: () => kit.act && kit.act.toast && kit.act.toast('Koi glide under the lilies; the waterfall\'s spray cools the air. Sit a while — many people find water sounds relaxing (evidence on restorative environments is mixed but encouraging).') });

  /* ================================================================ weather / night / audio / per-frame */
  let nightF = 0, rainF = 0, mistF = 0, weatherState = null, wTimer = 0, floraCleared = false, roar = null, roarTried = false, near = true;
  let tod = 'day';
  function applyWeather(st) { weatherState = st; if (water) water.setWeather(st); rainF = st && st.rain ? st.rain : 0; mistF = st ? (st.mist || st.fog || 0) : 0; }
  const camPos = new THREE.Vector3(), camLocal = new THREE.Vector3(); const gInv = new THREE.Matrix4();
  let dropT = 0, lastT = -1;
  function update(dt, t) {
    if (t === lastT) return; lastT = t; dt = Math.min(dt || 0.016, 0.1);
    const cam = engine && engine.camera;
    if (cam) { cam.getWorldPosition(camPos); gInv.copy(group.matrixWorld).invert(); camLocal.copy(camPos).applyMatrix4(gInv); }
    const dist = cam ? Math.hypot(camLocal.x, camLocal.z) : 0; near = dist < 150;
    // daylight → night factor (lanterns, moss, mushrooms, fireflies, water shimmer)
    const day = G.uDaylight ? G.uDaylight.value : (tod === 'night' ? 0 : tod === 'dusk' ? 0.4 : 1);
    const nT = 1 - sstep(0.12, 0.55, day); nightF += (nT - nightF) * Math.min(1, dt * 1.2);
    wTimer -= dt; if (wTimer <= 0) { wTimer = 1; const ws = sim.services && sim.services.weather; if (ws && typeof ws.get === 'function') { try { const st = ws.get(); if (st) applyWeather(st); } catch (e) { /* guard */ } } }
    U_GLOW_LANTERN.value = nightF * 2.6 + (1 - nightF) * 0.04 + (rainF > 0.5 ? 0.6 : 0) * (1 - nightF);
    U_GLOW_MUSH.value = nightF * 3.2; U_GLOW_MOSS.value = nightF * 0.7; if (poolM) poolM.opacity = nightF * 0.9;
    ffU.uNight.value = Math.max(0, nightF - 0.15) * (1 - rainF * 0.85);
    for (const L of lights) L.intensity = nightF * (L.color.b > 0.9 ? 6 : 14);
    const mistTarget = Math.min(0.55, 0.08 + nightF * 0.18 + mistF * 0.5 + rainF * 0.15);
    for (const m of mistMeshes) m.U.uAmt.value += ((m.key === 'plume' ? m.base + rainF * 0.1 : mistTarget) - m.U.uAmt.value) * Math.min(1, dt * 0.5);
    for (const m of mistMeshes) { if (engine && engine.scene && engine.scene.fog && engine.scene.fog.color) m.U.uCol.value.copy(engine.scene.fog.color).lerp(new THREE.Color(1, 1, 1), 0.35); }
    if (water) {
      water.update(dt, t);
      // player at the shore / drone downwash / rain on the lake make ripples
      if (cam && near) {
        const sd = lakeSDF(camLocal.x, camLocal.z); const mode = sim.services && sim.services.controls && sim.services.controls.mode;
        dropT -= dt;
        if (dropT <= 0) {
          dropT = 0.35;
          if (mode === 'drone' && camLocal.y < 20 && sd < 0) water.ripple(camLocal.x, camLocal.z, Math.min(1.2, (20 - camLocal.y) / 12));
          else if (sd < 1.6 && sd > -0.5 && camLocal.y < 3) water.ripple(camLocal.x - 0.0, camLocal.z, 0.35);
        }
      }
    }
    for (const u of updaters) { try { u(dt, t, near); } catch (e) { /* keep running */ } }
    if (treeSys && treeDone && cam) { try { treeSys.update(cam); } catch (e) { /* ignore */ } }
    // flora: clear the generic trees/grass from the grove footprint and the lake once the flora service is ready
    if (!floraCleared && world && world.flora && world.flora.ready && typeof world.flora.clearArea === 'function') {
      floraCleared = true;
      world.flora.ready.then(() => { try { const c = kit.zone.center; world.flora.clearArea(c.x, c.z, 64); for (const [lx, lz] of [[-50, -50], [50, -50], [-50, 50], [50, 50]]) { const w = toW(lx, lz); world.flora.clearArea(w[0], w[1], 14); } } catch (e) { /* ignore */ } }).catch(() => {});
    }
    // waterfall roar (spatial, lazy once the audio context exists)
    if (!roar && !roarTried) {
      const a = sim.services && sim.services.audio;
      if (a && a.ctx && a.buffers && typeof a.spatial === 'function') {
        roarTried = true;
        try {
          const p = kit.toWorld([PLUNGE.x, 1.5, PLUNGE.z]); const src = a.spatial({ bus: 'nature', pos: [p.x, p.y, p.z], ref: 4, max: 140, roll: 1.2, reverb: 0.25, gain: (sim.settings && sim.settings.calmMode) ? 0.5 : 0.9 });
          if (src.ok) {
            const c = a.ctx; const mk = (buf, type, f, q, g) => { const s = c.createBufferSource(); s.buffer = a.buffers[buf] || a.buffers.white; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = g; s.connect(fl); fl.connect(gn); gn.connect(src.input); s.start(0, Math.random() * 1.5); return s; };
            roar = { src, s: [mk('brown', 'lowpass', 380, 0.6, 0.55), mk('pink', 'bandpass', 1400, 0.5, 0.22), mk('white', 'highpass', 5200, 0.4, 0.05)] };
          } else src.dispose();
        } catch (e) { roar = null; }
      } else if (t > 600) roarTried = true;
    }
    void dropT;
  }
  let removeUpdate = null;
  if (engine && typeof engine.addUpdate === 'function') removeUpdate = engine.addUpdate((dt, t) => { try { update(dt, t); } catch (e) { if (!build._warned) { build._warned = true; console.warn('[grove] update', e); } } });

  return {
    alwaysUpdate: true,
    update,
    habitats: H, water: waterAPI,
    setTimeOfDay(t) { tod = t; },
    setWeather(st) { applyWeather(st); },
    stats: () => ({ lanterns: lanterns.length, pads: pads.length, koi: koi.length, trees: treeRecs.length, treesReady: treeDone }),
    dispose() {
      if (removeUpdate) removeUpdate();
      if (roar) { try { for (const s of roar.s) s.stop(); roar.src.dispose(); } catch (e) { /* ignore */ } }
      if (water) water.dispose(); if (treeSys) treeSys.dispose();
      for (const o of owned) { try { o.dispose(); } catch (e) { /* ignore */ } }
      if (world && world.water === waterAPI) world.water = null;
    },
  };
}

module.exports = { id: ID, build, lakeSDF, loopR, shoreR, WATER_Y };
