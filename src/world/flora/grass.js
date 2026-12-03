'use strict';
/**
 * GPU grass (B3). Blades are placed entirely in the vertex shader from a chunk origin (uniform array of visible
 * 16 m chunks) + gl_InstanceID hash — no per-frame buffer uploads. Two LOD rings share the same hashed blade
 * positions (the mid ring draws the first 40 % of each chunk's blades with fewer segments), so the hand-over at
 * 15 m does not reposition anything; the extra near blades shrink out before the boundary and the mid ring
 * shrinks into the matching ground colour by 50 m (no popping).
 *
 *   const grass = createGrass(THREE, engine, { tier, parent, mask: {data,size,origin,extent}, flowerCanvas })
 *   grass.update(dt, camera) · grass.trample(x, z, r, s) · grass.setWeather({dew, wet}) · grass.groundMaterial(base) · grass.dispose()
 *
 * Shading: root→tip gradient with base AO, per-blade hue/height/lean/width, clumps, macro lush/dry patches, mowing
 * stripes on formal lawns (mask G), back-light translucency, sheen, dew glints, rain darkening + droop (uWet).
 * Wind: engine.globals (uWindDir/uWindSpeed/uGust) → travelling gust waves. Trample: 256² camera-centred RT that
 * springs back in ≈1 s.
 */
const SP = require('./species.js');

const MAX_NEAR = 16, MAX_MID = 64, MAX_FLOW = 80;

const GLSL_LAWN = /* glsl */`
float g_h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float g_vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(g_h12(i), g_h12(i + vec2(1, 0)), f.x), mix(g_h12(i + vec2(0, 1)), g_h12(i + vec2(1, 1)), f.x), f.y); }
/** 0 = lush, 1 = dry: macro patches shared by blades and ground. */
float lawnDry(vec2 p) { return smoothstep(0.42, 0.78, g_vn(p * 0.045) * 0.65 + g_vn(p * 0.17 + 7.3) * 0.35); }
vec3 lawnTip(float dry, float hue) { return mix(mix(vec3(0.115, 0.235, 0.035), vec3(0.16, 0.27, 0.045), hue), vec3(0.33, 0.29, 0.10), dry); }
vec3 lawnGround(vec2 p) { float d = lawnDry(p); return mix(vec3(0.075, 0.15, 0.03), vec3(0.2, 0.18, 0.07), d * 0.8); }
`;

const GLSL_BLADE = /* glsl */`
uniform vec2 uChunks[CHUNKS];
uniform float uPer; uniform float uPerMid; uniform float uChunk; uniform float uRing; uniform float uNearR; uniform float uFarR; uniform float uWidth; uniform float uHeight;
uniform sampler2D uMask; uniform vec2 uMaskOrigin; uniform float uMaskSize;
uniform sampler2D uTrample; uniform vec2 uTrCenter; uniform float uTrSize;
uniform float uTime; uniform vec2 uWindDir; uniform float uWindSpeed; uniform float uGust; uniform float uWet; uniform vec3 uCamPos;
varying vec3 vGCol; varying float vGT; varying float vGFar; varying float vGSeed; varying vec3 vGWP;
uint lowbias32(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float u2f(uint x) { return float(x) * (1.0 / 4294967296.0); }
` + GLSL_LAWN;

function bladeVertex(isFlower) {
  return /* glsl */`
  int perI = int(uPer + 0.5);
  int ci = gl_InstanceID / perI; int bi = gl_InstanceID - ci * perI;
  vec2 ch = uChunks[ci];
  uint hc = lowbias32((uint(int(ch.x) + 4096) * 73856093u) ^ (uint(int(ch.y) + 4096) * 19349663u));
  uint h1 = lowbias32(hc + uint(bi ${isFlower ? '+ 7919' : ''}));
  uint h2 = lowbias32(h1 ^ 0x9e3779b9u);
  uint h3 = lowbias32(h2 + 0x632be5abu); uint h4 = lowbias32(h3 ^ 0x85ebca6bu);
  float r3 = u2f(h3), r4 = u2f(h4), r5 = u2f(lowbias32(h4 + 17u)), r6 = u2f(lowbias32(h4 + 101u));
  vec2 p = ch * uChunk + vec2(u2f(h1), u2f(h2)) * uChunk;
  // clumps: pull toward a hashed clump centre
  vec2 cc = floor(p / 1.6); vec2 cp = (cc + vec2(g_h12(cc), g_h12(cc + 19.1))) * 1.6;
  float clumpH = 0.75 + 0.5 * g_h12(cc + 3.7);
  p = mix(p, cp, 0.15);
  vec2 muv = (p - uMaskOrigin) / uMaskSize;
  vec4 mk = textureLod(uMask, muv, 0.0);
  float inside = step(0.0, muv.x) * step(muv.x, 1.0) * step(0.0, muv.y) * step(muv.y, 1.0);
  float dry = lawnDry(p);
  float dist = length(p - uCamPos.xz);
  float keep = inside * step(r3, mk.r * (1.0 - dry * 0.35));
  float hk = 1.0;
  ${isFlower ? `keep *= step(r4, mk.b * smoothstep(0.55, 0.8, g_vn(p * 0.21 + 3.0) + (1.0 - dry) * 0.1)) * step(dist, uFarR * 0.8);
  hk = 1.0 - smoothstep(uFarR * 0.6, uFarR * 0.8, dist);` : `
  if (uRing < 0.5) { keep *= step(dist, uNearR); if (float(bi) >= uPerMid) hk = 1.0 - smoothstep(uNearR - 4.0, uNearR - 0.5, dist); }
  else { keep *= step(uNearR, dist) * step(dist, uFarR); hk = 1.0 - smoothstep(uFarR - 16.0, uFarR, dist); }`}
  vGFar = smoothstep(uFarR - 22.0, uFarR - 2.0, dist);
  float formal = mk.g;
  float H = uHeight * (0.7 + 0.6 * r4) * clumpH * mix(1.0, 0.75, dry) * mix(1.0, 0.6, formal) * hk * keep;
  ${isFlower ? 'H = (0.16 + 0.16 * r4) * hk * keep * mix(1.0, 0.7, formal);' : ''}
  // trample
  vec2 tuv = (p - uTrCenter) / uTrSize + 0.5;
  vec4 tr = textureLod(uTrample, tuv, 0.0) * step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
  float ts = tr.b; vec2 tdir = tr.rg * 2.0 - 1.0;
  // facing + lean (mowing stripes: formal lawns lean alternately per 1.4 m stripe)
  float yaw = r5 * 6.2831;
  vec2 fdir = vec2(cos(yaw), sin(yaw));
  vec2 lean = (vec2(cos(r6 * 6.2831), sin(r6 * 6.2831)) * 0.25 + normalize(p - cp + 1e-3) * 0.25);
  float stripe = (fract(p.x / 2.8) < 0.5 ? 1.0 : -1.0);
  lean = mix(lean, vec2(0.0, stripe * 0.55), formal);
  // wind field: travelling gust bands + drifting noise
  vec2 wd = normalize(uWindDir + vec2(1e-5));
  float ws = uWindSpeed;
  float band = 0.5 + 0.5 * sin(dot(p, wd) * 0.21 - uTime * (1.1 + ws * 0.22));
  float gn = g_vn(p * 0.06 - wd * uTime * (0.35 + ws * 0.11));
  float wamt = (0.06 + ws * 0.045) * (0.35 + 0.65 * band * (0.5 + gn)) + uGust * 0.45 * gn;
  wamt += sin(uTime * (2.3 + r3 * 2.0) + r4 * 6.2831) * (0.03 + ws * 0.01);
  vec2 bendV = wd * wamt + lean * 0.35 + tdir * ts * 1.3;
  bendV += lean * uWet * 0.6;
  float bl = length(bendV);
  if (bl > 1.4) bendV *= 1.4 / bl;
  H *= 1.0 - 0.55 * ts - 0.12 * uWet;
  float t = position.y;
  float W = ${isFlower ? 'H * 0.9' : 'uWidth * (0.7 + 0.6 * r3) * mix(1.0, 1.25, dry)'};
  vec2 side = vec2(-fdir.y, fdir.x);
  float bt = pow(t, 1.7);
  vec2 off2 = bendV * bt * H;
  float yy = t * H * (1.0 - 0.35 * min(1.0, dot(bendV, bendV)));
  float taper = ${isFlower ? '1.0' : '(1.0 - t * 0.85)'};
  vec3 gpos = vec3(p.x + off2.x + side.x * position.x * W * taper, yy - 0.03, p.y + off2.y + side.y * position.x * W * taper);
  ${isFlower ? 'gpos.xz += vec2(cos(yaw + position.z * 1.5708), sin(yaw + position.z * 1.5708)) * position.x * W - side * position.x * W * taper;' : ''}
  vec3 fn = normalize(vec3(fdir.x, 0.0, fdir.y));
  vec3 toCam = normalize(uCamPos - gpos);
  fn *= sign(dot(fn, toCam) + 1e-4);
  vec3 objectNormal = normalize(fn * 0.55 + vec3(0.0, 1.0, 0.0) * 0.75 + vec3(side.x, 0.0, side.y) * position.x * 0.5 + vec3(bendV.x, 0.0, bendV.y) * 0.3);
  vGT = t; vGSeed = r3; vGWP = gpos;
  float hue = g_h12(cc + 9.3) * 0.6 + r5 * 0.4;
  vec3 tip = lawnTip(clamp(dry + (r4 - 0.5) * 0.25, 0.0, 1.0), hue);
  vec3 base = vec3(0.07, 0.12, 0.03);
  vGCol = mix(base, tip, smoothstep(0.0, 0.7, t)) * (0.92 + 0.16 * r6);
  vGCol = mix(vGCol, lawnGround(p) * 1.15, vGFar);
  vGCol *= mix(1.0, 0.72, uWet);`;
}

function bladeGeometry(THREE, seg) {
  const pos = [], idx = [];
  for (let i = 0; i < seg; i++) { const t = i / seg; pos.push(-0.5, t, 0, 0.5, t, 0); }
  pos.push(0, 1, 0); const tip = seg * 2;
  for (let i = 0; i < seg - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  idx.push((seg - 1) * 2, (seg - 1) * 2 + 1, tip);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.setIndex(idx); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}
/** Two crossed quads (position.z = quad index) for wildflower cards. */
function flowerGeometry(THREE) {
  const pos = [], uv = [], idx = [];
  for (let q = 0; q < 2; q++) { const b = q * 4; pos.push(-0.5, 0, q, 0.5, 0, q, -0.5, 1, q, 0.5, 1, q); uv.push(0, 0, 1, 0, 0, 1, 1, 1); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

function createGrass(THREE, engine, opts) {
  const tier = SP.tierOf(opts.tier);
  const Gl = (engine && engine.globals) || {};
  const gu = (k, v) => Gl[k] || { value: v };
  const owned = [];
  const per = SP.grassPerChunk(tier);
  const C = SP.GRASS.chunk;
  const nearR = SP.GRASS.nearR, farR = tier === 'low' ? 40 : SP.GRASS.farR;

  // ---- mask texture
  const M = opts.mask;
  const maskTex = new THREE.DataTexture(M.data, M.size, M.size, THREE.RGBAFormat, THREE.UnsignedByteType);
  maskTex.magFilter = THREE.LinearFilter; maskTex.minFilter = THREE.LinearFilter; maskTex.generateMipmaps = false; maskTex.flipY = false; maskTex.needsUpdate = true; owned.push(maskTex);

  // ---- trample ping-pong
  const TRS = 256, TRW = 32;
  const rtOpts = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
  const rts = [new THREE.WebGLRenderTarget(TRS, TRS, rtOpts), new THREE.WebGLRenderTarget(TRS, TRS, rtOpts)]; owned.push(...rts);
  let cur = 0;
  const stamps = []; for (let i = 0; i < 16; i++) stamps.push(new THREE.Vector4());
  const trMat = new THREE.ShaderMaterial({
    uniforms: { uPrev: { value: null }, uCenter: { value: new THREE.Vector2() }, uPrevCenter: { value: new THREE.Vector2() }, uSize: { value: TRW }, uDecay: { value: 0.95 }, uStamps: { value: stamps }, uN: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D uPrev; uniform vec2 uCenter; uniform vec2 uPrevCenter; uniform float uSize; uniform float uDecay; uniform vec4 uStamps[16]; uniform int uN; varying vec2 vUv;
      void main() {
        vec2 wp = uCenter + (vUv - 0.5) * uSize;
        vec2 puv = (wp - uPrevCenter) / uSize + 0.5;
        vec4 prev = (puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) ? texture2D(uPrev, puv) : vec4(0.5, 0.5, 0.0, 1.0);
        vec2 dir = prev.rg * 2.0 - 1.0; float s = prev.b * uDecay;
        for (int i = 0; i < 16; i++) { if (i >= uN) break; vec4 st = uStamps[i]; vec2 d = wp - st.xy; float k = (1.0 - smoothstep(st.z * 0.55, st.z, length(d))) * st.w;
          if (k > 0.001) { vec2 nd = length(d) > 1e-3 ? normalize(d) : dir; dir = normalize(mix(dir, nd, k / max(k + s, 1e-3)) + 1e-4); s = max(s, k); } }
        gl_FragColor = vec4(dir * 0.5 + 0.5, s, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  owned.push(trMat);
  const trScene = new THREE.Scene(); const trGeo = new THREE.PlaneGeometry(2, 2); owned.push(trGeo);
  const trQuad = new THREE.Mesh(trGeo, trMat); trQuad.frustumCulled = false; trScene.add(trQuad); const trCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pending = [];

  const U = {
    uTime: gu('uTime', 0), uWindDir: gu('uWindDir', new THREE.Vector2(1, 0)), uWindSpeed: gu('uWindSpeed', 2), uGust: gu('uGust', 0), uWet: gu('uWet', 0), uCamPos: gu('uCamPos', new THREE.Vector3()),
    uMask: { value: maskTex }, uMaskOrigin: { value: new THREE.Vector2(M.origin[0], M.origin[1]) }, uMaskSize: { value: M.extent },
    uTrample: { value: rts[0].texture }, uTrCenter: { value: new THREE.Vector2() }, uTrSize: { value: TRW },
    uChunk: { value: C }, uNearR: { value: nearR }, uFarR: { value: farR }, uPerMid: { value: per.mid }, uDew: { value: 0 },
  };
  // blade width compensates for low density (coverage)
  const widthK = Math.min(3.2, Math.max(1.2, Math.sqrt(900 / per.density)));
  const heightBase = 0.34;

  function bladeMaterial(ring, chunks, perCount, isFlower) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
    const own = { uChunks: { value: new Array(chunks).fill(0).map(() => new THREE.Vector2()) }, uRing: { value: ring }, uPer: { value: perCount }, uWidth: { value: 0.016 * widthK * (ring > 0.5 ? 1.35 : 1) }, uHeight: { value: heightBase } };
    if (isFlower) own.uFlowers = { value: opts.flowerTex };
    m.userData.own = own;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, own, { uFloraWet: U.uWet });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + GLSL_BLADE.replace('CHUNKS', String(chunks)) + (isFlower ? '\nvarying vec2 vFUv;' : ''))
        .replace('#include <beginnormal_vertex>', bladeVertex(isFlower) + (isFlower ? '\nvFUv = vec2((floor(r6 * 4.0) + uv.x) * 0.25, uv.y);' : ''))
        .replace('#include <begin_vertex>', 'vec3 transformed = gpos;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uDew; uniform float uFloraWet; uniform float uTime;' + (isFlower ? '\nuniform sampler2D uFlowers; varying vec2 vFUv;' : '') + '\nvarying vec3 vGCol; varying float vGT; varying float vGFar; varying float vGSeed; varying vec3 vGWP;')
        .replace('#include <map_fragment>', isFlower ? 'vec4 ft = texture2D(uFlowers, vFUv); if (ft.a < 0.5) discard; diffuseColor.rgb *= ft.rgb * mix(vec3(1.0), vGCol * 4.0, vGFar);' : 'diffuseColor.rgb *= vGCol;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.62, 0.45, vGT), 0.2, uFloraWet);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);')
        .replace('#include <opaque_fragment>', /* glsl */`
          #if NUM_DIR_LIGHTS > 0
          { vec3 Ld = directionalLights[0].direction; vec3 Vd = normalize(vViewPosition);
            float back = pow(clamp(dot(-Vd, Ld), 0.0, 1.0), 2.5) * vGT * (1.0 - vGFar);
            outgoingLight += diffuseColor.rgb * directionalLights[0].color * back * 1.1;
            float glint = pow(clamp(dot(normalize(Ld + Vd), normal), 0.0, 1.0), 90.0) * step(0.72, vGSeed) * (uDew + uFloraWet * 0.6) * vGT * (1.0 - vGFar);
            outgoingLight += directionalLights[0].color * glint * 2.5; }
          #endif
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'zehn-grass-' + (isFlower ? 'f' : ring) + '-' + chunks;
    owned.push(m);
    return m;
  }

  const segN = SP.GRASS.segNear[tier], segM = SP.GRASS.segMid[tier];
  const gNear = bladeGeometry(THREE, segN), gMid = bladeGeometry(THREE, segM), gFlow = flowerGeometry(THREE); owned.push(gNear, gMid, gFlow);
  const flowPer = tier === 'low' ? 10 : tier === 'medium' ? 24 : 40;
  const mNear = bladeMaterial(0, MAX_NEAR, per.near, false), mMid = bladeMaterial(1, MAX_MID, per.mid, false);
  let flowTex = null;
  if (opts.flowerCanvas) { flowTex = new THREE.CanvasTexture(opts.flowerCanvas); flowTex.colorSpace = THREE.SRGBColorSpace; owned.push(flowTex); opts.flowerTex = flowTex; }
  const mFlow = flowTex ? bladeMaterial(1, MAX_FLOW, flowPer, true) : null;
  const group = new THREE.Group(); group.name = 'flora:grass'; opts.parent.add(group);
  const mk = (g, m, name) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.castShadow = false; o.receiveShadow = true; o.name = name; group.add(o); return o; };
  const near = mk(gNear, mNear, 'grass:near'), mid = mk(gMid, mMid, 'grass:mid'); const flow = mFlow ? mk(gFlow, mFlow, 'grass:flowers') : null;

  /* ---------- chunk selection (CPU, uniforms only) */
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3();
  let visible = { near: 0, mid: 0, flowers: 0 };
  function chunkDist(ix, iz, x, z) { const x0 = ix * C, z0 = iz * C; const dx = Math.max(x0 - x, 0, x - (x0 + C)), dz = Math.max(z0 - z, 0, z - (z0 + C)); return Math.hypot(dx, dz); }
  function chunkMaxDist(ix, iz, x, z) { const x0 = ix * C, z0 = iz * C; const dx = Math.max(Math.abs(x - x0), Math.abs(x - x0 - C)), dz = Math.max(Math.abs(z - z0), Math.abs(z - z0 - C)); return Math.hypot(dx, dz); }
  function chunkHasGrass(ix, iz) { // conservative: sample the mask at 9 points
    const st = M.size / M.extent;
    for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) {
      const x = ix * C + (a / 2) * C, z = iz * C + (b / 2) * C; const u = Math.floor((x - M.origin[0]) * st), v = Math.floor((z - M.origin[1]) * st);
      if (u < 0 || v < 0 || u >= M.size || v >= M.size) continue; if (M.data[(v * M.size + u) * 4] > 8) return true;
    }
    return false;
  }
  const grassyCache = new Map();
  function grassy(ix, iz) { const k = ix * 100003 + iz; let v = grassyCache.get(k); if (v === undefined) { v = chunkHasGrass(ix, iz); grassyCache.set(k, v); } return v; }

  function selectChunks(camera) {
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
    const x = camera.position.x, z = camera.position.z, y = camera.position.y;
    const R = farR; const i0 = Math.floor((x - R) / C), i1 = Math.floor((x + R) / C), k0 = Math.floor((z - R) / C), k1 = Math.floor((z + R) / C);
    const ln = [], lm = [];
    const hFar = Math.max(0, y - 1.5); // high cameras (drone) see far less of the near ring in detail
    for (let ix = i0; ix <= i1; ix++) for (let iz = k0; iz <= k1; iz++) {
      const d0 = chunkDist(ix, iz, x, z); const dd = Math.hypot(d0, hFar * 0.5);
      if (dd > farR) continue;
      if (!grassy(ix, iz)) continue;
      box.min.set(ix * C - 1, -0.1, iz * C - 1); box.max.set(ix * C + C + 1, 0.8, iz * C + C + 1);
      if (!frustum.intersectsBox(box)) continue;
      if (d0 < nearR) ln.push([d0, ix, iz]);
      if (chunkMaxDist(ix, iz, x, z) >= nearR) lm.push([d0, ix, iz]);
    }
    ln.sort((a, b) => a[0] - b[0]); lm.sort((a, b) => a[0] - b[0]);
    const nN = Math.min(MAX_NEAR, ln.length), nM = Math.min(MAX_MID, lm.length);
    const an = mNear.userData.own.uChunks.value, am = mMid.userData.own.uChunks.value;
    for (let i = 0; i < nN; i++) an[i].set(ln[i][1], ln[i][2]);
    for (let i = 0; i < nM; i++) am[i].set(lm[i][1], lm[i][2]);
    gNear.instanceCount = nN * per.near; gMid.instanceCount = nM * per.mid;
    near.visible = nN > 0; mid.visible = nM > 0;
    let nF = 0;
    if (flow) { const af = mFlow.userData.own.uChunks.value; const all = ln.concat(lm.filter((c) => c[0] < farR * 0.8)); const seen = new Set(); for (const c of all) { const k = c[1] + ',' + c[2]; if (seen.has(k) || nF >= MAX_FLOW) continue; seen.add(k); af[nF++].set(c[1], c[2]); } gFlow.instanceCount = nF * flowPer; flow.visible = nF > 0; }
    visible = { near: nN, mid: nM, flowers: nF, blades: nN * per.near + nM * per.mid };
  }

  /* ---------- trample */
  const center = new THREE.Vector2(), prevCenter = new THREE.Vector2();
  function trample(x, z, r, s) { if (pending.length < 16 && isFinite(x) && isFinite(z)) pending.push([x, z, Math.max(0.1, r || 0.5), Math.min(1, s == null ? 1 : s)]); }
  function stepTrample(dt, camera) {
    const r = engine && engine.renderer; if (!r) return;
    prevCenter.copy(center);
    const px = TRW / TRS; center.set(Math.round(camera.position.x / px) * px, Math.round(camera.position.z / px) * px);
    trMat.uniforms.uPrev.value = rts[cur].texture; trMat.uniforms.uCenter.value.copy(center); trMat.uniforms.uPrevCenter.value.copy(prevCenter);
    trMat.uniforms.uDecay.value = Math.exp(-Math.min(0.1, dt) * 3.0);
    const n = Math.min(16, pending.length); for (let i = 0; i < n; i++) stamps[i].set(pending[i][0], pending[i][1], pending[i][2], pending[i][3]);
    trMat.uniforms.uN.value = n; pending.length = 0;
    const nxt = 1 - cur; const prevT = r.getRenderTarget();
    r.setRenderTarget(rts[nxt]); r.render(trScene, trCam); r.setRenderTarget(prevT);
    cur = nxt; U.uTrample.value = rts[cur].texture; U.uTrCenter.value.copy(center);
  }

  let frame = 0;
  function update(dt, camera) {
    if (!camera) return;
    frame++;
    selectChunks(camera);
    try { stepTrample(dt, camera); } catch (e) { if (frame < 3) console.warn('[flora] trample', e); }
  }

  /** Patch the campus ground so far grass blends into the same lawn tones (no popping, no flat tile look). */
  function groundMaterial(base) {
    const m = base.clone();
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uMask: U.uMask, uMaskOrigin: U.uMaskOrigin, uMaskSize: U.uMaskSize, uFloraWet: U.uWet });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGndW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGndW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGndW; uniform sampler2D uMask; uniform vec2 uMaskOrigin; uniform float uMaskSize; uniform float uFloraWet;\n' + GLSL_LAWN)
        .replace('#include <map_fragment>', /* glsl */`
          #ifdef USE_MAP
          vec4 gtex = texture2D(map, vMapUv);
          #else
          vec4 gtex = vec4(0.5);
          #endif
          float gl = dot(gtex.rgb, vec3(0.333));
          vec2 gp = vGndW.xz;
          vec4 gm = texture2D(uMask, (gp - uMaskOrigin) / uMaskSize);
          vec3 lawn = lawnGround(gp) * (0.8 + 0.5 * gl / 0.45) * (0.9 + 0.2 * g_vn(gp * 0.9));
          vec3 soil = vec3(0.16, 0.115, 0.075) * (0.75 + 0.5 * g_vn(gp * 2.3));
          float bare = clamp(gm.a, 0.0, 1.0);
          diffuseColor.rgb = mix(lawn, soil, bare * 0.85);
          diffuseColor.rgb *= mix(1.0, 0.85, uFloraWet);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, 0.35, uFloraWet);');
    };
    m.customProgramCacheKey = () => 'zehn-ground-v1';
    owned.push(m);
    return m;
  }

  function setWeather(w) { if (!w) return; if (w.dew != null) U.uDew.value = w.dew; }

  function dispose() { for (const o of owned) { try { o.dispose(); } catch (e) { /* ignore */ } } if (group.parent) group.parent.remove(group); }

  return {
    group, U, update, trample, setWeather, groundMaterial, dispose, perChunk: per,
    stats: () => Object.assign({ perNear: per.near, perMid: per.mid, segNear: segN, segMid: segM, tris: (gNear.instanceCount * SP.bladeTris(segN)) + (gMid.instanceCount * SP.bladeTris(segM)) }, visible),
    trampleTexture: () => rts[cur].texture,
  };
}

module.exports = { createGrass };
