'use strict';
/**
 * Player avatar (B9, WS8.1). A full-body humanoid (src/people/humanoid.js) the player customises in
 * Options → Camera, driven by the walk controller: idle / walk / run / crouch / crouch-walk / turn-in-place / sit,
 * distance-synced gait (no foot sliding), two-bone foot IK so feet plant on steps and never sink, head look-at
 * toward the camera's aim, waves and points, a visitor lanyard, casts a shadow.
 *
 *   const a = createPlayerAvatar(THREE, sim, look)
 *   a.root                         // Object3D (feet at y = 0, faces +Z before yaw)
 *   a.update(dt, t, { x, y, z, yaw, speed, crouch, grounded, sitting, lookAt: Vector3, camera, groundAt(x, z, maxY) })
 *   a.setVisibility('full'|'nohead'|'shadow'|'hidden')  // 'nohead' = POV body: head/neck cast a shadow but are not drawn
 *   a.emote('wave'|'point', seconds) · a.gait · a.eyeHeight · a.footHeights() (measured foot planting, for tests/e2e)
 *   a.dispose()
 * Look: { gender 'f'|'m', height m, build 0.9..1.12, skin '#hex', hair '#hex', head 'hair'|'cap'|'hijab',
 *         headColor, outfit (humanoid OUTFITS), top, bottom, shoes, glasses bool, beard bool }
 */
const { createHumanoid, OUTFITS } = require('../people/humanoid.js');
const G = require('./gait.js');

const SKINS = ['#f1d3bd', '#e0b391', '#c99872', '#b97a45', '#a0662b', '#8d5524', '#6b3f1f', '#4a2a17'];
const HAIRS = ['#1b1410', '#3b2a1e', '#6a4a2e', '#a6743f', '#d8b36a', '#6b6b6b', '#c9c9c9', '#7c2d12'];
const DEFAULT_LOOK = { gender: 'f', height: 1.66, build: 1, skin: '#c99872', hair: '#1b1410', head: 'hijab', headColor: '#0f766e', outfit: 'hijab', top: '#1e3a8a', bottom: '#f3e8d2', shoes: '#3a2a1c', glasses: false, beard: false };

function normLook(l) {
  const o = Object.assign({}, DEFAULT_LOOK, l || {});
  o.gender = o.gender === 'm' ? 'm' : 'f';
  o.height = G.clamp(+o.height || 1.7, 1.5, 1.95); o.build = G.clamp(+o.build || 1, 0.88, 1.14);
  if (OUTFITS.indexOf(o.outfit) < 0) o.outfit = 'kurta';
  if (o.head === 'hijab') o.outfit = 'hijab';
  else if (o.outfit === 'hijab') o.outfit = o.gender === 'f' ? 'dupatta' : 'kurta';
  if (o.gender === 'f') o.beard = false;
  return o;
}

/** Find a humanoid lookIndex whose fixed features (cap, beard, glasses) match the request. */
function pickIndex(o) {
  for (let i = 0; i < 5000; i++) {
    if ((i % 7 === 4) !== (o.head === 'cap' && o.gender === 'm')) continue;
    if (o.gender === 'm' && (i % 5 === 2) !== !!o.beard) continue;
    if ((i % 6 === 3) !== !!o.glasses) continue;
    return i;
  }
  return 0;
}

function lanyardTex(T) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 64; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#f8fafc'; x.fillRect(0, 0, 64, 96);
  x.fillStyle = '#0f766e'; x.fillRect(0, 0, 64, 26);
  x.fillStyle = '#ffffff'; x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.fillText('VISITOR', 32, 19);
  x.fillStyle = '#cbd5e1'; x.fillRect(8, 34, 22, 28);
  x.fillStyle = '#334155'; for (let i = 0; i < 4; i++) x.fillRect(34, 36 + i * 7, 22 - i * 3, 3);
  x.fillStyle = '#1e1b4b'; x.font = 'bold 9px sans-serif'; x.fillText('IIBS • PASS', 32, 80);
  x.fillStyle = '#94a3b8'; x.fillRect(10, 86, 44, 3);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function createPlayerAvatar(T, sim, lookIn, opts) {
  opts = opts || {};
  const look = normLook(lookIn);
  const person = createHumanoid(T, {
    lookIndex: pickIndex(look), gender: look.gender, outfit: look.outfit, height: look.height, tier: opts.tier || 'high', name: 'player', voice: false,
    colors: Object.assign({ top: look.top, bottom: look.bottom, shoes: look.shoes }, look.outfit === 'hijab' ? { over: look.headColor } : {}),
  });
  const B = person.bones, sc = person.height / 1.75;
  const root = new T.Group(); root.name = 'player-avatar';
  root.add(person.group);
  person.group.scale.set(look.build, 1, look.build);
  const extra = [];

  // recolour skin / hair / cap to the chosen look (humanoid derives them from lookIndex)
  const L = person.look, oldSkin = new T.Color(L.face.skin).getHexString(), oldHair = new T.Color(L.face.hair).getHexString();
  const oldCap = L.face.cap ? new T.Color(L.face.cap).getHexString() : null;
  const seen = new Set();
  person.group.traverse((m) => {
    if (!m.isMesh || !m.material || !m.material.color || seen.has(m.material)) return;
    const hx = m.material.color.getHexString();
    if (hx === oldSkin) { m.material.color.set(look.skin); seen.add(m.material); }
    else if (hx === oldHair) { m.material.color.set(look.hair); seen.add(m.material); }
    else if (oldCap && hx === oldCap && m.parent === B.head) { m.material.color.set(look.headColor); seen.add(m.material); }
  });
  L.face.skin = look.skin; L.face.hair = look.hair; if (L.face.cap) L.face.cap = look.headColor;
  person.setAUs({}); // face texture redraws with the new skin

  // visitor lanyard: strap around the neck + a pass card on the chest
  const strapMat = new T.MeshStandardMaterial({ color: '#0f766e', roughness: 0.7 });
  const strap = new T.Mesh(new T.TorusGeometry(0.085, 0.006, 4, 24, Math.PI * 1.15), strapMat);
  strap.rotation.set(Math.PI / 2 + 0.55, 0, Math.PI / 2 - Math.PI * 0.075 + Math.PI); strap.position.set(0, 0.2 * sc, 0.035 * sc); strap.scale.set(1, 1.5, 1);
  strap.castShadow = true; B.chest.add(strap); extra.push(strap.geometry, strapMat);
  const ltex = lanyardTex(T);
  const cardMat = new T.MeshStandardMaterial({ color: '#ffffff', map: ltex, roughness: 0.4, side: T.DoubleSide });
  const card = new T.Mesh(new T.PlaneGeometry(0.06, 0.09), cardMat);
  const chestFront = (look.gender === 'f' ? 0.158 : 0.178) * 0.66 * sc + 0.018 + (look.outfit === 'hijab' ? 0.03 : 0);
  card.position.set(0, 0.06 * sc, chestFront); card.rotation.x = -0.12; card.castShadow = true;
  B.chest.add(card); extra.push(card.geometry, cardMat); if (ltex) extra.push(ltex);

  // meshes, head subset, shadow-only material for POV
  const shadowOnly = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  extra.push(shadowOnly);
  const meshes = [], head = new Set();
  root.traverse((m) => { if (m.isMesh) { meshes.push(m); m.userData.mat = m.material; m.castShadow = m.castShadow !== false; } });
  B.neck.traverse((m) => { if (m.isMesh) head.add(m); });
  // headwear that drapes onto the chest (hijab) is hidden with the head in POV, skin is not (it is shared with the hands)
  const headMats = new Set(); for (const m of head) headMats.add(m.userData.mat);
  const skinHex = new T.Color(look.skin).getHexString();
  for (const m of meshes) if (!head.has(m) && headMats.has(m.userData.mat) && !(m.userData.mat.color && m.userData.mat.color.getHexString() === skinHex)) head.add(m);
  for (const m of meshes) m.frustumCulled = false; // the body is always near the camera; avoid popping at the frustum edge

  const L1 = 0.41 * sc, L2 = 0.41 * sc, hipH = 0.9 * sc, ankleH = 0.072 * sc, hipX = (look.gender === 'f' ? 0.09 : 0.092) * sc;
  const st = { phase: 0, gait: 'idle', cur: null, lastYaw: 0, turnRate: 0, emote: null, emoteT: 0, airT: 0, vis: 'full', feet: [0, 0], footGround: [0, 0], lastStep: 0 };
  const restHips = B.hips.position.clone();
  const _v = new T.Vector3();

  function setVisibility(v) {
    if (v === st.vis) return; st.vis = v;
    root.visible = v !== 'hidden';
    for (const m of meshes) {
      const hide = v === 'shadow' || (v === 'nohead' && head.has(m));
      m.material = hide ? (m.castShadow ? shadowOnly : m.userData.mat) : m.userData.mat;
      m.visible = !(hide && !m.castShadow);
    }
  }

  function update(dt, t, s) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    root.position.set(s.x, s.y, s.z);
    root.rotation.y = s.yaw;
    const dyaw = G.angleDiff(st.lastYaw, s.yaw); st.lastYaw = s.yaw;
    st.turnRate = G.damp(st.turnRate, dt > 0 ? dyaw / dt : 0, 10, dt);
    st.airT = s.grounded === false ? st.airT + dt : 0;
    const gait = G.selectGait({ speed: s.speed, crouch: s.crouch, grounded: s.grounded, airTime: st.airT, turnRate: st.turnRate, sitting: s.sitting });
    st.gait = gait;
    // humanoid: face, blink, gaze, idle micro-motion / sit / emotes
    if (st.emote) { st.emoteT -= dt; if (st.emoteT <= 0 || (s.speed > 0.6)) st.emote = null; }
    const humanPose = gait === 'sit' ? 'sit' : st.emote || 'idle';
    person.setPose(humanPose);
    person.setGaze(s.lookAt || null);
    person.update(dt, t, s.camera);
    if (gait === 'sit' || st.emote) { st.cur = null; return; }
    // locomotion layer (replaces the humanoid's body pose; head/neck keep the gaze turn on top)
    const speed = gait === 'turn' ? 1.2 : s.speed;
    const prevPh = st.phase;
    st.phase = G.advancePhase(st.phase, gait === 'idle' || gait === 'crouch' || gait === 'air' ? 0 : speed, dt);
    const P = G.gaitPose(gait === 'air' ? 'idle' : gait, st.phase, speed, s.crouch || 0, t);
    if (gait === 'air') { P.knL[0] += 0.5; P.knR[0] += 0.3; P.thL[0] -= 0.35; P.thR[0] -= 0.15; P.shL[2] += 0.25; P.shR[2] -= 0.25; }
    if (!st.cur) st.cur = G.gaitPose('idle', 0, 0, s.crouch || 0, t);
    const k = 1 - Math.exp(-dt * 12);
    for (const j in P) for (let a = 0; a < 3; a++) st.cur[j][a] += (P[j][a] - st.cur[j][a]) * k;
    const C = st.cur;
    for (const j of G.JOINTS) {
      if (j === 'neck' || j === 'head') { B[j].rotation.x += C[j][0]; B[j].rotation.y += C[j][1]; B[j].rotation.z += C[j][2]; }
      else B[j].rotation.set(C[j][0], C[j][1], C[j][2]);
    }
    // foot IK: sample the ground under each foot
    const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
    const legs = [['thL', 'knL', hipX], ['thR', 'knR', -hipX]].map(([th, kn, hx], i) => {
      const fk = G.legFK(L1, L2, B[th].rotation.x, B[kn].rotation.x);
      const lx = hx * look.build, lz = fk.z * look.build;
      const wx = s.x + lx * cy + lz * sy, wz = s.z - lx * sy + lz * cy;
      let g = s.groundAt ? s.groundAt(wx, wz, s.y + 0.5) : s.y;
      if (!Number.isFinite(g)) g = s.y;
      const rel = G.clamp(g - s.y, -0.45, 0.45);
      st.footGround[i] = rel;
      return { thigh: B[th].rotation.x, knee: B[kn].rotation.x, ground: rel };
    });
    const plant = gait === 'idle' || gait === 'crouch' || gait === 'turn' ? 1 : 0;
    const r = G.plantFeet({ L1, L2, hipH, ankleH, rootY: C.root[1], plant, legs, dropPelvis: s.grounded !== false });
    B.thL.rotation.x = r.legs[0].thigh; B.knL.rotation.x = r.legs[0].knee; B.thR.rotation.x = r.legs[1].thigh; B.knR.rotation.x = r.legs[1].knee;
    // keep the soles level with the ground when the knee bends for IK
    B.ftL.rotation.x = C.ftL[0] - (B.thL.rotation.x + B.knL.rotation.x - (C.thL[0] + C.knL[0])) * (plant ? 1 : 0.5);
    B.ftR.rotation.x = C.ftR[0] - (B.thR.rotation.x + B.knR.rotation.x - (C.thR[0] + C.knR[0])) * (plant ? 1 : 0.5);
    B.hips.position.set(restHips.x + C.root[0], restHips.y + C.root[1] + r.pelvis, restHips.z + C.root[2]);
    st.feet[0] = r.legs[0].ankleY - ankleH; st.feet[1] = r.legs[1].ankleY - ankleH;
    // footfalls (grass trampling / sound hooks)
    if (Math.floor(st.phase / Math.PI) !== Math.floor(prevPh / Math.PI) && s.onStep) s.onStep(st.phase, speed);
  }

  return {
    root, person, look, get gait() { return st.gait; }, get eyeHeight() { return person.height * 0.933; },
    get visibility() { return st.vis; },
    update, setVisibility,
    emote(name, secs) { if (name !== 'wave' && name !== 'point') return; st.emote = name; st.emoteT = secs || 2.5; },
    /** Sole heights relative to the body's ground and the ground under each foot (for the planted-feet check). */
    footHeights() { return { soles: st.feet.slice(), ground: st.footGround.slice() }; },
    worldFoot(i) { const b = i ? B.ftR : B.ftL; b.getWorldPosition(_v); return _v.clone(); },
    dispose() { if (root.parent) root.parent.remove(root); person.dispose(); for (const d of extra) if (d && d.dispose) d.dispose(); },
  };
}

module.exports = { createPlayerAvatar, normLook, DEFAULT_LOOK, SKINS, HAIRS, OUTFITS };
