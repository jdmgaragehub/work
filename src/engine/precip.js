'use strict';
/**
 * Precipitation + lightning visuals (B2).
 *  - Rain: GPU-instanced streaks in a camera-relative wrap-around volume (count by tier), slanted by the
 *    shared wind, motion-stretched, lit by the sky ambient, sun and lightning; hidden indoors.
 *  - Far rain sheets: three camera-centred cylinders with scrolling layered streak noise (rain curtains).
 *  - Splashes: instanced ground crowns + expanding ripple rings around the camera (cycle per instance).
 *  - Lightning bolts: fractal midpoint-displacement polyline with branches → camera-facing ribbons, HDR so
 *    bloom picks them up; drawn at a scaled-in distance inside the far plane (same angular size).
 * Nothing here decides WHEN it rains or strikes — the weather service drives `setParams` / `strike`.
 */
const THREE = require('three');

const COUNTS = { low: 5000, medium: 12000, high: 24000, ultra: 40000 };
const SPLASHES = { low: 150, medium: 350, high: 700, ultra: 1100 };

const RAIN_VERT = `
attribute vec4 aSeed; attribute vec2 aCorner;
uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uVel; uniform float uTime; uniform float uLen; uniform float uRain; uniform float uGround;
varying float vA; varying vec2 vC; varying float vH;
void main(){
  vec3 vel = uVel * (0.85 + 0.3 * aSeed.w);
  vec3 p = aSeed.xyz * uBox + vel * uTime;
  vec3 lo = uCam - uBox * vec3(0.5, 0.3, 0.5);
  p = mod(p - lo, uBox) + lo;
  vec3 ax = normalize(vel);
  vec3 toCam = normalize(uCam - p);
  vec3 side = normalize(cross(ax, toCam));
  float dist = length(uCam - p);
  float w = max(0.006, dist * 0.0011);
  vec3 wp = p - ax * uLen * (0.7 + 0.6 * aSeed.w) * aCorner.y + side * w * aCorner.x;
  vA = step(aSeed.w, uRain) * smoothstep(uBox.x * 0.5, uBox.x * 0.25, dist) * smoothstep(0.4, 1.6, dist);
  vC = aCorner; vH = wp.y - uGround;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const RAIN_FRAG = `
uniform vec3 uCol; uniform float uAlpha;
varying float vA; varying vec2 vC; varying float vH;
void main(){
  if (vA <= 0.0 || vH < 0.0) discard;
  float a = (1.0 - abs(vC.x * 2.0)) * smoothstep(0.0, 0.25, vC.y) * smoothstep(1.0, 0.6, vC.y);
  gl_FragColor = vec4(uCol, a * vA * uAlpha);
}`;

const SHEET_VERT = `varying vec3 vP; varying vec2 vUv; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const SHEET_FRAG = `
uniform float uTime; uniform float uRain; uniform vec3 uCol; uniform float uSlant; uniform float uLayer;
varying vec3 vP; varying vec2 vUv;
float h1(float n){ return fract(sin(n) * 43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
void main(){
  float u = vUv.x * (90.0 + uLayer * 40.0) + vUv.y * uSlant;
  float col = floor(u);
  float sp = 0.6 + h1(col + uLayer * 13.0) * 0.6;
  float v = vUv.y * 3.0 + uTime * sp * 1.4 + h1(col * 1.7) * 10.0;
  float streak = smoothstep(0.55, 1.0, fract(v)) * (1.0 - abs(fract(u) - 0.5) * 2.0);
  float curtain = smoothstep(0.25, 0.75, vn(vec2(vUv.x * 9.0 + uTime * 0.05, uTime * 0.03 + uLayer)));
  float fade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  float a = (streak * 0.5 + 0.35) * curtain * fade * uRain * (0.14 + 0.05 * uLayer);
  gl_FragColor = vec4(uCol, a);
}`;

const SPLASH_VERT = `
attribute vec3 aSeed; attribute vec2 aCorner;
uniform vec3 uCam; uniform float uTime; uniform float uRain; uniform float uRadius; uniform float uGround; uniform float uKind;
varying vec2 vC; varying float vPh; varying float vOn;
float h(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float rate = 1.6 + aSeed.z * 1.4;
  float cyc = uTime * rate + aSeed.x * 7.0;
  float id = floor(cyc); vPh = fract(cyc);
  vec2 off = (vec2(h(id * 1.31 + aSeed.y * 91.0), h(id * 2.17 + aSeed.x * 53.0)) - 0.5) * 2.0 * uRadius;
  vec3 c = vec3(uCam.x + off.x, uGround + 0.015, uCam.z + off.y);
  vOn = step(aSeed.z, uRain);
  vec3 wp;
  if (uKind < 0.5) { // ripple ring on the ground
    float s = 0.03 + vPh * 0.16;
    wp = c + vec3(aCorner.x * s, 0.0, aCorner.y * s);
  } else { // splash crown: camera-facing small sprite
    vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
    float s = 0.06 + 0.05 * vPh;
    wp = c + right * aCorner.x * s + vec3(0.0, (aCorner.y * 0.5 + 0.5) * s * 1.4, 0.0);
  }
  vC = aCorner;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const SPLASH_FRAG = `
uniform vec3 uCol; uniform float uKind;
varying vec2 vC; varying float vPh; varying float vOn;
void main(){
  if (vOn <= 0.0) discard;
  float r = length(vC);
  float a;
  if (uKind < 0.5) a = smoothstep(0.1, 0.0, abs(r - 0.82)) * (1.0 - vPh) * (1.0 - vPh) * 0.28;
  else { if (vPh > 0.35) discard; a = smoothstep(1.0, 0.3, r) * (1.0 - vPh / 0.35) * 0.6; }
  if (a <= 0.003) discard;
  gl_FragColor = vec4(uCol, a);
}`;

function quadCorners() {
  return { pos: new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), corner: new Float32Array([-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 1]), idx: [0, 1, 2, 0, 2, 3] };
}

class Precip {
  constructor(engine, rng) {
    this.engine = engine; this.scene = engine.scene;
    this.rnd = rng || Math.random;
    this.group = new THREE.Group(); this.group.name = 'precip'; this.scene.add(this.group);
    this.rain = 0; this.bolts = [];
    const tier = engine.quality.tier;
    this._buildRain(COUNTS[tier] || 12000);
    this._buildSheets();
    this._buildSplashes(SPLASHES[tier] || 350);
  }

  _buildRain(n) {
    const g = new THREE.InstancedBufferGeometry();
    const q = quadCorners();
    g.setAttribute('position', new THREE.BufferAttribute(q.pos, 3));
    g.setAttribute('aCorner', new THREE.BufferAttribute(q.corner, 2));
    g.setIndex(q.idx);
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) seeds[i] = this.rnd();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = n;
    this.rainU = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(34, 24, 34) }, uVel: { value: new THREE.Vector3(0, -8, 0) }, uTime: { value: 0 },
      uLen: { value: 0.55 }, uRain: { value: 0 }, uGround: { value: 0 }, uCol: { value: new THREE.Color(0.6, 0.65, 0.7) }, uAlpha: { value: 0.35 },
    };
    this.rainMat = new THREE.ShaderMaterial({ vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, uniforms: this.rainU, transparent: true, depthWrite: false, fog: false });
    this.rainMesh = new THREE.Mesh(g, this.rainMat); this.rainMesh.frustumCulled = false; this.rainMesh.renderOrder = 10; this.rainMesh.name = 'rain';
    this.rainMesh.visible = false; this.count = n;
    this.group.add(this.rainMesh);
  }

  _buildSheets() {
    this.sheets = [];
    for (let i = 0; i < 3; i++) {
      const r = [45, 90, 160][i], hgt = [40, 70, 110][i];
      const geo = new THREE.CylinderGeometry(r, r, hgt, 40, 1, true);
      geo.translate(0, hgt / 2 - 2, 0);
      const u = { uTime: { value: 0 }, uRain: { value: 0 }, uCol: { value: new THREE.Color(0.55, 0.6, 0.65) }, uSlant: { value: 0 }, uLayer: { value: i } };
      const m = new THREE.ShaderMaterial({ vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.visible = false; mesh.name = 'rainSheet' + i;
      this.sheets.push({ mesh, u }); this.group.add(mesh);
    }
  }

  _buildSplashes(n) {
    this.splashes = [];
    for (const kind of [0, 1]) {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
      g.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const s = new Float32Array(n * 3); for (let i = 0; i < s.length; i++) s[i] = this.rnd();
      g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 3)); g.instanceCount = n;
      const u = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uRain: { value: 0 }, uRadius: { value: 12 }, uGround: { value: 0 }, uKind: { value: kind }, uCol: { value: new THREE.Color(0.8, 0.85, 0.9) } };
      const m = new THREE.ShaderMaterial({ vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, uniforms: u, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.visible = false; mesh.name = kind ? 'rainSplash' : 'rainRipple';
      this.splashes.push({ mesh, u }); this.group.add(mesh);
    }
  }

  /**
   * p = { rain 0..1, wind: {x, z} m/s, time, cam: Vector3, light: Color (ambient lit colour of drops),
   *       interior 0..1, reducedMotion, ground y }
   */
  update(p) {
    const rain = Math.max(0, Math.min(1, p.rain || 0)) * (1 - (p.interior || 0));
    this.rain = rain;
    const on = rain > 0.01;
    const slow = p.reducedMotion ? 0.35 : 1;
    const t = (p.time || 0) * slow;
    const u = this.rainU;
    this.rainMesh.visible = on;
    for (const s of this.sheets) s.mesh.visible = on;
    for (const s of this.splashes) s.mesh.visible = on && !p.reducedMotion;
    if (!on) return;
    u.uCam.value.copy(p.cam); u.uTime.value = t; u.uGround.value = p.ground || 0;
    const fall = 7.5 + 2 * rain;
    u.uVel.value.set((p.wind ? p.wind.x : 0) * 0.85, -fall, (p.wind ? p.wind.z : 0) * 0.85);
    u.uRain.value = p.reducedMotion ? rain * 0.4 : rain;
    u.uLen.value = Math.min(1.4, u.uVel.value.length() * 0.06);
    u.uCol.value.copy(p.light); u.uAlpha.value = 0.22 + 0.18 * rain;
    const sl = p.wind ? Math.max(-6, Math.min(6, Math.hypot(p.wind.x, p.wind.z) * 0.25)) : 0;
    for (const s of this.sheets) {
      s.mesh.position.set(p.cam.x, p.ground || 0, p.cam.z);
      s.u.uTime.value = t; s.u.uRain.value = rain; s.u.uCol.value.copy(p.light); s.u.uSlant.value = sl;
    }
    for (const s of this.splashes) {
      s.u.uCam.value.copy(p.cam); s.u.uTime.value = t; s.u.uRain.value = rain; s.u.uGround.value = (p.ground || 0); s.u.uCol.value.copy(p.light).multiplyScalar(1.3);
    }
  }

  /* ------------------------------------------------------------ lightning */
  /** Build a fractal bolt from (x, top, z) to the ground; returns a group of ribbons (HDR). */
  strike(ev, camera, opts) {
    opts = opts || {};
    const far = camera.far * 0.85;
    const dist = Math.max(60, Math.min(ev.distance || 1000, far));
    const scale = dist / Math.max(1, ev.distance || dist);
    const dir = new THREE.Vector3(ev.x, 0, ev.z).normalize();
    const base = new THREE.Vector3(camera.position.x, 0, camera.position.z).addScaledVector(dir, dist);
    const top = 1100 * scale;
    const rnd = this.rnd;
    const segs = [];
    const bolt = (a, b, depth, width) => {
      // midpoint displacement
      let pts = [a, b];
      const rough = a.distanceTo(b) * 0.22;
      for (let it = 0; it < 6; it++) {
        const out = [pts[0]];
        const amp = rough / Math.pow(1.9, it);
        for (let i = 0; i < pts.length - 1; i++) {
          const m = pts[i].clone().lerp(pts[i + 1], 0.5);
          m.x += (rnd() - 0.5) * 2 * amp; m.z += (rnd() - 0.5) * 2 * amp; m.y += (rnd() - 0.5) * amp * 0.4;
          out.push(m, pts[i + 1]);
        }
        pts = out;
      }
      segs.push({ pts, width });
      if (depth < 2) {
        const nb = 2 + Math.floor(rnd() * 3);
        for (let k = 0; k < nb; k++) {
          const i = 4 + Math.floor(rnd() * (pts.length * 0.6));
          if (i >= pts.length - 1) continue;
          const s = pts[i];
          const len = top * (0.15 + rnd() * 0.25) / (depth + 1);
          const e = s.clone().add(new THREE.Vector3((rnd() - 0.5) * len, -len * (0.6 + rnd() * 0.4), (rnd() - 0.5) * len));
          bolt(s, e, depth + 1, width * 0.45);
        }
      }
    };
    bolt(new THREE.Vector3(base.x + (rnd() - 0.5) * 80 * scale, top, base.z + (rnd() - 0.5) * 80 * scale), base.clone(), 0, Math.max(0.6, 2.2 * scale));
    // camera-facing ribbons
    const pos = [], alpha = [];
    const view = new THREE.Vector3();
    for (const s of segs) {
      for (let i = 0; i < s.pts.length - 1; i++) {
        const a = s.pts[i], b = s.pts[i + 1];
        view.copy(a).sub(camera.position).normalize();
        const side = new THREE.Vector3().subVectors(b, a).cross(view).normalize().multiplyScalar(s.width);
        pos.push(a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z, b.x + side.x, b.y + side.y, b.z + side.z,
          a.x - side.x, a.y - side.y, a.z - side.z, b.x + side.x, b.y + side.y, b.z + side.z, b.x - side.x, b.y - side.y, b.z - side.z);
        const w = s.width > 1 ? 1 : 0.55;
        for (let k = 0; k < 6; k++) alpha.push(w);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(alpha, 1));
    const u = { uI: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'attribute float aW; varying float vW; void main(){ vW = aW; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uI; varying float vW; void main(){ gl_FragColor = vec4(vec3(0.75, 0.82, 1.0) * uI * vW, 1.0); }',
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.name = 'lightningBolt';
    this.group.add(mesh);
    const b = { mesh, u, t: 0, flashes: (ev.flashes || [0]).map((d) => d / 1000), life: 0.25 + ((ev.flashes || [0]).slice(-1)[0] || 0) / 1000 + 0.2, soft: !!opts.soft };
    this.bolts.push(b);
    return b;
  }

  /** Advance bolts; returns the current flash intensity (0..~1) for sky/light boosts. */
  updateBolts(dt) {
    let flash = 0;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.t += dt;
      let I = 0;
      for (const f of b.flashes) { const x = b.t - f; if (x >= 0 && x < 0.22) I = Math.max(I, x < 0.04 ? 1 : Math.exp(-(x - 0.04) * 14)); }
      b.u.uI.value = b.soft ? 0 : I * 26;
      flash = Math.max(flash, I);
      if (b.t > b.life) { this.group.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); this.bolts.splice(i, 1); }
    }
    return flash;
  }

  dispose() {
    for (const b of this.bolts) { b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    this.bolts = [];
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.scene.remove(this.group);
  }
}

module.exports = { Precip, COUNTS };
