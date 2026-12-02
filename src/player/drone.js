'use strict';
/**
 * Drone mode (B9, WS8.2). `sim.services.drone` — entered with F (existing action 'drone').
 * A procedural quadcopter (arms, motors, two-blade props that spin with motion-blur discs, a 2-axis gimbal camera,
 * navigation LEDs, skids) flown by the pure model in droneflight.js, a home pad with take-off and landing,
 * an FPV gimbal camera (pitch −90°..+20°, digital zoom 1–4×, EV, ND look, letterbox, prop-vibration jitter on a
 * stabilised horizon) or a third-person chase view, an original FPV HUD (dronehud.js), photo (PNG) and video (WebM via
 * canvas.captureStream + MediaRecorder) capture that only saves when the player downloads, autopilots (Tour over the
 * whole campus with captions, Orbit, Waypoints, Follow-me), downwash that tramples grass, and a procedural rotor sound.
 *
 * Drone keys (context-sensitive; digit keys keep their global meaning):
 *   W A S D move · Space up / take off · C or Z down · Q / E yaw (mouse X also yaws) · mouse Y or wheel or PageUp/PageDown gimbal
 *   X flight mode (Cine → Normal → Sport) · L return-to-home (again: cancel) · Y autopilot (off → Tour → Orbit → Waypoints → Follow-me)
 *   I add waypoint (Backspace clears) · K or P photo · R record video · B letterbox · + / − zoom · ; / ' exposure (EV) · N-key untouched
 *   V FPV ↔ chase view · F exit (the drone hovers, and returns home by itself on low battery)
 * API: enter() · exit() · toggleChase() · photo() · record(bool) · saveVideo() · setAutopilot(id) · addWaypoint() · state · hudValues()
 * Emits 'drone:state' {phase, mode, autopilot, battery}, 'drone:near' {x, y, z, agl} (fauna may scatter), 'caption' for tour lines.
 */
const THREE = require('three');
const F = require('./droneflight.js');
const { createDroneHUD } = require('./dronehud.js');
const G = require('./gait.js');

const GIMBAL_MIN = -Math.PI / 2, GIMBAL_MAX = 20 * Math.PI / 180;
const AUTOS = ['off', 'tour', 'orbit', 'waypoints', 'follow'];
const AUTO_LABEL = { tour: 'Tour', orbit: 'Orbit', waypoints: 'Waypoints', follow: 'Follow-me' };

/* ------------------------------------------------------------------ model */
function radialTex(T) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 6, 64, 64, 63);
  g.addColorStop(0, 'rgba(40,40,44,0.0)'); g.addColorStop(0.18, 'rgba(40,40,44,0.55)'); g.addColorStop(0.75, 'rgba(70,72,78,0.32)'); g.addColorStop(0.93, 'rgba(120,124,130,0.42)'); g.addColorStop(1, 'rgba(120,124,130,0)');
  x.fillStyle = g; x.beginPath(); x.arc(64, 64, 63, 0, Math.PI * 2); x.fill();
  // faint blade streaks
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 24; i++) { x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 3; const a = i / 24 * Math.PI * 2; x.beginPath(); x.arc(64, 64, 20 + (i % 5) * 8, a, a + 0.6); x.stroke(); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

function buildDroneModel(T) {
  const disp = [];
  const D = (o) => { disp.push(o); return o; };
  const group = new T.Group(); group.name = 'drone';
  const attitude = new T.Group(); group.add(attitude);
  const shell = D(new T.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.42, metalness: 0.15 }));
  const shell2 = D(new T.MeshStandardMaterial({ color: '#3c424b', roughness: 0.55, metalness: 0.1 }));
  const accent = D(new T.MeshStandardMaterial({ color: '#e07a1f', roughness: 0.5 }));
  const metal = D(new T.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.3, metalness: 0.85 }));
  const glass = D(new T.MeshStandardMaterial({ color: '#0b1220', roughness: 0.08, metalness: 0.2, envMapIntensity: 1 }));
  const bladeM = D(new T.MeshStandardMaterial({ color: '#1d1f23', roughness: 0.5, side: T.DoubleSide }));
  const add = (parent, geo, mat, x, y, z, rx, ry, rz) => { const m = new T.Mesh(D(geo), mat); m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  // fuselage: rounded body + top shell + battery bay + front sensor
  const body = add(attitude, new T.SphereGeometry(1, 24, 16), shell, 0, 0.0, 0); body.scale.set(0.085, 0.042, 0.14);
  const top = add(attitude, new T.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), shell2, 0, 0.012, -0.01); top.scale.set(0.07, 0.035, 0.11);
  add(attitude, new T.BoxGeometry(0.06, 0.012, 0.1), accent, 0, 0.038, -0.03);
  add(attitude, new T.BoxGeometry(0.05, 0.016, 0.012), glass, 0, 0.008, 0.135, 0.1); // forward vision sensors
  add(attitude, new T.BoxGeometry(0.05, 0.016, 0.012), glass, 0, 0.004, -0.14, -0.1);
  // arms + motors + props
  const props = [], discs = [], leds = [];
  const discTex = radialTex(T); if (discTex) disp.push(discTex);
  const discMat = D(new T.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false, opacity: 0, side: T.DoubleSide }));
  const motors = [[0.16, 0.14, 1], [-0.16, 0.14, -1], [0.16, -0.14, -1], [-0.16, -0.14, 1]];
  for (const [mx, mz, dir] of motors) {
    const len = Math.hypot(mx, mz), arm = add(attitude, new T.CylinderGeometry(0.011, 0.015, len, 10), shell, mx / 2, 0.004, mz / 2);
    arm.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(mx / len, 0, mz / len));
    add(attitude, new T.CylinderGeometry(0.022, 0.024, 0.03, 16), shell2, mx, 0.012, mz);
    add(attitude, new T.CylinderGeometry(0.017, 0.017, 0.006, 16), metal, mx, 0.03, mz);
    const prop = new T.Group(); prop.position.set(mx, 0.036, mz); attitude.add(prop);
    for (const s of [1, -1]) { const b = add(prop, new T.BoxGeometry(0.1, 0.002, 0.016), bladeM, s * 0.052, 0, 0, s * dir * 0.12, 0, 0); b.rotation.y = 0; b.rotation.x = s * dir * 0.14; }
    add(prop, new T.CylinderGeometry(0.007, 0.007, 0.01, 8), metal, 0, 0.004, 0);
    prop.userData.dir = dir; props.push(prop);
    const disc = new T.Mesh(D(new T.CircleGeometry(0.106, 32)), discMat); disc.rotation.x = -Math.PI / 2; disc.position.set(mx, 0.037, mz); disc.renderOrder = 2; attitude.add(disc); discs.push(disc);
    // nav lights: front pair (left red, right green), rear white strobes
    const front = mz > 0, col = front ? (mx > 0 ? '#ef4444' : '#22c55e') : '#f8fafc';
    const lm = D(new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 2.5, roughness: 0.3 }));
    add(attitude, new T.SphereGeometry(0.006, 8, 6), lm, mx, -0.006, mz + (front ? 0.02 : -0.02)).castShadow = false;
    leds.push({ mat: lm, front });
  }
  // skids
  for (const sx of [-1, 1]) {
    add(attitude, new T.CylinderGeometry(0.004, 0.004, 0.06, 6), shell, sx * 0.05, -0.05, 0.05, 0, 0, sx * 0.2);
    add(attitude, new T.CylinderGeometry(0.004, 0.004, 0.06, 6), shell, sx * 0.05, -0.05, -0.06, 0, 0, sx * 0.2);
    add(attitude, new T.CylinderGeometry(0.005, 0.005, 0.18, 8), shell, sx * 0.058, -0.078, -0.005, Math.PI / 2, 0, 0);
  }
  // gimbal: yaw yoke + pitch head + camera with lens
  const yoke = new T.Group(); yoke.position.set(0, -0.045, 0.1); attitude.add(yoke);
  add(yoke, new T.BoxGeometry(0.05, 0.008, 0.02), shell2, 0, 0.0, 0);
  for (const sx of [-1, 1]) add(yoke, new T.BoxGeometry(0.006, 0.035, 0.016), shell2, sx * 0.026, -0.016, 0);
  const pitch = new T.Group(); pitch.position.set(0, -0.028, 0); yoke.add(pitch);
  add(pitch, new T.BoxGeometry(0.04, 0.032, 0.038), shell, 0, 0, 0);
  add(pitch, new T.CylinderGeometry(0.012, 0.013, 0.012, 16), metal, 0, 0, 0.022, Math.PI / 2, 0, 0);
  add(pitch, new T.CylinderGeometry(0.009, 0.009, 0.003, 16), glass, 0, 0, 0.029, Math.PI / 2, 0, 0);
  const lens = new T.Object3D(); lens.position.set(0, 0, 0.035); pitch.add(lens);
  // the model faces −Z like the camera
  attitude.rotation.order = 'YXZ'; group.rotation.order = 'YXZ';
  const inner = new T.Group(); inner.rotation.y = Math.PI; // build was along +Z, flip so the nose looks down −Z
  group.remove(attitude); inner.add(attitude); group.add(inner);
  return {
    group, attitude, props, discs, leds, pitch, lens,
    update(s, gimbal, dt, t) {
      group.position.set(s.x, s.y + 0.085, s.z);
      group.rotation.set(0, s.yaw, 0);
      attitude.rotation.set(s.tiltF, 0, s.tiltR); // nose dips / banks toward motion (inner is flipped: build +Z = nose)
      const rps = s.armed || s.throttle > 0.02 ? 40 + 120 * s.throttle : 0;
      for (const p of props) p.rotation.y += p.userData.dir * rps * dt * 2 * Math.PI * (rps > 30 ? 0.13 : 1); // under-sampled spin reads as blur
      const blur = THREE.MathUtils.clamp((rps - 20) / 60, 0, 1);
      discMat.opacity = 0.75 * blur;
      for (const p of props) p.visible = blur < 0.95;
      pitch.rotation.x = -gimbal; // gimbal pitch (inner flip keeps the sign)
      const strobe = (t % 1.2) < 0.06;
      for (const l of leds) l.mat.emissiveIntensity = l.front ? 2.2 : (strobe && s.armed ? 6 : 0.3);
    },
    dispose() { if (group.parent) group.parent.remove(group); for (const d of disp) if (d && d.dispose) d.dispose(); },
  };
}

function padTex(T) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#20262c'; x.beginPath(); x.arc(128, 128, 126, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#f59e0b'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 112, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = '#e5e7eb'; x.lineWidth = 3; x.setLineDash([10, 8]); x.beginPath(); x.arc(128, 128, 96, 0, Math.PI * 2); x.stroke(); x.setLineDash([]);
  x.fillStyle = '#f8fafc'; x.font = 'bold 120px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('H', 128, 136);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ------------------------------------------------------------------ service */
function createDroneService(sim, engine, controls, world) {
  const c = controls, cam = engine.camera, I = c.input;
  const layout = require('../world/layout.js');
  let model = null, pad = null, padTexture = null, hud = null;
  let state = null;
  const st = {
    active: false, chase: false, gimbal: -0.25, zoom: 1, ev: 0, nd: false, letterbox: false, autopilot: 'off', tourD: 0, tourPath: null, tourCaps: [], tourSeg: -1,
    orbit: null, waypoints: [], wpPath: null, wpD: 0, pilot: null, stepped: -1, camPos: new THREE.Vector3(), camInit: false, recording: null, video: null,
    lastPhase: null, nearT: 0, trampleT: 0, hudT: 0, sats: 14, satT: 0, lastPhoto: null, follow: { yaw: 0 }, audio: null, wind: null, windT: 0, caption: '',
  };
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

  // ---- environment for the flight model (colliders, roofs, trees, wind)
  const boxes = () => (world && world.colliders) || [];
  const groundAt = (x, z) => { let g = 0; for (const b of boxes()) if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && b.max.y > g && b.max.y < (state ? state.y + 0.6 : 1e9)) g = b.max.y; return g; };
  let windField = null;
  try { windField = require('../sim/wind.js').createWind((sim.seed || 'zehn') + ':drone'); } catch (e) { windField = null; }
  function syncWind() {
    if (!windField) return;
    try {
      const w = sim.services.weather && sim.services.weather.get ? sim.services.weather.get() : null;
      if (w && w.wind) windField.set({ speed: +w.wind.speed || 0, dirDeg: +w.wind.dirDeg || 0, gustiness: +w.wind.gustiness || 0.3 });
      else if (engine.globals) {
        const d = engine.globals.uWindDir.value, sp = engine.globals.uWindSpeed.value;
        const toward = Math.atan2(d.x, -d.y) * 180 / Math.PI; // flow bearing (x = E, −z = N)
        windField.set({ speed: sp, dirDeg: (toward + 180 + 360) % 360, gustiness: 0.35 });
      }
    } catch (e) { /* weather optional */ }
  }
  const nearBoxes = [];
  const env = {
    t: 0, groundAt, terrainAt: () => 0,
    wind: (x, z, t) => (windField ? windField.sample(x, z, t) : { x: 0, z: 0 }),
    get boxes() {
      nearBoxes.length = 0; if (!state) return nearBoxes;
      for (const b of boxes()) if (state.x > b.min.x - 3 && state.x < b.max.x + 3 && state.z > b.min.z - 3 && state.z < b.max.z + 3 && state.y < b.max.y + 3) nearBoxes.push(b);
      return nearBoxes;
    },
    get trees() { const f = world && world.flora; return f && Array.isArray(f.trees) ? treeList(f.trees) : null; },
  };
  let treeCache = null, treeSrc = null;
  function treeList(trees) {
    if (treeSrc !== trees || !treeCache || treeCache.n !== trees.length) {
      treeSrc = trees; treeCache = trees.filter((t) => t && Number.isFinite(t.x)).map((t) => ({ x: t.x, z: t.z, r: Math.max(1.5, (t.height || 8) * 0.28), h: (t.height || 8) * 0.95 })); treeCache.n = trees.length;
    }
    const out = []; if (!state) return out;
    for (const t of treeCache) if (Math.abs(t.x - state.x) < 8 && Math.abs(t.z - state.z) < 8) out.push(t);
    return out;
  }

  // ---- HUD
  function ensureHUD() {
    if (hud || typeof document === 'undefined') return;
    hud = createDroneHUD(document.body, {
      takeoff: () => { if (!state) return; if (state.landed) takeoff(); else land(); },
      rth: () => toggleRTH(), mode: () => cycleMode(), autopilot: () => cycleAutopilot(), photo: () => photo(), record: () => record(!st.recording),
      chase: () => toggleChase(), exit: () => c.setMode('walk'), saveVideo: () => saveVideo(),
    });
  }
  const toast = (m, ms) => { try { if (sim.services.ui && sim.services.ui.toast) sim.services.ui.toast(m, ms || 2200); } catch (e) { /* ignore */ } };

  // ---- home pad + model
  function ensureModel() {
    if (model) return;
    model = buildDroneModel(THREE); engine.scene.add(model.group);
    padTexture = padTex(THREE);
    pad = new THREE.Mesh(new THREE.CircleGeometry(0.75, 40), new THREE.MeshStandardMaterial({ map: padTexture, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    pad.rotation.x = -Math.PI / 2; pad.receiveShadow = true; pad.name = 'drone-home-pad';
    engine.scene.add(pad);
  }
  function placeHome() {
    // the pad goes 2.5 m in front of the pilot on free ground
    const yaw = c.yaw;
    let hx = c.pos.x - Math.sin(yaw) * 2.5, hz = c.pos.z - Math.cos(yaw) * 2.5;
    for (let k = 0; k < 8; k++) { // nudge out of colliders
      let inside = null; for (const b of boxes()) if (hx > b.min.x - 0.8 && hx < b.max.x + 0.8 && hz > b.min.z - 0.8 && hz < b.max.z + 0.8 && b.max.y > 0.3) { inside = b; break; }
      if (!inside) break; hx = c.pos.x - Math.sin(yaw + (k + 1) * 0.8) * 2.5; hz = c.pos.z - Math.cos(yaw + (k + 1) * 0.8) * 2.5;
    }
    const feet = c.pos.y - c.eye;
    const g = groundAt(hx, hz); const hy = Math.abs(g - feet) < 0.6 ? g : Math.max(0, feet);
    state = F.createDroneState({ home: { x: hx, y: hy, z: hz }, yaw: c.yaw, mode: state ? state.mode : 'normal' });
    pad.position.set(hx, hy + 0.012, hz);
    st.gimbal = -0.2; st.camInit = false; st.autopilot = 'off';
  }

  // ---- actions
  function takeoff() { if (state && state.landed) { stepWith({ takeoff: true }); sim.bus.emit('drone:state', snapshot()); } }
  function land() { if (state && !state.landed) { state.phase = 'landing'; st.autopilot = 'off'; } }
  function toggleRTH() { if (!state) return; if (state.phase === 'rth') { F.cancelRTH(state); toast('Return-to-home cancelled.'); } else if (F.startRTH(state, 'manual')) { st.autopilot = 'off'; toast('Returning home — the drone climbs, flies back and lands on the pad.'); } }
  function cycleMode() { if (!state) return; const m = F.cycleMode(state, 1); toast('Flight mode: ' + F.MODES[m].label + (m === 'sport' ? ' (fast, drains the battery sooner)' : m === 'cine' ? ' (gentle, smooth for filming)' : '')); }
  function setAutopilot(id) {
    if (!state || AUTOS.indexOf(id) < 0) return false;
    if (id === 'waypoints' && st.waypoints.length < 2) { toast('Waypoints: press I at two or more spots first, then choose Waypoints.'); return false; }
    st.autopilot = id; st.caption = '';
    if (id !== 'off' && state.phase === 'rth') F.cancelRTH(state);
    if (id !== 'off' && state.landed) takeoff();
    if (id === 'tour') { buildTour(); st.tourD = 0; st.tourSeg = -1; }
    if (id === 'orbit') {
      // orbit the ground point under the gimbal's aim (or 40 m ahead when looking at the horizon)
      const dir = _v.set(0, 0, -1).applyQuaternion(_q.setFromEuler(_e.set(st.gimbal, state.yaw, 0, 'YXZ')));
      let tx, tz; if (dir.y < -0.08) { const tt = Math.min(200, (state.y - 0) / -dir.y); tx = state.x + dir.x * tt; tz = state.z + dir.z * tt; } else { tx = state.x + dir.x * 40; tz = state.z + dir.z * 40; }
      const r = G.clamp(Math.hypot(state.x - tx, state.z - tz), 10, 120);
      st.orbit = { x: tx, y: Math.max(state.y, groundAt(state.x, state.z) + 8), z: tz, r, aimY: 0 };
    }
    if (id === 'waypoints') { st.wpPath = F.buildPath(st.waypoints, false); st.wpD = 0; }
    if (id === 'follow') st.follow.yaw = c.yaw;
    toast(id === 'off' ? 'Autopilot off — manual control.' : 'Autopilot: ' + AUTO_LABEL[id] + (id === 'follow' ? ' — walk with W A S D, the drone follows you.' : ' — move the sticks (W A S D) to take over.'));
    sim.bus.emit('drone:state', snapshot());
    return true;
  }
  function cycleAutopilot() { let i = AUTOS.indexOf(st.autopilot); for (let k = 0; k < AUTOS.length; k++) { i = (i + 1) % AUTOS.length; if (AUTOS[i] === 'waypoints' && st.waypoints.length < 2) continue; break; } setAutopilot(AUTOS[i]); }
  function addWaypoint() { if (!state || state.landed) return; st.waypoints.push({ x: state.x, y: state.y, z: state.z, yaw: state.yaw, gimbal: st.gimbal }); toast('Waypoint ' + st.waypoints.length + ' saved' + (st.waypoints.length >= 2 ? ' — Y → Waypoints replays them.' : '.'), 1400); }
  function toggleChase() { st.chase = !st.chase; st.camInit = false; toast(st.chase ? 'Chase view (third person).' : 'FPV gimbal camera.', 1200); }

  // ---- capture
  function stamp() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  function download(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 0); }
  function photo() {
    const url = engine.screenshot && engine.screenshot();
    if (!url) { toast('Photo failed — the 3D view is unavailable.'); return null; }
    st.lastPhoto = { bytes: Math.round(url.length * 0.75), at: Date.now() };
    if (hud) hud.flash();
    try { if (sim.services.audio && sim.services.audio.ui) sim.services.audio.ui('click'); } catch (e) { /* ignore */ }
    if (!sim.params || !sim.params.get || !sim.params.get('e2e')) download(url, 'zehn-drone-' + stamp() + '.png');
    toast('Photo saved to your downloads (PNG).', 1400);
    return st.lastPhoto;
  }
  function record(on) {
    if (on && st.recording) return true;
    if (!on) { if (st.recording) { try { st.recording.rec.stop(); } catch (e) { /* ignore */ } } return false; }
    const canvas = engine.renderer && engine.renderer.domElement;
    const MR = typeof window !== 'undefined' && window.MediaRecorder;
    if (!canvas || !canvas.captureStream || !MR) { toast("Video recording isn't supported in this browser — use Photo (K) instead."); return false; }
    let mime = '';
    for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) { try { if (MR.isTypeSupported && MR.isTypeSupported(m)) { mime = m; break; } } catch (e) { /* ignore */ } }
    if (!mime) { toast("WebM recording isn't supported in this browser — use Photo (K) instead."); return false; }
    try {
      const stream = canvas.captureStream(30);
      const rec = new MR(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
        const blob = new Blob(chunks, { type: 'video/webm' });
        if (st.video && st.video.url) URL.revokeObjectURL(st.video.url);
        st.video = { size: blob.size, type: blob.type, url: URL.createObjectURL(blob), secs: (performance.now() - st.recording.t0) / 1000 };
        st.recording = null;
        toast('Video ready (' + (blob.size / 1048576).toFixed(1) + ' MB) — press “Save video” to download it.', 3500);
        sim.bus.emit('drone:state', snapshot());
      };
      rec.start(500);
      st.recording = { rec, t0: performance.now() };
      toast('Recording… press R again to stop.', 1400);
      return true;
    } catch (e) { toast('Recording could not start: ' + e.message); st.recording = null; return false; }
  }
  function saveVideo() { if (st.video && st.video.url) { download(st.video.url, 'zehn-drone-' + stamp() + '.webm'); return true; } return false; }

  // ---- tour: an authored spline over the campus and the district beyond the gate
  function safeAlt(x, z, min) {
    let top = 0; for (const b of boxes()) if (x > b.min.x - 12 && x < b.max.x + 12 && z > b.min.z - 12 && z < b.max.z + 12 && b.max.y > top) top = b.max.y;
    return Math.max(min, top + 9);
  }
  function buildTour() {
    const Z = layout.ZONES, pts = [], caps = [];
    const P = (x, y, z, look, cap) => { pts.push({ x, y: safeAlt(x, z, y), z, look }); caps.push(cap); };
    const h = state.home;
    P(h.x, 22, h.z, { x: 0, y: 0, z: 0 }, 'Take-off from the home pad. Below: the Central Courtyard and its fountain.');
    P(0, 34, 36, { x: 0, y: 2, z: 0 }, Z.courtyard.name + ' — the heart of the simulated campus.');
    const ring = layout.ORDER.map((id) => ({ id, a: Math.atan2(Z[id].center[0], -Z[id].center[2]) })).sort((a, b) => a.a - b.a);
    // start the loop at the zone nearest the gate side so the path flows without doubling back
    for (const { id } of ring) {
      const cx = Z[id].center[0], cz = Z[id].center[2], len = Math.hypot(cx, cz);
      const rx = cx / len * 50, rz = cz / len * 50;
      P(rx, 30, rz, { x: cx, y: 6, z: cz }, Z[id].name + (layout.NAMES[id] && layout.NAMES[id][1] ? ' · ' + layout.NAMES[id][1] : ''));
    }
    P(0, 32, 92, { x: 0, y: 4, z: 116 }, 'The main gate: visitors check in and out here.');
    P(0, 46, 150, { x: 0, y: 0, z: 190 }, 'Beyond the gate: the commercial district and its roads (simulated).');
    P(-120, 85, 120, { x: 0, y: 0, z: 0 }, 'High overview: the whole institute, ringed by its wall and gardens.');
    P(h.x, 26, h.z + 0.01, { x: h.x, y: 0, z: h.z }, 'Heading home to land on the pad.');
    st.tourPath = F.buildPath(pts, false); st.tourCaps = caps;
  }

  // ---- per-frame
  function readSticks() {
    const key = (k) => I.down(k);
    let f = 0, r = 0, u = 0, y = 0;
    if (key('KeyW') || key('ArrowUp')) f += 1; if (key('KeyS') || key('ArrowDown')) f -= 1;
    if (key('KeyD') || key('ArrowRight')) r += 1; if (key('KeyA') || key('ArrowLeft')) r -= 1;
    if (key('Space')) u += 1; if (key('KeyC') || key('KeyZ')) u -= 1;
    if (key('KeyE')) y += 1; if (key('KeyQ')) y -= 1;
    f -= c.touch.my || 0; r += c.touch.mx || 0;
    return { f, r, u, yaw: -y };
  }
  function handleKeys() {
    const p = (k) => I.pressed(k);
    if (p('KeyX')) cycleMode();
    if (p('KeyL')) toggleRTH();
    if (p('KeyY')) cycleAutopilot();
    if (p('KeyI')) addWaypoint();
    if (p('Backspace') && st.waypoints.length) { st.waypoints.length = 0; toast('Waypoints cleared.', 1200); }
    if (p('KeyK')) photo();
    if (p('KeyR')) record(!st.recording);
    if (p('KeyB')) { st.letterbox = !st.letterbox; if (hud) hud.letterbox(st.letterbox); }
    if (p('Equal') || p('NumpadAdd')) st.zoom = G.clamp(st.zoom * 1.25, 1, 4);
    if (p('Minus') || p('NumpadSubtract')) st.zoom = G.clamp(st.zoom / 1.25, 1, 4);
    if (p('Semicolon')) st.ev = G.clamp(st.ev - 0.3, -2, 2);
    if (p('Quote')) st.ev = G.clamp(st.ev + 0.3, -2, 2);
    if (p('Backslash')) st.nd = !st.nd;
    if (I.down('PageUp')) st.gimbal = G.clamp(st.gimbal + 0.9 * 0.016, GIMBAL_MIN, GIMBAL_MAX);
    if (I.down('PageDown')) st.gimbal = G.clamp(st.gimbal - 0.9 * 0.016, GIMBAL_MIN, GIMBAL_MAX);
  }
  function stepWith(input, dt) { env.t = engine.time; F.stepDrone(state, input, env, dt == null ? 1 / 60 : dt); }

  function autopilotInput(dt, sticks) {
    const a = st.autopilot; if (a === 'off' || state.landed) return null;
    const M = F.MODES[state.mode];
    if (a === 'tour') {
      const path = st.tourPath; if (!path) return null;
      const sp = Math.min(M.vmax, 9);
      const seg = F.pathPoint(path, st.tourD).seg;
      const lookPt = path.points[Math.min(path.points.length - 1, seg + 1)].look;
      const cmd = F.followPath(state, path, st.tourD, sp, lookPt);
      st.tourD = F.advanceOnPath(state, path, st.tourD, dt, sp);
      if (seg !== st.tourSeg) { st.tourSeg = seg; const cap = st.tourCaps[Math.min(st.tourCaps.length - 1, seg + 1)] || ''; st.caption = cap; if (cap) sim.bus.emit('caption', { text: cap, speaker: 'Drone tour' }); }
      // the gimbal frames the look target
      if (lookPt) { const d = Math.hypot(lookPt.x - state.x, lookPt.z - state.z); st.gimbal += (G.clamp(Math.atan2(lookPt.y - state.y, Math.max(1, d)), GIMBAL_MIN, GIMBAL_MAX) - st.gimbal) * Math.min(1, dt * 1.5); }
      if (st.tourD >= path.length - 0.5) { st.autopilot = 'off'; st.caption = 'Tour complete — returning home.'; F.startRTH(state, 'tour complete'); sim.bus.emit('drone:tour', { done: true }); }
      return cmd.auto;
    }
    if (a === 'orbit' && st.orbit) {
      const o = st.orbit, sp = state.mode === 'cine' ? 3 : state.mode === 'sport' ? 8 : 5;
      const cmd = F.orbitInput(state, o, o.r, sp, 1);
      const d = Math.hypot(o.x - state.x, o.z - state.z);
      st.gimbal += (G.clamp(Math.atan2(o.aimY - state.y, Math.max(1, d)), GIMBAL_MIN, GIMBAL_MAX) - st.gimbal) * Math.min(1, dt * 2);
      return cmd;
    }
    if (a === 'waypoints' && st.wpPath) {
      const path = st.wpPath, sp = Math.min(M.vmax, 7);
      const cmd = F.followPath(state, path, st.wpD, sp);
      st.wpD = F.advanceOnPath(state, path, st.wpD, dt, sp);
      const seg = F.pathPoint(path, st.wpD).seg, wp = st.waypoints[Math.min(st.waypoints.length - 1, seg + 1)];
      if (wp) { cmd.auto.yaw = wp.yaw; st.gimbal += (wp.gimbal - st.gimbal) * Math.min(1, dt * 1.5); }
      if (st.wpD >= path.length - 0.5) { st.autopilot = 'off'; toast('Waypoint mission complete — hovering.'); }
      return cmd.auto;
    }
    if (a === 'follow') {
      // the pilot walks (W A S D relative to the drone's heading); the drone holds 7 m behind and 5 m above
      const feetY = c.pos.y - c.eye;
      const mv = Math.hypot(c.vel.x, c.vel.z);
      if (mv > 0.5) st.follow.yaw = Math.atan2(-c.vel.x, -c.vel.z);
      const cmd = F.followInput(state, { x: c.pos.x, y: feetY, z: c.pos.z, yaw: st.follow.yaw }, 7, 5);
      const d = Math.hypot(c.pos.x - state.x, c.pos.z - state.z);
      st.gimbal += (G.clamp(Math.atan2(feetY + 1 - state.y, Math.max(1, d)), GIMBAL_MIN, GIMBAL_MAX) - st.gimbal) * Math.min(1, dt * 3);
      void sticks; return cmd;
    }
    return null;
  }

  function control(dt, yawDelta, pitchDelta) {
    if (!state) return false;
    st.active = true;
    handleKeys();
    const sticks = readSticks();
    const pilotWalk = st.autopilot === 'follow';
    // stick input takes over from Tour / Orbit / Waypoints (not from Follow-me: there the sticks walk the pilot)
    if (!pilotWalk && st.autopilot !== 'off' && (Math.abs(sticks.f) + Math.abs(sticks.r) + Math.abs(sticks.u) > 0.1)) { st.autopilot = 'off'; st.caption = ''; toast('Manual control.', 1000); }
    if (state.landed && I.pressed('Space')) takeoff();
    // mouse: X yaws the aircraft, Y tilts the gimbal
    if (!pilotWalk && !state.landed && state.phase !== 'rth') state.yaw = F.wrapAngle(state.yaw - yawDelta * 0.8);
    st.gimbal = G.clamp(st.gimbal - pitchDelta, GIMBAL_MIN, GIMBAL_MAX);
    if (pilotWalk) {
      const save = c.yaw; c.yaw = state.yaw; c._updateWalk(dt); st.follow.pilotYaw = c.yaw; c.yaw = save;
      if (yawDelta) state.yaw = F.wrapAngle(state.yaw - yawDelta * 0.8);
    }
    const auto = autopilotInput(dt, sticks);
    if (auto) stepWith({ auto }, dt);
    else stepWith(pilotWalk ? {} : sticks, dt);
    st.stepped = engine.frame;
    placeCamera(dt);
    afterStep(dt, true);
    return true;
  }

  function placeCamera(dt) {
    const s = state, jitter = sim.settings.reducedMotion ? 0 : 0.0012 * s.throttle;
    if (!st.chase) {
      // FPV: gimbal lens below the nose; stabilised horizon (no roll), tiny prop vibration
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      cam.position.set(s.x + fx * 0.11, s.y + 0.085 - 0.075, s.z + fz * 0.11);
      const t = engine.time;
      cam.rotation.set(st.gimbal + Math.sin(t * 91) * jitter, s.yaw + Math.sin(t * 77) * jitter, Math.sin(t * 63) * jitter * 0.5, 'YXZ');
      const fov = 72 / st.zoom;
      if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      if (model) model.group.visible = false;
    } else {
      // chase: behind and above, lagged, collision-aware
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const want = _v.set(s.x - fx * 1.3, s.y + 0.45, s.z - fz * 1.3);
      const pivot = { x: s.x, y: s.y + 0.3, z: s.z };
      const dx = want.x - pivot.x, dy = want.y - pivot.y, dz = want.z - pivot.z, L = Math.hypot(dx, dy, dz);
      const len = G.springArm({ pivot, dir: { x: dx / L, y: dy / L, z: dz / L }, len: L, boxes: env.boxes, pad: 0.3, groundAt: (x, z) => groundAt(x, z), groundPad: 0.4, minLen: 0.6 });
      want.set(pivot.x + dx / L * len, pivot.y + dy / L * len, pivot.z + dz / L * len);
      if (!st.camInit || st.camPos.distanceTo(want) > 20) { st.camPos.copy(want); st.camInit = true; }
      const k = sim.settings.reducedMotion ? 30 : 6;
      st.camPos.set(G.damp(st.camPos.x, want.x, k, dt), G.damp(st.camPos.y, want.y, k, dt), G.damp(st.camPos.z, want.z, k, dt));
      cam.position.copy(st.camPos);
      cam.lookAt(s.x + fx * 1.5, s.y + 0.05, s.z + fz * 1.5); // drone in the lower third, looking past it
      if (Math.abs(cam.fov - 70) > 0.01) { cam.fov = 70; cam.updateProjectionMatrix(); }
      if (model) model.group.visible = true;
    }
    if (cam.near !== 0.1) { cam.near = 0.1; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  function afterStep(dt, inDrone) {
    const s = state;
    if (model) { model.update(s, st.gimbal, dt, engine.time); if (!inDrone) model.group.visible = true; }
    // EV / ND exposure hook (postfx multiplies its exposure by this)
    if (engine.postfx) engine.postfx.exposureBias = inDrone ? Math.pow(2, st.ev) * (st.nd ? 0.8 : 1) : 1;
    // downwash: flattens grass under the drone near the ground, ripples water if the world offers it
    st.trampleT -= dt;
    if (!s.landed && s.agl < 6 && st.trampleT <= 0) {
      st.trampleT = 0.1;
      const k = (1 - s.agl / 6) * s.throttle, r = 1.2 + s.agl * 0.35;
      const f = world && world.flora; if (f && typeof f.trample === 'function') { try { f.trample(s.x, s.z, r, k); } catch (e) { /* optional */ } }
      const w = world && (world.water || (world.handles && world.handles.sanctuary && world.handles.sanctuary.water));
      if (w && typeof w.ripple === 'function') { try { w.ripple(s.x, s.z, k); } catch (e) { /* optional */ } }
    }
    st.nearT -= dt;
    if (!s.landed && st.nearT <= 0) { st.nearT = 0.5; sim.bus.emit('drone:near', { x: s.x, y: s.y, z: s.z, agl: s.agl }); }
    if (s.phase !== st.lastPhase) {
      if (st.lastPhase && s.phase === 'landed') toast(Math.hypot(s.x - s.home.x, s.z - s.home.z) < 2 ? 'Landed on the home pad.' : 'Landed.', 1600);
      st.lastPhase = s.phase; sim.bus.emit('drone:state', snapshot());
    }
    updateAudio(inDrone);
    // HUD at ~15 Hz
    st.hudT -= dt; st.satT -= dt;
    if (st.satT <= 0) { st.satT = 7; st.sats = 12 + Math.floor((Math.sin(engine.time * 0.07) * 0.5 + 0.5) * 8); }
    if (hud && inDrone && st.hudT <= 0) {
      st.hudT = 1 / 15;
      const v = F.hud(s);
      hud.update(v, extraHUD());
      hud.caption(st.autopilot === 'tour' || /Tour complete/.test(st.caption) ? st.caption : '');
    }
  }
  function extraHUD() {
    const s = state;
    const bearing = (((-F.headingToPoint(s.home.x - s.x, s.home.z - s.z)) * 180 / Math.PI) % 360 + 360) % 360;
    const dPilot = Math.hypot(s.x - c.pos.x, s.y - c.pos.y, s.z - c.pos.z);
    return {
      autopilot: st.autopilot !== 'off' ? AUTO_LABEL[st.autopilot] : null, signal: G.clamp(5 - Math.floor(dPilot / 90), 1, 5), sats: st.sats,
      zoom: st.zoom, ev: st.ev, nd: st.nd, recording: !!st.recording, recSecs: st.recording ? (performance.now() - st.recording.t0) / 1000 : 0,
      videoReady: st.video ? (st.video.size / 1048576).toFixed(1) + ' MB' : null, chase: st.chase, gimbalDeg: st.gimbal * 180 / Math.PI, homeBearing: s.dist > 3 ? bearing : null,
    };
  }

  // ---- procedural rotor sound (pitch follows throttle)
  function updateAudio(inDrone) {
    const A = sim.services.audio, s = state;
    if (!A || !A.ctx || typeof A.ctx.createOscillator !== 'function') return;
    try {
      if (!st.audio) {
        const ctx = A.ctx;
        const dest = (A.busNode && A.busNode('player', false)) || (A.buses && A.buses.player) || A.master; if (!dest) return;
        const out = ctx.createGain(); out.gain.value = 0;
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pan) { out.connect(pan); pan.connect(dest); } else out.connect(dest);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.6; lp.connect(out);
        const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const g1 = ctx.createGain(); g1.gain.value = 0.35; o1.connect(g1); g1.connect(lp);
        const o2 = ctx.createOscillator(); o2.type = 'triangle'; const g2 = ctx.createGain(); g2.gain.value = 0.5; o2.connect(g2); g2.connect(lp);
        const o3 = ctx.createOscillator(); o3.type = 'sawtooth'; const g3 = ctx.createGain(); g3.gain.value = 0.18; o3.connect(g3); g3.connect(lp);
        const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        let b0 = 0; for (let i = 0; i < len; i++) { b0 = 0.97 * b0 + 0.03 * (Math.random() * 2 - 1); d[i] = b0 * 6; }
        const nz = ctx.createBufferSource(); nz.buffer = buf; nz.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7; const gn = ctx.createGain(); gn.gain.value = 0.55; nz.connect(bp); bp.connect(gn); gn.connect(out);
        const lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 0.08; lfo.connect(lg); lg.connect(out.gain);
        for (const o of [o1, o2, o3, nz, lfo]) o.start();
        st.audio = { out, pan, o1, o2, o3, bp, nodes: [out, pan, lp, o1, g1, o2, g2, o3, g3, nz, bp, gn, lfo, lg].filter(Boolean) };
      }
      const au = st.audio, t = A.ctx.currentTime;
      const spin = s.landed && !s.armed ? 0 : s.throttle;
      const f0 = 95 + 150 * spin; // blade-pass fundamental
      au.o1.frequency.setTargetAtTime(f0, t, 0.08); au.o2.frequency.setTargetAtTime(f0 * 2.01, t, 0.08); au.o3.frequency.setTargetAtTime(f0 * 1.49, t, 0.08);
      au.bp.frequency.setTargetAtTime(600 + 900 * spin, t, 0.1);
      let g;
      if (inDrone) g = st.chase ? 0.11 : 0.05;
      else { const d = cam.position.distanceTo(_v.set(s.x, s.y, s.z)); g = 0.16 / (1 + d / 6); }
      if (sim.settings.reduceLoud) g *= 0.5;
      g *= spin > 0.05 ? Math.min(1, spin * 1.6) : 0;
      au.out.gain.setTargetAtTime(g, t, 0.12);
      if (au.pan && !inDrone) { const r = _v.set(s.x, s.y, s.z).sub(cam.position).normalize(); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion); au.pan.pan.setTargetAtTime(G.clamp(r.dot(right), -1, 1) * 0.8, t, 0.1); }
      else if (au.pan) au.pan.pan.setTargetAtTime(0, t, 0.1);
    } catch (e) { st.audio = st.audio || { failed: true, out: { gain: { setTargetAtTime() {} } }, o1: { frequency: { setTargetAtTime() {} } }, o2: { frequency: { setTargetAtTime() {} } }, o3: { frequency: { setTargetAtTime() {} } }, bp: { frequency: { setTargetAtTime() {} } }, nodes: [] }; }
  }

  // ---- background update: the drone keeps flying (hover / RTH) while you are not piloting
  const offUpd = engine.addUpdate((dt) => {
    if (!state || st.stepped === engine.frame) return;
    try {
      if (c.mode !== 'drone') {
        if (!state.landed) { stepWith(state.phase === 'rth' || state.phase === 'landing' ? {} : { auto: { vx: 0, vy: 0, vz: 0 } }, dt); }
        afterStep(dt, false);
      }
    } catch (e) { if (!st.err) { st.err = 1; console.warn('[drone] update failed', e); } }
  });

  function snapshot() { return state ? { phase: state.phase, mode: state.mode, autopilot: st.autopilot, battery: Math.round(state.battery * 100), landed: state.landed } : null; }

  function enter() {
    ensureModel(); ensureHUD(); syncWind();
    if (!state || (state.landed && state.phase === 'landed')) {
      placeHome();
      toast('Drone ready on the pad (fresh battery). Space: take off · WASD fly · mouse: yaw + gimbal · X mode · Y autopilot · L home · K photo · R record · V chase · F exit.', 7000);
    } else toast('Back on the sticks — the drone was ' + (state.phase === 'rth' ? 'returning home' : 'hovering') + '.', 2000);
    st.active = true; st.camInit = false;
    if (hud) { hud.show(true); hud.letterbox(st.letterbox); }
    model.group.visible = st.chase;
    document.body.classList.add('drone-on');
    sim.bus.emit('drone:state', snapshot());
  }
  function exit() {
    st.active = false;
    if (hud) hud.show(false);
    if (st.recording) record(false);
    if (st.autopilot === 'follow' || st.autopilot === 'tour' || st.autopilot === 'waypoints' || st.autopilot === 'orbit') st.autopilot = 'off';
    if (engine.postfx) engine.postfx.exposureBias = 1;
    if (model) model.group.visible = true;
    if (cam.fov !== 70) { cam.fov = 70; cam.updateProjectionMatrix(); }
    if (typeof document !== 'undefined') document.body.classList.remove('drone-on');
    if (state && !state.landed) toast('The drone is hovering where you left it — F to fly again. It flies home by itself on low battery.', 3500);
  }
  const offMode = sim.bus.on('mode:change', (e) => { const sub = e && (e.sub || e.mode); if (sub === 'drone' && !st.active) enter(); else if (sub !== 'drone' && st.active) exit(); });
  const offAct = sim.bus.on('input:action', (a) => { if (a.action === 'camera' && c.mode === 'drone') toggleChase(); });
  const windT = setInterval(syncWind, 2000);

  c.droneSys = {
    control,
    wheel(d, e) { if (e && e.shiftKey) st.zoom = G.clamp(st.zoom * (d > 0 ? 1 / 1.15 : 1.15), 1, 4); else st.gimbal = G.clamp(st.gimbal - d * 0.06, GIMBAL_MIN, GIMBAL_MAX); },
    photo,
  };

  const svc = {
    enter, exit, toggleChase, photo, record, saveVideo, setAutopilot, addWaypoint, takeoff, land, toggleRTH,
    get state() { return state; }, get model() { return model; }, get hud() { return hud; },
    get pilotWalking() { return st.active && st.autopilot === 'follow'; },
    get autopilot() { return st.autopilot; }, get chase() { return st.chase; },
    get gimbal() { return st.gimbal; }, set gimbal(v) { st.gimbal = G.clamp(+v || 0, GIMBAL_MIN, GIMBAL_MAX); },
    get zoom() { return st.zoom; }, set zoom(v) { st.zoom = G.clamp(+v || 1, 1, 4); },
    get ev() { return st.ev; }, set ev(v) { st.ev = G.clamp(+v || 0, -2, 2); },
    get video() { return st.video; }, get lastPhoto() { return st.lastPhoto; }, get recording() { return !!st.recording; },
    setMode(m) { return state ? F.setMode(state, m) : null; },
    letterbox(on) { st.letterbox = !!on; if (hud) hud.letterbox(st.letterbox); },
    hudValues() { return state ? Object.assign(F.hud(state), { extra: extraHUD() }) : null; },
    /** Fly the whole Tour headlessly (no rendering) with the real colliders and report collisions, bounds and battery. */
    verifyTour(maxSecs) {
      if (!state) { ensureModel(); placeHome(); }
      const saved = state, savedSt = { autopilot: st.autopilot, tourD: st.tourD, tourSeg: st.tourSeg, caption: st.caption, gimbal: st.gimbal };
      const emit = sim.bus.emit; sim.bus.emit = function (ev) { if (ev === 'caption' || ev === 'drone:tour') return; return emit.apply(this, arguments); };
      const r = { secs: 0, completed: false, collisions: 0, maxR: 0, maxAGL: 0, minClear: Infinity, battery: 0, landed: false, segs: 0 };
      try {
        state = F.createDroneState({ home: saved.home, yaw: saved.yaw, mode: 'normal' });
        st.autopilot = 'off'; stepWith({ takeoff: true }, 1 / 30); setAutopilot('tour');
        const dt = 1 / 30, limit = maxSecs || 600;
        for (; r.secs < limit; r.secs += dt) {
          env.t = r.secs;
          const auto = autopilotInput(dt, {});
          F.stepDrone(state, auto ? { auto } : {}, env, dt);
          r.maxR = Math.max(r.maxR, Math.hypot(state.x - F.LIMITS.fence.x, state.z - F.LIMITS.fence.z));
          r.maxAGL = Math.max(r.maxAGL, state.agl);
          if (state.phase === 'fly' && st.tourD > 20) r.minClear = Math.min(r.minClear, state.y - groundAt(state.x, state.z));
          r.segs = Math.max(r.segs, st.tourSeg + 1);
          if (st.autopilot !== 'tour' && !r.completed) r.completed = true;
          if (r.completed && state.landed) break;
        }
        r.collisions = state.collided; r.battery = Math.round(state.battery * 100); r.landed = state.landed;
        r.fenceHits = state.fenceHits; r.length = st.tourPath ? Math.round(st.tourPath.length) : 0; r.points = st.tourPath ? st.tourPath.points.length : 0;
      } finally {
        sim.bus.emit = emit; state = saved; Object.assign(st, savedSt);
      }
      r.secs = Math.round(r.secs); r.maxR = Math.round(r.maxR); r.maxAGL = Math.round(r.maxAGL); r.minClear = +r.minClear.toFixed(1);
      return r;
    },
    tourInfo() { return st.tourPath ? { length: st.tourPath.length, d: st.tourD, points: st.tourPath.points.length, caption: st.caption } : null; },
    dispose() {
      offUpd(); offMode(); offAct(); clearInterval(windT);
      if (c.droneSys) c.droneSys = null;
      if (st.recording) record(false);
      if (st.audio && st.audio.nodes) for (const n of st.audio.nodes) { try { if (n.stop) n.stop(); n.disconnect(); } catch (e) { /* ignore */ } }
      if (model) model.dispose(); if (hud) hud.dispose();
      if (pad) { engine.scene.remove(pad); pad.geometry.dispose(); pad.material.dispose(); if (padTexture) padTexture.dispose(); }
    },
  };
  return svc;
}

module.exports = { createDroneService, buildDroneModel };
