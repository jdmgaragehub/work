'use strict';
/**
 * Chai Café & Terrace (B4, WS3.3) — zone 'cafe'. Local coords, entrance toward +Z (the campus centre).
 * A brick café (counter with brass kettles, a steaming degchi and a samovar, an original menu with simulated prices,
 * jar shelves, ceiling fans) opening onto a timber terrace with tables, hanging plants and string lights. Visitors,
 * staff and patients sit and chat (no labels). Interactions: order & sip (a cup appears at your table and steams),
 * and the 60 s "mindful tea moment" (paced breathing + noticing). Emits 'activity:done' {id:'cafe:order'|'cafe:mindful'}.
 */
const { breathingPacer, noteHTML } = require('./pavilion.js');
const id = 'cafe';
const MENU = [
  ['Doodh patti chai', 'دودھ پتی', 60], ['Kashmiri (pink) chai', 'کشمیری چائے', 90], ['Ginger-lemon tea', 'ادرک لیموں', 70],
  ['Sweet lassi', 'میٹھی لسی', 120], ['Fresh lime soda', 'لیموں سوڈا', 80], ['Rusk & biscuits', 'رس اور بسکٹ', 40],
];

function build(kit) {
  const { THREE, sim } = kit; const U = kit.util; const PAL = U.PAL; const GB = U.GeoBuilder; const C = (h) => new THREE.Color(h);
  const g = kit.group, D = kit.detail; const updaters = []; const rng = kit.rng;
  const gb = { deck: new GB({ uvScale: 0.6 }), wood: new GB({ uvScale: 0.8 }), brass: new GB(), metal: new GB(), fabric: new GB({ uvScale: 0.5 }), leaf: new GB(), pot: new GB(), stone: new GB(), grass: new GB({ uvScale: 0.3 }) };
  const lab = (text, x, y, z, ry, o) => { const m = kit.label3d(text, Object.assign({ size: 0.22, maxWidth: 4 }, o || {})); m.position.set(x, y, z); m.rotation.y = ry || 0; D.add(m); return m; };
  // lawn underlay
  gb.grass.box(40, 0.05, 40, 0, -0.04, 0, C(0x7a9a4e));
  // building (shell from the campus kit): 22 × 12, front (door) at z = −2
  const sh = U.shell({ w: 22, d: 12, cz: -9, h: 5.2, door: 5, doorH: 3.4, roof: 'solid', title: false, floorMat: 'tiles', winStep: 4.5, winW: 2.6 });
  void sh;
  lab('Chai Café & Terrace\nچائے کیفے · چانهه ڪيفي', 0, 4.6, -2.7, 0, { size: 0.42, maxWidth: 8, bg: 'rgba(143,29,44,0.95)', border: '#f3e7cf' });
  // counter along the back wall with brass kettles, degchi, samovar, cups
  const CZ = -12.6;
  gb.wood.box(9, 1.05, 0.9, -2, 0, CZ, C(PAL.woodDark)); gb.stone.box(9.2, 0.08, 1.05, -2, 1.05, CZ, C(0xefe9de));
  for (let k = 0; k < 9; k++) gb.wood.box(0.9, 0.85, 0.04, -6 + k, 0.1, CZ + 0.47, C(k % 2 ? PAL.wood : 0x7a4a2a));
  kit.addCollider([-6.6, 0, CZ - 0.5], [2.6, 1.1, CZ + 0.5]);
  gb.metal.box(1.4, 0.15, 0.7, -5, 1.13, CZ, C(0x2b2a2e)); gb.metal.cyl(0.32, 0.36, 0.42, -5.2, 1.28, CZ, C(0x9a9ea3), 14); // stove + degchi
  for (let k = 0; k < 4; k++) { const x = -3.4 + k * 0.6; gb.brass.cyl(0.13, 0.17, 0.3, x, 1.13, CZ - 0.1, C(0xc9a227), 12); gb.brass.cone(0.05, 0.12, x, 1.43, CZ - 0.1, C(0xc9a227), 8); gb.brass.rod([x + 0.12, 1.32, CZ - 0.1], [x + 0.26, 1.42, CZ - 0.1], 0.015, C(0xc9a227)); }
  gb.brass.cyl(0.22, 0.28, 0.75, 0.8, 1.13, CZ, C(0xb8862b), 14); gb.brass.sphere(0.2, 0.8, 1.95, CZ, C(0xb8862b), 12); gb.brass.cyl(0.03, 0.03, 0.2, 0.8, 2.15, CZ, C(0xb8862b), 6); // samovar
  for (let k = 0; k < 10; k++) gb.pot.cyl(0.04, 0.035, 0.09, -1.6 + (k % 5) * 0.16, 1.13, CZ + 0.25 + Math.floor(k / 5) * 0.14, C(0xf4efe4), 8);
  for (let s = 0; s < 3; s++) { gb.wood.box(6, 0.05, 0.35, -2, 1.9 + s * 0.55, -14.6, C(PAL.wood)); for (let k = 0; k < 14; k++) gb.pot.cyl(0.08, 0.08, 0.26 + (k % 3) * 0.05, -4.7 + k * 0.4, 1.95 + s * 0.55, -14.6, C([0xd9a14a, 0x8f1d2c, 0xe8dcc8, 0x6f8f45][(k + s) % 4]), 8); }
  const menuTxt = 'MENU · مینو (simulated prices)\n' + MENU.map((m) => `${m[0]} · ${m[1]} · Rs ${m[2]}`).join('\n');
  lab(menuTxt, 4.6, 2.6, -14.7, 0, { size: 0.13, maxWidth: 3, bg: 'rgba(40,24,12,0.94)', border: '#e39b2d', uniform: true });
  const barista = U.figure(D, { x: -1.5, z: -13.6, ry: 0, outfit: 'waistcoat', lookIndex: 14, pose: 'idle', name: 'Café host' });
  // interior tables + ceiling fans
  const table = (x, z, r, chairs, outdoor) => {
    const y0 = outdoor ? 0.25 : 0; gb.wood.at(0, y0, 0); gb.metal.at(0, y0, 0);
    gb.wood.cyl(r, r, 0.05, x, 0.76, z, C(outdoor ? 0x8a5a36 : 0x6b4428), 16); gb.metal.cyl(0.05, 0.08, 0.76, x, 0, z, C(0x2b2a2e), 8); gb.metal.cyl(0.25, 0.28, 0.03, x, 0, z, C(0x2b2a2e), 12);
    for (let k = 0; k < chairs; k++) { const a = k / chairs * Math.PI * 2 + 0.3; const cx = x + Math.sin(a) * (r + 0.45), cz = z + Math.cos(a) * (r + 0.45); gb.wood.box(0.42, 0.05, 0.42, cx, 0.45, cz, C(PAL.wood), a); gb.wood.box(0.42, 0.45, 0.04, cx + Math.sin(a) * 0.2, 0.5, cz + Math.cos(a) * 0.2, C(PAL.wood), a); for (const [ax, az] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) gb.metal.box(0.03, 0.45, 0.03, cx + ax, 0, cz + az, C(0x2b2a2e)); }
    gb.wood.reset(); gb.metal.reset();
    kit.addCollider([x - r - 0.2, 0, z - r - 0.2], [x + r + 0.2, 0.8 + y0, z + r + 0.2]);
    return { x, z, r, y: y0 };
  };
  const tables = [];
  for (const [x, z] of [[-7, -8], [-3.5, -6], [3, -8], [7, -6]]) tables.push(table(x, z, 0.55, 3, false));
  const fans = [];
  for (const [x, z] of [[-4.5, -8], [4.5, -8]]) { gb.metal.cyl(0.02, 0.02, 0.6, x, 4.4, z, C(0x2b2a2e), 6); const f = new THREE.Group(); f.position.set(x, 4.35, z); for (let k = 0; k < 3; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.02, 0.16).translate(0.6, 0, 0), U.vc('wood')); bl.rotation.y = k * Math.PI * 2 / 3; f.add(bl); } g.add(f); fans.push(f); }
  // terrace: timber deck, tables, pergola with hanging plants + string lights
  gb.deck.box(30, 0.25, 15, 0, 0, 6.5, C(0xb58a5a)); kit.addCollider([-15, 0, -1], [15, 0.25, 14]);
  for (let x = -14.6; x <= 14.6; x += 0.9) gb.deck.box(0.04, 0.005, 15, x, 0.25, 6.5, C(0x6b4428));
  for (const [x, z] of [[-10, 3], [-5, 5], [0, 4], [5, 5], [10, 3], [-8, 9.5], [-2.5, 10.5], [3, 10], [8.5, 9.5]]) tables.push(table(x, z, 0.6, 4, true));
  const posts = [];
  for (const x of [-14, -7, 0, 7, 14]) for (const z of [0, 13]) { gb.wood.box(0.22, 3.2, 0.22, x, 0.25, z, C(PAL.woodDark)); posts.push([x, z]); kit.addCollider([x - 0.15, 0, z - 0.15], [x + 0.15, 3, z + 0.15]); }
  for (const z of [0, 13]) gb.wood.box(28.5, 0.22, 0.18, 0, 3.4, z, C(PAL.woodDark));
  for (let x = -14; x <= 14; x += 1.75) gb.wood.box(0.12, 0.16, 13.4, x, 3.58, 6.5, C(PAL.wood));
  for (const [x, z] of [[-10.5, 0], [-3.5, 0], [3.5, 0], [10.5, 0], [-10.5, 13], [3.5, 13]]) { gb.metal.rod([x, 3.4, z], [x, 2.7, z], 0.01, C(0x444444)); gb.pot.cyl(0.22, 0.16, 0.25, x, 2.45, z, C(0x9a5a3a), 10); for (let k = 0; k < 6; k++) gb.leaf.sphere(0.13, x + Math.sin(k) * 0.18, 2.4 - k * 0.12, z + Math.cos(k * 1.7) * 0.15, C(0x3f7a2a), 6); }
  // string lights: catenaries between the pergola posts (instanced glowing bulbs)
  const bulbs = [];
  const string = (a, b, sag, n) => { for (let i = 0; i <= n; i++) { const t = i / n; bulbs.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]); } };
  for (let k = 0; k < 4; k++) { const x0 = -14 + k * 7; string([x0, 3.3, 0], [x0 + 7, 3.3, 13], 0.6, 14); string([x0 + 7, 3.3, 0], [x0, 3.3, 13], 0.6, 14); }
  const bulbMat = U.nightGlow(U.stdMat({ color: 0xfff1cc, emissive: 0xffc36a, emissiveIntensity: 0.2, roughness: 0.3 }), { day: 0.2, dusk: 2.2, night: 3.4 });
  const bIM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), bulbMat, bulbs.length); const _m = new THREE.Matrix4();
  bulbs.forEach((p, i) => bIM.setMatrixAt(i, _m.makeTranslation(p[0], p[1], p[2]))); bIM.castShadow = false; D.add(bIM);
  const tlight = new THREE.PointLight(0xffc27a, 0, 18, 1.6); tlight.position.copy(kit.toWorld([0, 3, 6.5])); g.parent.add(tlight);
  // planters along the deck edge
  for (let x = -13; x <= 13; x += 3.25) { gb.pot.box(1.2, 0.55, 0.6, x, 0.25, 14.2, C(0xb0603f)); for (let k = 0; k < 4; k++) gb.leaf.sphere(0.28, x - 0.4 + k * 0.27, 1.0 + (k % 2) * 0.1, 14.2, C(k % 3 ? 0x4f7d2e : 0xd94f70), 7); kit.addCollider([x - 0.6, 0, 13.9], [x + 0.6, 0.8, 14.5]); }
  // people: host + two chatting at a terrace table + a seated instanced crowd
  const ch1 = U.figure(D, { x: -5 + 1.05, y: 0.25, z: 5 + 0.1, ry: -Math.PI / 2, outfit: 'dupatta', lookIndex: 9, pose: 'talk', name: 'Visitor' });
  const ch2 = U.figure(D, { x: -5 - 1.05, y: 0.25, z: 5 - 0.1, ry: Math.PI / 2, outfit: 'kurta', lookIndex: 24, pose: 'sit', name: 'Visitor' });
  const seats = []; tables.forEach((t, i) => { if (i < 4 || i === 5) return; for (const a of [0.3, 0.3 + Math.PI]) seats.push({ x: t.x + Math.sin(a) * (t.r + 0.45), z: t.z + Math.cos(a) * (t.r + 0.45), yaw: a + Math.PI }); });
  let crowd = null;
  if (kit.crowd && kit.crowd.createCrowd) { try { crowd = kit.crowd.createCrowd(THREE, { count: 9, bounds: { minX: -13, maxX: 13, minZ: 1.5, maxZ: 12 }, seats, seed: 'cafe', tier: kit.tier, y: 0.25 }); const obj = crowd && (crowd.mesh || crowd.group); if (obj) D.add(obj); } catch (e) { crowd = null; } }
  const add = (b, mat, opt) => { const m = b.mesh(mat, opt); if (m) g.add(m); return m; };
  add(gb.grass, U.vc('grass'), { cast: false }); add(gb.deck, U.vc('wood', { roughness: 0.8 }), { cast: false }); add(gb.wood, U.vc('wood')); add(gb.brass, U.vc('brass', { roughness: 0.25 }));
  add(gb.metal, U.vc('metal', { roughness: 0.45, metalness: 0.5 })); add(gb.fabric, U.vc('fabric')); add(gb.leaf, U.vc('grass', { roughness: 0.8 })); add(gb.pot, U.vc('plaster', { roughness: 0.6 })); add(gb.stone, U.vc('marble'));

  /* ---------------- order & sip */
  const cupGeo = new THREE.CylinderGeometry(0.05, 0.04, 0.09, 10); const cupMat = U.stdMat({ color: 0xf4efe4, roughness: 0.35 });
  const cup = new THREE.Mesh(cupGeo, cupMat); cup.visible = false; g.add(cup);
  const steamMat = U.stdMat({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, roughness: 1 });
  const steam = []; for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), steamMat); s.visible = false; g.add(s); steam.push(s); }
  let steamT = 0, degT = 0;
  const local = new THREE.Vector3();
  const nearestTable = () => { const c = sim.services.controls; const p = c && c.pos; if (!p) return tables[4]; kit.group.worldToLocal(local.copy(p)); let best = tables[4], bd = 1e9; for (const t of tables) { const d = Math.hypot(t.x - local.x, t.z - local.z); if (d < bd) { bd = d; best = t; } } return best; };
  const say = (text) => { if (barista.person && barista.person.speak) { try { barista.person.speak(text); return; } catch (e) { /* caption */ } } sim.bus.emit('caption', { text, speaker: 'Café host' }); };
  function order() {
    const ui = sim.services.ui; if (!ui || !ui.modal || typeof document === 'undefined') return;
    const body = document.createElement('div');
    body.innerHTML = '<p>What would you like? <span class="note">(simulated prices — nothing is charged)</span></p>' + MENU.map((m, i) => `<label style="display:block;margin:.25em 0"><input type="radio" name="cafe-item" value="${i}"${i === 0 ? ' checked' : ''}> ${m[0]} <span lang="ur" dir="rtl">${m[1]}</span> — Rs ${m[2]}</label>`).join('');
    ui.modal({ title: '☕ Chai Café — order', body, actions: [{ label: 'Not now', value: null }, { label: 'Order', value: (box) => +((box.querySelector('input[name=cafe-item]:checked') || {}).value || 0) }] }).then((i) => {
      if (i == null) return; const item = MENU[i];
      say(`One ${item[0]}, coming right up. Please have a seat.`);
      const t = tables.length > 4 ? nearestTable() : tables[0]; cup.position.set(t.x + 0.15, (t.y || 0) + 0.81 + 0.045, t.z); cup.visible = true; steamT = 25;
      // short "sip" animation: the cup lifts and tilts twice
      let k = 0; const t0 = performance.now(); const anim = () => { const s = (performance.now() - t0) / 1000; if (s > 3.2) { cup.position.y = (t.y || 0) + 0.855; cup.rotation.z = 0; return; } const ph = Math.sin(Math.min(1, (s % 1.6) / 1.6) * Math.PI); cup.position.y = (t.y || 0) + 0.855 + ph * 0.25; cup.rotation.z = ph * 0.6; k++; requestAnimationFrame(anim); };
      setTimeout(anim, 1200);
      sim.bus.emit('activity:done', { id: 'cafe:order', zone: id, item: item[0] });
      ui.toast && ui.toast(`☕ ${item[0]} — enjoy! Try the “mindful tea moment” at the terrace sign (E).`);
    });
  }
  function mindful() {
    breathingPacer(sim, { id: 'cafe:mindful', zone: id, why: 'tea', title: '🍵 Mindful tea moment (60 s)', intro: 'Hold your cup. Notice its warmth, the aroma, the first sip. Breathe in as the circle grows, out as it shrinks.', cues: [{ at: 15, text: 'Notice the warmth of the cup in your hands.' }, { at: 30, text: 'Breathe in the aroma — cardamom, ginger, milk.' }, { at: 45, text: 'Take a slow sip. Notice the taste.' }], onCue: (text) => sim.bus.emit('caption', { text, speaker: 'Mindful tea' }) });
  }
  kit.addInteractable({ id: 'order', pos: [-1.5, 1.3, CZ + 1.2], radius: 3.2, label: 'Café counter — order & sip', onUse: order });
  kit.addInteractable({ id: 'mindful', pos: [0, 1.3, 4], radius: 3.4, label: 'Mindful tea moment (60 s)', onUse: mindful });
  { gb.wood && null; const sp = new GB(); sp.box(0.1, 1.2, 0.1, 1.6, 0.25, 2.6, C(PAL.woodDark)); const m = sp.mesh(U.vc('wood')); if (m) g.add(m); lab('🍵 Mindful tea moment\n60-second guided pause · press E', 1.6, 1.75, 2.65, 0, { size: 0.12, maxWidth: 1.6, bg: 'rgba(15,118,110,0.95)' }); }
  kit.anchor('inside', [0, 1.6, -8]); kit.anchor('exhibit', [-1.5, 1.6, CZ + 1]);
  updaters.push((dt, t) => {
    if (kit.util.motionOK()) for (const f of fans) f.rotation.y += dt * 3.2;
    degT += dt; steamT = Math.max(0, steamT - dt);
    steam.forEach((s, i) => { const u = ((t * 0.5 + i / steam.length) % 1); s.visible = steamT > 0 && cup.visible; if (!s.visible) return; s.position.set(cup.position.x + Math.sin(t + i) * 0.03, cup.position.y + 0.06 + u * 0.35, cup.position.z + Math.cos(t * 1.3 + i) * 0.03); s.scale.setScalar(0.6 + u * 1.4); });
  });
  const setTimeOfDay = (tod) => { tlight.intensity = tod === 'night' ? 14 : tod === 'dusk' ? 7 : 0; };
  setTimeOfDay((sim.state && sim.state.timeOfDay) || 'day');
  void ch1; void ch2; void rng; void noteHTML;
  return { update(dt, t) { for (const u of updaters) u(dt, t); if (crowd && crowd.update) crowd.update(dt, t); }, setTimeOfDay, dispose() { if (crowd && crowd.dispose) crowd.dispose(); crowd = null; if (tlight.parent) tlight.parent.remove(tlight); cupGeo.dispose(); } };
}

module.exports = { build, MENU };
