'use strict';
/**
 * Pedestrian rendering (B5). Far pedestrians = one instanced crowd (src/people/crowd.js, everyday Pakistani clothing:
 * shalwar kameez, kurta, dupatta / ajrak shawl, hijab, Sindhi cap and topi); within ~15 m they swap to full
 * humanoid heroes (src/people/humanoid.js, pooled, capped per tier ≤ 40). Umbrellas open in rain. Street furniture
 * for the behaviours: chai stalls (counter, kettle on a stove, striped awning, benches) and vendor carts (thelas).
 *   createPedestrianRenderer(sim, engine, pedSim, net, parent, tier) → { update(dt, t, env), heroCount(), dispose() }
 */
const THREE = require('three');
const { createCrowd } = require('../people/crowd.js');
const { makeBuilder, rbox, mergeList, bodyMaterial, P_PRESETS: P, tube } = require('./vehicles.js');

const SIDEWALK_Y = 0.18;  // B4 kerb height (roads.js CURB_H)
const HERO_R = 15;
const HERO_CAP = { low: 8, medium: 16, high: 30, ultra: 40 };
const UMB = ['#1f2937', '#7f1d1d', '#1e3a8a', '#0f766e', '#6d28d9', '#b45309', '#334155', '#be185d'];

function createPedestrianRenderer(sim, engine, S, net, parent, tier) {
  const group = new THREE.Group(); group.name = 'pedestrians'; parent.add(group);
  const n = S.peds.length;
  // crowd: count is scaled by tier inside createCrowd — pass the unscaled count so instances ≥ peds
  const scale = { low: 0.4, medium: 0.7, high: 1, ultra: 1.3 }[tier] || 1;
  const crowd = createCrowd(THREE, { count: Math.ceil(n / scale) + 1, bounds: { minX: -400, maxX: 400, minZ: -400, maxZ: 440 }, seed: 'district', tier });
  group.add(crowd.mesh);
  const hidden = new THREE.Vector3(0, -200, 0);
  crowd.agents.forEach((a, i) => { if (i >= n) a.pos.copy(hidden); a.scale = S.peds[i] && S.peds[i].kid ? 0.66 : a.scale; });
  let curDt = 0.016;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const heroOf = new Map(); // ped index → hero
  crowd.setBehaviour((i, a) => {
    const p = S.peds[i];
    if (!p || !p.active || heroOf.has(i)) { a.pos.copy(hidden); a.vel.set(0, 0, 0); a.state = 'idle'; return true; }
    const y = onRoad(p) ? 0.03 : SIDEWALK_Y + (p.anim === 'sit' ? 0.05 : 0);
    if (p.anim === 'walk' && p.speed > 0.05 && p.role !== 'play') {
      const vx = Math.sin(p.yaw) * p.speed, vz = Math.cos(p.yaw) * p.speed;
      a.vel.set(vx, 0, vz); a.pos.set(p.x - vx * curDt, y, p.z - vz * curDt); a.state = 'walk';
    } else if (p.role === 'play') { a.vel.set(Math.sin(p.yaw) * 1.6, 0, Math.cos(p.yaw) * 1.6); a.pos.set(p.x - a.vel.x * curDt, y, p.z - a.vel.z * curDt); a.state = 'walk'; }
    else { a.vel.set(0, 0, 0); a.pos.set(p.x, y, p.z); a.state = p.anim === 'sit' ? 'sit' : p.anim === 'talk' ? 'talk' : 'idle'; a.yaw = p.yaw; }
    return true;
  });
  function onRoad(p) { const e = net.sidewalk.edges[p.edge]; return p.role === 'walker' && e && e.kind === 'cross' && (p.state === 'cross'); }

  // umbrellas (instanced, coloured per pedestrian)
  const umbGeo = (() => { const B = makeBuilder(THREE, 0); const c = new THREE.ConeGeometry(0.58, 0.26, 10, 1, true); B.add(c, { c: '#ffffff', r: 0.6, m: 2, dirt: false }, B.mat(0, 0.13, 0)); tube(THREE, B, [0, -0.85, 0], [0, 0.32, 0], 0.012, P.black, 4); return mergeList(THREE, B.body); })();
  const umbMat = bodyMaterial(THREE, null, engine.globals); umbMat.side = THREE.DoubleSide;
  const UN = n; const uA = { aPaint: new THREE.InstancedBufferAttribute(new Float32Array(UN * 3).fill(1), 3), aCloth: new THREE.InstancedBufferAttribute(new Float32Array(UN * 3), 3), aInst: new THREE.InstancedBufferAttribute(new Float32Array(UN * 4), 4) };
  for (const k of Object.keys(uA)) umbGeo.setAttribute(k, uA[k]);
  const umbrellas = new THREE.InstancedMesh(umbGeo, umbMat, UN); umbrellas.frustumCulled = false; umbrellas.count = 0; umbrellas.castShadow = tier !== 'low'; group.add(umbrellas);
  const col = new THREE.Color();
  S.peds.forEach((p, i) => { col.set(UMB[p.look % UMB.length]); uA.aCloth.setXYZ(i, col.r, col.g, col.b); });

  // chai stalls + vendor carts (static, merged)
  const props = (() => {
    const B = makeBuilder(THREE, 0);
    const steel = P.steel, wood = P.wood;
    for (const c of S.spots.chai) {
      const yaw = c.yaw; const fx = Math.sin(yaw), fz = Math.cos(yaw); // faces the road
      const at = (dx, dz) => [c.x + Math.cos(yaw) * dx + fx * dz, c.z - Math.sin(yaw) * dx + fz * dz];
      for (const s of c.seats) B.add(rbox(THREE, 0.5, 0.06, 0.45, 0.02), { c: '#6b3f1f', r: 0.7 }, B.mat(s.x, SIDEWALK_Y + 0.42, s.z, 0, yaw));
      for (const s of c.seats) for (const [lx, lz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]]) { const q = [s.x + Math.cos(yaw) * lx + fx * lz, s.z - Math.sin(yaw) * lx + fz * lz]; B.add(new THREE.BoxGeometry(0.04, 0.42, 0.04), wood, B.mat(q[0], SIDEWALK_Y + 0.21, q[1])); }
      const k = at(0, -1.25); // counter behind the benches with stove + kettle
      B.add(rbox(THREE, 1.6, 0.9, 0.6, 0.03), { c: '#8a5a32', r: 0.75 }, B.mat(k[0], SIDEWALK_Y + 0.45, k[1], 0, yaw));
      B.add(new THREE.CylinderGeometry(0.16, 0.18, 0.12, 12), { c: '#2a2a2a', r: 0.6, mt: 0.6 }, B.mat(k[0] + Math.cos(yaw) * 0.4, SIDEWALK_Y + 0.96, k[1] - Math.sin(yaw) * 0.4));
      B.add(new THREE.SphereGeometry(0.14, 12, 8), { c: '#b87333', r: 0.3, mt: 1 }, B.mat(k[0] + Math.cos(yaw) * 0.4, SIDEWALK_Y + 1.12, k[1] - Math.sin(yaw) * 0.4, 0, 0, 0, 1, 0.8, 1));
      for (let i = 0; i < 6; i++) B.add(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 8), { c: '#f4f1ea', r: 0.2, cc: 1 }, B.mat(k[0] - Math.cos(yaw) * (0.1 + i * 0.09), SIDEWALK_Y + 0.94, k[1] + Math.sin(yaw) * (0.1 + i * 0.09)));
      // striped awning on poles
      const aw = at(0, -0.6);
      for (let i = 0; i < 6; i++) { const dx = -1.5 + i * 0.6 + 0.3; const q = [aw[0] + Math.cos(yaw) * dx, aw[1] - Math.sin(yaw) * dx]; B.add(new THREE.BoxGeometry(0.6, 0.03, 2.0), { c: i % 2 ? '#f4efe3' : '#b91c1c', r: 0.85, dirt: false }, B.mat(q[0], SIDEWALK_Y + 2.35, q[1], -0.18, yaw, 0)); }
      for (const dx of [-1.75, 1.75]) for (const dz of [0.3, -1.5]) { const q = at(dx, dz); tube(THREE, B, [q[0], SIDEWALK_Y, q[1]], [q[0], SIDEWALK_Y + 2.4 - (dz > 0 ? 0.15 : -0.15), q[1]], 0.03, steel, 5); }
    }
    for (const v of S.spots.vendors) { // thela: two-wheeled cart with fruit
      const yaw = v.yaw + Math.PI / 2; const cx = v.x - Math.sin(v.yaw) * 0.9, cz = v.z - Math.cos(v.yaw) * 0.9;
      B.add(rbox(THREE, 0.9, 0.08, 1.6, 0.02), wood, B.mat(cx, SIDEWALK_Y + 0.8, cz, 0, yaw));
      for (const s of [-1, 1]) { const q = [cx + Math.cos(yaw) * s * 0.5, cz - Math.sin(yaw) * s * 0.5]; B.add(new THREE.TorusGeometry(0.32, 0.04, 5, 14), { c: '#3a2a1c', r: 0.8 }, B.mat(q[0], SIDEWALK_Y + 0.33, q[1], 0, yaw + Math.PI / 2, 0)); }
      const FRUIT = ['#f59e0b', '#16a34a', '#dc2626', '#facc15', '#ea580c', '#65a30d'];
      for (let i = 0; i < 18; i++) { const r = i / 18; const dz = -0.6 + (i % 6) * 0.24, dx = -0.25 + Math.floor(i / 6) * 0.25; const q = [cx + Math.cos(yaw) * dx + Math.sin(yaw) * dz, cz - Math.sin(yaw) * dx + Math.cos(yaw) * dz]; B.add(new THREE.SphereGeometry(0.11, 8, 6), { c: FRUIT[Math.floor(r * 6)], r: 0.45, cc: 0.4, dirt: false }, B.mat(q[0], SIDEWALK_Y + 0.92 + (i % 3) * 0.04, q[1])); }
      tube(THREE, B, [cx, SIDEWALK_Y + 0.84, cz], [cx, SIDEWALK_Y + 2.0, cz], 0.02, steel, 4);
      B.add(new THREE.ConeGeometry(0.9, 0.35, 10, 1, true), { c: '#0f766e', r: 0.85, dirt: false }, B.mat(cx, SIDEWALK_Y + 2.1, cz));
    }
    const geo = mergeList(THREE, B.body); if (!geo) return null;
    const mesh = new THREE.Mesh(geo, bodyMaterial(THREE, null, engine.globals)); mesh.material.side = THREE.DoubleSide; mesh.castShadow = tier !== 'low'; mesh.receiveShadow = true; mesh.name = 'chai-stalls'; group.add(mesh);
    return mesh;
  })();

  // heroes
  const heroes = []; const cap = HERO_CAP[tier] || 24; let createdThisFrame = 0;
  let humanoidMod = null; try { humanoidMod = require('../people/humanoid.js'); } catch (e) { humanoidMod = null; }
  function makeHero(p) {
    if (!humanoidMod) return null;
    const female = p.female && p.role !== 'vendor';
    const outfit = p.kid ? (female ? 'dupatta' : 'shalwar') : p.role === 'vendor' ? 'waistcoat' : female ? ['dupatta', 'hijab', 'dupatta', 'sweater'][p.look % 4] : ['shalwar', 'kurta', 'waistcoat', 'shalwar', 'sweater', 'labcoat'][p.look % 6];
    const h = humanoidMod.createHumanoid(THREE, { lookIndex: p.look % 997, gender: female ? 'f' : 'm', outfit, tier: tier === 'ultra' ? 'high' : tier === 'high' ? 'medium' : 'low', height: p.kid ? 1.22 : undefined, name: 'pedestrian' });
    h.group.traverse((o) => { if (o.isMesh) { o.castShadow = tier !== 'low'; o.frustumCulled = true; } });
    group.add(h.group);
    return { h, ped: -1, female, kid: p.kid };
  }

  function update(dt, t, env) {
    curDt = Math.max(1e-3, dt); createdThisFrame = 0;
    const cam = engine.camera.position;
    // choose hero candidates
    const near = [];
    for (let i = 0; i < n; i++) { const p = S.peds[i]; if (!p.active) continue; const d = Math.hypot(p.x - cam.x, p.z - cam.z); if (d < HERO_R && cam.y < 30) near.push({ i, d }); }
    near.sort((a, b) => a.d - b.d); near.length = Math.min(near.length, cap);
    const want = new Set(near.map((q) => q.i));
    for (const hr of heroes) if (hr.ped >= 0 && !want.has(hr.ped)) { heroOf.delete(hr.ped); hr.ped = -1; hr.h.group.visible = false; }
    for (const q of near) {
      if (heroOf.has(q.i)) continue;
      const p = S.peds[q.i];
      let hr = heroes.find((x) => x.ped < 0 && x.kid === p.kid && x.female === (p.female && p.role !== 'vendor'));
      if (!hr && heroes.length < cap && createdThisFrame < 1) { hr = makeHero(p); createdThisFrame++; if (hr) heroes.push(hr); }
      if (!hr) continue;
      hr.ped = q.i; heroOf.set(q.i, hr); hr.h.group.visible = true;
    }
    crowd.update(dt, t);
    for (const [i, hr] of heroOf) {
      const p = S.peds[i]; const g = hr.h.group;
      g.position.set(p.x, onRoad(p) ? 0.03 : SIDEWALK_Y, p.z); g.rotation.y = p.yaw;
      hr.h.setPose(p.anim === 'walk' && p.speed > 0.05 ? 'walk' : p.anim === 'sit' ? 'sit' : p.anim === 'talk' ? 'talk' : 'idle');
      if (p.phone && hr.h.setGaze) hr.h.setGaze(null);
      try { hr.h.update(dt, t, engine.camera); } catch (e) { /* a hero failing must not stop the street */ }
      crowd.mesh.setMatrixAt(i, zero);
    }
    if (heroOf.size) crowd.mesh.instanceMatrix.needsUpdate = true;
    // umbrellas
    let k = 0; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), e = new THREE.Euler();
    if (env && env.rain > 0.25) for (let i = 0; i < n; i++) {
      const p = S.peds[i]; if (!p.active || !p.umbrella || p.anim === 'sit') continue;
      const h = p.kid ? 1.35 : 1.95; const y = (onRoad(p) ? 0.03 : SIDEWALK_Y) + h;
      e.set(0.12 + Math.sin(t * 2 + i) * 0.03, p.yaw, 0.1, 'YXZ'); q.setFromEuler(e);
      pos.set(p.x + Math.sin(p.yaw) * 0.12 + Math.cos(p.yaw) * 0.18, y, p.z + Math.cos(p.yaw) * 0.12 - Math.sin(p.yaw) * 0.18);
      s.setScalar(p.kid ? 0.7 : 1); m.compose(pos, q, s); umbrellas.setMatrixAt(k, m);
      col.set(UMB[p.look % UMB.length]); uA.aCloth.setXYZ(k, col.r, col.g, col.b); k++;
    }
    umbrellas.count = k; umbrellas.visible = k > 0; if (k) { umbrellas.instanceMatrix.needsUpdate = true; uA.aCloth.needsUpdate = true; }
  }

  return {
    crowd, update,
    heroCount: () => heroOf.size,
    dispose() {
      crowd.dispose(); for (const hr of heroes) { try { hr.h.dispose(); } catch (e) { /* ignore */ } }
      umbGeo.dispose(); umbMat.dispose(); if (props) { props.geometry.dispose(); props.material.dispose(); }
      parent.remove(group);
    },
  };
}

module.exports = { createPedestrianRenderer };
