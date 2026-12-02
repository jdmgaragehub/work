'use strict';
/**
 * Flora service (B3): trees (10+ species, LODs, impostors, wind), grass (GPU blades + trample), shrubs, beds, pots,
 * lotus and lanterns, built in time slices after the campus.
 *
 *   const flora = buildFlora(sim, engine, world, { progress(frac, text) })   // returns at once; await flora.ready
 *   world.flora = { trees:[{x,z,species,height}], perches:[Vector3], update(dt,t), setWeather(state), dispose(),
 *                   trample(x,z,r,s), clearArea(x,z,r), stats(), ready }
 *
 * Contract: docs/V2_CONTRACTS.md (Flora). Wind / wetness come from engine.globals (B2 drives them).
 */
const THREE = require('three');
const SP = require('./species.js');
const TG = require('./treegen.js');
const PLAN = require('./plan.js');
const TX = require('./textures.js');
const { createTreeSystem, createPetals } = require('./trees.js');
const { createGrass } = require('./grass.js');
const { buildGarden } = require('./garden.js');

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Drive a generator in ~budget-ms slices, yielding to the event loop between slices. */
async function runSliced(it, budget, onStep) {
  let t0 = now();
  for (;;) {
    const { done, value } = it.next();
    if (done) return value;
    if (now() - t0 > budget) { if (onStep) onStep(value); await tick(); t0 = now(); }
  }
}

const VARIANTS = { neem: 2, gulmohar: 2, cherry: 2, maple: 2, semal: 2, kachnar: 2, plum: 2, peepal: 2, banyan: 1, pencil: 1, willow: 1, date_palm: 1, royal_palm: 1, bamboo: 1, shrub: 2, bougainvillea: 1 };
const DEW_PRESETS = { morning: 1, dawn: 1, misty_morning: 1 };

function buildFlora(sim, engine, world, opts) {
  opts = opts || {};
  const tier = SP.tierOf(engine && engine.tier);
  const scene = (engine && engine.scene) || null;
  const parent = new THREE.Group(); parent.name = 'ZEHN.flora';
  if (world && world.root) world.root.add(parent); else if (scene) scene.add(parent);
  const offs = [];
  const flora = {
    trees: [], perches: [], tier, ready: null, failed: false,
    trample: () => {}, clearArea: () => {}, update: () => {}, setWeather: () => {}, stats: () => ({}), dispose: () => {},
  };
  if (world) world.flora = flora;

  let treeSys = null, grass = null, petals = null, garden = null, groundMesh = null, groundOrig = null, removeUpdate = null;
  const colliders = [];
  const report = (f, t) => { try { if (opts.progress) opts.progress(f, t); } catch (e) { /* ignore */ } };

  const preds = (() => {
    const fb = PLAN.campusPredicates(require('../layout.js'));
    return {
      onPath: world && world.onPath ? world.onPath : fb.onPath,
      inZone: world && world.inZone ? world.inZone : fb.inZone,
      ringRadius: (world && world.ringRadius) || fb.ringRadius,
    };
  })();
  const hitsCollider = (x, z, r) => {
    const cs = (world && world.colliders) || [];
    for (const b of cs) { if (!b || !b.min) continue; if (b.min.y > 1.8 || b.max.y < 0.05) continue; if (x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r) return true; }
    return false;
  };

  /* ---------- density mask (R density, G formal lawn, B wildflowers, A bare soil) */
  const MASK = { size: tier === 'low' ? 768 : 1024, extent: 320, origin: [-160, -160], data: null };
  let plan = null, garPlan = null;
  function* maskGen() {
    const N = MASK.size, E = MASK.extent, o = MASK.origin; const st = E / N; const data = MASK.data || new Uint8Array(N * N * 4); MASK.data = data;
    const WR = 116;
    for (let v = 0; v < N; v++) {
      const z = o[1] + (v + 0.5) * st;
      for (let u = 0; u < N; u++) {
        const x = o[0] + (u + 0.5) * st; const i = (v * N + u) * 4;
        const r = Math.hypot(x, z);
        let dens = 1, formal = 0, wild = 0.5, bare = 0;
        if (Math.max(Math.abs(x), Math.abs(z)) < 31.2) dens = 0;
        else if (preds.onPath(x, z, 0.12)) dens = 0;
        else if (preds.onPath(x, z, 0.75)) { dens = 0.45; bare = 0.45; }
        if (dens > 0 && preds.inZone(x, z, -2.5)) dens = 0;
        else if (dens > 0 && preds.inZone(x, z, -0.5)) dens *= 0.5;
        if (r < 50 || (Math.abs(x) < 15 && z > 30 && z < WR)) { formal = 1; wild = 0.04; }
        if (r > WR - 0.9 && r < WR + 0.9) dens = 0;
        if (r > WR + 0.9) { dens *= 0.9; wild = 1; }
        if (r > 158) dens *= Math.max(0, 1 - (r - 150) / 8);
        if (world && typeof world.noGrass === 'function') { try { if (world.noGrass(x, z)) dens = 0; } catch (e) { /* ignore */ } }
        data[i] = dens * 255; data[i + 1] = formal * 255; data[i + 2] = wild * 255; data[i + 3] = bare * 255;
      }
      if ((v & 15) === 15) yield 'mask';
    }
    // colliders (benches, lamps, walls, zone props) → no blades
    const cs = (world && world.colliders) || [];
    for (const b of cs) {
      if (!b || !b.min || b.min.y > 0.6 || b.max.y < 0.02) continue;
      const u0 = Math.max(0, Math.floor((b.min.x - 0.12 - o[0]) / st)), u1 = Math.min(N - 1, Math.ceil((b.max.x + 0.12 - o[0]) / st));
      const v0 = Math.max(0, Math.floor((b.min.z - 0.12 - o[1]) / st)), v1 = Math.min(N - 1, Math.ceil((b.max.z + 0.12 - o[1]) / st));
      if ((u1 - u0) * (v1 - v0) > 40000) continue; // giant boxes (whole buildings handled by inZone)
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) data[(v * N + u) * 4] = 0;
    }
    yield 'mask:colliders';
    // trunk rings: bare soil + thin grass; beds and pots
    const disc = (x, z, r, fn) => { const u0 = Math.max(0, Math.floor((x - r - o[0]) / st)), u1 = Math.min(N - 1, Math.ceil((x + r - o[0]) / st)), v0 = Math.max(0, Math.floor((z - r - o[1]) / st)), v1 = Math.min(N - 1, Math.ceil((z + r - o[1]) / st)); for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) { const d = Math.hypot(o[0] + (u + 0.5) * st - x, o[1] + (v + 0.5) * st - z) / r; if (d <= 1) fn((v * N + u) * 4, d); } };
    if (plan) for (const t of plan) { if (t.planter) continue; const tr = PLAN.trunkRadius(t.species) * t.scale; disc(t.x, t.z, tr + 1.4, (i, d) => { data[i] = Math.min(data[i], 255 * Math.max(0, (d - 0.45) / 0.55)); data[i + 3] = Math.max(data[i + 3], 255 * (1 - d) * 0.95); }); }
    if (garPlan) {
      for (const b of garPlan.beds) disc(b.x, b.z, Math.max(b.w, b.round ? b.w : b.d) / 2 + 0.3, (i) => { data[i] = 0; });
      for (const p of garPlan.pots) disc(p.x, p.z, 0.6, (i) => { data[i] = 0; });
    }
    yield 'mask:done';
  }

  function makeTint(species, i) {
    const h = SP.hash3(i, 17, species.length) - 0.5, k = SP.hash3(i, 29, 3) - 0.5;
    return new THREE.Color(1 + h * 0.12, 1 + k * 0.1, 1 + h * 0.06 - k * 0.05);
  }

  function* build() {
    const t0 = now();
    // 1. plan
    const planters = (world && world.planters) || [];
    plan = PLAN.planTrees({ layout: require('../layout.js'), onPath: preds.onPath, inZone: preds.inZone, hitsCollider, noTree: world && world.noTree, planters, tier, ringRadius: preds.ringRadius, seed: (sim && sim.seed) ? SP.hash32(String(sim.seed).length * 7919) : 0x2b3 });
    garPlan = PLAN.planGarden({ layout: require('../layout.js'), onPath: preds.onPath, inZone: preds.inZone, hitsCollider, trees: plan, ringRadius: preds.ringRadius });
    report(0.05, 'Planting the campus — sketching the garden plan…'); yield 'plan';
    // 2. textures
    const cell = tier === 'low' ? 128 : tier === 'medium' ? 192 : 256;
    const atlasOut = {}; yield* TX.leafAtlas(cell * SP.ATLAS_GRID, atlasOut);
    report(0.15, 'Painting leaves and blossoms…');
    const barkOut = {}; yield* TX.barkLayers(tier === 'low' ? 128 : 256, barkOut);
    report(0.22, 'Texturing bark…');
    // 3. prototypes (one skeleton per species variant → 3 LODs within the tier budget)
    treeSys = createTreeSystem(THREE, engine, { tier, parent, atlas: atlasOut.canvas, bark: barkOut });
    const used = new Set(plan.map((t) => t.species)); for (const s of garPlan.shrubs) used.add(s.species); for (const p of garPlan.pots) used.add(p.plant);
    const protoOf = {}; let nDone = 0; const total = Array.from(used).reduce((a, s) => a + (VARIANTS[s] || 1), 0);
    for (const sp of SP.SPECIES_IDS) {
      if (!used.has(sp)) continue;
      protoOf[sp] = [];
      for (let v = 0; v < (VARIANTS[sp] || 1); v++) {
        const sk = TG.growSkeleton(sp, v + 1); const slots = TG.cardSlots(sk, v + 1); yield 'skeleton';
        const scale = TG.budgetScale(sp); const lods = [];
        for (let l = 0; l < 3; l++) { lods.push(TG.buildLOD(sk, l, Math.floor(SP.lodBudget(tier, l) * scale), slots)); yield 'lod'; }
        protoOf[sp].push(treeSys.addPrototype(sp, lods));
        nDone++; report(0.22 + 0.4 * (nDone / total), 'Growing trees — ' + SP.SPECIES[sp].name + '…');
      }
    }
    // 4. instances (+ perches, trunk colliders)
    const yAxis = new THREE.Vector3(0, 1, 0);
    plan.forEach((t, i) => {
      const ps = protoOf[t.species]; const proto = ps[SP.hash32(i * 2654435761) % ps.length];
      const y = t.planter ? 0.6 : 0;
      const tr = treeSys.addTree({ proto, x: t.x, y, z: t.z, rot: t.rot, scale: t.scale, tint: makeTint(t.species, i) });
      flora.trees.push({ x: t.x, z: t.z, species: t.species, height: tr.height, hero: t.hero, role: t.role });
      if (t.hero) {
        const p = treeSys.protos[proto];
        for (const q of (p.perches || []).slice(0, 4)) { const v = new THREE.Vector3(q[0], q[1], q[2]).multiplyScalar(t.scale).applyAxisAngle(yAxis, t.rot); v.x += t.x; v.y += y; v.z += t.z; flora.perches.push(v); }
        if (!t.planter && world && world.colliders) { const rr = Math.max(0.22, PLAN.trunkRadius(t.species) * t.scale * 0.8); const b = new THREE.Box3(new THREE.Vector3(t.x - rr, 0, t.z - rr), new THREE.Vector3(t.x + rr, 3, t.z + rr)); world.colliders.push(b); colliders.push(b); }
      }
    });
    for (const s of garPlan.shrubs) { const ps = protoOf[s.species]; treeSys.addTree({ proto: ps[SP.hash32(Math.round(s.x * 31 + s.z * 17)) % ps.length], x: s.x, z: s.z, rot: (s.x * 7.1 + s.z) % 6.28, scale: s.scale, tint: makeTint(s.species, Math.round(s.x * 13)) }); }
    for (const p of garPlan.pots) { const ps = protoOf[p.plant]; treeSys.addTree({ proto: ps[0], x: p.x, y: 0.5 + 0.46 * (1.4 + (garPlan.pots.indexOf(p) % 3) * 0.2) - 0.5, z: p.z, rot: p.x, scale: p.plant === 'bougainvillea' ? 0.45 : 0.55, tint: makeTint(p.plant, 3) }); }
    yield* treeSys.finalize();
    report(0.72, 'Capturing distant canopies…');
    // 5. petals + carpets
    const emitters = []; const carpets = [];
    plan.forEach((t) => { const s = SP.SPECIES[t.species]; if (!t.hero) return; if (s.petals) emitters.push({ x: t.x, z: t.z, h: s.height[0] * t.scale * (t.planter ? 1.05 : 1), r: PLAN.crownRadius(t.species) * t.scale * 0.8, type: t.species === 'cherry' || t.species === 'kachnar' ? 0 : t.species === 'plum' ? 2 : 1, rate: s.petals.rate }); if (s.carpet) carpets.push({ t, c: s.carpet }); });
    const atlasTex = treeSys.U.uLeafAtlas.value;
    const nPet = { low: 500, medium: 1400, high: 2800, ultra: 4500 }[tier];
    petals = createPetals(THREE, engine, { parent, atlasTex, emitters, count: nPet });
    if (carpets.length) {
      const ctex = new THREE.CanvasTexture(TX.carpetTex(256)); ctex.colorSpace = THREE.SRGBColorSpace;
      const cg = new THREE.PlaneGeometry(1, 1); cg.rotateX(-Math.PI / 2);
      const cm = new THREE.MeshStandardMaterial({ map: ctex, alphaTest: 0.5, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const im = new THREE.InstancedMesh(cg, cm, carpets.length); im.name = 'flora:petal-carpets'; im.receiveShadow = true;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
      carpets.forEach((o, i) => { const R = PLAN.crownRadius(o.t.species) * o.t.scale * 2 * o.c.radius; m.compose(new THREE.Vector3(o.t.x, 0.022, o.t.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.t.rot), new THREE.Vector3(R, 1, R)); im.setMatrixAt(i, m); col.setRGB(o.c.color[0], o.c.color[1], o.c.color[2]); im.setColorAt(i, col); });
      parent.add(im); flora._carpet = { im, ctex, cg, cm };
    }
    yield 'petals';
    // 6. garden
    const lanterns = [];
    plan.filter((t) => t.role === 'courtyard' && t.species === 'cherry').forEach((t, k) => { for (let j = 0; j < 3; j++) { const a = t.rot + j * 2.1 + k; const rr = PLAN.crownRadius('cherry') * t.scale * (0.55 + 0.15 * j); lanterns.push([t.x + Math.cos(a) * rr, 3.4 + j * 0.35, t.z + Math.sin(a) * rr]); } });
    const addCollider = (a, b) => { if (!world || !world.colliders) return; const bx = new THREE.Box3(new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2])); world.colliders.push(bx); colliders.push(bx); };
    garden = buildGarden(THREE, engine, { parent, beds: garPlan.beds, pots: garPlan.pots, lotus: { x: 0, z: 0, y: 0.42, r: 4.15 }, lanterns, addCollider });
    report(0.8, 'Planting flower beds…'); yield 'garden';
    // 7. grass mask + grass + ground blend
    yield* maskGen();
    report(0.9, 'Sowing the lawns…');
    grass = createGrass(THREE, engine, { tier, parent, mask: MASK, flowerCanvas: TX.flowerAtlas(tier === 'low' ? 64 : 128) });
    groundMesh = world && world.root ? world.root.getObjectByName('ground') : null;
    if (groundMesh && groundMesh.material) { groundOrig = groundMesh.material; groundMesh.material = grass.groundMaterial(groundOrig); }
    flora.buildMs = Math.round(now() - t0);
    report(1, 'Flora ready.');
  }

  /* ---------- per frame */
  let lastT = -1; const camPos = new THREE.Vector3();
  function update(dt, t) {
    if (t === lastT) return; lastT = t;
    const cam = engine && engine.camera; if (!cam) return;
    try {
      cam.getWorldPosition(camPos);
      if (treeSys) treeSys.update(cam);
      if (petals) petals.update(cam);
      if (grass) {
        // the walker (player avatar if present, else the camera) and the drone downwash flatten grass
        const pl = sim && sim.services && sim.services.player; const pp = pl && pl.position && pl.position.isVector3 ? pl.position : null;
        const mode = sim && sim.services && sim.services.controls && sim.services.controls.mode;
        if (pp) grass.trample(pp.x, pp.z, 0.5, 0.95);
        if (mode === 'drone' || (!pp && camPos.y > 2.4)) { const hgt = camPos.y; if (hgt < 14) grass.trample(camPos.x, camPos.z, 1.2 + (14 - hgt) * 0.22, Math.min(1, (14 - hgt) / 10)); }
        else if (!pp && camPos.y < 2.4) grass.trample(camPos.x, camPos.z, 0.5, 0.95);
        grass.update(dt, cam);
      }
      if (garden) { const tod = world && world.timeOfDay; garden.update(dt, tod === 'night' ? 1 : tod === 'dusk' ? 0.6 : 0); }
    } catch (e) { if (!flora._warned) { flora._warned = true; console.warn('[flora] update', e); } }
  }

  function setWeather(state) {
    if (!state) return;
    const id = state.id || '';
    const hour = state.hour == null ? 12 : state.hour;
    const dew = DEW_PRESETS[id] ? 1 : (hour > 4.5 && hour < 8.5 && !(state.rain > 0.05)) ? 0.6 : 0;
    if (grass) grass.setWeather({ dew });
    flora.weather = state;
  }

  function trample(x, z, r, s) { if (grass) grass.trample(x, z, r, s); }

  /** Remove trees (and grass) inside a disc — for zones / districts built after flora (lake, roads). */
  function clearArea(x, z, r) {
    if (treeSys) for (const t of treeSys.trees) if (Math.hypot(t.x - x, t.z - z) < r + (t.radius || 0) * 0.2) { t.height = 0; t.x = 1e6; t.z = 1e6; }
    flora.trees = flora.trees.filter((t) => Math.hypot(t.x - x, t.z - z) >= r);
    flora.perches = flora.perches.filter((p) => Math.hypot(p.x - x, p.z - z) >= r);
    if (MASK.data && grass) {
      const N = MASK.size, st = MASK.extent / N, o = MASK.origin;
      const u0 = Math.max(0, Math.floor((x - r - o[0]) / st)), u1 = Math.min(N - 1, Math.ceil((x + r - o[0]) / st)), v0 = Math.max(0, Math.floor((z - r - o[1]) / st)), v1 = Math.min(N - 1, Math.ceil((z + r - o[1]) / st));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) if (Math.hypot(o[0] + (u + 0.5) * st - x, o[1] + (v + 0.5) * st - z) < r) MASK.data[(v * N + u) * 4] = 0;
      grass.U.uMask.value.needsUpdate = true;
    }
  }

  function dispose() {
    if (removeUpdate) { try { removeUpdate(); } catch (e) { /* ignore */ } }
    for (const off of offs) { try { off(); } catch (e) { /* ignore */ } }
    for (const s of [treeSys, grass, petals, garden]) if (s) { try { s.dispose(); } catch (e) { /* ignore */ } }
    if (flora._carpet) { const c = flora._carpet; c.ctex.dispose(); c.cg.dispose(); c.cm.dispose(); }
    if (groundMesh && groundOrig) groundMesh.material = groundOrig;
    if (world && world.colliders) for (const b of colliders) { const i = world.colliders.indexOf(b); if (i >= 0) world.colliders.splice(i, 1); }
    if (parent.parent) parent.parent.remove(parent);
    if (world && world.flora === flora) world.flora = null;
  }

  function stats() {
    return {
      tier, buildMs: flora.buildMs, trees: flora.trees.length, hero: flora.trees.filter((t) => t.hero).length, perches: flora.perches.length,
      treeSys: treeSys ? treeSys.stats() : null, grass: grass ? grass.stats() : null, petals: petals ? petals.count : 0,
    };
  }

  Object.assign(flora, { update, setWeather, trample, clearArea, dispose, stats });
  flora.ready = runSliced(build(), 28, () => {}).then(() => {
    if (engine && typeof engine.addUpdate === 'function') removeUpdate = engine.addUpdate((dt, t) => update(dt, t));
    if (sim && sim.bus && sim.bus.on) {
      offs.push(sim.bus.on('weather:change', (p) => setWeather(p && (p.state || p))));
      // zones / districts that add colliders after us (boot order) → refresh the grass mask once boot completes
      offs.push(sim.bus.on('boot:done', () => { if (grass) runSliced(maskGen(), 20).then(() => { grass.U.uMask.value.needsUpdate = true; }).catch(() => {}); }));
    }
    try { const w = sim && sim.services && sim.services.weather; if (w && w.get) setWeather(w.get()); } catch (e) { /* ignore */ }
    return flora;
  }).catch((err) => {
    flora.failed = true; console.warn('[ZEHN] flora unavailable:', err);
    try { dispose(); } catch (e) { /* ignore */ }
    return flora;
  });
  return flora;
}

module.exports = { buildFlora, runSliced };
