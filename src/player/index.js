'use strict';
/**
 * Player service (B9, WS8.1): avatar + walk-mode camera views. `sim.services.player`.
 *
 *   createPlayer(sim, engine, controls, world) → player
 *   player.setView('pov_body'|'pov_hands'|'third'|'shoulder') · player.cycleView(±1) · player.view
 *   player.setLook(look) (rebuilds the avatar; persisted in sim.settings.player.look) · player.avatar
 *   player.sit(on) · player.emote('wave'|'point') · player.state() (for e2e: view, gait, camera distance, feet)
 * Views (V key, the HUD "👁 View" button, Options → Camera): POV (hands) — camera at the eyes with a hands/forearms
 * viewmodel drawn at 1/5 scale inside 0.12 m of the lens (so it never pokes into walls); POV + full body — camera at the
 * eyes, the head/neck cast a shadow but are not drawn, the torso is offset back as you look down; third person behind and
 * over-the-shoulder — a spring arm with collision against world.colliders and the ground, positional lag, FOV kick when
 * running, the avatar auto-turns toward movement. Settings: FOV 60–110, head bob, mouse sensitivity, invert Y.
 * Emits 'camera:view' {view, label}. Drone / director / neuro / tour / photo cameras are untouched.
 */
const THREE = require('three');
const G = require('./gait.js');
const { createPlayerAvatar, normLook, DEFAULT_LOOK, SKINS, HAIRS, OUTFITS } = require('./avatar.js');

const WALK_MODES = { walk: 1, participant: 1, clinic: 1, social: 1 };
const VIEW_ICON = { pov_body: '🧍', pov_hands: '✋', third: '🎥', shoulder: '📐' };
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _look = new THREE.Vector3();

function buildHands(T, skin, sleeve) {
  const g = new T.Group(); g.name = 'pov-hands';
  const skinM = new T.MeshStandardMaterial({ color: skin, roughness: 0.6 });
  const slvM = new T.MeshStandardMaterial({ color: sleeve, roughness: 0.85 });
  const disp = [skinM, slvM];
  const arms = [];
  for (const sd of [1, -1]) {
    const arm = new T.Group();
    const fore = new T.Mesh(new T.CylinderGeometry(0.034, 0.042, 0.3, 12), slvM); fore.rotation.x = Math.PI / 2; fore.position.z = 0.15;
    const wrist = new T.Mesh(new T.CylinderGeometry(0.027, 0.031, 0.06, 10), skinM); wrist.rotation.x = Math.PI / 2; wrist.position.z = -0.02;
    const palm = new T.Mesh(new T.SphereGeometry(1, 14, 10), skinM); palm.scale.set(0.038, 0.017, 0.055); palm.position.set(0, 0, -0.08);
    const parts = [fore, wrist, palm];
    // four slightly curled fingers (two phalanx segments each) and a thumb
    for (let k = 0; k < 4; k++) {
      const fx = (k - 1.5) * 0.017, l = [0.036, 0.04, 0.038, 0.03][k];
      const p1 = new T.Mesh(new T.CapsuleGeometry(0.0072, l * 0.55, 3, 8), skinM); p1.rotation.x = -Math.PI / 2 + 0.25; p1.position.set(fx, -0.004, -0.125 - l * 0.25);
      const p2 = new T.Mesh(new T.CapsuleGeometry(0.0065, l * 0.45, 3, 8), skinM); p2.rotation.x = -Math.PI / 2 + 0.7; p2.position.set(fx, -0.012, -0.125 - l * 0.75);
      parts.push(p1, p2);
    }
    const thumb = new T.Mesh(new T.CapsuleGeometry(0.0085, 0.03, 3, 8), skinM); thumb.rotation.set(-Math.PI / 2 + 0.3, 0, sd * 0.9); thumb.position.set(-sd * 0.036, 0.004, -0.095);
    const sleeveCuff = new T.Mesh(new T.TorusGeometry(0.036, 0.006, 6, 16), slvM); sleeveCuff.position.z = 0.002;
    parts.push(thumb, sleeveCuff);
    for (const m of parts) { arm.add(m); disp.push(m.geometry); m.frustumCulled = false; }
    arm.userData.side = sd; g.add(arm); arms.push(arm);
  }
  return { group: g, arms, dispose() { for (const d of disp) d.dispose(); if (g.parent) g.parent.remove(g); } };
}

function createPlayer(sim, engine, controls, world) {
  const s = sim.settings;
  s.player = Object.assign({ view: 'pov_body', fov: 70, armLen: 3.4, look: Object.assign({}, DEFAULT_LOOK) }, s.player || {});
  if (s.headBob == null) s.headBob = 1;
  if (G.VIEWS.indexOf(s.player.view) < 0) s.player.view = 'pov_body';
  const P = s.player, c = controls, cam = engine.camera, scene = engine.scene;
  let avatar = null, hands = null;
  const st = {
    bodyYaw: c.yaw + Math.PI, feet: new THREE.Vector3(), lagPivot: new THREE.Vector3(), arm: P.armLen, fovKick: 0, sitting: false, lastView: null,
    lastCamYaw: c.yaw, sway: { x: 0, y: 0 }, inited: false, camDist: 0, lastMode: c.mode, pivot: new THREE.Vector3(),
  };

  function rebuild() {
    if (avatar) avatar.dispose();
    if (hands) hands.dispose();
    const look = normLook(P.look);
    avatar = createPlayerAvatar(THREE, sim, look, { tier: engine.tier === 'low' ? 'medium' : 'high' });
    scene.add(avatar.root);
    hands = buildHands(THREE, look.skin, look.outfit === 'labcoat' ? '#f5f5f2' : look.top);
    scene.add(hands.group); hands.group.visible = false;
    // the walk controller's eye height follows the avatar so POV matches the body
    c.eye = avatar.eyeHeight; c.crouchEye = avatar.eyeHeight - 0.5;
    st.inited = false;
  }
  rebuild();

  function setView(v, quiet) {
    if (G.VIEWS.indexOf(v) < 0) return false;
    P.view = v; st.inited = false;
    try { sim.saveSettings(); } catch (e) { /* storage blocked */ }
    sim.bus.emit('camera:view', { view: v, label: G.VIEW_LABELS[v] });
    refreshButton();
    if (!quiet && sim.services.ui && sim.services.ui.toast) sim.services.ui.toast('Camera: ' + G.VIEW_LABELS[v] + (WALK_MODES[c.mode] ? '' : ' (applies when walking)'), 1600);
    return true;
  }
  function cycleView(dir) { const i = G.VIEWS.indexOf(P.view); return setView(G.VIEWS[(i + (dir || 1) + G.VIEWS.length) % G.VIEWS.length]); }

  // ---- HUD compact button
  let btn = null;
  function refreshButton() { if (btn) { btn.querySelector('.mi').textContent = VIEW_ICON[P.view] || '👁'; btn.title = 'Camera view: ' + G.VIEW_LABELS[P.view] + ' (V)'; btn.setAttribute('aria-label', 'Camera view: ' + G.VIEW_LABELS[P.view] + ' (key V)'); } }
  try {
    const hud = sim.services.ui && sim.services.ui.hud;
    if (hud && hud.tools && typeof document !== 'undefined') {
      btn = document.createElement('button'); btn.type = 'button'; btn.className = 'modebtn'; btn.dataset.tool = 'camera-view';
      btn.innerHTML = '<span class="mi" aria-hidden="true">👁</span><span class="ml">View</span>';
      btn.addEventListener('click', () => { if (c.mode === 'drone' && sim.services.drone) sim.services.drone.toggleChase(); else cycleView(1); });
      hud.tools.appendChild(btn); refreshButton();
    }
  } catch (e) { /* HUD optional */ }

  const offs = [];
  offs.push(sim.bus.on('input:action', (a) => {
    if (a.action !== 'camera') return;
    if (c.mode === 'drone') return; // the drone service owns V in drone mode (FPV ↔ chase)
    cycleView(a.shift ? -1 : 1);
  }));
  offs.push(sim.bus.on('interact', (e) => { if (e && /bench|chair|seat|swing|sofa|stool/i.test(String(e.id || ''))) sit(!st.sitting); }));

  function sit(on) { st.sitting = !!on; return st.sitting; }

  const nearBoxes = [];
  function boxesNear(p, r) {
    nearBoxes.length = 0;
    const cols = (world && world.colliders) || [];
    for (const b of cols) if (p.x > b.min.x - r && p.x < b.max.x + r && p.z > b.min.z - r && p.z < b.max.z + r && p.y > b.min.y - r && p.y < b.max.y + r) nearBoxes.push(b);
    return nearBoxes;
  }
  const footGround = (x, z, maxY) => {
    // precise (small radius) collider-top lookup for foot IK; flat ground plane at 0
    let g = 0; const cols = (world && world.colliders) || [];
    for (const b of cols) { if (x < b.min.x - 0.04 || x > b.max.x + 0.04 || z < b.min.z - 0.04 || z > b.max.z + 0.04) continue; if (b.max.y <= maxY && b.max.y > g) g = b.max.y; }
    return g;
  };
  const trample = (x, z, r, k) => { const f = world && world.flora; if (f && typeof f.trample === 'function') { try { f.trample(x, z, r, k); } catch (e) { /* flora optional */ } } };

  function update(dt, t) {
    if (!avatar) return;
    const m = c.mode, walk = !!WALK_MODES[m];
    const drone = sim.services.drone;
    const pilotWalking = !!(drone && drone.pilotWalking && m === 'drone');
    const active = (walk && !c.flight) || pilotWalking;
    const view = P.view;
    const eyeCur = c.eye + (c.crouchEye - c.eye) * c.crouch;
    if (active) {
      st.feet.set(c.pos.x, c.pos.y - eyeCur, c.pos.z);
      const vx = c.vel.x, vz = c.vel.z, speed = Math.hypot(vx, vz);
      if (speed > 0.6 && st.sitting) st.sitting = false;
      // body yaw: POV → follow the camera (turn-in-place past ±50°); third person → auto-turn toward movement
      const tp = view === 'third' || view === 'shoulder';
      if (tp && !pilotWalking) {
        if (speed > 0.4) st.bodyYaw += G.angleDiff(st.bodyYaw, Math.atan2(-vx, -vz) + Math.PI) * (1 - Math.exp(-dt * 10));
      } else {
        const d = G.angleDiff(st.bodyYaw, c.yaw + Math.PI);
        if (speed > 0.3 || Math.abs(d) > 0.87) st.bodyYaw += d * (1 - Math.exp(-dt * (speed > 0.3 ? 12 : 5)));
      }
      // the humanoid faces +Z, the camera looks down −Z at yaw 0: body yaw = camera yaw + π
      const fwdX = -Math.sin(c.yaw) * Math.cos(c.pitch), fwdY = Math.sin(c.pitch), fwdZ = -Math.cos(c.yaw) * Math.cos(c.pitch);
      _look.set(c.pos.x + fwdX * 10, c.pos.y + fwdY * 10, c.pos.z + fwdZ * 10);
      let ax = st.feet.x, az = st.feet.z;
      if (view === 'pov_body' && !pilotWalking) {
        // offset the torso back so the lens sits in front of the chest; more when looking down
        const back = 0.03 + 0.13 * G.clamp((-c.pitch - 0.35) / 0.9, 0, 1);
        ax += Math.sin(c.yaw) * back; az += Math.cos(c.yaw) * back;
      }
      avatar.update(dt, t, {
        x: ax, y: st.feet.y, z: az, yaw: st.bodyYaw, speed, crouch: c.crouch, grounded: c.grounded, sitting: st.sitting,
        lookAt: _look, camera: cam, groundAt: footGround,
        onStep: (ph) => { const sd = Math.floor(ph / Math.PI) % 2 ? 1 : -1; trample(st.feet.x + Math.cos(st.bodyYaw) * 0.1 * sd, st.feet.z - Math.sin(st.bodyYaw) * 0.1 * sd, 0.35, 0.7); },
      });
      if (st.sitting) st.feet.y = c.pos.y - eyeCur; // sit pose lowers the pelvis itself
    } else {
      // other modes: the avatar waits where the player left it (visible from the drone, director, tour)
      avatar.update(dt, t, { x: avatar.root.position.x, y: avatar.root.position.y, z: avatar.root.position.z, yaw: avatar.root.rotation.y, speed: 0, crouch: 0, grounded: true, sitting: st.sitting, lookAt: null, camera: cam, groundAt: footGround });
    }
    // ---- visibility + camera
    const povBody = active && !pilotWalking && view === 'pov_body', povHands = active && !pilotWalking && view === 'pov_hands';
    avatar.setVisibility(povHands ? 'shadow' : povBody ? 'nohead' : 'full');
    hands.group.visible = povHands;
    if (walk && !c.flight) {
      const wantNear = povHands ? 0.02 : povBody ? 0.045 : 0.1;
      if (Math.abs(cam.near - wantNear) > 1e-4) { cam.near = wantNear; cam.updateProjectionMatrix(); }
      const run = Math.hypot(c.vel.x, c.vel.z) > 4.6 ? 1 : 0;
      st.fovKick = G.damp(st.fovKick, run * (sim.settings.reducedMotion ? 0 : 1), 4, dt);
      const fov = G.clamp(+P.fov || 70, 60, 110) + 7 * st.fovKick;
      if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      if (view === 'third' || view === 'shoulder') thirdPerson(dt, view, eyeCur);
      else st.camDist = 0;
      if (povHands) placeHands(dt, t);
    } else if (cam.near !== 0.1 && m !== 'drone') { cam.near = 0.1; cam.updateProjectionMatrix(); }
    st.lastMode = m;
  }

  function thirdPerson(dt, view, eyeCur) {
    const yaw = c.yaw, pitch = G.clamp(c.pitch, -1.25, 0.95);
    const sh = view === 'shoulder';
    const pivot = st.pivot.set(st.feet.x, st.feet.y + eyeCur * (sh ? 0.97 : 0.9), st.feet.z);
    if (sh) { pivot.x += Math.cos(yaw) * 0.42; pivot.z -= Math.sin(yaw) * 0.42; }
    // the pivot itself must not sit inside a wall (narrow corridors): pull the shoulder offset in
    if (sh) {
      const base = _p.set(st.feet.x, pivot.y, st.feet.z), dir = _d.copy(pivot).sub(base), len = dir.length();
      if (len > 1e-3) { dir.divideScalar(len); const l = G.springArm({ pivot: base, dir, len, boxes: boxesNear(base, 1.5), pad: 0.22, minLen: 0 }); pivot.copy(base).addScaledVector(dir, l); }
    }
    if (!st.inited || st.lagPivot.distanceTo(pivot) > 4) { st.lagPivot.copy(pivot); st.inited = true; st.arm = 0.6; }
    const lag = sim.settings.reducedMotion ? 30 : 14;
    st.lagPivot.x = G.damp(st.lagPivot.x, pivot.x, lag, dt); st.lagPivot.z = G.damp(st.lagPivot.z, pivot.z, lag, dt); st.lagPivot.y = G.damp(st.lagPivot.y, pivot.y, lag * 1.4, dt);
    _f.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const dir = _d.copy(_f).negate();
    const want = sh ? 1.55 : G.clamp(+P.armLen || 3.4, 1.8, 6);
    const lp = st.lagPivot;
    const allowed = G.springArm({ pivot: lp, dir, len: want, boxes: boxesNear(lp, want + 1), pad: 0.28, groundAt: (x, z) => footGround(x, z, lp.y), groundPad: 0.25, minLen: 0.3 });
    // collisions pull the arm in at once; it eases back out
    st.arm = allowed < st.arm ? allowed : G.damp(st.arm, allowed, 3.5, dt);
    cam.position.copy(lp).addScaledVector(dir, st.arm);
    cam.rotation.set(pitch, yaw, 0, 'YXZ');
    cam.updateMatrixWorld();
    st.camDist = st.arm;
    // very close (tight corridor): fade to POV-body so the lens never sits inside the head
    avatar.setVisibility(st.arm < 0.55 ? 'nohead' : 'full');
  }

  function placeHands(dt, t) {
    const g = hands.group;
    const dyaw = G.angleDiff(st.lastCamYaw, c.yaw); st.lastCamYaw = c.yaw;
    st.sway.x = G.damp(st.sway.x, G.clamp(dyaw * 6, -0.06, 0.06), 8, dt);
    const speed = Math.hypot(c.vel.x, c.vel.z), run = G.clamp((speed - 3.6) / 2.4, 0, 1);
    const bob = c.bob * Math.PI, ba = c.bobAmt * (s.headBob == null ? 1 : s.headBob);
    g.position.copy(cam.position); g.quaternion.copy(cam.quaternion);
    g.scale.setScalar(0.2);
    for (const arm of hands.arms) {
      const sd = arm.userData.side, swing = Math.sin(bob + (sd > 0 ? 0 : Math.PI)) * (0.02 + 0.05 * run) * ba;
      arm.position.set(sd * 0.17 - st.sway.x, -0.2 + Math.abs(Math.sin(bob)) * 0.012 * ba + swing * 0.5 - 0.03 * c.crouch, -0.36 + swing);
      arm.rotation.set(0.32 + 0.12 * run + swing * 2, sd * 0.28 + st.sway.x, sd * 0.35);
    }
    g.updateMatrixWorld(true);
  }

  const offUpd = engine.addUpdate((dt, t) => { try { update(dt, t); } catch (e) { if (!st.err) { st.err = 1; console.warn('[player] update failed', e); } } });

  // ---- Options → Camera tab
  if (sim.services.options && sim.services.options.addTab) sim.services.options.addTab('camera', '🎥 Camera', (box) => renderTab(box), 40);
  function renderTab(box) {
    const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); for (const k in attrs || {}) { if (k === 'style') Object.assign(n.style, attrs[k]); else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]); else if (k in n && k !== 'list') n[k] = attrs[k]; else n.setAttribute(k, attrs[k]); } for (const kid of kids.flat()) if (kid != null) n.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid); return n; };
    const save = () => { try { sim.saveSettings(); } catch (e) { /* ignore */ } };
    const row = (label, input, out) => el('label', { className: 'f', style: { margin: '4px 0' } }, label, input, out || null);
    const slider = (label, get, set, min, max, step, fmt) => {
      const out = el('span', { className: 'note' }, fmt(get()));
      const i = el('input', { type: 'range', min, max, step, value: get(), 'aria-label': label, oninput: () => { set(+i.value); out.textContent = fmt(+i.value); save(); } });
      return row(label, i, out);
    };
    box.appendChild(el('h3', null, 'View'));
    const vsel = el('select', { 'aria-label': 'Camera view', onchange: () => setView(vsel.value, true) }, G.VIEWS.map((v) => el('option', { value: v, selected: P.view === v }, G.VIEW_LABELS[v])));
    box.appendChild(row('Walking camera (V cycles)', vsel));
    box.appendChild(slider('Field of view', () => P.fov, (v) => { P.fov = v; }, 60, 110, 1, (v) => v + '°'));
    box.appendChild(slider('Third-person distance', () => P.armLen, (v) => { P.armLen = v; }, 1.8, 6, 0.1, (v) => (+v).toFixed(1) + ' m'));
    box.appendChild(slider('Head bob', () => s.headBob, (v) => { s.headBob = v; }, 0, 1, 0.05, (v) => Math.round(v * 100) + '%'));
    box.appendChild(slider('Mouse sensitivity', () => s.mouseSens || 1, (v) => { s.mouseSens = v; }, 0.3, 3, 0.05, (v) => (+v).toFixed(2) + '×'));
    const inv = el('input', { type: 'checkbox', checked: !!s.invertY, onchange: () => { s.invertY = inv.checked; save(); } });
    box.appendChild(el('label', { className: 'f', style: { flexDirection: 'row', gap: '8px', alignItems: 'center', margin: '4px 0' } }, inv, 'Invert Y (mouse look)'));
    box.appendChild(el('h3', null, 'Your avatar'));
    box.appendChild(el('p', { className: 'note' }, 'How you appear in the body and third-person views and to the drone. A visitor lanyard shows your pass.'));
    const L = Object.assign({}, normLook(P.look));
    let timer = 0;
    const apply = () => { P.look = Object.assign({}, L); save(); clearTimeout(timer); timer = setTimeout(rebuild, 120); };
    const select = (label, key, opts) => { const sl = el('select', { 'aria-label': label, onchange: () => { L[key] = sl.value === 'true' ? true : sl.value === 'false' ? false : sl.value; apply(); } }, opts.map(([v, t]) => el('option', { value: v, selected: String(L[key]) === v }, t))); return row(label, sl); };
    const swatches = (label, key, list) => {
      const wrap = el('div', { role: 'radiogroup', 'aria-label': label, style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } });
      for (const col of list) {
        const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(L[key] === col), 'aria-label': label + ' ' + col, title: col, style: { width: '26px', height: '26px', borderRadius: '50%', background: col, border: L[key] === col ? '3px solid #f59e0b' : '2px solid rgba(255,255,255,.4)', cursor: 'pointer' }, onclick: () => { L[key] = col; for (const x of wrap.children) { const on = x === b; x.style.border = on ? '3px solid #f59e0b' : '2px solid rgba(255,255,255,.4)'; x.setAttribute('aria-checked', String(on)); } apply(); } });
        wrap.appendChild(b);
      }
      return row(label, wrap);
    };
    const color = (label, key) => { const i = el('input', { type: 'color', value: L[key], 'aria-label': label, onchange: () => { L[key] = i.value; apply(); } }); return row(label, i); };
    const grid = el('div', { className: 'grid2' });
    grid.appendChild(select('Body', 'gender', [['f', 'Feminine'], ['m', 'Masculine']]));
    grid.appendChild(select('Headwear', 'head', [['hair', 'None (hair)'], ['cap', 'Topi cap'], ['hijab', 'Hijab']]));
    grid.appendChild(select('Outfit', 'outfit', OUTFITS.filter((o) => o !== 'hijab').map((o) => [o, { shalwar: 'Shalwar kameez', kurta: 'Kurta & trousers', dupatta: 'Kameez & dupatta', waistcoat: 'Kameez & waistcoat', labcoat: 'Lab coat', sweater: 'Sweater & trousers' }[o]])));
    grid.appendChild(select('Glasses', 'glasses', [['false', 'No'], ['true', 'Yes']]));
    box.appendChild(grid);
    box.appendChild(swatches('Skin tone', 'skin', SKINS));
    box.appendChild(swatches('Hair colour', 'hair', HAIRS));
    const grid2 = el('div', { className: 'grid2' });
    grid2.appendChild(color('Top colour', 'top')); grid2.appendChild(color('Bottom colour', 'bottom'));
    grid2.appendChild(color('Hijab / cap colour', 'headColor'));
    grid2.appendChild(select('Beard', 'beard', [['false', 'No'], ['true', 'Yes']]));
    box.appendChild(grid2);
    box.appendChild(slider('Height', () => L.height, (v) => { L.height = v; apply(); }, 1.5, 1.95, 0.01, (v) => (+v).toFixed(2) + ' m'));
    box.appendChild(slider('Build', () => L.build, (v) => { L.build = v; apply(); }, 0.88, 1.14, 0.01, (v) => (v < 0.96 ? 'Slim' : v > 1.05 ? 'Sturdy' : 'Average')));
    const emotes = el('div', { className: 'row' },
      el('button', { type: 'button', className: 'btn', onclick: () => player.emote('wave') }, '👋 Wave'),
      el('button', { type: 'button', className: 'btn', onclick: () => player.emote('point') }, '👉 Point'),
      el('button', { type: 'button', className: 'btn', onclick: () => sit(!st.sitting) }, '🪑 Sit / stand'));
    box.appendChild(el('h3', null, 'Gestures'));
    box.appendChild(emotes);
  }

  const player = {
    get view() { return P.view; }, get avatar() { return avatar; }, get hands() { return hands; },
    setView, cycleView, sit, rebuild,
    setLook(look) { P.look = Object.assign({}, P.look, look || {}); rebuild(); try { sim.saveSettings(); } catch (e) { /* ignore */ } return normLook(P.look); },
    emote(name) { if (avatar) avatar.emote(name, 2.5); },
    state() {
      const fh = avatar ? avatar.footHeights() : null;
      return { view: P.view, gait: avatar && avatar.gait, visibility: avatar && avatar.visibility, camDist: st.camDist, near: cam.near, fov: cam.fov, feet: fh, sitting: st.sitting, eye: c.eye };
    },
    dispose() { offUpd(); offs.forEach((o) => { try { o(); } catch (e) { /* ignore */ } }); if (avatar) avatar.dispose(); if (hands) hands.dispose(); if (btn && btn.parentNode) btn.parentNode.removeChild(btn); },
  };
  return player;
}

module.exports = { createPlayer, WALK_MODES };
