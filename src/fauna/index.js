'use strict';
/**
 * Fauna service (V2 WS5, owner B6): `sim.services.fauna = createFauna(sim, engine, world)`.
 *
 *   fauna.animals                        // live animals [{id, name, species, spec, kind, habitat, pos, state, …}]
 *   fauna.spawn(speciesId, habitatId, n) // queue more animals (built time-sliced, ≤ ~8 ms per frame)
 *   fauna.nearest(pos, maxDist, filter)  → animal | null
 *   fauna.interact(animal, 'feed'|'pet'|'ride'|'info', opts) → {ok, message}
 *   fauna.setEnabled(bool)               // Animal-free mode = setEnabled(false); settings.animalFree is honoured
 *   fauna.soundList() · fauna.playSound(id, pos) · fauna.counts() · fauna.ride {mount, dismount, up, down, steer, state}
 * Events: animal:fed {species, id}, animal:petted {species, id}, animal:ride {id, on}.
 * Reads (all guarded): world.habitats (B7) or defaults around ZONES.grove, world.colliders, world.flora.perches/trample,
 * world.water.ripple/heightAt, sim.services.weather.get(), engine.globals (uWet, uDaylight), sim.services.controls,
 * sim.services.player, sim.services.audio (+ audio.birds.sing / 'bird:call' for beak sync, audio.sfx.add for Sound Test).
 */
const THREE = require('three');
const S = require('./species.js');
const BH = require('./behaviour.js');
const G = require('./gait.js');
const SND = require('./sounds.js');
const { buildQuadruped } = require('./rig.js');
const { buildBird } = require('./birdrig.js');
const { createSkyLife } = require('./flocks.js');
const { createInteractUI } = require('./interact.js');
const layout = require('../world/layout.js');

const NAMES = ['Badal', 'Chandni', 'Toffee', 'Sheru', 'Moti', 'Bijli', 'Laddoo', 'Rani', 'Raja', 'Gulab', 'Simba', 'Kesar', 'Pista', 'Mishti', 'Noor', 'Sitara', 'Biscuit', 'Champa', 'Dhanno', 'Heera', 'Jugnu', 'Kaju', 'Mehndi', 'Pari', 'Sufi', 'Tara', 'Zara', 'Basant', 'Chikoo', 'Imli'];
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

function normHab(h) { if (!h) return null; const c = Array.isArray(h.center) ? [h.center[0], h.center[h.center.length === 3 ? 2 : 1]] : h.center ? [h.center.x, h.center.z] : null; return c ? Object.assign({}, h, { center: c, radius: h.radius || 8 }) : null; }

function createFauna(sim, engine, world) {
  const scene = engine.scene; const settings = sim.settings || (sim.settings = {});
  const root = new THREE.Group(); root.name = 'fauna'; scene.add(root);
  const seed = String(sim.seed != null ? sim.seed : 'zehn');
  const rnd = BH.mulberry(BH.hash(seed + ':fauna'));
  const gc = layout.ZONES.grove ? layout.ZONES.grove.center : [-165, 0, 40];
  let H = null; let habSource = 'none';
  function resolveHabitats() {
    const d = S.defaultHabitats(gc[0], gc[2]); const w = world && world.habitats;
    const out = {}; for (const k of Object.keys(d)) { const v = w && w[k]; out[k] = Array.isArray(d[k]) ? (Array.isArray(v) ? v : d[k]) : (normHab(v) || d[k]); }
    habSource = w ? 'world' : 'default'; return out;
  }
  H = resolveHabitats();

  /* ---- nav grids per habitat (built lazily) */
  const navs = {};
  function colliderBlocked(x, z) {
    const cols = (world && world.colliders) || [];
    for (const b of cols) { if (!b || !b.min) continue; if (b.max.y < 0.25 || b.min.y > 1.4) continue; if (x > b.min.x - 0.35 && x < b.max.x + 0.35 && z > b.min.z - 0.35 && z < b.max.z + 0.35) return true; }
    return false;
  }
  function navFor(hid) {
    if (navs[hid]) return navs[hid];
    const h = H[hid]; if (!h || !h.center) return null;
    const ring = h.ring || null;
    const cell = h.radius > 15 ? 1 : 0.6;
    const lake = H.lake;
    const blocked = (x, z) => colliderBlocked(x, z) || (hid !== 'lake' && hid !== 'wetland' && lake && Math.hypot(x - lake.center[0], z - lake.center[1]) < lake.radius + 0.6);
    navs[hid] = BH.createNavGrid({ cx: h.center[0], cz: h.center[1], radius: (ring ? ring[1] : h.radius) - 0.6, inner: ring ? ring[0] : 0, cell, blocked });
    return navs[hid];
  }
  const groundAt = (x, z) => { try { if (world && typeof world.groundAt === 'function') return world.groundAt(x, z) || 0; if (world && typeof world.heightAt === 'function') return world.heightAt(x, z) || 0; } catch (e) { /* ignore */ } return 0; };
  const waterY = () => (H.lake && H.lake.waterY != null ? H.lake.waterY : 0.05);

  /* ---- environment snapshot each frame */
  const env = { hour: 12, rain: 0, storm: false, wet: 0, daylight: 1, calm: false, player: null, playerSpeed: 0, drone: null, loud: 0, tier: 'high' };
  function readEnv(dt) {
    const w = sim.services.weather; let st = null; try { st = w && w.get ? w.get() : null; } catch (e) { st = null; }
    env.hour = st && st.hour != null ? st.hour : ({ day: 12, dusk: 18.6, night: 22 }[sim.state && sim.state.timeOfDay] || 12);
    env.rain = st ? st.rain || 0 : 0; env.storm = !!(st && (st.condition === 'storm' || st.id === 'stormy'));
    const g = engine.globals || {}; env.wet = g.uWet ? g.uWet.value : (st ? st.wetness || 0 : 0); env.daylight = g.uDaylight ? g.uDaylight.value : 1;
    env.calm = !!settings.calmMode;
    const c = sim.services.controls; env.mode = c ? c.mode : 'walk';
    if (c && c.pos) { env.player = c.pos; env.playerSpeed = c.vel ? Math.hypot(c.vel.x, c.vel.z) : 0; } else { env.player = engine.camera.position; env.playerSpeed = 0; }
    env.drone = null;
    if (c && c.mode === 'drone') { const d = sim.services.drone; const p = d && d.pos ? d.pos : engine.camera.position; env.drone = { x: p.x, y: p.y, z: p.z }; }
    env.loud = Math.max(0, env.loud - dt);
    env.tier = engine.tier || 'high';
  }
  const offs = [];
  offs.push(sim.bus.on('weather:lightning', (e) => { if (e && (e.distance || 9999) < 1800) env.loud = 2.5; }));

  /* ---- animals */
  const animals = []; const queue = []; let nextId = 1; let enabled = !settings.animalFree;
  const interactables = () => (world && world.interactables) || null;
  function spawn(speciesId, habitatId, n = 1) {
    const spec = S.SPECIES[speciesId]; if (!spec) return 0;
    for (let i = 0; i < n; i++) queue.push({ speciesId, habitatId: habitatId || spec.habitat });
    return n;
  }
  for (const [sid, hab, n] of S.POPULATION) spawn(sid, hab, n);

  function startPoint(an) {
    const nav = an.kind === 'quad' || an.cat === 'ground' ? navFor(an.habitat) : null;
    if (nav) return nav.randomPoint(an.rnd);
    const h = H[an.habitat];
    if (h && h.center) { const a = an.rnd() * 6.28, r = Math.sqrt(an.rnd()) * h.radius * 0.8; return [h.center[0] + Math.cos(a) * r, h.center[1] + Math.sin(a) * r]; }
    return [gc[0], gc[2]];
  }

  function build(q) {
    const spec = S.SPECIES[q.speciesId]; const id = nextId++;
    const an = { id, uid: 'fauna:' + q.speciesId + ':' + id, species: q.speciesId, spec, kind: spec.kind, habitat: q.habitatId, name: NAMES[(id * 7 + BH.hash(q.speciesId)) % NAMES.length], rnd: BH.mulberry(BH.hash(seed + ':' + q.speciesId + ':' + id)), pos: new THREE.Vector3(), yaw: 0, speed: 0, state: 'wander', path: null, pathI: 0, target: null, stuck: BH.createStuck(4), visible: true, lod: 0, frame: id, sndT: 10 + Math.random() * 30, beakNotes: null, center: new THREE.Vector3() };
    an.brain = BH.createBrain(spec, seed + ':' + an.uid);
    if (spec.kind === 'quad') {
      an.rig = buildQuadruped(THREE, spec, { engine, seed: id * 13, shells: 12 });
      an.size = an.rig.height;
    } else {
      an.rig = buildBird(THREE, spec, { engine });
      an.size = an.rig.size;
      const b = spec.bird || {};
      an.cat = b.swim ? 'swim' : b.wader ? 'wade' : (an.habitat === 'aviary' || an.habitat === 'trees') ? 'perch' : 'ground';
      an.mode = an.cat === 'swim' ? 'swim' : an.cat === 'wade' ? 'wade' : an.cat === 'perch' ? 'perch' : 'ground';
      an.callId = spec.voice && spec.voice.call; an.display = b.display || null;
    }
    const [x, z] = an.kind === 'bird' && an.cat === 'perch' ? [0, 0] : startPoint(an);
    an.pos.set(x, an.kind === 'bird' && an.cat === 'swim' ? waterY() : groundAt(x, z), z); an.yaw = an.rnd() * 6.28;
    if (an.kind === 'bird' && an.cat === 'perch') { const p = pickPerch(an); an.pos.copy(p); an.perch = p; }
    an.rig.group.position.copy(an.pos); an.rig.group.rotation.y = an.yaw;
    root.add(an.rig.group);
    // interactable record (E): position follows the animal
    const ia = interactables();
    if (ia) { an.rec = { id: an.uid, zone: 'fauna', pos: an.center, radius: 1.2 + an.size * 1.2, label: (an.name ? an.name + ' — ' : '') + spec.name, kind: 'animal', ref: an, onUse: () => { if (!riding && ui) ui.open(an); } }; ia.push(an.rec); }
    animals.push(an);
    if (q.speciesId === 'golden' && q.habitatId === 'courtyard' && !handler) makeHandler(an);
    return an;
  }

  /* ---- aviary perches (with visible wooden perch stands) + tree perches */
  const perchMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 });
  const aviaryPerches = []; const disp = [perchMat];
  (function makeAviaryPerches() {
    const h = H.aviary; if (!h) return; const n = 10;
    const postG = new THREE.CylinderGeometry(0.06, 0.08, 1, 8); const barG = new THREE.CylinderGeometry(0.035, 0.035, 1.4, 8); barG.rotateZ(Math.PI / 2); disp.push(postG, barG);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3, r = h.radius * (i < 2 ? 0.35 : 0.55 + 0.3 * ((i * 37) % 10) / 10);
      const x = h.center[0] + Math.cos(a) * r, z = h.center[1] + Math.sin(a) * r, y = i < 2 ? 1.5 : 2 + ((i * 53) % 30) / 10;
      const post = new THREE.Mesh(postG, perchMat); post.scale.y = y; post.position.set(x, y / 2, z); post.castShadow = true; root.add(post);
      const bar = new THREE.Mesh(barG, perchMat); bar.position.set(x, y, z); bar.rotation.y = a; root.add(bar);
      aviaryPerches.push({ p: new THREE.Vector3(x, y + 0.03, z), display: i < 2, taken: null });
    }
  })();
  function treePerches() { const f = world && world.flora; const p = (f && f.perches) || []; return p; }
  function pickPerch(an, near) {
    if (an.habitat === 'aviary' && aviaryPerches.length) {
      const free = aviaryPerches.filter((q) => !q.taken || q.taken === an); const list = an.display ? free.filter((q) => q.display) : free.filter((q) => !q.display);
      const pick = (list.length ? list : free)[Math.floor(an.rnd() * Math.max(1, (list.length ? list : free).length))] || aviaryPerches[0];
      if (an.perchRec) an.perchRec.taken = null; pick.taken = an; an.perchRec = pick; return pick.p.clone();
    }
    const tp = treePerches(); const c = near || (an.habitat === 'trees' ? new THREE.Vector3(gc[0], 0, gc[2]) : an.pos);
    if (tp.length) { let best = null, bd = Infinity; for (let i = 0; i < tp.length; i += 1) { const d = tp[i].distanceTo(c) + an.rnd() * 18; if (d < bd) { bd = d; best = tp[i]; } } if (best) return best.clone(); }
    return new THREE.Vector3(c.x + (an.rnd() - 0.5) * 8, 6 + an.rnd() * 3, c.z + (an.rnd() - 0.5) * 8);
  }

  /* ---- the therapy dog's handler (courtyard) */
  let handler = null;
  function makeHandler(dog) {
    try {
      const { createHumanoid } = require('../people/humanoid.js');
      const p = createHumanoid(THREE, { lookIndex: 11, outfit: 'kurta', name: 'Therapy-dog handler', sim, tier: engine.tier || 'high' });
      p.group.position.set(14, 0, 6); root.add(p.group); p.setPose('walk');
      const leashG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]); const leash = new THREE.Line(leashG, new THREE.LineBasicMaterial({ color: 0x8a2a1a })); leash.frustumCulled = false; root.add(leash); disp.push(leashG, leash.material);
      handler = { p, dog, a: Math.atan2(6, 14), r: 15.5, pause: 0, leash, walking: true };
      dog.follow = handler; dog.name = 'Sunny';
      if (dog.rec) dog.rec.label = 'Sunny — therapy dog (Golden Retriever)';
    } catch (e) { handler = null; }
  }
  function updateHandler(dt, t) {
    const hd = handler; if (!hd) return;
    hd.pause -= dt;
    if (hd.pause <= 0 && rnd() < dt * 0.02) hd.pause = 6 + rnd() * 6;
    const walking = hd.pause <= 0 && !(hd.dog.state === 'petted' || hd.dog.state === 'eat');
    if (walking !== hd.walking) { hd.p.setPose(walking ? 'walk' : 'idle'); hd.walking = walking; }
    const sp = (hd.p.walkSpeed || 1.1) * (env.calm ? 0.8 : 1) * 0.9;
    if (walking) hd.a += (sp / hd.r) * dt;
    const x = Math.cos(hd.a) * hd.r, z = Math.sin(hd.a) * hd.r;
    hd.p.group.position.set(x, 0, z); hd.p.group.rotation.y = Math.atan2(-Math.sin(hd.a), Math.cos(hd.a));
    if (!walking && env.player) hd.p.setGaze(env.player); else hd.p.setGaze(null);
    try { hd.p.update(dt, t, engine.camera); } catch (e) { /* ignore */ }
    const hand = _v.set(x, 0.85, z).addScaledVector(_v2.set(Math.cos(hd.a), 0, Math.sin(hd.a)), -0.25);
    const d = hd.dog; const col = d.rig.headBone.getWorldPosition(new THREE.Vector3());
    const arr = hd.leash.geometry.attributes.position.array; arr[0] = hand.x; arr[1] = hand.y; arr[2] = hand.z; arr[3] = col.x; arr[4] = col.y - 0.05; arr[5] = col.z; hd.leash.geometry.attributes.position.needsUpdate = true;
    hd.leash.visible = d.visible;
  }

  /* ---- sky life */
  let sky = null;
  try { sky = createSkyLife(THREE, engine, { seed, habitats: H }); root.add(sky.group); } catch (e) { console.warn('[fauna] sky life unavailable', e); sky = null; }

  /* ---- audio */
  const audio = sim.services.audio;
  let soundTest = false; try { soundTest = SND.register(audio); } catch (e) { soundTest = false; }
  function listener() { return engine.camera.position; }
  function voice(an, id, o = {}) {
    if (!enabled || !audio || !audio.ctx) return 0;
    if (an && an.pos.distanceTo(listener()) > 45) return 0;
    return SND.play(audio, id, an ? [an.pos.x, an.pos.y + an.size * 0.8, an.pos.z] : null, { size: an ? an.size : 1, mood: o.mood || 'curious', calm: env.calm, reduceLoud: settings.reduceLoud, gain: o.gain });
  }
  function idleVoice(an, dt) {
    an.sndT -= dt * (env.calm ? 0.5 : 1); if (an.sndT > 0) return;
    an.sndT = 25 + an.rnd() * 60;
    if (an.state === 'sleep' || an.state === 'rest' && an.rnd() < 0.7) return;
    if (an.kind === 'bird') {
      if (an.callId && audio && audio.birds && audio.birds.sing && an.pos.distanceTo(listener()) < 60 && an.habitat !== 'trees') { try { audio.birds.sing(an.callId, [an.pos.x, an.pos.y + 0.2, an.pos.z]); } catch (e) { /* ignore */ } return; }
    }
    const list = SND.BY_SPECIES[an.species]; if (!list) return;
    const id = list[Math.floor(an.rnd() * list.length)];
    const d = voice(an, id, { mood: an.state === 'play' ? 'playful' : 'content' });
    if (d && an.kind === 'quad') { an.barkT = Math.min(1.2, d); }
    if (d && an.kind === 'bird') { an.beakNotes = { t0: now, notes: [[0, Math.min(1.2, d)]] }; }
  }
  // beak sync with the bird chorus ('bird:call' from audio.birds / the dawn chorus)
  offs.push(sim.bus.on('bird:call', (e) => {
    if (!e || !enabled) return;
    let best = null, bd = 1e9;
    for (const an of animals) { if (an.kind !== 'bird' || an.callId !== e.species) continue; const d = e.pos ? Math.hypot(an.pos.x - e.pos[0], an.pos.y - e.pos[1], an.pos.z - e.pos[2]) : 0; if (d < bd) { bd = d; best = an; } }
    if (!best) return;
    if (e.pos && best.habitat === 'trees' && bd > 1.5) { // the singer is a perched cuckoo/koel: fly (or hop out of sight) to that perch
      const target = new THREE.Vector3(e.pos[0], e.pos[1], e.pos[2]);
      if (best.pos.distanceTo(listener()) > 60 && target.distanceTo(listener()) > 25) { best.pos.copy(target); best.perch = target; best.flight = null; best.mode = 'perch'; }
      else flyTo(best, target, 'perch');
    }
    if (bd < 3 || best.habitat === 'trees') best.beakNotes = { t0: now, notes: e.notes || [[0, e.dur || 1]] };
  }));

  /* ---- UI */
  let ui = null; try { ui = createInteractUI(sim, api()); } catch (e) { console.warn('[fauna] ui unavailable', e); ui = null; }

  /* ---- riding */
  let riding = null; const rideKeys = { up: 0, down: 0, calm: 0 };
  const onKeyRide = (e) => {
    if (!riding) return; const tag = (e.target && e.target.tagName) || ''; if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (e.code === 'KeyW' && !e.repeat) rideKeys.up++; if (e.code === 'KeyS' && !e.repeat) rideKeys.down++; if (e.code === 'KeyC' && !e.repeat) rideKeys.calm++;
  };
  window.addEventListener('keydown', onKeyRide);
  offs.push(sim.bus.on('input:action', (a) => { if (riding && a && a.action === 'use') setTimeout(() => dismount(), 0); }));
  function mount(an) {
    if (riding || !an || !an.spec.ride) return { ok: false, message: 'Only the saddled horses in the paddock can be ridden.' };
    const pl = env.player; if (pl && Math.hypot(pl.x - an.pos.x, pl.z - an.pos.z) > 4.5) return { ok: false, message: 'Walk up to ' + an.name + ' first (stand beside the saddle).' };
    riding = { an, rc: G.createRideControl({ speeds: an.spec.speeds, calm: true }), yaw: an.yaw, lastYaw: an.yaw, hoof: [true, true, true, true] };
    an.ridden = true; an.path = null; if (an.rec) an.rec.radius = 0;
    const pl2 = sim.services.player; if (pl2 && pl2.sit) pl2.sit(true);
    voice(an, 'horse_nicker', { mood: 'content' });
    sim.bus.emit('animal:ride', { id: an.uid, species: an.species, on: true });
    return { ok: true, message: `You mount ${an.name} gently. W/S change gait (walk → trot → canter), A/D steer, E to dismount. Calm assist is on (C toggles).` };
  }
  function dismount() {
    if (!riding) return { ok: false }; const an = riding.an;
    an.ridden = false; if (an.rec) an.rec.radius = 1.2 + an.size * 1.2; an.brain.force('rest', 6);
    const c = sim.services.controls; const side = _v.set(Math.cos(an.yaw), 0, -Math.sin(an.yaw)).multiplyScalar(1.3);
    if (c && c.pos) { c.pos.set(an.pos.x + side.x, (c.eye || 1.65), an.pos.z + side.z); if (c.vel) c.vel.set(0, 0, 0); }
    const pl = sim.services.player; if (pl && pl.sit) pl.sit(false);
    sim.bus.emit('animal:ride', { id: an.uid, species: an.species, on: false });
    riding = null; if (ui) ui.rideHud(false); if (ui) ui.say('You dismount and give ' + an.name + ' a gentle pat.');
    return { ok: true };
  }
  function trailInfo(x, z) {
    const tr = H.trail || []; let best = null, bd = Infinity;
    for (let i = 0; i < tr.length; i++) { const a = tr[i], b = tr[(i + 1) % tr.length]; const abx = b[0] - a[0], abz = b[1] - a[1]; const l2 = abx * abx + abz * abz || 1; const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / l2, 0, 1); const px = a[0] + abx * t, pz = a[1] + abz * t; const d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = { d, px, pz, dir: Math.atan2(abx, abz) }; } }
    return best;
  }
  function rideAllowed(x, z) {
    const pd = H.paddock; if (pd && Math.hypot(x - pd.center[0], z - pd.center[1]) < pd.radius - 0.8) return true;
    const ti = trailInfo(x, z); return !!(ti && ti.d < 2.6);
  }
  function surfaceAt(x, z) {
    try { if (world && typeof world.surfaceAt === 'function') { const s = world.surfaceAt(x, z); if (s && SND.SURF[s]) return s; } } catch (e) { /* ignore */ }
    const lk = H.lake; if (lk && Math.hypot(x - lk.center[0], z - lk.center[1]) < lk.radius + 1) return 'wood';
    let onP = false; try { onP = world && world.onPath && world.onPath(x, z, 0.5); } catch (e) { onP = false; }
    if (Math.hypot(x, z) < 30) return 'paving';
    if (onP) return 'gravel';
    const ti = trailInfo(x, z); if (ti && ti.d < 2) return 'dirt';
    return 'grass';
  }
  function updateRide(dt) {
    const R = riding; const an = R.an; const rc = R.rc; const I = sim.services.input;
    while (rideKeys.up > 0) { rideKeys.up--; rc.up(); voice(an, 'horse_snort', { mood: 'content', gain: 0.6 }); }
    while (rideKeys.down > 0) { rideKeys.down--; rc.down(); }
    while (rideKeys.calm > 0) { rideKeys.calm--; rc.setCalm(!rc.state.calm); }
    let steer = 0; if (I) { if (I.down('KeyA') || I.down('ArrowLeft')) steer += 1; if (I.down('KeyD') || I.down('ArrowRight')) steer -= 1; }
    if (R.autoSteer != null) steer = R.autoSteer;
    // calm assist: follow the bridle trail when outside the paddock (kinematic path following)
    const fwdX = Math.sin(an.yaw), fwdZ = Math.cos(an.yaw);
    const ahead = (d) => [an.pos.x + fwdX * d, an.pos.z + fwdZ * d];
    let obstacle = Infinity; for (const d of [1.5, 3, 5, 8]) { const [x, z] = ahead(d); if (colliderBlocked(x, z) || !rideAllowed(x, z)) { obstacle = d; break; } }
    for (const o of animals) if (o !== an && o.visible && o.kind === 'quad') { const dx = o.pos.x - an.pos.x, dz = o.pos.z - an.pos.z; const d = Math.hypot(dx, dz); if (d < 8 && (dx * fwdX + dz * fwdZ) / (d || 1) > 0.85) obstacle = Math.min(obstacle, d); }
    if (rc.state.calm && steer === 0) {
      const pd = H.paddock; const inPd = pd && Math.hypot(an.pos.x - pd.center[0], an.pos.z - pd.center[1]) < pd.radius - 1.5;
      const ti = trailInfo(an.pos.x + fwdX * 3, an.pos.z + fwdZ * 3);
      if (!inPd && ti) { let want = ti.dir; if (Math.abs(angDiff(an.yaw, want)) > Math.PI / 2) want += Math.PI; want += clamp(Math.atan2(ti.px - an.pos.x, ti.pz - an.pos.z) - want, -0.4, 0.4) * 0.5; steer = clamp(angDiff(an.yaw, want) * 1.5, -1, 1); }
      else if (obstacle < 8) steer = 0.8;
    }
    rc.steer(steer);
    const r = rc.step(dt, { obstacle });
    an.yaw += r.yawRate * dt;
    const nx = an.pos.x + Math.sin(an.yaw) * r.speed * dt, nz = an.pos.z + Math.cos(an.yaw) * r.speed * dt;
    if (rideAllowed(nx, nz) && !colliderBlocked(nx, nz)) { an.pos.x = nx; an.pos.z = nz; } else { rc.state.speed *= 0.5; }
    an.pos.y = groundAt(an.pos.x, an.pos.z);
    an.rideSpeed = r.speed; an.rideGait = r.gait;
    if (ui) ui.rideHud(true, { name: an.name, gait: r.gait, req: r.req, calm: rc.state.calm });
  }
  function placeRider() {
    const an = riding.an; const seat = an.rig.seat; if (!seat) return;
    an.rig.group.updateMatrixWorld(true);
    const sp = seat.getWorldPosition(_v);
    const c = sim.services.controls;
    if (c && c.pos) {
      c.pos.set(sp.x, sp.y + 0.78, sp.z); if (c.vel) c.vel.set(0, 0, 0);
      c.yaw += angDiff(riding.lastYaw, an.yaw); riding.lastYaw = an.yaw;
      if (c.mode !== 'drone' && engine.camera && !(sim.services.player && /third|shoulder/.test(sim.services.player.view || ''))) engine.camera.position.set(sp.x, sp.y + 0.78, sp.z);
    }
    const pl = sim.services.player; const av = pl && pl.avatar;
    if (av && av.root) {
      av.root.position.set(sp.x, sp.y - 0.5, sp.z); av.root.rotation.y = an.yaw;
      const B = av.person && av.person.bones;
      if (B && B.thL && B.thR) { B.thL.rotation.z = 0.55; B.thR.rotation.z = -0.55; if (B.knL) B.knL.rotation.x = Math.max(B.knL.rotation.x, 1.1); if (B.knR) B.knR.rotation.x = Math.max(B.knR.rotation.x, 1.1); }
    }
  }

  /* ---- movement helpers */
  function planTo(an, tx, tz) {
    const nav = navFor(an.habitat); if (!nav) { an.path = [[tx, tz]]; an.pathI = 0; return; }
    const [cx, cz] = nav.clampInside(tx, tz);
    const p = nav.path(an.pos.x, an.pos.z, cx, cz); an.path = p && p.length ? p : null; an.pathI = 0;
  }
  function pickTarget(an, state) {
    const nav = navFor(an.habitat); const r = an.rnd;
    if (an.follow) return null;
    if (state === 'socialise') { const herd = herdOf(an); if (herd.n) return [herd.cx + (r() - 0.5) * 2, herd.cz + (r() - 0.5) * 2]; }
    if (state === 'play') { const a = r() * 6.28; return [an.pos.x + Math.cos(a) * 6, an.pos.z + Math.sin(a) * 6]; }
    if (state === 'drink' && H.lake) { const lk = H.lake; const a = Math.atan2(an.pos.z - lk.center[1], an.pos.x - lk.center[0]); return [lk.center[0] + Math.cos(a) * (lk.radius + 1.0), lk.center[1] + Math.sin(a) * (lk.radius + 1.0)]; }
    if (state === 'shelter') { const sh = H.shelters || []; let best = null, bd = Infinity; for (const s of sh) { const d = Math.hypot(s[0] - an.pos.x, s[1] - an.pos.z); if (d < bd) { bd = d; best = s; } } if (best) return best; }
    if (state === 'flee') { const th = env.drone || env.player; if (th) { const dx = an.pos.x - th.x, dz = an.pos.z - th.z, d = Math.hypot(dx, dz) || 1; return [an.pos.x + dx / d * 10, an.pos.z + dz / d * 10]; } }
    if (state === 'approach' && env.player) { const p = env.player; const dx = an.pos.x - p.x, dz = an.pos.z - p.z, d = Math.hypot(dx, dz) || 1; const reach = 0.7 + an.size * 0.9; return [p.x + dx / d * reach, p.z + dz / d * reach]; }
    return nav ? nav.randomPoint(r) : [an.pos.x + (r() - 0.5) * 6, an.pos.z + (r() - 0.5) * 6];
  }
  function herdOf(an) {
    let n = 0, cx = 0, cz = 0, md = Infinity;
    for (const o of animals) { if (o === an || o.habitat !== an.habitat || o.spec.group !== an.spec.group || !o.visible) continue; n++; cx += o.pos.x; cz += o.pos.z; md = Math.min(md, o.pos.distanceTo(an.pos)); }
    return n ? { n, cx: cx / n, cz: cz / n, dist: Math.hypot(cx / n - an.pos.x, cz / n - an.pos.z), nearest: md } : { n: 0, dist: Infinity };
  }
  const SPEEDF = { forage: 0.35, wander: 0.75, drink: 0.8, socialise: 0.85, approach: 0.8, shelter: 1.9, follow: 1 };
  function moveSpeed(an, state) {
    const sp = an.spec.speeds; if (state === 'flee') return sp.canter * (an.spec.group === 'deer' ? 1.3 : 1); if (state === 'play') return sp.trot * 1.15;
    return (SPEEDF[state] || 0) * sp.walk;
  }

  /* ---- per-animal update */
  let now = 0; const raycaster = new THREE.Raycaster();
  function quadUpdate(an, dt, t) {
    const pl = env.player; const pd = pl ? Math.hypot(pl.x - an.pos.x, pl.z - an.pos.z) : 99;
    const feed = an.feed; if (feed) { feed.t -= dt; if (feed.t <= 0) { an.feed = null; } }
    let state;
    if (an.ridden) { state = 'ridden'; an.brain.step(dt, { ridden: true }); }
    else {
      const herd = herdOf(an);
      const lk = H.lake; const waterDist = lk && (an.habitat === 'deerMeadow' || an.habitat === 'paddock') ? Math.hypot(an.pos.x - lk.center[0], an.pos.z - lk.center[1]) - lk.radius : null;
      const sh = H.shelters || []; let shelterDist = null; for (const s of sh) { const d = Math.hypot(s[0] - an.pos.x, s[1] - an.pos.z); if (shelterDist == null || d < shelterDist) shelterDist = d; }
      const ctx = { hour: env.hour, rain: env.rain, storm: env.storm, wet: env.wet, calm: env.calm, player: { dist: pd, speed: env.playerSpeed }, drone: env.drone ? { dist: Math.hypot(env.drone.x - an.pos.x, env.drone.y - an.pos.y, env.drone.z - an.pos.z), height: env.drone.y } : null, loud: env.loud > 0, herd: { n: herd.n, dist: herd.dist }, waterDist, shelterDist, food: an.feed ? { dist: pd, reach: 1.0 + an.size } : null, follow: !!an.follow && !an.feed };
      const r = an.brain.step(dt, ctx); state = r.state;
      if (r.changed) { an.path = null; if (state === 'flee' && SND.ALARM[an.spec.group]) voice(an, SND.ALARM[an.spec.group], { mood: 'alarmed' }); if (state === 'shake') voice(an, 'dog_shake'); }
      // hand-feeding: once close enough, the animal takes the food
      if (an.feed && pd < 1.4 + an.size && state === 'approach') { const res = an.brain.offerFood(an.feed.food); an.feed = null; afterFeed(an, res); state = an.brain.state; }
    }
    an.state = state;
    // movement
    let speed = 0;
    if (state === 'ridden') { speed = an.rideSpeed || 0; }
    else if (state === 'follow' && an.follow) {
      const hd = an.follow.p.group.position; const side = _v.set(Math.cos(an.follow.a), 0, Math.sin(an.follow.a));
      const tx = hd.x + side.x * 1.1, tz = hd.z + side.z * 1.1; const dx = tx - an.pos.x, dz = tz - an.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.25) { const want = Math.atan2(dx, dz); an.yaw += clamp(angDiff(an.yaw, want), -3 * dt, 3 * dt); speed = clamp(d * 1.6, 0, 2.2); }
      an.pos.x += Math.sin(an.yaw) * speed * dt; an.pos.z += Math.cos(an.yaw) * speed * dt;
    } else {
      const want = moveSpeed(an, state);
      if (want > 0) {
        if (!an.path) { const tg = pickTarget(an, state); if (tg) planTo(an, tg[0], tg[1]); }
        if (an.path && an.pathI < an.path.length) {
          const [wx, wz] = an.path[an.pathI]; const dx = wx - an.pos.x, dz = wz - an.pos.z, d = Math.hypot(dx, dz);
          if (d < 0.4 + want * 0.15) { an.pathI++; if (an.pathI >= an.path.length) { an.path = null; if (state === 'approach' || state === 'drink' || state === 'shelter') an.arrived = true; } }
          else {
            const wy = Math.atan2(dx, dz); const turn = angDiff(an.yaw, wy); const rate = (an.spec.group === 'horse' ? 1.6 : 2.8) * (env.calm ? 0.8 : 1);
            an.yaw += clamp(turn, -rate * dt, rate * dt); speed = want * clamp(1 - Math.abs(turn) / 2.2, 0.25, 1) * (env.calm ? 0.75 : 1);
            if (state === 'approach' && pd < 1.2 + an.size) speed = 0;
          }
        }
      } else if (state === 'petted' || state === 'alert' || state === 'eat' || state === 'approach') { // turn to face the player
        if (pl) { const wy = Math.atan2(pl.x - an.pos.x, pl.z - an.pos.z); an.yaw += clamp(angDiff(an.yaw, wy), -1.5 * dt, 1.5 * dt); }
      }
      an.speed += (speed - an.speed) * (1 - Math.exp(-dt * 3)); speed = an.speed;
      const nx = an.pos.x + Math.sin(an.yaw) * speed * dt, nz = an.pos.z + Math.cos(an.yaw) * speed * dt;
      const nav = navFor(an.habitat);
      if (!nav || nav.walkable(nx, nz)) { an.pos.x = nx; an.pos.z = nz; } else { an.path = null; an.speed *= 0.3; }
      // gentle separation
      for (const o of animals) { if (o === an || o.kind !== 'quad' || o.habitat !== an.habitat) continue; const dx = an.pos.x - o.pos.x, dz = an.pos.z - o.pos.z, d = Math.hypot(dx, dz), m = (an.size + o.size) * 0.55; if (d < m && d > 1e-3) { const k = (m - d) * 0.5; const ox = an.pos.x + dx / d * k, oz = an.pos.z + dz / d * k; if (!nav || nav.walkable(ox, oz)) { an.pos.x = ox; an.pos.z = oz; } } }
      if (an.stuck.update(dt, an.pos.x, an.pos.z, want > 0 && state !== 'approach')) { an.path = null; an.stuckCount = (an.stuckCount || 0) + 1; const tg = nav ? nav.randomPoint(an.rnd) : null; if (tg) planTo(an, tg[0], tg[1]); }
      // never leave the habitat
      if (nav && !nav.walkable(an.pos.x, an.pos.z)) { const [cx, cz] = nav.clampInside(an.pos.x, an.pos.z); an.pos.x = cx; an.pos.z = cz; }
    }
    an.pos.y = groundAt(an.pos.x, an.pos.z);
    // trample grass + hoofbeats near the listener
    if (speed > 0.3 && an.size > 0.3 && (an.frame & 7) === 0) { const f = world && world.flora; if (f && f.trample) { try { f.trample(an.pos.x, an.pos.z, an.size * 0.5, 0.6); } catch (e) { /* ignore */ } } }
    if (an.spec.group === 'horse' && speed > 0.4) {
      const lg = an.rig.gait.state.legs; const near = an.pos.distanceTo(listener()) < 22;
      an.hoof = an.hoof || [true, true, true, true];
      for (let i = 0; i < 4; i++) { if (lg[i].stance && !an.hoof[i] && near && audio && audio.ctx && audio.playAt) { const surf = surfaceAt(an.pos.x, an.pos.z); try { audio.playAt([an.pos.x, 0.1, an.pos.z], 'animals', (dest, tt) => SND.hoof(audio, dest, tt, surf, (an.ridden ? 0.32 : 0.2) * (env.calm ? 0.6 : 1)), 0.3, { ref: 3, max: 60, reverb: 0.2 }); } catch (e) { /* ignore */ } } an.hoof[i] = lg[i].stance; }
    }
    // animation drive
    const drv = an.drv || (an.drv = { look: null });
    drv.speed = speed; drv.dt = dt;
    drv.lie = state === 'rest' && an.spec.group !== 'horse' || state === 'sleep';
    drv.sit = (state === 'groom' && (an.spec.group === 'dog' || an.spec.group === 'cat')) || (state === 'petted' && an.spec.group === 'dog' && an.brain.b.t > 2.5);
    drv.graze = state === 'forage' || state === 'eat' && an.spec.kind === 'quad' && (an.spec.group === 'horse' || an.spec.group === 'deer' || an.spec.group === 'goat') || (state === 'drink' && an.arrived);
    drv.chew = state === 'eat';
    drv.alert = state === 'alert' || state === 'flee';
    drv.earsBack = state === 'flee' || (an.ridden && (an.rideSpeed || 0) > 5);
    drv.earsSoft = state === 'petted';
    drv.eyesClosed = state === 'sleep' || (state === 'petted' && an.brain.b.t > 1.2);
    drv.wag = an.spec.group === 'dog' ? (state === 'petted' || state === 'play' || state === 'approach' || state === 'follow' || state === 'eat' ? 1 : 0.15) : 0;
    drv.pant = an.spec.group === 'dog' && (state === 'play' || (env.hour > 11 && env.hour < 16 && state !== 'sleep' && an.rnd() < 0.002) || drv.pantHold > 0); drv.pantHold = Math.max(0, (drv.pantHold || 0) - dt); if (state === 'play') drv.pantHold = 8;
    drv.shake = state === 'shake';
    drv.groom = state === 'groom' && an.spec.group === 'cat';
    drv.jaw = an.barkT > 0 ? 0.6 * Math.abs(Math.sin(now * 12)) : 0; an.barkT = Math.max(0, (an.barkT || 0) - dt);
    drv.tilt = state === 'petted' ? 0.18 : 0;
    drv.look = (state === 'alert' || state === 'approach' || state === 'petted' || (pd < 6 && state !== 'sleep' && state !== 'forage')) && pl ? _lookP(an, pl) : null;
    drv.daylight = env.daylight;
    drv.facing = 1;
  }
  const lookTargets = new Map();
  function _lookP(an, p) { let v = lookTargets.get(an); if (!v) { v = new THREE.Vector3(); lookTargets.set(an, v); } return v.set(p.x, p.y - 0.25, p.z); }

  function flyTo(an, target, endMode) {
    const from = an.pos.clone(); const d = from.distanceTo(target); const sp = an.size > 0.8 ? 6 : 5;
    an.flight = { from, to: target.clone(), t: 0, dur: Math.max(0.8, d / sp), h: Math.min(4, 0.6 + d * 0.25), end: endMode };
    an.mode = 'fly';
  }
  function birdUpdate(an, dt) {
    const pl = env.player; const pd = pl ? an.pos.distanceTo(pl) : 99;
    const ctx = { hour: env.hour, rain: env.rain, storm: env.storm, wet: env.wet, calm: env.calm, player: { dist: pd, speed: env.playerSpeed }, drone: env.drone ? { dist: Math.hypot(env.drone.x - an.pos.x, env.drone.y - an.pos.y, env.drone.z - an.pos.z), height: env.drone.y } : null, loud: env.loud > 0, herd: { n: 1, dist: 1 }, display: !!an.display && env.hour > 6 && env.hour < 11.5, food: an.feed ? { dist: pd } : null };
    const r = an.brain.step(dt, ctx); const state = r.state; an.state = state;
    if (an.feed) { an.feed.t -= dt; if (pd < 1.8 + an.size) { const res = an.brain.offerFood(an.feed.food); an.feed = null; afterFeed(an, res); } else if (an.feed.t <= 0) an.feed = null; }
    const h = H[an.habitat] || { center: [gc[0], gc[2]], radius: 10 };
    const inHab = (x, z, m = 0.5) => Math.hypot(x - h.center[0], z - h.center[1]) < h.radius - m;
    let speed = 0;
    if (an.flight) {
      const f = an.flight; f.t += dt / f.dur; const k = Math.min(1, f.t); const e = k * k * (3 - 2 * k);
      an.pos.lerpVectors(f.from, f.to, e); an.pos.y += Math.sin(k * Math.PI) * f.h;
      const dx = f.to.x - f.from.x, dz = f.to.z - f.from.z; if (Math.hypot(dx, dz) > 0.1) an.yaw += clamp(angDiff(an.yaw, Math.atan2(dx, dz)), -6 * dt, 6 * dt);
      an.mode = k > 0.75 ? 'glide' : 'fly';
      if (k >= 1) { an.flight = null; an.mode = f.end; if (f.end === 'perch') an.perch = f.to.clone(); }
    } else if (an.cat === 'perch') {
      const atGround = an.mode === 'ground';
      if (state === 'flee' || (state === 'wander' && an.brain.b.t < dt * 1.5) || (state === 'play' && an.rnd() < dt * 0.3)) { flyTo(an, pickPerch(an), 'perch'); }
      else if ((state === 'forage' || state === 'approach') && !atGround && an.habitat === 'aviary') { const a = an.rnd() * 6.28, rr = h.radius * 0.4 * Math.sqrt(an.rnd()); flyTo(an, new THREE.Vector3(h.center[0] + Math.cos(a) * rr, 0, h.center[1] + Math.sin(a) * rr), 'ground'); }
      else if (atGround && (state === 'rest' || state === 'sleep' || state === 'display' || state === 'groom')) flyTo(an, pickPerch(an), 'perch');
      else if (atGround && (state === 'forage' || state === 'approach')) { speed = 0.25; if (state === 'approach' && pl && pd > 1.5) an.yaw += clamp(angDiff(an.yaw, Math.atan2(pl.x - an.pos.x, pl.z - an.pos.z)), -3 * dt, 3 * dt); else if (an.rnd() < dt * 0.6) an.yaw += (an.rnd() - 0.5) * 2; const nx = an.pos.x + Math.sin(an.yaw) * speed * dt, nz = an.pos.z + Math.cos(an.yaw) * speed * dt; if (inHab(nx, nz, 1)) { an.pos.x = nx; an.pos.z = nz; } else an.yaw += Math.PI * 0.5; }
      if (state === 'display' && an.display && an.perchRec && !an.perchRec.display) flyTo(an, pickPerch(an), 'perch');
      if (an.mode === 'perch' && an.perch) an.pos.copy(an.perch);
    } else if (an.cat === 'swim' || an.cat === 'wade' || an.cat === 'ground') {
      const mv = { forage: 0.25, wander: 0.45, socialise: 0.4, play: 0.6, approach: 0.5, flee: 2.5, drink: 0.3, shelter: 0.8 }[state] || 0;
      if (an.cat === 'ground' && state === 'flee' && !an.flight && (an.spec.bird.size < 0.5 || an.rnd() < 0.5)) {
        const p = pickPerch(an, an.pos); if (p.distanceTo(an.pos) < 40) { flyTo(an, p, 'perch'); an.returnT = 12 + an.rnd() * 15; }
      }
      if (an.mode === 'perch' && !an.flight) { an.returnT = (an.returnT || 0) - dt; if (an.returnT <= 0 && state !== 'flee') { const [x, z] = startPoint(an); flyTo(an, new THREE.Vector3(x, 0, z), 'ground'); } }
      else if (!an.flight) {
        if (mv > 0) {
          if (!an.goal || an.goalT <= 0 || Math.hypot(an.goal[0] - an.pos.x, an.goal[1] - an.pos.z) < 0.4) { an.goalT = 6 + an.rnd() * 8; const a = an.rnd() * 6.28, rr = Math.sqrt(an.rnd()) * h.radius * (an.cat === 'swim' ? 0.8 : 0.85); an.goal = state === 'approach' && pl ? [pl.x, pl.z] : [h.center[0] + Math.cos(a) * rr, h.center[1] + Math.sin(a) * rr]; }
          an.goalT -= dt;
          const want = Math.atan2(an.goal[0] - an.pos.x, an.goal[1] - an.pos.z); an.yaw += clamp(angDiff(an.yaw, want), -2 * dt, 2 * dt);
          speed = mv * (an.spec.bird.size > 0.8 ? 1.2 : 1) * (env.calm ? 0.7 : 1);
          if (state === 'approach' && pd < 1.6) speed = 0;
          const nx = an.pos.x + Math.sin(an.yaw) * speed * dt, nz = an.pos.z + Math.cos(an.yaw) * speed * dt;
          if (inHab(nx, nz, 0.6) && (an.cat !== 'ground' || !colliderBlocked(nx, nz))) { an.pos.x = nx; an.pos.z = nz; } else { an.goal = null; }
        }
        an.pos.y = an.cat === 'swim' ? (world && world.water && world.water.heightAt ? safeWater(an.pos.x, an.pos.z) : waterY()) : groundAt(an.pos.x, an.pos.z);
        an.mode = an.cat === 'swim' ? 'swim' : an.cat === 'wade' ? 'wade' : 'ground';
        if (an.cat === 'swim' && speed > 0.1 && (an.frame & 15) === 0 && world && world.water && world.water.ripple) { try { world.water.ripple(an.pos.x, an.pos.z, 0.25 * an.size); } catch (e) { /* ignore */ } }
      }
    }
    // never leave the habitat (aviary volume / lake / meadow)
    if (!an.flight && an.mode !== 'perch' && !inHab(an.pos.x, an.pos.z, 0.2)) { const a = Math.atan2(an.pos.z - h.center[1], an.pos.x - h.center[0]); an.pos.x = h.center[0] + Math.cos(a) * (h.radius - 0.6); an.pos.z = h.center[1] + Math.sin(a) * (h.radius - 0.6); }
    // drive
    const drv = an.drv || (an.drv = {});
    drv.mode = an.mode; drv.speed = speed; drv.display = state === 'display';
    drv.preen = state === 'groom'; drv.peck = (state === 'forage' || state === 'eat') && an.mode !== 'perch' && an.mode !== 'fly';
    drv.dabble = an.cat === 'swim' && state === 'forage' && Math.sin(now * 0.7 + an.id) > 0.3;
    drv.oneLeg = an.cat === 'wade' && (state === 'rest' || state === 'sleep');
    drv.sleep = state === 'sleep';
    drv.look = (state === 'alert' || state === 'approach' || (pd < 5 && state !== 'sleep')) && pl ? _lookP(an, pl) : null;
    // beak sync
    let beak = 0; if (an.beakNotes) { const tt = now - an.beakNotes.t0; let any = false; for (const [t0, d] of an.beakNotes.notes) { if (tt >= t0 && tt <= t0 + d) { beak = 0.5 + 0.5 * Math.sin((tt - t0) * 40); any = true; } } if (!any && tt > 20) an.beakNotes = null; }
    drv.beak = beak;
  }
  function safeWater(x, z) { try { const y = world.water.heightAt(x, z, now); return Number.isFinite(y) ? y : waterY(); } catch (e) { return waterY(); } }

  function afterFeed(an, res) {
    if (res.ok) { sim.bus.emit('animal:fed', { species: an.species, id: an.uid, food: res.food }); if (an.spec.group === 'dog') voice(an, 'dog_tail_thump', { mood: 'content' }); if (an.spec.group === 'horse') voice(an, 'horse_nicker', { mood: 'content' }); }
    if (ui) ui.say(res.message);
  }

  /* ---- public interaction */
  function interact(an, action, o = {}) {
    if (!an || !enabled) return { ok: false, message: 'Animals are hidden (Animal-free mode).' };
    const pl = env.player; const pd = pl ? Math.hypot(pl.x - an.pos.x, pl.z - an.pos.z) : 0;
    if (action === 'info') { if (ui) ui.showCard(an); return { ok: true, message: an.spec.info.text }; }
    if (action === 'ride') return mount(an);
    if (action === 'feed') {
      const food = o.food || an.spec.foods[0];
      const reason = an.brain.checkFood(food);
      if (reason !== 'eat') { const r = an.brain.offerFood(food); return r; }
      if (pd < 1.6 + an.size) { const r = an.brain.offerFood(food); afterFeed(an, r); return r; }
      an.feed = { food, t: 14 };
      const F = S.FOODS[food];
      return { ok: true, pending: true, message: `You hold out ${F ? F.name : food} and wait calmly — ${an.name || 'the animal'} comes over at its own pace.` };
    }
    if (action === 'pet') {
      if (pd > 3.2 + an.size) return { ok: false, reaction: 'far', message: 'Walk a little closer and hold out your hand.' };
      const r = an.brain.pet(o.dt || 0.1);
      if (r.ok) {
        an.petTotal = (an.petTotal || 0) + (o.dt || 0.1);
        if (!an.petEmitted && an.petTotal > 0.8) { an.petEmitted = true; sim.bus.emit('animal:petted', { species: an.species, id: an.uid, reaction: r.reaction }); }
        an.petSnd = (an.petSnd || 0) - (o.dt || 0.1);
        if (an.petSnd <= 0) { an.petSnd = an.spec.group === 'cat' ? 2.9 : 6; const sid = an.spec.group === 'cat' ? 'cat_purr' : an.spec.group === 'dog' ? 'dog_tail_thump' : an.spec.group === 'horse' ? 'horse_blow' : null; if (sid) voice(an, sid, { mood: 'content' }); }
      } else an.petEmitted = false;
      return r;
    }
    return { ok: false, message: 'Unknown action.' };
  }

  /* ---- per-frame */
  let lastHab = null;
  function update(dt, t) {
    dt = Math.min(0.1, dt || 0.016); now += dt;
    if (!enabled) return;
    readEnv(dt);
    if (world && world.habitats && lastHab !== world.habitats) { lastHab = world.habitats; H = resolveHabitats(); for (const k of Object.keys(navs)) delete navs[k]; }
    // time-sliced building
    const t0 = performance.now(); while (queue.length && performance.now() - t0 < 8) { try { build(queue.shift()); } catch (e) { console.warn('[fauna] build failed', e); } }
    const cam = engine.camera.position; const tier = env.tier;
    const maxShell = tier === 'ultra' || tier === 'high' ? 12 : tier === 'medium' ? 8 : 0;
    for (const an of animals) {
      an.frame++;
      const dist = an.pos.distanceTo(cam);
      an.visible = dist < (an.kind === 'bird' ? 140 : 190) && (!svc.studio || svc.studio === an);
      an.rig.group.visible = an.visible;
      if (!an.visible) { if ((an.frame & 15) === 0) { try { an.kind === 'quad' ? quadUpdate(an, dt * 16, t) : birdUpdate(an, dt * 16); } catch (e) { /* ignore */ } } continue; }
      const skip = dist > 70 ? 3 : dist > 35 ? 2 : 1; an.acc = (an.acc || 0) + dt;
      if (an.frame % skip !== 0) continue;
      const ddt = an.acc; an.acc = 0;
      try {
        if (an.kind === 'quad') {
          if (!an.frozen) quadUpdate(an, ddt, t);
          an.rig.group.position.copy(an.pos); an.rig.group.rotation.y = an.yaw; an.rig.group.updateMatrixWorld(true);
          an.rig.anim(ddt, t, an.drv || {});
          if (an.rig.setShells) an.rig.setShells(dist < 9 ? maxShell : dist < 20 ? Math.min(maxShell, 8) : dist < 40 && tier !== 'low' ? Math.min(maxShell, 4) : 0);
        } else {
          if (!an.frozen) birdUpdate(an, ddt);
          an.rig.group.position.copy(an.pos); an.rig.group.rotation.y = an.yaw; an.rig.group.updateMatrixWorld(true);
          an.rig.anim(ddt, t, an.drv || {});
        }
        an.center.set(an.pos.x, an.pos.y + (an.kind === 'quad' ? an.size * 0.75 : an.size * 0.5), an.pos.z);
        if (dist < 45) idleVoice(an, ddt);
      } catch (e) { if (!an.err) { an.err = 1; console.warn('[fauna] update failed for ' + an.uid, e); } }
    }
    if (riding) { try { updateRide(dt); } catch (e) { console.warn('[fauna] ride', e); dismount(); } }
    if (riding) placeRider();
    if (handler) updateHandler(dt, t);
    if (sky) { try { sky.update(dt, t, { hour: env.hour, daylight: env.daylight, rain: env.rain, calm: env.calm, drone: env.drone && env.drone.y < 70 ? env.drone : null }); } catch (e) { if (!sky.err) { sky.err = 1; console.warn('[fauna] sky', e); } } }
    if (ui) ui.update(dt);
  }

  function setEnabled(on) {
    enabled = !!on; root.visible = enabled;
    if (!enabled) { if (riding) dismount(); if (ui) ui.close(); }
    const ia = interactables();
    if (ia) for (const an of animals) { if (!an.rec) continue; const i = ia.indexOf(an.rec); if (!enabled && i >= 0) ia.splice(i, 1); else if (enabled && i < 0) ia.push(an.rec); }
    return enabled;
  }
  offs.push(sim.bus.on('settings:changed', (e) => { if (e && e.key === 'animalFree') setEnabled(!settings.animalFree); }));
  const offUpd = engine.addUpdate((dt, t) => { try { update(dt, t); } catch (e) { if (!update.err) { update.err = 1; console.warn('[fauna] update failed', e); } } });

  function nearest(pos, maxDist = 6, filter) {
    let best = null, bd = maxDist; const p = Array.isArray(pos) ? { x: pos[0], y: pos[1], z: pos[2] } : pos;
    for (const an of animals) { if (filter && !filter(an)) continue; const d = Math.hypot(an.pos.x - p.x, an.pos.z - p.z); if (d < bd) { bd = d; best = an; } }
    return best;
  }
  function screenPos(an) { const v = an.center.clone().project(engine.camera); const c = engine.renderer && engine.renderer.domElement; const W = (c && c.clientWidth) || innerWidth, Hh = (c && c.clientHeight) || innerHeight; return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * Hh }; }
  function rayHit(an, mx, my) {
    const c = engine.renderer && engine.renderer.domElement; const r = c ? c.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const locked = typeof document !== 'undefined' && document.pointerLockElement;
    const nx = locked ? 0 : ((mx - r.left) / r.width) * 2 - 1, ny = locked ? 0 : -((my - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera({ x: nx, y: ny }, engine.camera);
    const rad = an.kind === 'quad' ? Math.max(an.rig.length, an.size) * 0.6 : an.size * 0.45;
    const sphere = new THREE.Sphere(an.center, rad);
    if (!raycaster.ray.intersectsSphere(sphere)) return false;
    try { if (an.kind === 'quad') { const hits = raycaster.intersectObject(an.rig.mesh, false); if (hits.length) return true; } } catch (e) { /* fall back to the body sphere */ }
    return raycaster.ray.distanceToPoint(an.center) < rad * 0.75;
  }

  function api() {
    return {
      get animals() { return animals; }, foods: S.FOODS, species: S.SPECIES,
      touchRule: (an) => S.touchRule(an.species, an.brain ? an.brain.b.trust : 0),
      interact, rayHit, screenPos, set _uiOpen(v) { svc._uiOpen = v; }, get _uiOpen() { return svc._uiOpen; },
    };
  }
  const svc = {
    get animals() { return animals; }, get enabled() { return enabled; }, get habitats() { return H; }, get habitatSource() { return habSource; },
    spawn, nearest, interact, setEnabled, update,
    soundList: () => SND.soundList(), playSound: (id, pos) => SND.play(audio, id, pos || null, { calm: env.calm, reduceLoud: settings.reduceLoud }), soundTestRegistered: () => soundTest,
    species: S.SPECIES, foods: S.FOODS, ui: () => ui, sky: () => sky,
    ride: { mount: (an) => mount(an), dismount, up: () => riding && riding.rc.up(), down: () => riding && riding.rc.down(), steer: (v) => { if (riding) riding.autoSteer = v == null ? null : v; }, state: () => (riding ? { id: riding.an.uid, gait: riding.an.rideGait, speed: riding.an.rideSpeed, pos: riding.an.pos.toArray(), calm: riding.rc.state.calm } : null) },
    openMenu: (an) => ui && ui.open(an), pet: (an, secs = 2) => { let r = null; for (let k = 0; k < secs * 10; k++) r = interact(an, 'pet', { dt: 0.1 }); return r; },
    /** Diagnostics for e2e/tests: counts, building queue, states, stuck/out-of-habitat checks. */
    counts() {
      const by = {}; for (const an of animals) by[an.species] = (by[an.species] || 0) + 1;
      return { animals: animals.length, queued: queue.length, species: Object.keys(by).length, by, sky: sky ? sky.counts() : null, habitats: habSource };
    },
    audit() {
      const out = { outside: [], stuck: [] };
      for (const an of animals) {
        if (an.kind === 'quad' && !an.ridden) { const nav = navFor(an.habitat); if (nav && !nav.walkable(an.pos.x, an.pos.z)) out.outside.push(an.uid); }
        if ((an.stuckCount || 0) > 20) out.stuck.push(an.uid);
      }
      return out;
    },
    screenPos, rayHit,
    dispose() { offUpd(); for (const o of offs) { try { o(); } catch (e) { /* ignore */ } } window.removeEventListener('keydown', onKeyRide); setEnabled(false); for (const an of animals) an.rig.dispose(); if (sky) sky.dispose(); if (handler) { try { handler.p.dispose(); } catch (e) { /* ignore */ } } for (const d of disp) { try { d.dispose(); } catch (e) { /* ignore */ } } if (ui) ui.dispose(); if (root.parent) root.parent.remove(root); },
  };
  if (!enabled) root.visible = false;
  return svc;
}

module.exports = { createFauna };
