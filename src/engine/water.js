'use strict';
/**
 * Water surface (B7, WS6). Reusable lake / pond water:
 *  - sum of Gerstner waves (5 wavelengths, 9 m → 1.1 m) whose amplitude follows the global wind (engine.globals
 *    uWindSpeed / uWindDir / uGust), damped to zero at the shoreline so the edge never lifts off the bank;
 *  - per-pixel analytic wave normals + scrolling micro-detail, interactive ripple rings (ring buffer of 16 impulses:
 *    `ripple(x, z, s)`), rain-drop rings (procedural cells, strength = weather rain / uWet);
 *  - depth-based colour (baked shore/depth field), transparency as a refraction approximation (the lake bed with
 *    projected caustics is rendered below it), Fresnel sky reflection (scene env map on Medium+, horizon-colour
 *    fallback otherwise) and the SSR flag (userData.ssr) on High+;
 *  - shoreline foam driven by the baked distance-to-shore field, animated, never in open water.
 *
 * PURE part (no THREE / DOM; unit-tested in test/water.test.js):
 *   waveSet(windSpeed, windDirRad) → [{dx, dz, k, w, A, H, phi}]
 *   gerstner(x, z, t, waves, damp) → {x, y, z} displacement at the rest position (x, z)
 *   heightAt(x, z, t, waves, damp) → surface height offset at the DISPLACED position (x, z) (CPU twin of the shader:
 *     3 fixed-point iterations invert the horizontal Gerstner shift). Bounded by Σ A.
 *   bakeShore(sdf, box, n) → {data: Uint8Array RGBA n×n, box} (R = signed distance, G = depth, B = foam mask)
 *
 * THREE part (lazy-requires three):
 *   (the bed material expects a float vertex attribute aWet: 1 under water, 0 on the bank — caustics mask)
 *   createWater(engine, opts) → { mesh, bed, material, bedMaterial, ripple(x, z, s), setWeather(state),
 *     update(dt, t), heightAt(x, z, t), dispose() }   (x, z in the mesh's LOCAL frame)
 */

/* ------------------------------------------------------------------ pure */
const G = 9.81;
/** Base wave table: wavelength (m), direction offset from the wind (rad), amplitude at scale 1 (m), phase. */
const WAVES = [
  { L: 9.0, off: 0.0, a: 0.055, phi: 0.0 },
  { L: 5.3, off: 0.42, a: 0.036, phi: 1.7 },
  { L: 3.1, off: -0.55, a: 0.022, phi: 4.1 },
  { L: 1.7, off: 0.95, a: 0.012, phi: 2.6 },
  { L: 1.1, off: -1.2, a: 0.007, phi: 5.3 },
];
const MAX_SCALE = 1.9;
/** Amplitude scale from wind speed (m/s): calm pond ≈ 0.2, fresh breeze ≈ 0.8, storm ≈ 1.9. */
function ampScale(ws) { const w = Number.isFinite(ws) ? Math.max(0, Math.min(ws, 18)) : 2; return Math.min(MAX_SCALE, 0.16 + 0.1 * w + 0.0012 * w * w * w / 4); }
function waveSet(windSpeed, windDir) {
  const s = ampScale(windSpeed); const d0 = Number.isFinite(windDir) ? windDir : 0; const N = WAVES.length;
  return WAVES.map((w) => {
    const k = (2 * Math.PI) / w.L, A = w.a * s, a = d0 + w.off;
    const H = Math.min(1.1 * A, 0.75 / (k * N)); // horizontal (choppiness) amplitude, kept below the loop limit
    return { dx: Math.cos(a), dz: Math.sin(a), k, w: Math.sqrt(G * k), A, H, phi: w.phi };
  });
}
function maxHeight(waves) { let s = 0; for (const w of waves) s += w.A; return s; }
function dampOf(damp, x, z) { if (typeof damp === 'function') { const d = damp(x, z); return Number.isFinite(d) ? Math.max(0, Math.min(1, d)) : 0; } return 1; }
function gerstner(x, z, t, waves, damp) {
  let ox = 0, oy = 0, oz = 0;
  for (const w of waves) {
    const th = w.k * (w.dx * x + w.dz * z) - w.w * t + w.phi; const c = Math.cos(th), s = Math.sin(th);
    ox += w.H * w.dx * c; oz += w.H * w.dz * c; oy += w.A * s;
  }
  const d = dampOf(damp, x, z);
  return { x: ox * d, y: oy * d, z: oz * d };
}
function heightAt(x, z, t, waves, damp) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(t)) return 0;
  let px = x, pz = z;
  for (let i = 0; i < 3; i++) { const g = gerstner(px, pz, t, waves, damp); px = x - g.x; pz = z - g.z; }
  return gerstner(px, pz, t, waves, damp).y;
}
/** Bake a signed-distance field sdf(x, z) (negative = water) over box {minX, minZ, size} into an n×n RGBA field. */
function bakeShore(sdf, box, n) {
  n = n || 128; const data = new Uint8Array(n * n * 4); let maxDepth = 0.001;
  const vals = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = box.minX + ((i + 0.5) / n) * box.size, z = box.minZ + ((j + 0.5) / n) * box.size;
    const d = sdf(x, z); vals[j * n + i] = d; if (-d > maxDepth) maxDepth = -d;
  }
  for (let k = 0; k < n * n; k++) {
    const d = vals[k]; const e = Math.max(-8, Math.min(8, d));
    data[k * 4] = Math.round(((e + 8) / 16) * 255);
    data[k * 4 + 1] = Math.round(Math.max(0, Math.min(1, Math.sqrt(Math.max(0, -d) / maxDepth))) * 255);
    data[k * 4 + 2] = d > -1.6 && d < 0.4 ? 255 : 0; data[k * 4 + 3] = 255;
  }
  return { data, box, n, maxDepth };
}

/* ------------------------------------------------------------------ shaders */
const WAVE_GLSL = /* glsl */`
uniform vec4 uWv[5];   // dx, dz, k, w
uniform vec4 uWa[5];   // A, H, phi, -
uniform sampler2D uShore; uniform vec4 uShoreBox; // minX, minZ, size, -
float w_damp(vec2 p) { vec2 uv = (p - uShoreBox.xy) / uShoreBox.z; float sd = texture2D(uShore, uv).r * 16.0 - 8.0; return smoothstep(-0.2, -3.2, sd); }
vec3 w_gerstner(vec2 p, float t, out vec3 nrm) {
  vec3 o = vec3(0.0); vec3 n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < 5; i++) {
    vec4 a = uWv[i]; vec4 b = uWa[i];
    float th = a.z * dot(a.xy, p) - a.w * t + b.z; float c = cos(th), s = sin(th);
    o.x += b.y * a.x * c; o.z += b.y * a.y * c; o.y += b.x * s;
    float wa = a.z * b.x; n.x -= a.x * wa * c; n.z -= a.y * wa * c; n.y -= a.z * b.y * s;
  }
  nrm = n; return o;
}`;

const VERT_PRE = /* glsl */`
uniform float uTime;
${WAVE_GLSL}
varying vec2 vBase; varying float vDamp; varying vec3 vWPos;`;
const VERT_BEGIN = /* glsl */`
vec3 transformed = vec3(position);
vBase = position.xz;
float wd = w_damp(position.xz); vDamp = wd;
vec3 wn; vec3 wo = w_gerstner(position.xz, uTime, wn);
transformed += wo * wd;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

const FRAG_PRE = /* glsl */`
uniform float uTime; uniform float uRain; uniform float uNight; uniform float uNoEnv; uniform float uDay;
uniform vec3 uSkyCol; uniform vec3 uShallow; uniform vec3 uDeep; uniform mat3 uModelRot;
uniform vec4 uRip[16]; uniform vec4 uSpot; // waterfall plunge: x, z, radius, strength
${WAVE_GLSL}
varying vec2 vBase; varying float vDamp; varying vec3 vWPos;
float w_h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float w_vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(w_h(i), w_h(i + vec2(1, 0)), f.x), mix(w_h(i + vec2(0, 1)), w_h(i + vec2(1, 1)), f.x), f.y); }
vec2 w_detail(vec2 p, float t) {
  vec2 g = vec2(0.0); float e = 0.08;
  vec2 q1 = p * 1.7 + vec2(t * 0.21, t * 0.13); vec2 q2 = p * 3.9 - vec2(t * 0.17, -t * 0.26);
  float a = w_vn(q1), b = w_vn(q2);
  g.x = (w_vn(q1 + vec2(e, 0.0)) - a) + 0.6 * (w_vn(q2 + vec2(e, 0.0)) - b);
  g.y = (w_vn(q1 + vec2(0.0, e)) - a) + 0.6 * (w_vn(q2 + vec2(0.0, e)) - b);
  return g / e;
}
// expanding ring: returns slope along the radial direction
vec2 w_ring(vec2 p, vec2 c, float age, float s, float speed) {
  vec2 d = p - c; float r = length(d) + 1e-4; float front = age * speed;
  float x = r - front; float env = exp(-x * x * 6.0) * exp(-age * 1.6) * s;
  float sl = cos(x * 14.0) * env * 2.2;
  return d / r * sl;
}`;

const FRAG_NORMAL = /* glsl */`
vec3 wn0; w_gerstner(vBase, uTime, wn0);
float dmp = vDamp;
vec3 nl = normalize(mix(vec3(0.0, 1.0, 0.0), wn0, dmp));
vec2 slope = w_detail(vBase, uTime) * (0.05 + 0.05 * uRain);
for (int i = 0; i < 16; i++) { vec4 r = uRip[i]; float age = uTime - r.z; if (r.w > 0.0 && age > 0.0 && age < 4.0) slope += w_ring(vBase, r.xy, age, r.w, 1.15); }
if (uSpot.w > 0.0) { float dd = length(vBase - uSpot.xy); slope += w_ring(vBase, uSpot.xy, mod(uTime, 1.4), uSpot.w * smoothstep(uSpot.z * 2.5, 0.0, dd), 1.6) + w_ring(vBase, uSpot.xy, mod(uTime + 0.7, 1.4), uSpot.w * smoothstep(uSpot.z * 2.5, 0.0, dd), 1.6); }
if (uRain > 0.01) {
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 1.6 : 2.3; vec2 cp = vBase * sc + float(k) * 7.31; vec2 cell = floor(cp); vec2 f = fract(cp);
    float rnd = w_h(cell + float(k) * 3.7); vec2 ctr = vec2(w_h(cell + 1.3), w_h(cell + 2.9)) * 0.6 + 0.2;
    float age = fract(uTime * (0.7 + rnd * 0.6) + rnd);
    if (rnd < uRain * 0.95) slope += w_ring(f, ctr, age, 0.55, 0.5) * sc * 0.35;
  }
}
nl = normalize(nl + vec3(-slope.x, 0.0, -slope.y));`;
const FRAG_NORMAL_SET = /* glsl */`
normal = normalize(mat3(viewMatrix) * (uModelRot * nl));`;

const FRAG_COLOR = /* glsl */`
vec2 suv = (vBase - uShoreBox.xy) / uShoreBox.z; vec4 sh = texture2D(uShore, suv);
float sd = sh.r * 16.0 - 8.0; float depth = sh.g;
if (sd > 0.35) discard;
vec3 wV = normalize(cameraPosition - vWPos);
vec3 nW = normalize(uModelRot * nl);
float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(nW, wV), 0.0, 1.0), 5.0);
vec3 wcol = mix(uShallow, uDeep, smoothstep(0.0, 0.85, depth));
// shoreline foam (only within ~1.6 m of the bank; animated lace) + waterfall plunge foam
float fn = w_vn(vBase * 2.3 + vec2(uTime * 0.12, -uTime * 0.09)) * 0.6 + w_vn(vBase * 6.1 - uTime * 0.2) * 0.4;
float band = smoothstep(-1.7, -0.15, sd) * smoothstep(0.35, -0.05, sd);
float lap = 0.5 + 0.5 * sin(sd * 7.0 + uTime * 1.7 + fn * 3.0);
float foam = band * smoothstep(0.42, 0.75, fn * 0.7 + lap * 0.5) * (0.65 + 0.35 * uRain);
if (uSpot.w > 0.0) { float dd = length(vBase - uSpot.xy); foam = max(foam, smoothstep(uSpot.z * 1.6, uSpot.z * 0.3, dd) * smoothstep(0.25, 0.7, fn + 0.25)); }
foam = clamp(foam, 0.0, 1.0);
float alpha = mix(0.38, 0.93, smoothstep(0.0, 0.7, depth));
alpha = mix(alpha, 1.0, fres * 0.6);
diffuseColor.rgb = mix(wcol, vec3(0.92, 0.95, 0.96), foam);
diffuseColor.a = clamp(max(alpha, foam), 0.0, 1.0) * smoothstep(0.35, 0.0, sd);`;

const FRAG_EMIT = /* glsl */`
totalEmissiveRadiance += uSkyCol * fres * (0.25 + 0.75 * uNoEnv) * (1.0 - foam) * 0.9;
// soft bioluminescent shimmer at night near the shore (fantasy grove), never in daylight
totalEmissiveRadiance += vec3(0.05, 0.55, 0.5) * uNight * (band * smoothstep(0.5, 0.85, fn) * 0.9 + smoothstep(0.62, 0.95, w_vn(vBase * 0.9 + uTime * 0.05)) * 0.12);`;

/* ------------------------------------------------------------------ THREE part */
function createWater(engine, opts) {
  const THREE = require('three');
  opts = opts || {};
  const tier = (engine && engine.tier) || opts.tier || 'medium';
  const glob = (engine && engine.globals) || {};
  const gl = (k, v) => glob[k] || { value: v };
  const owned = [];
  const box = opts.box; // {minX, minZ, size} local
  const baked = bakeShore(opts.sdf, box, opts.fieldRes || 128);
  const shoreTex = new THREE.DataTexture(baked.data, baked.n, baked.n, THREE.RGBAFormat, THREE.UnsignedByteType);
  shoreTex.magFilter = THREE.LinearFilter; shoreTex.minFilter = THREE.LinearFilter; shoreTex.wrapS = shoreTex.wrapT = THREE.ClampToEdgeWrapping; shoreTex.needsUpdate = true; owned.push(shoreTex);
  const sdfCPU = (x, z) => { const n = baked.n; const i = Math.floor(((x - box.minX) / box.size) * n), j = Math.floor(((z - box.minZ) / box.size) * n); if (i < 0 || j < 0 || i >= n || j >= n) return 8; return (baked.data[(j * n + i) * 4] / 255) * 16 - 8; };
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const dampCPU = (x, z) => smooth(-0.2, -3.2, sdfCPU(x, z));

  let windSpeed = 2, windDir = 0, rain = 0, night = 0;
  let waves = waveSet(windSpeed, windDir);
  const uWv = []; const uWa = []; for (let i = 0; i < 5; i++) { uWv.push(new THREE.Vector4()); uWa.push(new THREE.Vector4()); }
  const yaw = opts.yaw || 0; // mesh frame yaw in the world (to bring the world wind into the local frame)
  const uModelRot = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(yaw));
  const rip = []; for (let i = 0; i < 16; i++) rip.push(new THREE.Vector4(0, 0, -100, 0));
  let ripHead = 0;
  const U = {
    uTime: gl('uTime', 0), uWv: { value: uWv }, uWa: { value: uWa }, uShore: { value: shoreTex }, uShoreBox: { value: new THREE.Vector4(box.minX, box.minZ, box.size, 0) },
    uRain: { value: 0 }, uNight: { value: 0 }, uNoEnv: { value: 1 }, uDay: gl('uDaylight', 1), uSkyCol: { value: new THREE.Color(0.55, 0.68, 0.8) },
    uShallow: { value: new THREE.Color(opts.shallow || 0x3f8f86) }, uDeep: { value: new THREE.Color(opts.deep || 0x0b3440) }, uModelRot: { value: uModelRot },
    uRip: { value: rip }, uSpot: { value: new THREE.Vector4(0, 0, 1, 0) },
  };
  function pushWaves() {
    // the global wind direction is in world XZ; express it in the local frame (rotate by −yaw)
    const ld = windDir + yaw; waves = waveSet(windSpeed, ld);
    waves.forEach((w, i) => { uWv[i].set(w.dx, w.dz, w.k, w.w); uWa[i].set(w.A, w.H, w.phi, 0); });
  }
  pushWaves();

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.0, transparent: true, depthWrite: false, envMapIntensity: 1.1 });
  mat.name = 'water:lake'; mat.userData.ssr = tier === 'high' || tier === 'ultra';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PRE).replace('#include <begin_vertex>', VERT_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PRE)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL_SET)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_NORMAL + '\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.035, 0.75, foam) + uRain * 0.06;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_EMIT);
  };
  mat.customProgramCacheKey = () => 'zehn-water-v1';
  owned.push(mat);

  // surface grid over the lake bounds (cells ≈ 0.55–0.9 m), triangles fully on land are dropped
  const seg = Math.round(box.size / ({ low: 0.95, medium: 0.7, high: 0.55, ultra: 0.45 }[tier] || 0.7));
  const pos = [], idx = []; const vid = new Int32Array((seg + 1) * (seg + 1)).fill(-1); const sdfAt = [];
  for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) { const x = box.minX + (i / seg) * box.size, z = box.minZ + (j / seg) * box.size; sdfAt.push(opts.sdf(x, z)); }
  const vtx = (i, j) => { const k = j * (seg + 1) + i; if (vid[k] < 0) { vid[k] = pos.length / 3; pos.push(box.minX + (i / seg) * box.size, 0, box.minZ + (j / seg) * box.size); } return vid[k]; };
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
    const k = j * (seg + 1) + i; const m = Math.min(sdfAt[k], sdfAt[k + 1], sdfAt[k + seg + 1], sdfAt[k + seg + 2]);
    if (m > 0.6) continue;
    const a = vtx(i, j), b = vtx(i + 1, j), c = vtx(i, j + 1), d = vtx(i + 1, j + 1); idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1; geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const uv = new Float32Array((pos.length / 3) * 2); for (let i = 0; i < pos.length / 3; i++) { uv[i * 2] = pos[i * 3] * 0.1; uv[i * 2 + 1] = pos[i * 3 + 2] * 0.1; } geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeBoundingSphere(); geo.boundingSphere.radius += 1; owned.push(geo);
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'water:surface'; mesh.position.y = opts.waterY || 0; mesh.renderOrder = 2; mesh.receiveShadow = true;
  mesh.userData.ssr = mat.userData.ssr;

  /* ---- lake bed with projected caustics (patched vertex-coloured standard material) */
  const bedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  bedMat.name = 'water:bed';
  const UB = { uTime: U.uTime, uDay: U.uDay, uWaterY: { value: opts.waterY || 0 }, uCaus: { value: 1 } };
  bedMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, UB);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying float vWet; attribute float aWet;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position; vWet = aWet;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uDay; uniform float uWaterY; uniform float uCaus; varying vec3 vBP; varying float vWet;
float causticAt(vec2 p, float t) {
  vec2 q = p; float c = 1.0; float inten = 0.005;
  for (int n = 0; n < 4; n++) { float tt = t * (1.0 - (3.5 / float(n + 1))); q = p + vec2(cos(tt - q.x) + sin(tt + q.y), sin(tt - q.y) + cos(tt + q.x)); c += 1.0 / length(vec2(p.x / (sin(q.x + tt) / inten), p.y / (cos(q.y + tt) / inten))); }
  c /= 4.0; c = 1.17 - pow(c, 1.4); return pow(abs(c), 8.0);
}`).replace('#include <color_fragment>', `#include <color_fragment>
float under = smoothstep(uWaterY + 0.02, uWaterY - 0.12, vBP.y) * vWet;
float cs = causticAt(vBP.xz * 0.9 + 17.0, uTime * 0.55) * 0.7 + causticAt(vBP.xz * 1.6 + 3.0, uTime * 0.7 + 2.0) * 0.4;
diffuseColor.rgb *= mix(1.0, 0.72, under);
diffuseColor.rgb += vec3(0.55, 0.75, 0.7) * clamp(cs, 0.0, 1.6) * under * uDay * uCaus * 0.55;`);
  };
  bedMat.customProgramCacheKey = () => 'zehn-waterbed-v1';
  owned.push(bedMat);

  /* ---- API */
  function ripple(x, z, s) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (sdfCPU(x, z) > 0.2) return;
    const t = U.uTime.value; rip[ripHead].set(x, z, t, Math.max(0.05, Math.min(1.5, s == null ? 0.6 : s))); ripHead = (ripHead + 1) % rip.length;
  }
  function setWeather(st) {
    if (!st) return;
    rain = Math.max(0, Math.min(1, +st.rain || 0));
    const h = st.hour == null ? 12 : st.hour; night = h < 5.5 || h > 19 ? 1 : (h > 18 ? (h - 18) : h < 6.5 ? (6.5 - h) : 0);
    if (st.wind && Number.isFinite(st.wind.speed)) { windSpeed = st.wind.speed; windDir = ((st.wind.dirDeg || 0) * Math.PI) / 180; }
  }
  let lastWs = -1, lastWd = 1e9, lastEnv = null;
  function update(dt, t) {
    // follow the live engine wind (B2 writes it every frame); recompute waves only when it moved noticeably
    if (glob.uWindSpeed) { windSpeed = glob.uWindSpeed.value + (glob.uGust ? glob.uGust.value * 2.5 : 0); }
    if (glob.uWindDir) { const v = glob.uWindDir.value; windDir = Math.atan2(v.y, v.x); }
    if (Math.abs(windSpeed - lastWs) > 0.25 || Math.abs(windDir - lastWd) > 0.05) { lastWs = windSpeed; lastWd = windDir; pushWaves(); }
    const wet = glob.uWet ? glob.uWet.value : 0;
    U.uRain.value += (Math.max(rain, wet > 0.6 && rain > 0 ? rain : 0) - U.uRain.value) * Math.min(1, (dt || 0.016) * 2);
    U.uNight.value += (night - U.uNight.value) * Math.min(1, (dt || 0.016) * 1.5);
    const sc = engine && engine.scene;
    if (sc) {
      const env = sc.environment || null; if (env !== lastEnv) { lastEnv = env; U.uNoEnv.value = env ? 0 : 1; }
      const fc = sc.fog && sc.fog.color ? sc.fog.color : (sc.background && sc.background.isColor ? sc.background : null);
      if (fc) U.uSkyCol.value.copy(fc);
    }
    UB.uCaus.value = 1 - U.uRain.value * 0.7;
    void t;
  }
  return {
    mesh, material: mat, bedMaterial: bedMat, uniforms: U, sdf: sdfCPU, damp: dampCPU, field: baked,
    ripple, setWeather, update,
    heightAt: (x, z, t) => heightAt(x, z, t == null ? U.uTime.value : t, waves, dampCPU),
    get waves() { return waves; }, get rain() { return U.uRain.value; },
    dispose() { for (const o of owned) { try { o.dispose(); } catch (e) { /* ignore */ } } if (mesh.parent) mesh.parent.remove(mesh); },
  };
}

module.exports = { WAVES, ampScale, waveSet, maxHeight, gerstner, heightAt, bakeShore, createWater, MAX_SCALE };
