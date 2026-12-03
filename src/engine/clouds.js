'use strict';
/**
 * Clouds (B2).
 *  - CLOUD_GLSL: shared 2D cloud coverage field (layered value-noise fbm in km on the cloud plane). The
 *    sky dome (Low/Medium layered clouds), the PMREM env pass, the star occlusion and the ground
 *    cloud-shadow patch all sample the SAME field, so shadows match the clouds overhead.
 *  - CloudVolume (High/Ultra): Schneider-style raymarched cumulus/stratus/cumulonimbus in a reduced
 *    resolution pass. 3D tileable Perlin–Worley base noise (64³) and Worley detail noise (32³) are
 *    generated at boot in time-sliced chunks (≤ ~10 ms per slice); until they are ready the sky uses
 *    the 2D path. Beer–powder lighting, dual-lobe Henyey–Greenstein phase (silver linings), sky ambient,
 *    blue-noise-style jitter, wind advection, in-cloud lightning glow and haze fade at the horizon.
 * Output RT: rgb = in-scattered radiance (sky units), a = transmittance. The dome composites it.
 */
const THREE = require('three');

// Shared GLSL: needs uniforms uCloudCover, uCloudType, uCloudOff (vec2, km) declared by the includer.
const CLOUD_GLSL = `
float zh12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float zn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(zh12(i), zh12(i + vec2(1.0,0.0)), f.x), mix(zh12(i + vec2(0.0,1.0)), zh12(i + vec2(1.0,1.0)), f.x), f.y); }
float zfbm(vec2 p){ float s = 0.0, a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8); for (int i = 0; i < 5; i++) { s += a * zn2(p); p = r * p * 2.03 + 11.7; a *= 0.5; } return s / 0.96875; }
float zfbm3(vec2 p){ float s = 0.0, a = 0.5; mat2 r = mat2(0.8, 0.6, -0.6, 0.8); for (int i = 0; i < 3; i++) { s += a * zn2(p); p = r * p * 2.03 + 11.7; a *= 0.5; } return s / 0.875; }
// Coverage 0..1 at cloud-plane position p (km). Cumulus: crisp separated cells; stratus: broad soft deck.
float cloudCoverage(vec2 p, float detail){
  vec2 q = p * 0.42 + uCloudOff;
  float b = detail > 0.5 ? zfbm(q) : zfbm3(q);
  float cov = clamp(uCloudCover, 0.0, 1.0);
  float lo = mix(1.02 - cov * 0.92, 0.88 - cov * 1.05, uCloudType);
  float w = mix(0.16, 0.42, uCloudType);
  return smoothstep(lo, lo + w, b + 0.10 * cov * uCloudType);
}
`;

/* -------------------------------------------------------------- noise gen */
function hashI(x, y, z, s) {
  let n = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ s) | 0;
  n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15;
  return (n >>> 0) / 4294967296;
}
/** Tileable Worley F1 (inverted, 0..1) with period P cells over a unit cube. */
function worley(x, y, z, P, seed) {
  const fx = x * P, fy = y * P, fz = z * P;
  const xi = Math.floor(fx), yi = Math.floor(fy), zi = Math.floor(fz);
  let d = 9;
  for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, cz = zi + k;
    const wx = ((cx % P) + P) % P, wy = ((cy % P) + P) % P, wz = ((cz % P) + P) % P;
    const px = cx + hashI(wx, wy, wz, seed), py = cy + hashI(wx, wy, wz, seed + 7), pz = cz + hashI(wx, wy, wz, seed + 13);
    const dx = px - fx, dy = py - fy, dz = pz - fz, dd = dx * dx + dy * dy + dz * dz;
    if (dd < d) d = dd;
  }
  return 1 - Math.min(1, Math.sqrt(d));
}
/** Tileable value-noise fbm (perlin-like). */
function vnoise(x, y, z, P, seed) {
  const fx = x * P, fy = y * P, fz = z * P;
  const xi = Math.floor(fx), yi = Math.floor(fy), zi = Math.floor(fz);
  const u = fx - xi, v = fy - yi, w = fz - zi;
  const s = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const a = s(u), b = s(v), c = s(w);
  const L = (i, j, k) => hashI(((xi + i) % P + P) % P, ((yi + j) % P + P) % P, ((zi + k) % P + P) % P, seed);
  const l = (p, q, t) => p + (q - p) * t;
  return l(l(l(L(0, 0, 0), L(1, 0, 0), a), l(L(0, 1, 0), L(1, 1, 0), a), b), l(l(L(0, 0, 1), L(1, 0, 1), a), l(L(0, 1, 1), L(1, 1, 1), a), b), c);
}
const remap = (v, a, b, c, d) => c + (v - a) / (b - a) * (d - c);

/** Async, time-sliced 3D noise generation. Resolves to { base: Uint8Array 64³, detail: Uint8Array 32³ }. */
function generateNoise(opts) {
  opts = opts || {};
  const N = opts.base || 64, M = opts.detail || 32, budget = opts.budgetMs || 10;
  const base = new Uint8Array(N * N * N), detail = new Uint8Array(M * M * M);
  let z = 0, phase = 0;
  return new Promise((resolve) => {
    const slice = () => {
      if (opts.cancelled && opts.cancelled()) return;
      const t0 = performance.now();
      while (performance.now() - t0 < budget) {
        if (phase === 0) {
          for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const u = x / N, v = y / N, w = z / N;
            const p = vnoise(u, v, w, 4, 11) * 0.5 + vnoise(u, v, w, 8, 12) * 0.3 + vnoise(u, v, w, 16, 13) * 0.2;
            const wf = worley(u, v, w, 4, 21) * 0.625 + worley(u, v, w, 8, 22) * 0.25 + worley(u, v, w, 16, 23) * 0.125;
            const pw = Math.max(0, Math.min(1, remap(p, wf - 1, 1, 0, 1)));
            base[(z * N + y) * N + x] = Math.round(Math.max(0, Math.min(1, pw * 0.85 + wf * 0.25 - 0.05)) * 255);
          }
          if (++z >= N) { z = 0; phase = 1; }
        } else if (phase === 1) {
          for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
            const u = x / M, v = y / M, w = z / M;
            detail[(z * M + y) * M + x] = Math.round((worley(u, v, w, 4, 31) * 0.625 + worley(u, v, w, 8, 32) * 0.25 + worley(u, v, w, 16, 33) * 0.125) * 255);
          }
          if (++z >= M) { phase = 2; resolve({ base, detail, N, M }); return; }
        }
      }
      setTimeout(slice, 0);
    };
    setTimeout(slice, 0);
  });
}

/* ------------------------------------------------------------- raymarch */
const VOL_VERT = `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const VOL_FRAG = `precision highp float; precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D tBase; uniform sampler3D tDetail;
uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamKm;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmbTop; uniform vec3 uAmbBot; uniform vec3 uHaze;
uniform float uCloudCover; uniform float uCloudType; uniform float uCloudDark; uniform float uAnvil; uniform vec2 uCloudOff; uniform vec3 uWind3;
uniform float uTime; uniform float uSteps; uniform vec2 uRes; uniform float uFrame;
uniform float uFlash; uniform vec3 uFlashPos; uniform vec3 uFlashCol;
${CLOUD_GLSL}
const float R = 6360.0;
float sphere(vec3 ro, vec3 rd, float r){ vec3 c = vec3(0.0, -R, 0.0); vec3 oc = ro - c; float b = dot(oc, rd); float cc = dot(oc, oc) - r * r; float h = b * b - cc; if (h < 0.0) return -1.0; h = sqrt(h); return -b + h; }
float hgP(float c, float g){ float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
float bottomH(){ return 1.6 - uAnvil * 0.5; }
float topH(){ return bottomH() + mix(1.7, 0.75, uCloudType) + uAnvil * 6.5; }
float density(vec3 p, float hf, bool hi){
  // vertical profile: cumulus rounded tops, stratus flat deck, cumulonimbus anvil spreading at the top
  float cu = smoothstep(0.0, 0.12, hf) * smoothstep(1.0, 0.55, hf);
  float st = smoothstep(0.0, 0.08, hf) * smoothstep(0.75, 0.35, hf);
  float prof = mix(cu, st, uCloudType);
  float anvTop = smoothstep(0.62, 0.8, hf) * smoothstep(1.0, 0.86, hf);
  prof = mix(prof, max(prof * smoothstep(0.7, 0.4, hf), anvTop * 1.2 + smoothstep(0.0, 0.1, hf) * smoothstep(0.7, 0.2, hf)), uAnvil);
  float cov = cloudCoverage(p.xz, 0.0);
  cov = mix(cov, max(cov, smoothstep(0.65, 0.95, hf) * uAnvil), uAnvil * 0.6);
  vec3 q = p * 0.55 + uWind3 * uTime;
  float b = texture(tBase, q).r;
  float d = clamp((b * prof * (0.55 + 0.45 * cov) - (1.0 - cov) * 0.62) * 2.4, 0.0, 1.0);
  if (hi && d > 0.0) { float dt = texture(tDetail, q * 4.1 + vec3(0.0, uTime * 0.01, 0.0)).r; d = clamp(d - (1.0 - dt) * 0.45 * (1.0 - hf * 0.5) * (1.0 - d), 0.0, 1.0); }
  return d * smoothstep(0.0, 0.35, cov);
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize((uCamWorld * vec4(vp.xyz / vp.w, 0.0)).xyz);
  vec3 ro = vec3(uCamKm.x, 0.05 + uCamKm.y, uCamKm.z);
  if (rd.y < -0.02) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float hb = bottomH(), ht = topH();
  float t0 = sphere(ro, rd, R + hb), t1 = sphere(ro, rd, R + ht);
  if (t0 < 0.0 || t1 < 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float maxLen = mix(14.0, 30.0, smoothstep(0.25, 0.0, rd.y));
  float len = min(t1 - t0, maxLen);
  float steps = uSteps; float dt = len / steps;
  float j = ign(gl_FragCoord.xy + uFrame * 5.588238);
  float t = t0 + dt * j;
  float cosS = dot(rd, uSunDir);
  float phase = mix(hgP(cosS, 0.65), hgP(cosS, -0.25), 0.3) * 4.0 * 3.14159;
  float sunUp = smoothstep(-0.12, 0.02, uSunDir.y);
  vec3 S = vec3(0.0); float T = 1.0;
  float sigma = mix(32.0, 22.0, uCloudType) * (1.0 + uCloudDark);
  for (int i = 0; i < 48; i++) {
    if (float(i) >= steps || T < 0.02) break;
    vec3 p = ro + rd * t;
    float h = length(p - vec3(0.0, -R, 0.0)) - R;
    float hf = clamp((h - hb) / (ht - hb), 0.0, 1.0);
    float d = density(p, hf, true);
    if (d > 0.003) {
      // light march toward the sun (cone, 5 taps)
      float od = 0.0; vec3 lp = p; float ls = 0.12;
      for (int k = 0; k < 5; k++) { lp += uSunDir * ls; float lh = length(lp - vec3(0.0, -R, 0.0)) - R; float lhf = clamp((lh - hb) / (ht - hb), 0.0, 1.0); od += density(lp, lhf, false) * ls; ls *= 1.7; }
      float beer = exp(-od * sigma * 0.9) ;
      float beerSoft = exp(-od * sigma * 0.22) * 0.35;
      float powder = 1.0 - exp(-d * sigma * 0.22);
      vec3 sun = uSunCol * (max(beer, beerSoft) * mix(1.0, powder * 2.0, 0.5)) * phase * sunUp * (1.0 - uCloudDark * 0.85);
      vec3 amb = mix(uAmbBot, uAmbTop, hf) * (0.5 + 0.5 * hf) * (1.0 - uCloudDark * 0.6);
      vec3 lit = sun + amb;
      if (uFlash > 0.0) lit += uFlashCol * uFlash * exp(-length(p - uFlashPos) * 0.55) * (0.6 + 0.4 * (1.0 - hf));
      float ext = d * sigma;
      float tr = exp(-ext * dt);
      S += T * lit * (1.0 - tr);   // energy-conserving integration
      T *= tr;
    }
    t += dt;
  }
  // aerial perspective: distant clouds fade into the horizon haze
  float fade = 1.0 - exp(-max(t0, 0.0) / mix(28.0, 12.0, uCloudType));
  S = mix(S, uHaze * (1.0 - T), fade * 0.85);
  T = mix(T, 1.0, fade * fade * 0.6);
  gl_FragColor = vec4(S, T);
}`;

class CloudVolume {
  constructor(engine) {
    this.engine = engine; this.renderer = engine.renderer;
    this.ready = false; this.enabled = false; this.rt = null; this.frame = 0;
    this._disposed = false;
    const black3 = new THREE.Data3DTexture(new Uint8Array(8), 2, 2, 2); black3.format = THREE.RedFormat; black3.needsUpdate = true;
    this.uniforms = {
      tBase: { value: black3 }, tDetail: { value: black3 }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamKm: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmbTop: { value: new THREE.Color() }, uAmbBot: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
      uCloudCover: { value: 0.3 }, uCloudType: { value: 0 }, uCloudDark: { value: 0 }, uAnvil: { value: 0 }, uCloudOff: { value: new THREE.Vector2() }, uWind3: { value: new THREE.Vector3() },
      uTime: { value: 0 }, uSteps: { value: 24 }, uRes: { value: new THREE.Vector2(1, 1) }, uFrame: { value: 0 },
      uFlash: { value: 0 }, uFlashPos: { value: new THREE.Vector3() }, uFlashCol: { value: new THREE.Color(0.75, 0.8, 1.0) },
    };
    this._black3 = black3;
    this.material = new THREE.ShaderMaterial({ vertexShader: VOL_VERT, fragmentShader: VOL_FRAG, uniforms: this.uniforms, depthTest: false, depthWrite: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.material); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.isWebGL2 = !!(this.renderer.capabilities && this.renderer.capabilities.isWebGL2);
  }

  /** Kick off time-sliced noise generation (once). */
  build() {
    if (this._building || !this.isWebGL2) return;
    this._building = true;
    generateNoise({ cancelled: () => this._disposed }).then(({ base, detail, N, M }) => {
      if (this._disposed) return;
      const mk = (data, n) => { const t = new THREE.Data3DTexture(data, n, n, n); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
      this.uniforms.tBase.value = mk(base, N); this.uniforms.tDetail.value = mk(detail, M);
      this.ready = true;
      if (this.engine.sim && this.engine.sim.bus) this.engine.sim.bus.emit('clouds:ready', {});
    }).catch((e) => { console.warn('[clouds] noise generation failed', e); });
  }

  setSize(w, h, div) {
    const W = Math.max(32, Math.floor(w / div)), H = Math.max(18, Math.floor(h / div));
    if (this.rt && this.rt.width === W && this.rt.height === H) return;
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.uniforms.uRes.value.set(W, H);
  }

  /** Render the cloud pass for `camera` (call before the main scene render). */
  render(camera) {
    if (!this.ready || !this.enabled || !this.rt) return false;
    const u = this.uniforms, r = this.renderer;
    u.uInvProj.value.copy(camera.projectionMatrixInverse); u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCamKm.value.set(camera.position.x / 1000, camera.position.y / 1000, camera.position.z / 1000);
    u.uFrame.value = (this.frame++) % 64;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rt); r.render(this.scene, this.cam); r.setRenderTarget(prev);
    return true;
  }

  dispose() {
    this._disposed = true;
    if (this.rt) this.rt.dispose();
    this.material.dispose(); this.quad.geometry.dispose();
    for (const k of ['tBase', 'tDetail']) if (this.uniforms[k].value !== this._black3) this.uniforms[k].value.dispose();
    this._black3.dispose();
  }
}

module.exports = { CloudVolume, CLOUD_GLSL, generateNoise, worley, vnoise };
