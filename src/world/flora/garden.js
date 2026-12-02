'use strict';
/**
 * Garden dressing (B3): raised flower beds (marigold, rose), terracotta pots, lotus pads + flowers on the fountain
 * pool, and paper lanterns hung in the courtyard cherry trees (glow at dusk / night). Everything instanced; heads,
 * pads and lanterns sway with the shared wind (engine.globals).
 *
 *   const g = buildGarden(THREE, engine, { parent, beds, pots, lotus: {x, z, y, r}, lanterns: [[x,y,z]], addCollider })
 *   g.update(dt) · g.dispose()
 */

function swayPatch(THREE, mat, U, amp, key) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWindDir; uniform float uWindSpeed; uniform float uGust;')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
        #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3]); mat3 fim = mat3(instanceMatrix); float s2 = dot(fim[0], fim[0]);
        float ph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float a = ${amp.toFixed(3)} * (0.4 + uWindSpeed * 0.12 + uGust * 0.6);
        vec3 woff = vec3(uWindDir.x, 0.0, uWindDir.y) * a * (0.6 + 0.4 * sin(uTime * 2.1 + ph)) + vec3(sin(uTime * 1.3 + ph), 0.0, cos(uTime * 1.7 + ph)) * a * 0.35;
        woff *= clamp(ip.y * 3.0, 0.0, 1.0);
        transformed += (transpose(fim) * woff) / s2;
        #endif`);
  };
  mat.customProgramCacheKey = () => 'zehn-sway-' + key;
}

function noisyBlob(THREE, detail, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.82 + 0.3 * Math.abs(Math.sin((i + seed) * 12.9898) * 43758.5453 % 1); p.setXYZ(i, p.getX(i) * k, Math.max(-0.1, p.getY(i)) * k, p.getZ(i) * k); }
  g.computeVertexNormals(); return g;
}

function buildGarden(THREE, engine, opts) {
  const G = (engine && engine.globals) || {};
  const U = { uTime: G.uTime || { value: 0 }, uWindDir: G.uWindDir || { value: new THREE.Vector2(1, 0) }, uWindSpeed: G.uWindSpeed || { value: 2 }, uGust: G.uGust || { value: 0 } };
  const daylight = G.uDaylight || { value: 1 };
  const owned = []; const group = new THREE.Group(); group.name = 'flora:garden'; opts.parent.add(group);
  const add = (geo, mat, n, name, o) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.name = name; m.count = n; m.castShadow = !!(o && o.cast); m.receiveShadow = true; owned.push(geo, mat); group.add(m); return m; };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  /* ---------- flower beds */
  const beds = opts.beds || [];
  if (beds.length) {
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 24); cyl.translate(0, 0.5, 0);
    const rect = beds.filter((b) => !b.round), round = beds.filter((b) => b.round);
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x8a4630, roughness: 0.9 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 1 });
    const edgeR = add(box, edgeMat, rect.length, 'bed:edge'), soilR = add(box.clone(), soilMat, rect.length, 'bed:soil');
    const edgeC = add(cyl, edgeMat.clone(), round.length, 'bed:edge-round'), soilC = add(cyl.clone(), soilMat.clone(), round.length, 'bed:soil-round');
    rect.forEach((b, i) => {
      _q.setFromAxisAngle(_p.set(0, 1, 0), b.ry);
      _m.compose(_s.set(b.x, -0.03, b.z), _q, new THREE.Vector3(b.w + 0.24, 0.19, b.d + 0.24)); edgeR.setMatrixAt(i, _m);
      _m.compose(_s.set(b.x, -0.03, b.z), _q, new THREE.Vector3(b.w, 0.205, b.d)); soilR.setMatrixAt(i, _m);
    });
    round.forEach((b, i) => {
      _m.compose(_s.set(b.x, -0.03, b.z), _q.identity(), new THREE.Vector3(b.w + 0.24, 0.19, b.w + 0.24)); edgeC.setMatrixAt(i, _m);
      _m.compose(_s.set(b.x, -0.03, b.z), _q.identity(), new THREE.Vector3(b.w, 0.205, b.w)); soilC.setMatrixAt(i, _m);
    });
    for (const b of beds) if (opts.addCollider) { const e = Math.max(b.w, b.d) / 2 + 0.15; const ex = b.round ? e : Math.abs(Math.cos(b.ry)) * (b.w / 2) + Math.abs(Math.sin(b.ry)) * (b.d / 2) + 0.15; const ez = b.round ? e : Math.abs(Math.sin(b.ry)) * (b.w / 2) + Math.abs(Math.cos(b.ry)) * (b.d / 2) + 0.15; opts.addCollider([b.x - ex, 0, b.z - ez], [b.x + ex, 0.35, b.z + ez]); }
    // plants: leafy mounds + flower heads
    const plants = [];
    for (const b of beds) {
      const step = 0.34; const nx = Math.max(1, Math.floor(b.w / step)), nz = Math.max(1, Math.floor((b.round ? b.w : b.d) / step));
      const c = Math.cos(b.ry), s = Math.sin(b.ry);
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        let lx = (i + 0.5) * (b.w / nx) - b.w / 2 + (rnd() - 0.5) * 0.08, lz = (k + 0.5) * ((b.round ? b.w : b.d) / nz) - (b.round ? b.w : b.d) / 2 + (rnd() - 0.5) * 0.08;
        if (b.round && Math.hypot(lx, lz) > b.w / 2 - 0.12) continue;
        plants.push({ x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c, kind: b.kind });
      }
    }
    const mound = noisyBlob(THREE, 1, 3);
    const moundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }); swayPatch(THREE, moundMat, U, 0.015, 'mound');
    const mounds = add(mound, moundMat, plants.length, 'bed:foliage', { cast: true });
    const head = noisyBlob(THREE, 1, 11); const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }); swayPatch(THREE, headMat, U, 0.03, 'head');
    const nHeads = plants.length * 3; const heads = add(head, headMat, nHeads, 'bed:flowers', { cast: false });
    let hi = 0;
    plants.forEach((pl, i) => {
      const sc = 0.15 + rnd() * 0.05;
      _m.compose(_p.set(pl.x, 0.17, pl.z), _q.setFromAxisAngle(_s.set(0, 1, 0), rnd() * 6.28), new THREE.Vector3(sc * 1.1, sc * 0.95, sc * 1.1)); mounds.setMatrixAt(i, _m);
      _c.setHSL(pl.kind === 'rose' ? 0.3 : 0.27, 0.45, pl.kind === 'rose' ? 0.16 : 0.2 + rnd() * 0.04); mounds.setColorAt(i, _c);
      const nh = pl.kind === 'rose' ? 2 : 3;
      for (let k = 0; k < nh && hi < nHeads; k++) {
        const a = rnd() * 6.28, d = rnd() * 0.1; const hs = pl.kind === 'rose' ? 0.045 + rnd() * 0.015 : 0.055 + rnd() * 0.02;
        _m.compose(_p.set(pl.x + Math.cos(a) * d, 0.28 + rnd() * 0.08, pl.z + Math.sin(a) * d), _q.identity(), new THREE.Vector3(hs, hs * (pl.kind === 'rose' ? 0.9 : 0.75), hs)); heads.setMatrixAt(hi, _m);
        if (pl.kind === 'rose') { const v = rnd(); _c.set(v < 0.55 ? 0xb01828 : v < 0.8 ? 0xe86a90 : 0xf4ecdf); } else { _c.set(rnd() < 0.6 ? 0xf08a10 : 0xf6c21c); }
        heads.setColorAt(hi++, _c);
      }
    });
    heads.count = hi;
    for (const m of [mounds, heads]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  /* ---------- terracotta pots */
  const pots = opts.pots || [];
  if (pots.length) {
    const prof = [[0, 0], [0.2, 0], [0.22, 0.04], [0.27, 0.42], [0.31, 0.46], [0.31, 0.52], [0.27, 0.52], [0.26, 0.46], [0, 0.46]].map(([x, y]) => new THREE.Vector2(x, y));
    const pot = new THREE.LatheGeometry(prof, 20);
    const potMat = new THREE.MeshStandardMaterial({ color: 0xb4623c, roughness: 0.82 });
    const pm = add(pot, potMat, pots.length, 'garden:pots', { cast: true });
    pots.forEach((p, i) => { const s = 1.4 + (i % 3) * 0.2; _m.compose(_p.set(p.x, -0.0, p.z), _q.setFromAxisAngle(_s.set(0, 1, 0), i), new THREE.Vector3(s, s, s)); pm.setMatrixAt(i, _m); p.top = 0.46 * s; if (opts.addCollider) opts.addCollider([p.x - 0.45, 0, p.z - 0.45], [p.x + 0.45, 0.7, p.z + 0.45]); });
  }

  /* ---------- lotus pads + flowers on the fountain pool */
  const L = opts.lotus;
  if (L) {
    const pad = new THREE.CircleGeometry(1, 22, 0.18, Math.PI * 2 - 0.36); pad.rotateX(-Math.PI / 2);
    { const pp = pad.attributes.position; for (let i = 0; i < pp.count; i++) { const r = Math.hypot(pp.getX(i), pp.getZ(i)); pp.setY(i, r * r * 0.06); } pad.computeVertexNormals(); }
    const padMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, side: THREE.DoubleSide }); swayPatch(THREE, padMat, U, 0.02, 'pad');
    const pads = []; let guard = 0;
    while (pads.length < 16 && guard++ < 400) { const a = rnd() * 6.28, r = 1.45 + rnd() * (L.r - 1.9); const x = L.x + Math.cos(a) * r, z = L.z + Math.sin(a) * r; const s = 0.22 + rnd() * 0.2; if (pads.some((q) => Math.hypot(q.x - x, q.z - z) < (q.s + s) * 1.05)) continue; if (Math.abs(r - 2.6) < 0.25) continue; pads.push({ x, z, s }); }
    const pm = add(pad, padMat, pads.length, 'garden:lotus-pads');
    pads.forEach((p, i) => { _m.compose(_p.set(p.x, L.y + 0.012, p.z), _q.setFromAxisAngle(_s.set(0, 1, 0), rnd() * 6.28), new THREE.Vector3(p.s, p.s, p.s)); pm.setMatrixAt(i, _m); _c.setHSL(0.27 + rnd() * 0.04, 0.5, 0.22 + rnd() * 0.06); pm.setColorAt(i, _c); });
    const lprof = [[0, 0], [0.05, 0.005], [0.1, 0.04], [0.13, 0.1], [0.11, 0.17]].map(([x, y]) => new THREE.Vector2(x, y));
    const fl = new THREE.LatheGeometry(lprof, 32);
    { const pp = fl.attributes.position; const col = []; for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getZ(i), y = pp.getY(i); const th = Math.atan2(z, x); const k = 0.75 + 0.35 * Math.pow(Math.abs(Math.cos(th * 4)), 3); pp.setX(i, x * k); pp.setZ(i, z * k); pp.setY(i, y * (0.85 + 0.3 * Math.pow(Math.abs(Math.cos(th * 4)), 2))); const t = y / 0.17; col.push(0.98, 0.9 - 0.35 * t, 0.93 - 0.25 * t); } fl.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); fl.computeVertexNormals(); }
    const flMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, emissive: 0x401020, emissiveIntensity: 0.15 }); swayPatch(THREE, flMat, U, 0.02, 'lotus');
    const nf = Math.min(6, pads.length); const fm = add(fl, flMat, nf, 'garden:lotus-flowers', { cast: true });
    for (let i = 0; i < nf; i++) { const p = pads[i * 2 % pads.length]; _m.compose(_p.set(p.x + p.s * 0.3, L.y + 0.03, p.z), _q.setFromAxisAngle(_s.set(0, 1, 0), rnd() * 6.28), new THREE.Vector3(1.6, 1.6, 1.6)); fm.setMatrixAt(i, _m); }
  }

  /* ---------- lanterns in the courtyard cherry trees */
  let lanternMat = null;
  const lan = opts.lanterns || [];
  if (lan.length) {
    const lg = new THREE.CylinderGeometry(0.13, 0.11, 0.32, 10); lg.translate(0, -0.2, 0);
    { const pp = lg.attributes.position; for (let i = 0; i < pp.count; i++) { const y = pp.getY(i) + 0.2; const k = 1 + 0.35 * Math.cos((y / 0.32) * Math.PI); pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k); } lg.computeVertexNormals(); }
    lanternMat = new THREE.MeshStandardMaterial({ color: 0xf3c78a, emissive: 0xff9a3c, emissiveIntensity: 0.2, roughness: 0.6, side: THREE.DoubleSide }); swayPatch(THREE, lanternMat, U, 0.06, 'lantern');
    const lm = add(lg, lanternMat, lan.length, 'garden:lanterns');
    lan.forEach((p, i) => { _m.compose(_p.set(p[0], p[1], p[2]), _q.identity(), new THREE.Vector3(1, 1, 1)); lm.setMatrixAt(i, _m); _c.set(i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xffd2dc : 0xffe8b0); lm.setColorAt(i, _c); });
  }

  return {
    group,
    update(dt, nightK) { if (lanternMat) lanternMat.emissiveIntensity = 0.12 + 3.2 * Math.max(nightK || 0, 1 - daylight.value); },
    dispose() { for (const o of owned) { try { o.dispose(); } catch (e) { /* ignore */ } } if (group.parent) group.parent.remove(group); },
  };
}

module.exports = { buildGarden };
