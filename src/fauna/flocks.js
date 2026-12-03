'use strict';
/**
 * Sky flocks + ambient small life (V2 R10 / WS5.3-5.4, owner B6). Everything here is instanced: one draw call per
 * kind; wing flaps, tail sway and firefly blinking run in the vertex shader.
 *   pigeons (boids over the campus), rose-ringed parakeets (dawn & dusk fly-overs), egrets in V-formations,
 *   black kites circling thermals, bats at dusk, butterflies, dragonflies over the lake, fireflies at dusk,
 *   koi under the lake surface, tortoises in the meadow.
 * Flocks scatter from a low drone. createSkyLife(T, engine, opts) → { group, update(dt, t, env), counts(), dispose() }
 */
const BH = require('./behaviour.js');

function flapMaterial(T, engine, opts = {}) {
  const g = (engine && engine.globals) || {};
  const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: T.DoubleSide, vertexColors: !!opts.vertexColors });
  const uTime = g.uTime || { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aWing; attribute vec3 aFlap; uniform float uTime;`).replace('#include <begin_vertex>', `#include <begin_vertex>
  { float ph = uTime * aFlap.x + aFlap.y; float a = sin(ph) * aFlap.z;
    ${opts.fish ? 'transformed.x += sin(ph - position.z * 6.) * aWing * aFlap.z * .12;' : `if (aWing != 0.) { float w = abs(aWing); float sd = sign(aWing); float ang = a * (0.6 + 0.5 * w); float r = abs(position.x);
      transformed.x = sd * r * cos(ang); transformed.y = position.y + r * sin(ang); }`} } }`);
  };
  m.customProgramCacheKey = () => 'zehn-flap-' + (opts.fish ? 'f' : 'b') + (opts.vertexColors ? 'v' : '');
  return m;
}

/** Bird silhouette for flocks: body, two two-segment wings (aWing 0..1 along the span), tail. Faces +Z. */
function flockBirdGeo(T, span, bodyL, kind) {
  const P = [], W = []; const tri = (a, b, c, w) => { P.push(...a, ...b, ...c); W.push(...w); };
  const s = span / 2, l = bodyL;
  // body (diamond prism)
  const n = [0, 0, l * 0.55], tl = [0, 0, -l * 0.5], up = [0, l * 0.12, 0], dn = [0, -l * 0.1, 0], lt = [l * 0.1, 0, 0], rt = [-l * 0.1, 0, 0];
  for (const [a, b] of [[up, lt], [lt, dn], [dn, rt], [rt, up]]) { tri(n, a, b, [0, 0, 0]); tri(tl, b, a, [0, 0, 0]); }
  // wings
  for (const sd of [1, -1]) {
    const r0 = [sd * l * 0.08, 0, l * 0.18], r1 = [sd * l * 0.08, 0, -l * 0.12];
    const m0 = [sd * s * 0.5, 0, l * 0.12], m1 = [sd * s * 0.5, 0, -l * (kind === 'kite' ? 0.25 : 0.12)];
    const t0 = [sd * s, 0, kind === 'kite' ? -l * 0.02 : -l * 0.08], t1 = [sd * s * 0.9, 0, -l * (kind === 'kite' ? 0.32 : 0.22)];
    tri(r0, m0, r1, [0.05, 0.5, 0.05]); tri(r1, m0, m1, [0.05, 0.5, 0.5]);
    tri(m0, t0, m1, [0.5, 1, 0.5]); tri(m1, t0, t1, [0.5, 1, 1]);
  }
  // tail (forked for kites)
  if (kind === 'kite') { tri([0, 0, -l * 0.4], [l * 0.18, 0, -l * 0.85], [0, 0, -l * 0.7], [0, 0, 0]); tri([0, 0, -l * 0.4], [0, 0, -l * 0.7], [-l * 0.18, 0, -l * 0.85], [0, 0, 0]); }
  else tri([0, 0, -l * 0.35], [l * 0.12, 0, -l * (kind === 'parakeet' ? 1.1 : 0.7)], [-l * 0.12, 0, -l * (kind === 'parakeet' ? 1.1 : 0.7)], [0, 0, 0]);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('aWing', new T.Float32BufferAttribute(W.map((w, i) => w * (P[i * 3] < 0 ? -1 : 1)), 1)); g.computeVertexNormals();
  return g;
}

function makeSwarm(T, engine, geo, count, color, opts = {}) {
  const mat = opts.material || flapMaterial(T, engine, opts);
  if (!opts.material) mat.color.set(color);
  const mesh = new T.InstancedMesh(geo, mat, count); mesh.frustumCulled = false; mesh.castShadow = !!opts.shadow;
  const flap = new Float32Array(count * 3); const attr = new T.InstancedBufferAttribute(flap, 3); attr.setUsage(T.DynamicDrawUsage); geo.setAttribute('aFlap', attr);
  if (opts.colors) { for (let i = 0; i < count; i++) mesh.setColorAt(i, new T.Color(opts.colors[i % opts.colors.length])); }
  return { mesh, mat, geo, flap, attr };
}

function createSkyLife(T, engine, o = {}) {
  const group = new T.Group(); group.name = 'fauna:sky';
  const rnd = BH.mulberry(BH.hash((o.seed || 'zehn') + ':sky'));
  const H = o.habitats || {}; const lake = H.lake || { center: [-183, 22], radius: 17, waterY: 0.05 };
  const disp = [];
  const dummy = new T.Object3D();
  const swarms = {};
  const add = (key, geo, n, color, opts) => { const s = makeSwarm(T, engine, geo, n, color, opts); swarms[key] = s; group.add(s.mesh); disp.push(geo, s.mat); return s; };

  // ---- sky birds
  const pigeons = add('pigeon', flockBirdGeo(T, 0.68, 0.33, 'pigeon'), 36, 0x8a8e96, { colors: [0x8a8e96, 0x7a7e88, 0x9aa0a8, 0x6a6e78, 0xb8b4ac] });
  const parakeets = add('parakeet', flockBirdGeo(T, 0.45, 0.4, 'parakeet'), 26, 0x5cbc3a);
  const egrets = add('egret', flockBirdGeo(T, 0.95, 0.55, 'egret'), 14, 0xf6f6f2);
  const kites = add('kite', flockBirdGeo(T, 1.5, 0.6, 'kite'), 6, 0x6a4a32);
  const bats = add('bat', flockBirdGeo(T, 0.32, 0.12, 'bat'), 18, 0x241e1c);
  const mkAgents = (n, cx, cy, cz, r, sp) => Array.from({ length: n }, () => ({ x: cx + (rnd() - 0.5) * r, y: cy + (rnd() - 0.5) * 6, z: cz + (rnd() - 0.5) * r, vx: (rnd() - 0.5) * sp, vy: 0, vz: (rnd() - 0.5) * sp, ph: rnd() * 6.28, glide: 0 }));
  const pg = mkAgents(36, 30, 38, 20, 30, 6), pk = mkAgents(26, -260, 30, 60, 20, 10), bt = mkAgents(18, -165, 9, 40, 30, 4);
  const eg = [{ x: -320, z: -80, dir: 0.35, slots: BH.vFormation(7, 2.4, 0.55), y: 62 }, { x: 330, z: 140, dir: Math.PI + 0.25, slots: BH.vFormation(7, 2.4, 0.55), y: 74 }];
  const kt = Array.from({ length: 6 }, (_, i) => ({ cx: [-60, 140, -190][i % 3] + rnd() * 20, cz: [120, -60, 30][i % 3] + rnd() * 20, r: 22 + rnd() * 22, y: 80 + rnd() * 60, a: rnd() * 6.28, w: (0.12 + rnd() * 0.08) * (rnd() < 0.5 ? 1 : -1) }));

  // ---- butterflies, dragonflies (4 wings), fireflies (points), koi, tortoises
  const bfGeo = (() => { const P = [], W = []; for (const sd of [1, -1]) { P.push(0, 0, 0.02, sd * 0.05, 0, 0.04, sd * 0.045, 0, -0.01, 0, 0, -0.01, sd * 0.04, 0, -0.01, sd * 0.025, 0, -0.045); W.push(0, 1, 1, 0, 1, 1); } P.push(0, 0.004, 0.025, 0.004, 0, -0.03, -0.004, 0, -0.03); W.push(0, 0, 0); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('aWing', new T.Float32BufferAttribute(W.map((w, i) => w * (P[i * 3] < 0 ? -1 : 1)), 1)); g.computeVertexNormals(); return g; })();
  const butterflies = add('butterfly', bfGeo, 32, 0xffffff, { colors: [0xf2a21a, 0xf2e04a, 0xffffff, 0x3a6ad0, 0xe8501a, 0x1a1a1a] });
  const dfGeo = (() => { const P = [], W = []; for (const z of [0.012, -0.012]) for (const sd of [1, -1]) { P.push(0, 0, z + 0.006, sd * 0.06, 0, z + 0.004, sd * 0.06, 0, z - 0.006, 0, 0, z + 0.006, sd * 0.06, 0, z - 0.006, 0, 0, z - 0.004); W.push(0.1, 1, 1, 0.1, 1, 0.1); } P.push(0.003, 0, 0.03, -0.003, 0, 0.03, 0, 0, -0.07); W.push(0, 0, 0); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('aWing', new T.Float32BufferAttribute(W.map((w, i) => w * (P[i * 3] < 0 ? -1 : 1)), 1)); g.computeVertexNormals(); return g; })();
  const dragonflies = add('dragonfly', dfGeo, 12, 0x2a8ad0, { colors: [0x2a8ad0, 0xc8302a, 0x3aa05a] });
  const koiGeo = (() => { const g = new T.SphereGeometry(1, 10, 6); g.scale(0.07, 0.05, 0.28); const p = g.attributes.position; const w = new Float32Array(p.count); for (let i = 0; i < p.count; i++) w[i] = Math.max(0, -p.getZ(i) / 0.28); g.setAttribute('aWing', new T.BufferAttribute(w, 1)); return g; })();
  const koi = add('koi', koiGeo, 16, 0xffffff, { fish: true, colors: [0xf06a1a, 0xf2f0ea, 0xe8401a, 0xf2c41a, 0x1a1a1a, 0xf07a3a] });
  const flies = (() => {
    const n = 140; const geo = new T.BufferGeometry(); const p = new Float32Array(n * 3), ph = new Float32Array(n);
    const spots = [[-165, 40, 55], [0, 0, 26], [-120, 160, 20]];
    for (let i = 0; i < n; i++) { const s = spots[i % 3]; const a = rnd() * 6.28, r = Math.sqrt(rnd()) * s[2]; p.set([s[0] + Math.cos(a) * r, 0.4 + rnd() * 2.2, s[1] + Math.sin(a) * r], i * 3); ph[i] = rnd() * 50; }
    geo.setAttribute('position', new T.BufferAttribute(p, 3)); geo.setAttribute('aPh', new T.BufferAttribute(ph, 1));
    const g = (engine && engine.globals) || {};
    const mat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime: g.uTime || { value: 0 }, uNight: { value: 0 } },
      vertexShader: 'attribute float aPh; uniform float uTime; uniform float uNight; varying float vA; void main(){ vec3 p = position; p.x += sin(uTime*.3+aPh)*1.2; p.y += sin(uTime*.5+aPh*1.3)*.4; p.z += cos(uTime*.27+aPh)*1.2; vec4 mv = modelViewMatrix*vec4(p,1.); float b = smoothstep(.75,1.,sin(uTime*1.3+aPh*7.)); vA = b*uNight; gl_PointSize = (2.+6.*b)*(30./max(1.,-mv.z))*uNight; gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord-.5); if (d>.5) discard; gl_FragColor = vec4(.85,1.,.35, vA*(1.-d*2.)); }' });
    const pts = new T.Points(geo, mat); pts.frustumCulled = false; group.add(pts); disp.push(geo, mat); return { pts, mat };
  })();
  // tortoises: dome shell with a star pattern
  const torts = [];
  (() => {
    let tex = null;
    if (typeof document !== 'undefined') { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); x.fillStyle = '#2a1e12'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 9; i++) { const cx = 20 + (i % 3) * 44, cy = 20 + Math.floor(i / 3) * 44; x.strokeStyle = '#e0b84a'; x.lineWidth = 3; for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18); x.stroke(); } x.fillStyle = '#e8c45a'; x.beginPath(); x.arc(cx, cy, 5, 0, 6.28); x.fill(); } tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; disp.push(tex); }
    const shellM = new T.MeshStandardMaterial({ map: tex, color: tex ? 0xffffff : 0x5a4a2a, roughness: 0.55 }); const skin = new T.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 0.9 }); disp.push(shellM, skin);
    const sg = new T.SphereGeometry(0.16, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2); sg.scale(1, 0.75, 1.25); const hg = new T.SphereGeometry(0.045, 10, 8); const lg = new T.CylinderGeometry(0.025, 0.03, 0.07, 6); disp.push(sg, hg, lg);
    const mc = H.meadow ? H.meadow.center : [-163, 58];
    for (let i = 0; i < 2; i++) {
      const g = new T.Group(); const sh = new T.Mesh(sg, shellM); sh.position.y = 0.05; sh.castShadow = true; g.add(sh); const hd = new T.Mesh(hg, skin); hd.position.set(0, 0.07, 0.22); g.add(hd);
      const legs = []; for (const [x, z] of [[0.11, 0.12], [-0.11, 0.12], [0.11, -0.12], [-0.11, -0.12]]) { const l = new T.Mesh(lg, skin); l.position.set(x, 0.035, z); g.add(l); legs.push(l); }
      g.position.set(mc[0] + (i - 0.5) * 3, 0, mc[1] + i * 2); group.add(g); torts.push({ g, legs, hd, a: rnd() * 6.28, home: [mc[0], mc[1]], t: rnd() * 10 });
    }
  })();

  const lakeC = lake.center, lakeR = lake.radius, waterY = lake.waterY != null ? lake.waterY : 0.05;
  const bfSpots = [[-165, 58, 14], [0, 0, 20], [-143, 82, 8], [-120, 160, 16]];
  const bf = Array.from({ length: 32 }, (_, i) => { const s = bfSpots[i % bfSpots.length]; return { x: s[0], y: 1, z: s[1], s, a: rnd() * 6.28, sp: 0.6 + rnd() * 0.6, h: 0.5 + rnd() * 1.6, t: rnd() * 10 }; });
  const df = Array.from({ length: 12 }, () => ({ x: lakeC[0], z: lakeC[1], tx: lakeC[0], tz: lakeC[1], y: waterY + 0.6, t: 0 }));
  const kf = Array.from({ length: 16 }, () => ({ a: rnd() * 6.28, r: lakeR * (0.25 + rnd() * 0.6), w: (0.08 + rnd() * 0.12) * (rnd() < 0.5 ? 1 : -1), d: 0.25 + rnd() * 0.5 }));
  const vis = { pigeon: true, parakeet: true, egret: true, kite: true, bat: false, butterfly: true, dragonfly: true, firefly: false, koi: true };

  function place(sw, i, x, y, z, yaw, pitch, roll, scale, freq, ph, amp) {
    dummy.position.set(x, y, z); dummy.rotation.set(pitch || 0, yaw, roll || 0, 'YXZ'); dummy.scale.setScalar(scale || 1); dummy.updateMatrix(); sw.mesh.setMatrixAt(i, dummy.matrix);
    sw.flap[i * 3] = freq; sw.flap[i * 3 + 1] = ph; sw.flap[i * 3 + 2] = amp;
  }
  function finish(sw, n) { sw.mesh.count = n; sw.mesh.instanceMatrix.needsUpdate = true; sw.attr.needsUpdate = true; }

  /** env: { hour, daylight, rain, calm, drone:{x,y,z}|null, animalFree } */
  function update(dt, t, env = {}) {
    dt = Math.min(dt, 0.1);
    const hour = env.hour == null ? 12 : env.hour; const calm = env.calm ? 0.6 : 1;
    const dusk = (hour > 18.2 || hour < 5.6); const dawnDusk = (hour > 5.4 && hour < 8.6) || (hour > 16.4 && hour < 19.2);
    const storm = (env.rain || 0) > 0.6; const day = hour > 6 && hour < 18.5;
    vis.pigeon = !storm && hour > 5.5 && hour < 19.5; vis.parakeet = !storm && dawnDusk; vis.egret = !storm && day; vis.kite = !storm && hour > 8 && hour < 17.5 && !(env.rain > 0.2);
    vis.bat = dusk && !storm; vis.butterfly = day && !(env.rain > 0.1) && hour > 7.5 && hour < 17.5; vis.dragonfly = day && !(env.rain > 0.2); vis.firefly = (hour > 18.6 || hour < 4.5) && !(env.rain > 0.3); vis.koi = true;
    const dr = env.drone; const avoid = dr ? [{ x: dr.x, y: dr.y, z: dr.z, r: 22, w: 40 }] : [];
    // pigeons: boids circling a slowly drifting roost over the campus
    const tgt = { x: Math.cos(t * 0.03) * 60, y: 34 + Math.sin(t * 0.05) * 8, z: Math.sin(t * 0.03) * 60, w: 0.35 };
    BH.boidsStep(pg, dt * calm, { maxSpeed: 11, minSpeed: 6, radius: 9, sepR: 1.6, target: tgt, floor: 18, ceil: 70, avoid });
    pg.forEach((a, i) => { const sp = Math.hypot(a.vx, a.vz); place(pigeons, i, a.x, a.y, a.z, Math.atan2(a.vx, a.vz), -Math.atan2(a.vy, sp) * 0.6, 0, 1, 9.5 * calm, a.ph, a.vy < -1 ? 0.15 : 0.9); });
    finish(pigeons, vis.pigeon ? pg.length : 0);
    // parakeets: fast, noisy flock commuting across the campus at dawn/dusk
    const pkT = { x: Math.cos(t * 0.04 + 1) * 180, y: 26, z: Math.sin(t * 0.04 + 1) * 160, w: 0.5 };
    BH.boidsStep(pk, dt * calm, { maxSpeed: 15, minSpeed: 9, radius: 7, sepR: 1.2, target: pkT, floor: 14, ceil: 45, avoid });
    pk.forEach((a, i) => place(parakeets, i, a.x, a.y, a.z, Math.atan2(a.vx, a.vz), 0, Math.sin(t * 2 + a.ph) * 0.2, 1, 13 * calm, a.ph, 0.8));
    finish(parakeets, vis.parakeet ? pk.length : 0);
    // egrets: V-formations crossing the sky, slow deep beats
    let ei = 0;
    for (const f of eg) {
      f.x += Math.sin(f.dir) * 7 * dt * calm; f.z += Math.cos(f.dir) * 7 * dt * calm;
      if (Math.hypot(f.x, f.z) > 420) { f.dir = Math.atan2(-f.x, -f.z) + (rnd() - 0.5) * 0.7; }
      let dy = 0; if (dr) { const d = Math.hypot(dr.x - f.x, dr.z - f.z); if (d < 40 && Math.abs(dr.y - f.y) < 25) dy = (f.y > dr.y ? 1 : -1) * 6 * dt; }
      f.y = Math.max(40, Math.min(110, f.y + dy));
      for (const [sx, bz] of f.slots) { const cx = Math.cos(f.dir), sx2 = Math.sin(f.dir); place(egrets, ei++, f.x + sx * cx - bz * sx2, f.y + Math.sin(t * 0.5 + sx) * 0.3, f.z - sx * sx2 - bz * cx, f.dir, 0, 0, 1, 4.2 * calm, sx + bz, 0.75); }
    }
    finish(egrets, vis.egret ? ei : 0);
    // black kites: circling thermals, mostly gliding with occasional beats; banked turns
    kt.forEach((k, i) => { k.a += k.w * dt * calm; const x = k.cx + Math.cos(k.a) * k.r, z = k.cz + Math.sin(k.a) * k.r; const yaw = Math.atan2(-Math.sin(k.a) * k.w, Math.cos(k.a) * k.w); const flapNow = Math.sin(t * 0.21 + i) > 0.92; place(kites, i, x, k.y + Math.sin(t * 0.1 + i) * 4, z, yaw, 0, -Math.sign(k.w) * 0.35, 1, 5, i, flapNow ? 0.7 : 0.05); });
    finish(kites, vis.kite ? kt.length : 0);
    // bats: erratic dusk foraging near the grove and the courtyard lamps
    const btT = { x: -165 + Math.sin(t * 0.2) * 30, y: 8, z: 40 + Math.cos(t * 0.17) * 30, w: 0.6 };
    BH.boidsStep(bt, dt, { maxSpeed: 8, minSpeed: 4, radius: 5, sepR: 1.5, target: btT, floor: 4, ceil: 18, coh: 0.2, ali: 0.2, avoid });
    bt.forEach((a, i) => { a.vx += (rnd() - 0.5) * 6 * dt * 4; a.vz += (rnd() - 0.5) * 6 * dt * 4; place(bats, i, a.x, a.y, a.z, Math.atan2(a.vx, a.vz), 0, 0, 1, 16, a.ph, 1); });
    finish(bats, vis.bat && !env.calmBats ? bt.length : 0);
    // butterflies: fluttering zig-zags near flowers
    bf.forEach((b, i) => { b.t += dt; b.a += (rnd() - 0.5) * 3 * dt; b.x += Math.sin(b.a) * b.sp * dt; b.z += Math.cos(b.a) * b.sp * dt; const dx = b.x - b.s[0], dz = b.z - b.s[1]; if (Math.hypot(dx, dz) > b.s[2]) b.a = Math.atan2(-dx, -dz); b.y = 0.4 + b.h * (0.6 + 0.4 * Math.sin(b.t * 1.7)); place(butterflies, i, b.x, b.y, b.z, b.a, 0, 0, 1.4, 15, i, 1.1); });
    finish(butterflies, vis.butterfly ? bf.length : 0);
    // dragonflies: dart-hover over the water
    df.forEach((d, i) => { d.t -= dt; if (d.t <= 0) { const a = rnd() * 6.28, r = rnd() * lakeR * 0.9; d.tx = lakeC[0] + Math.cos(a) * r; d.tz = lakeC[1] + Math.sin(a) * r; d.t = 0.8 + rnd() * 2.5; } const k = 1 - Math.exp(-dt * 5); d.x += (d.tx - d.x) * k; d.z += (d.tz - d.z) * k; d.y = waterY + 0.5 + Math.sin(t * 2 + i) * 0.15; place(dragonflies, i, d.x, d.y, d.z, Math.atan2(d.tx - d.x, d.tz - d.z), 0, 0, 1.6, 60, i, 0.6); });
    finish(dragonflies, vis.dragonfly ? df.length : 0);
    // koi: slow loops under the surface, tail sway in the shader
    kf.forEach((f, i) => { f.a += f.w * dt; const x = lakeC[0] + Math.cos(f.a) * f.r, z = lakeC[1] + Math.sin(f.a) * f.r; place(koi, i, x, waterY - f.d, z, f.a + (f.w > 0 ? Math.PI : 0), 0, 0, 1 + (i % 3) * 0.25, 6, i, 1); });
    finish(koi, kf.length);
    flies.mat.uniforms.uNight.value = vis.firefly ? 1 : 0; flies.pts.visible = vis.firefly;
    // tortoises
    for (const tt of torts) { tt.t += dt; const moving = Math.sin(tt.t * 0.15) > 0; if (moving) { tt.a += Math.sin(tt.t * 0.3) * 0.1 * dt; const dx = tt.g.position.x - tt.home[0], dz = tt.g.position.z - tt.home[1]; if (Math.hypot(dx, dz) > 4) tt.a = Math.atan2(-dx, -dz); tt.g.position.x += Math.sin(tt.a) * 0.05 * dt; tt.g.position.z += Math.cos(tt.a) * 0.05 * dt; } tt.g.rotation.y = tt.a; tt.legs.forEach((l, k) => { l.rotation.x = moving ? Math.sin(tt.t * 3 + k * Math.PI / 2) * 0.4 : 0; }); tt.hd.position.z = moving ? 0.22 : 0.17; }
  }
  function counts() { const c = {}; for (const [k, s] of Object.entries(swarms)) c[k] = s.mesh.count; c.firefly = flies.pts.visible ? 140 : 0; c.tortoise = torts.length; return c; }
  /** Positions of visible flock birds (for tests / drone HUD). */
  function sample(kind) { const sw = swarms[kind]; if (!sw) return []; const out = []; const m = new T.Matrix4(); const p = new T.Vector3(); for (let i = 0; i < sw.mesh.count; i++) { sw.mesh.getMatrixAt(i, m); p.setFromMatrixPosition(m); out.push([p.x, p.y, p.z]); } return out; }
  return { group, update, counts, sample, dispose() { for (const d of disp) { try { d.dispose(); } catch (e) { /* ignore */ } } if (group.parent) group.parent.remove(group); } };
}

module.exports = { createSkyLife, flockBirdGeo, flapMaterial };
