'use strict';
/**
 * Traffic & pedestrians service (B5): sim.services.traffic.
 *   createTraffic(sim, engine, world) → { vehicles, pedestrians, stats(), setDensity(f), setEnabled(bool), update(dt), net, dispose() }
 * Pure simulation (graph.js / idm.js / pedsim.js) + instanced rendering (vehicles.js, pedestrians.js) + sounds via
 * B8's audio (spatial engine voices with Doppler, horns, siren, city murmur — every call guarded).
 * LEFT-HAND TRAFFIC (Pakistan) — see graph.js. Signals: B4's signals.js on the engine clock (same as the signal heads).
 * Simulation and drawing only run while the player is in / near the district (performance); the player is an
 * obstacle (vehicles brake and honk, never drive into them). Calm mode halves traffic and sound density.
 */
const THREE = require('three');
const layout = require('../world/layout.js');
const { createSignals } = require('./signals.js');
const { buildNetwork } = require('./graph.js');
const { createTrafficSim, TYPE_IDS, TYPES } = require('./idm.js');
const { createPedSim } = require('./pedsim.js');
const { buildVehicleLibrary } = require('./vehicles.js');

const ROAD_Y = 0.03;
const LOD_D = [38, 120];
const PAINTS = {
  car: ['#f3f3f1', '#e9e9e6', '#b8bcc0', '#8a8f94', '#3b3f45', '#16181b', '#7a1420', '#1f3a68', '#c9b99a', '#2f5d3a', '#b3271f', '#5b6770'],
  rickshaw: ['#1d7a3e', '#e2b714', '#1f4fa8', '#2a8f7f', '#c62828'],
  chingchi: ['#b71c1c', '#1565c0', '#2e7d32', '#ef6c00'],
  bike: ['#b71c1c', '#111111', '#1a237e', '#c62828', '#455a64', '#e65100'],
  bicycle: ['#1b1b1b', '#7f1d1d', '#1e3a8a', '#365314'],
  bus: ['#f2f2ef', '#1e5aa8', '#0f766e', '#b45309'],
  truck: ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a'],
  tonga: ['#5b2a12'],
  ambulance: ['#f4f5f2'],
};
const CLOTH = ['#f2efe6', '#e8dcc4', '#d9e4ea', '#6f7d5a', '#2b3a6b', '#9fb6c8', '#5a4a3a', '#9f1239', '#0f766e', '#7c2d12', '#334155', '#b8a27a'];
const CANOPY = ['#1d4e2c', '#7a1d2a', '#23317a', '#5b4636', '#2f5d62'];
const paintOf = (type) => type === 'rickshaw' ? PAINTS.rickshaw : type === 'chingchi' ? PAINTS.chingchi : (type === 'motorbike' || type === 'scooter') ? PAINTS.bike : type === 'bicycle' ? PAINTS.bicycle : PAINTS[type] || PAINTS.car;
const MOTOR = { bicycle: 0, tonga: 0 };

function createTraffic(sim, engine, world) {
  const tier = engine.tier || 'high';
  const signals = createSignals(layout);
  const net = buildNetwork(layout, { signals });
  const clock = () => engine.time || 0; // B4's signal heads use engine time too
  const calm = () => !!(sim.settings && sim.settings.calmMode);
  const T = createTrafficSim(net, { signals, seed: (sim.params && sim.params.get && sim.params.get('seed') || 'zehn') + ':traffic', tier, clock });
  const pedCount = Math.round(110 * ({ low: 0.45, medium: 0.7, high: 1, ultra: 1.3 }[tier] || 1));
  const S = createPedSim(net, { seed: 'zehn:peds', count: pedCount, signals, clock });

  const root = new THREE.Group(); root.name = 'traffic'; engine.scene.add(root);
  const lib = buildVehicleLibrary(THREE, { globals: engine.globals });
  const tmp = { m: new THREE.Matrix4(), m2: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color() };
  const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const cap = (type, lod) => { const big = type === 'bus' || type === 'truck' || type === 'ambulance' || type === 'tonga'; return lod === 0 ? (big ? 6 : 14) : (big ? 10 : 28); };

  // ---- instanced batches per (type, LOD)
  function instAttrs(n) { return { aPaint: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), aCloth: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), aInst: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4) }; }
  function mkInstanced(geo, mat, n, attrs, shadow) {
    for (const k of Object.keys(attrs)) { attrs[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, attrs[k]); }
    const mesh = new THREE.InstancedMesh(geo, mat, n); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = !!shadow; mesh.receiveShadow = true; mesh.count = 0; root.add(mesh); return mesh;
  }
  const batches = {};
  for (const type of TYPE_IDS) {
    batches[type] = lib.types[type].lods.map((L, lod) => {
      const n = cap(type, lod); const A = instAttrs(n);
      const light = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); light.setUsage(THREE.DynamicDrawUsage);
      const body = mkInstanced(L.body, lib.mats.body, n, A, lod < 2 && tier !== 'low');
      const lamps = L.lamps ? mkInstanced(L.lamps, lib.mats.lamp, n, { aLight: light }, false) : null;
      const glass = L.glass ? mkInstanced(L.glass, lib.mats.glass, n, A, false) : null;
      if (lamps) lamps.instanceMatrix = body.instanceMatrix; if (glass) { glass.instanceMatrix = body.instanceMatrix; glass.renderOrder = 2; }
      return { n, k: 0, A, light, body, lamps, glass };
    });
  }
  const wheelCap = tier === 'low' ? 160 : 360;
  const mkAux = (geo, mat, n, shadow) => { const A = instAttrs(n); const mesh = mkInstanced(geo, mat, n, A, shadow); return { mesh, A, n, k: 0 }; };
  const wheels = [mkAux(lib.wheel[0], lib.mats.body, wheelCap, tier !== 'low'), mkAux(lib.wheel[1], lib.mats.body, wheelCap, false)];
  const spoked = mkAux(lib.spoked, lib.mats.body, 16, true);
  const wipers = mkAux(lib.wiper, lib.mats.body, 40, false);
  const horses = [mkAux(lib.horse[0], lib.mats.horse, 6, true), mkAux(lib.horse[1], lib.mats.horse, 10, false)];
  // headlight pools on the road at night
  const poolMat = new THREE.MeshBasicMaterial({ map: lib.glow, color: '#ffe2b0', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const poolGeo = new THREE.PlaneGeometry(1, 1); poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, 48); pools.frustumCulled = false; pools.count = 0; pools.renderOrder = 1; root.add(pools);
  // exhaust puffs (points, pooled)
  const PUFFS = 220; const pPos = new Float32Array(PUFFS * 3), pLife = new Float32Array(PUFFS), pVel = new Float32Array(PUFFS * 3);
  const puffGeo = new THREE.BufferGeometry(); puffGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage)); puffGeo.setAttribute('aLife', new THREE.BufferAttribute(pLife, 1).setUsage(THREE.DynamicDrawUsage));
  const puffMat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 300 }, uTint: { value: new THREE.Color('#b9b6ae') } }, transparent: true, depthWrite: false,
    vertexShader: 'attribute float aLife; varying float vL; uniform float uScale; void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aLife > 0.0 ? uScale * (0.25 + (1.0 - aLife) * 0.9) / -mv.z : 0.0; }',
    fragmentShader: 'varying float vL; uniform vec3 uTint; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard; float a = (0.25 - r) * 4.0 * vL * 0.38; gl_FragColor = vec4(uTint, a); }',
  });
  const puffs = new THREE.Points(puffGeo, puffMat); puffs.frustumCulled = false; root.add(puffs);
  let puffHead = 0;
  function emitPuff(x, y, z, vx, vz) { const i = puffHead = (puffHead + 1) % PUFFS; pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx * 0.3 + (Math.random() - 0.5) * 0.3; pVel[i * 3 + 1] = 0.35 + Math.random() * 0.2; pVel[i * 3 + 2] = vz * 0.3 + (Math.random() - 0.5) * 0.3; pLife[i] = 1; }

  // pedestrians (instanced crowd + hero humanoids + umbrellas + chai stalls / vendor carts)
  let peds = null;
  try { peds = require('./pedestrians.js').createPedestrianRenderer(sim, engine, S, net, root, tier); } catch (e) { console.warn('[ZEHN] traffic: pedestrians unavailable', e); }

  // ---- per-vehicle appearance (stable per vehicle id)
  function look(v) {
    if (v._look && v._look.id === v.id) return v._look;
    const pal = paintOf(v.type); const r = v.seed;
    const paint = new THREE.Color(pal[Math.floor(r * 997) % pal.length]);
    const cloth = new THREE.Color(v.type === 'chingchi' || v.type === 'tonga' ? CANOPY[Math.floor(r * 131) % CANOPY.length] : CLOTH[Math.floor(r * 571) % CLOTH.length]);
    const dirt = v.type === 'truck' || v.type === 'chingchi' || v.type === 'tonga' ? 0.5 + v.dirt * 0.5 : v.dirt * (v.type === 'ambulance' ? 0.15 : 0.6);
    v._look = { id: v.id, paint, cloth, dirt, gait: 0 };
    return v._look;
  }

  // ---- sounds (B8 audio) — all guarded
  const snd = { voices: [], murmur: null, siren: null, acc: 0, ok: false };
  const audio = () => { const a = sim.services.audio; return a && a.ctx && a.spatial ? a : null; };
  function makeVoice(a) {
    try {
      const c = a.ctx; const src = a.spatial({ bus: 'city', pos: [0, 1, 0], ref: 5, max: 160, reverb: 0.15, gain: 0 });
      if (!src.ok) return null;
      const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 50;
      const sub = c.createOscillator(); sub.type = 'square'; sub.frequency.value = 25;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.7;
      const am = c.createGain(); am.gain.value = 0.6; const lfo = c.createOscillator(); lfo.frequency.value = 11; const lfoG = c.createGain(); lfoG.gain.value = 0;
      lfo.connect(lfoG); lfoG.connect(am.gain);
      const g = c.createGain(); g.gain.value = 0.06;
      osc.connect(lp); sub.connect(lp); lp.connect(am); am.connect(g); g.connect(src.input);
      osc.start(); sub.start(); lfo.start();
      src.bindDoppler(osc.frequency, 50); src.bindDoppler(sub.frequency, 25);
      return { src, osc, sub, lp, lfoG, g, v: null, nodes: [osc, sub, lp, am, lfo, lfoG, g] };
    } catch (e) { return null; }
  }
  function setupSound() {
    const a = audio(); if (!a || snd.ok) return;
    snd.ok = true;
    for (let i = 0; i < (calm() ? 2 : 4); i++) { const v = makeVoice(a); if (v) snd.voices.push(v); }
    try { // city murmur: band-limited noise bed that follows the main road
      const c = a.ctx; const src = a.spatial({ bus: 'city', pos: [0, 2, 268], ref: 30, max: 600, reverb: 0.3, gain: 0 });
      if (src.ok && a.buffers) { const n = c.createBufferSource(); n.buffer = a.buffers.pink || a.buffers.white; n.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.5; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; n.connect(bp); bp.connect(lp); lp.connect(src.input); n.start(); snd.murmur = { src, nodes: [n, bp, lp] }; }
    } catch (e) { /* ignore */ }
  }
  function honk(ev) {
    const a = audio(); if (!a || !a.playAt) return;
    if (calm() && Math.random() < 0.7) return;
    const loud = sim.settings && sim.settings.reduceLoud ? 0.35 : 1;
    const big = ev.vtype === 'truck' || ev.vtype === 'bus', small = ev.vtype === 'rickshaw' || ev.vtype === 'chingchi' || ev.vtype === 'motorbike' || ev.vtype === 'scooter';
    if (ev.vtype === 'bicycle' || ev.vtype === 'tonga') { // bell / hand bell
      try { a.playAt([ev.x, 1.1, ev.z], 'city', (dest, t0) => { const c = a.ctx; for (let i = 0; i < 2; i++) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 2350; const g = c.createGain(); g.gain.setValueAtTime(0, t0 + i * 0.16); g.gain.linearRampToValueAtTime(0.12 * loud, t0 + i * 0.16 + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.16 + 0.35); o.connect(g); g.connect(dest); o.start(t0 + i * 0.16); o.stop(t0 + i * 0.16 + 0.4); } }, 0.8); } catch (e) { /* ignore */ }
      return;
    }
    const f = big ? [277, 349, 415] : small ? [620, 760] : [415, 520];
    const dur = big ? 0.9 : small ? 0.18 : 0.38; const reps = small ? 2 : 1;
    try {
      a.playAt([ev.x, 1.2, ev.z], 'city', (dest, t0) => {
        const c = a.ctx; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = big ? 600 : 1100; bp.Q.value = 0.8; bp.connect(dest);
        for (let r = 0; r < reps; r++) for (const fr of f) {
          const o = c.createOscillator(); o.type = 'square'; o.frequency.value = fr; const g = c.createGain(); const s0 = t0 + r * 0.24;
          g.gain.setValueAtTime(0, s0); g.gain.linearRampToValueAtTime(0.05 * loud, s0 + 0.02); g.gain.setValueAtTime(0.05 * loud, s0 + dur - 0.05); g.gain.linearRampToValueAtTime(0, s0 + dur);
          o.connect(g); g.connect(bp); o.start(s0); o.stop(s0 + dur + 0.05);
        }
      }, dur * reps + 0.3);
    } catch (e) { /* ignore */ }
  }
  function updateSound(dt, cam, active) {
    const a = audio(); if (!a) return; if (!snd.ok) setupSound();
    const vols = active ? 1 : 0;
    if (snd.murmur) { try { const x = Math.max(-380, Math.min(380, cam.x)); snd.murmur.src.setPosition(x, 2, 268); snd.murmur.src.setGain(vols * Math.min(1, T.vehicles.length / 60) * (calm() ? 0.08 : 0.16)); } catch (e) { /* ignore */ } }
    snd.acc -= dt;
    if (snd.acc <= 0) { // reassign engine voices to the nearest motor vehicles
      snd.acc = 0.5;
      const near = active ? T.vehicles.filter((v) => MOTOR[v.type] !== 0).map((v) => ({ v, d: Math.hypot(v.x - cam.x, v.z - cam.z) })).filter((q) => q.d < 60).sort((p, q) => p.d - q.d) : [];
      snd.voices.forEach((vo, i) => { vo.v = near[i] ? near[i].v : null; });
    }
    for (const vo of snd.voices) {
      try {
        const v = vo.v; if (!v || !v.alive) { vo.src.setGain(0); continue; }
        const t = a.ctx.currentTime; const big = v.type === 'truck' || v.type === 'bus', putter = v.type === 'rickshaw' || v.type === 'chingchi';
        const base = big ? 34 : putter ? 30 : v.type === 'motorbike' || v.type === 'scooter' ? 62 : 46;
        const f = base * (1 + Math.min(1.6, v.v / 7) + Math.max(0, v.acc) * 0.12);
        vo.osc.frequency.setTargetAtTime(f, t, 0.12); vo.sub.frequency.setTargetAtTime(f / 2, t, 0.12);
        vo.src._dop = []; vo.src.bindDoppler(vo.osc.frequency, f); vo.src.bindDoppler(vo.sub.frequency, f / 2);
        vo.lfoG.gain.setTargetAtTime(putter ? 0.55 : 0.08, t, 0.2); vo.lp.frequency.setTargetAtTime(putter ? 900 : big ? 380 : 520, t, 0.2);
        vo.src.setPosition(v.x, 0.6, v.z); vo.src.setVelocity(v.hx * v.v, 0, v.hz * v.v);
        vo.src.setGain((big ? 1.3 : putter ? 1.1 : 0.8) * (calm() ? 0.5 : 1));
      } catch (e) { /* ignore */ }
    }
    // ambulance siren (wail), one at a time
    try {
      const amb = active ? T.vehicles.find((v) => v.siren && Math.hypot(v.x - cam.x, v.z - cam.z) < 150) : null;
      if (amb && !snd.siren) {
        const c = a.ctx; const src = a.spatial({ bus: 'city', pos: [amb.x, 2, amb.z], ref: 8, max: 300, reverb: 0.3, gain: (sim.settings && sim.settings.reduceLoud ? 0.25 : 0.7) * (calm() ? 0.5 : 1) });
        if (src.ok) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 950; const l = c.createOscillator(); l.frequency.value = 0.35; const lg = c.createGain(); lg.gain.value = 320; l.connect(lg); lg.connect(o.frequency); const g = c.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(src.input); o.start(); l.start(); src.bindDoppler(o.frequency, 950); snd.siren = { src, v: amb, nodes: [o, l, lg, g] }; }
      }
      if (snd.siren) { const v = snd.siren.v; if (!amb || !v.alive || v !== amb) { snd.siren.src.stop(0.3); for (const n of snd.siren.nodes) { try { if (n.stop) n.stop(a.ctx.currentTime + 0.4); } catch (e) { /* ignore */ } } snd.siren = null; } else { snd.siren.src.setPosition(v.x, 2, v.z); snd.siren.src.setVelocity(v.hx * v.v, 0, v.hz * v.v); } }
    } catch (e) { /* ignore */ }
  }

  // ---- state
  let showcase = null; // review / screenshot mode: a parked line-up of every vehicle type (svc.showcase)
  let enabled = true, active = false, density = 1, lastDrawn = { lod0: 0, lod1: 0, lod2: 0, culled: 0 };
  function playerPos() { const c = sim.services.controls; return c && c.pos ? c.pos : engine.camera.position; }
  function weather() { try { return (sim.services.weather && sim.services.weather.get()) || null; } catch (e) { return null; } }

  function update(dt) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    const pp = playerPos(), cam = engine.camera.position;
    const r = Math.hypot(pp.x, pp.z), camR = Math.hypot(cam.x, cam.z);
    active = enabled && (r > layout.WALL_RADIUS - 70 || camR > layout.WALL_RADIUS - 40 || cam.y > 60);
    root.visible = active;
    updateSound(dt, cam, active);
    if (!active) return;
    const w = weather() || {}; const hour = w.hour != null ? w.hour : 12;
    const rain = w.rain || 0, storm = w.id === 'stormy' || w.condition === 'storm' || !!w.lightning;
    T.setDensity(density * (calm() ? 0.5 : 1));
    const obstacles = S.obstacles();
    const ctrl = sim.services.controls; const walking = !ctrl || !ctrl.mode || !/drone|director|fly/.test(ctrl.mode);
    if (walking) obstacles.push({ x: pp.x, z: pp.z, r: 0.5, kind: 'player' });
    if (!showcase) T.update(dt, { focus: { x: pp.x, z: pp.z }, obstacles, hour, rain, storm, spawnMin: T.vehicles.length < T.stats().target * 0.5 ? 25 : 70, spawnMax: 190, despawn: 235, breakDeadlocks: true });
    S.update(dt, { vehicles: T.vehicles, hour, rain, storm });
    for (const ev of T.events) if (ev.type === 'honk' && Math.hypot(ev.x - cam.x, ev.z - cam.z) < 120) { honk(ev); if (sim.bus) sim.bus.emit('traffic:honk', { type: ev.vtype }); }
    T.events.length = 0;
    const daylight = engine.globals && engine.globals.uDaylight ? engine.globals.uDaylight.value : 1;
    const lightsOn = daylight < 0.42 || (w.sunElevDeg != null && w.sunElevDeg < 5) || (hour < 6.3 || hour > 18.4) || rain > 0.3 || (w.fog || 0) > 0.5 || storm;
    draw(dt, cam, lightsOn, rain, showcase);
    if (peds) peds.update(dt, engine.time || 0, { rain, storm, lightsOn });
  }

  const _wm = new THREE.Matrix4(), _lm = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), _e2 = new THREE.Euler(), _p2 = new THREE.Vector3(), _s2 = new THREE.Vector3();
  function local(x, y, z, rx, ry, rz, sx, sy, sz) { _e2.set(rx, ry, rz, 'YXZ'); _q2.setFromEuler(_e2); _p2.set(x, y, z); _s2.set(sx, sy, sz); return _lm.compose(_p2, _q2, _s2); }
  function draw(dt, cam, lightsOn, rain, list) {
    projM.multiplyMatrices(engine.camera.projectionMatrix, engine.camera.matrixWorldInverse); frustum.setFromProjectionMatrix(projM);
    for (const type of TYPE_IDS) for (const b of batches[type]) b.k = 0;
    for (const a of [...wheels, spoked, wipers, ...horses]) a.k = 0;
    let nPool = 0; const t = engine.time || 0; const drawn = { lod0: 0, lod1: 0, lod2: 0, culled: 0 };
    const wipeA = rain > 0.15 ? (Math.sin(t * (rain > 0.6 ? 5 : 3)) * 0.5 + 0.5) : 0;
    for (const v of list || T.vehicles) {
      const S0 = TYPES[v.type]; const d = Math.hypot(v.x - cam.x, v.z - cam.z, cam.y);
      sphere.center.set(v.x, 1, v.z); sphere.radius = S0.len / 2 + 2.5;
      if (!frustum.intersectsSphere(sphere)) { drawn.culled++; continue; }
      const lod = d < LOD_D[0] ? 0 : d < LOD_D[1] ? 1 : 2;
      const B = batches[v.type][lod]; if (B.k >= B.n) continue;
      const L = look(v); const i = B.k++; drawn['lod' + lod]++;
      // body pose: suspension pitch from acceleration, roll in turns, small road bob
      const motor = MOTOR[v.type] !== 0; const two = v.type === 'motorbike' || v.type === 'scooter' || v.type === 'bicycle';
      const pitch = Math.max(-0.04, Math.min(0.04, -(v.acc > -50 ? v.acc : -9) * 0.004));
      const roll = two ? Math.max(-0.35, Math.min(0.35, -(v.yawRate / Math.max(dt, 1e-3)) * v.v * 0.06)) : Math.max(-0.03, Math.min(0.03, (v.yawRate / Math.max(dt, 1e-3)) * v.v * 0.01));
      const bob = motor ? Math.sin(t * (v.type === 'rickshaw' || v.type === 'chingchi' ? 31 : 13) + v.seed * 40) * (v.type === 'rickshaw' || v.type === 'chingchi' ? 0.008 : 0.003) : v.type === 'tonga' ? Math.abs(Math.sin(t * 6 + v.seed * 9)) * 0.03 * Math.min(1, v.v / 2) : 0;
      tmp.e.set(pitch, v.yaw, roll, 'YXZ'); tmp.q.setFromEuler(tmp.e); tmp.p.set(v.x, ROAD_Y + bob, v.z); tmp.s.set(1, 1, 1);
      _wm.compose(tmp.p, tmp.q, tmp.s);
      B.body.setMatrixAt(i, _wm);
      B.A.aPaint.setXYZ(i, L.paint.r, L.paint.g, L.paint.b); B.A.aCloth.setXYZ(i, L.cloth.r, L.cloth.g, L.cloth.b); B.A.aInst.setXYZW(i, L.dirt, 0, 0, 0);
      const blink = Math.sin(t * 9.4 + v.seed * 3) > 0 ? 1 : 0;
      let iL = v.ind < 0 ? blink : 0, iR = v.ind > 0 ? blink : 0;
      if (v.siren) { const ph = Math.sin(t * 14) > 0; iL = ph ? 1 : 0; iR = ph ? 0 : 1; }
      B.light.setXYZW(i, lightsOn && motor ? 1 : 0, v.brake && motor ? 1 : 0, iL, iR);
      // wheels
      const info = lib.types[v.type];
      if (lod < 2) {
        for (const wl of info.wheels) {
          const W = wl.spoked ? spoked : wheels[lod]; if (W.k >= W.n) break;
          const steer = wl.steer ? v.steer : 0, spin = v.spin * (0.32 / wl.r), left = wl.x < 0;
          local(wl.x, wl.y, wl.z, left ? -spin : spin, (left ? Math.PI : 0) + steer, 0, wl.w / 0.88, wl.r, wl.r);
          tmp.m.multiplyMatrices(_wm, _lm); const k = W.k++; W.mesh.setMatrixAt(k, tmp.m); W.A.aInst.setXYZW(k, L.dirt * 0.8, 0, 0, 0); W.A.aPaint.setXYZ(k, 1, 1, 1); W.A.aCloth.setXYZ(k, 1, 1, 1);
        }
        if (lod === 0 && info.wipers.length) for (const wp of info.wipers) {
          if (wipers.k >= wipers.n) break;
          local(wp.x, wp.y, wp.z, -0.55, 0, Math.PI / 2 - wipeA * 1.6, 1, wp.len, 1);
          tmp.m.multiplyMatrices(_wm, _lm); const k = wipers.k++; wipers.mesh.setMatrixAt(k, tmp.m); wipers.A.aInst.setXYZW(k, 0, 0, 0, 0);
        }
      }
      if (info.horse) {
        const H = horses[Math.min(1, lod)]; if (H.k < H.n) {
          L.gait += v.v * dt * 2.4;
          tmp.m.multiplyMatrices(_wm, local(0, 0, info.horse.z, 0, 0, 0, 1, 1, 1)); const k = H.k++; H.mesh.setMatrixAt(k, tmp.m);
          H.A.aInst.setXYZW(k, 0, 0, L.gait, Math.min(1, v.v / 2.5)); H.A.aPaint.setXYZ(k, 1, 1, 1); H.A.aCloth.setXYZ(k, 1, 1, 1);
        }
      }
      // headlight pool
      if (lightsOn && motor && lod < 2 && nPool < 48 && !two) {
        local(0, 0.02 - ROAD_Y - bob, S0.len / 2 + 4.5, 0, 0, 0, S0.wid * 2.2, 1, 8); tmp.m.multiplyMatrices(_wm, _lm); pools.setMatrixAt(nPool++, tmp.m);
      }
      // exhaust puffs from old engines (rickshaws, loaders, trucks, buses)
      if (info.exhaust && d < 70 && (v.type === 'rickshaw' || v.type === 'chingchi' || v.type === 'truck' || v.type === 'bus' || (v.type === 'motorbike' && v.acc > 0.5))) {
        const rate = (v.acc > 0.3 ? 7 : 2) * (v.type === 'truck' || v.type === 'bus' ? 1.5 : 1);
        if (Math.random() < rate * dt) { _p2.set(info.exhaust[0], info.exhaust[1], info.exhaust[2]).applyMatrix4(_wm); emitPuff(_p2.x, _p2.y, _p2.z, -v.hx * 0.5, -v.hz * 0.5); }
      }
    }
    for (const type of TYPE_IDS) for (const b of batches[type]) {
      const k = b.k; b.body.count = k; b.body.visible = k > 0; if (b.lamps) { b.lamps.count = k; b.lamps.visible = k > 0; } if (b.glass) { b.glass.count = k; b.glass.visible = k > 0; }
      if (k) { b.body.instanceMatrix.needsUpdate = true; b.A.aPaint.needsUpdate = b.A.aCloth.needsUpdate = b.A.aInst.needsUpdate = true; b.light.needsUpdate = true; }
    }
    for (const a of [...wheels, spoked, wipers, ...horses]) { a.mesh.count = a.k; a.mesh.visible = a.k > 0; if (a.k) { a.mesh.instanceMatrix.needsUpdate = true; a.A.aInst.needsUpdate = a.A.aPaint.needsUpdate = a.A.aCloth.needsUpdate = true; } }
    pools.count = nPool; pools.visible = nPool > 0; if (nPool) pools.instanceMatrix.needsUpdate = true;
    // puffs
    for (let i = 0; i < PUFFS; i++) if (pLife[i] > 0) { pLife[i] = Math.max(0, pLife[i] - dt * 0.45); pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt; }
    puffGeo.attributes.position.needsUpdate = true; puffGeo.attributes.aLife.needsUpdate = true;
    puffMat.uniforms.uScale.value = (engine.renderer && engine.renderer.domElement ? engine.renderer.domElement.height : 600) * 0.5;
    lastDrawn = drawn;
  }

  const removeUpdate = engine.addUpdate((dt) => { try { update(dt); } catch (e) { if (!svc._err) { svc._err = true; console.warn('[ZEHN] traffic update failed — traffic disabled', e); } enabled = false; root.visible = false; } });

  const svc = {
    net, signals, sim: T, pedSim: S, lib, root,
    get vehicles() { return T.vehicles; },
    get pedestrians() { return S.peds; },
    get active() { return active; },
    stats() {
      const s = T.stats();
      return Object.assign(s, { enabled, simulating: active, density, drawn: lastDrawn, pedestrians: S.peds.filter((p) => p.active).length, heroes: peds ? peds.heroCount() : 0, leftHandTraffic: true });
    },
    /** Park one of each type in a row starting at (x, z) along +X (null = back to live traffic). For reviews and screenshots. */
    showcase(x, z, opts = {}) {
      if (x == null) { showcase = null; return null; }
      let cx = x; showcase = (opts.types || TYPE_IDS).map((type, i) => { const S0 = TYPES[type]; const yw = opts.yaw || 0; const ext = (S0.len * Math.abs(Math.sin(yw)) + S0.wid * Math.abs(Math.cos(yw))) / 2; cx += ext + (opts.gap || 1.4); const v = { id: 1e6 + i, type, T: S0, x: cx, z, yaw: opts.yaw != null ? opts.yaw : 0, hx: Math.sin(opts.yaw || 0), hz: Math.cos(opts.yaw || 0), v: opts.speed || 0, acc: 0, yawRate: 0, steer: 0.2, spin: 0, brake: !!opts.brake, ind: opts.ind || 0, siren: type === 'ambulance', seed: (i * 0.137) % 1, dirt: 0.5, alive: true }; cx += ext; return v; });
      return showcase.map((v) => v.type);
    },
    setDensity(f) { density = Math.max(0, Math.min(2, +f || 0)); return density; },
    setEnabled(on) { enabled = !!on; root.visible = enabled && active; },
    update,
    dispose() {
      removeUpdate();
      for (const vo of snd.voices) { try { vo.src.stop(0.1); vo.nodes.forEach((n) => { if (n.stop) n.stop(); }); } catch (e) { /* ignore */ } }
      if (snd.murmur) try { snd.murmur.src.stop(0.1); } catch (e) { /* ignore */ }
      if (peds) peds.dispose();
      engine.scene.remove(root);
      root.traverse((o) => { if (o.isInstancedMesh && o.dispose) o.dispose(); });
      lib.dispose(); poolGeo.dispose(); poolMat.dispose(); puffGeo.dispose(); puffMat.dispose();
    },
  };
  return svc;
}

module.exports = { createTraffic };
