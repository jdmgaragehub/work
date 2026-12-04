'use strict';
/**
 * Exit Gate (B4, WS3.1) — zone 'exitgate' on the east side of the perimeter wall. Local coords: +Z = street (east).
 * Brick exit arch with an exit lane and boom barrier, a pedestrian wicket with a turnstile, chhatri towers, trilingual
 * signs, lanterns, and the sign-out pavilion with a farewell host. Leaving (walking out through the arch, or E at the
 * sign-out desk) runs sim.services.gate.checkOut: confirm → Save reminder (never auto-saves) → session summary &
 * certificate link → the player is placed outside on the east-road sidewalk. Emits 'gate:checkout'.
 */
const { createGateFlow, gateParts, toLocal } = require('../gatehouse.js');

function build(kit) {
  const { THREE, sim } = kit; const U = kit.util; const PAL = U.PAL; const GB = U.GeoBuilder; const C = (h) => new THREE.Color(h);
  const g = kit.group, D = kit.detail; const updaters = [];
  const gate = sim.services.gate || (sim.services.gate = createGateFlow(sim));
  const gb = { brick: new GB({ uvScale: 0.5 }), stone: new GB({ uvScale: 0.5 }), metal: new GB(), pave: new GB({ uvScale: 0.35 }), terr: new GB({ uvScale: 0.25 }), wood: new GB(), plaster: new GB(), jaali: new GB({ uvScale: 0.7 }), ajrak: new GB(), grass: new GB({ uvScale: 0.3 }) };
  const parts = gateParts(kit, gb);
  const WZ = 14, HS = 18;
  const lab = (text, x, y, z, ry, o) => { const m = kit.label3d(text, Object.assign({ size: 0.3, maxWidth: 6 }, o || {})); m.position.set(x, y, z); m.rotation.y = ry || 0; g.add(m); return m; };

  // ground
  gb.pave.box(HS * 2, 0.06, HS * 2, 0, -0.05, 0, C(0xd9c3a3));
  gb.terr.box(6.8, 0.012, HS * 2, 0, 0.012, 0, C(0xcfc6b6));
  for (const sx of [-1, 1]) gb.brick.box(0.3, 0.14, HS * 2, sx * 3.55, -0.04, 0, C(PAL.brickDark));
  // arch + towers
  const DEP = 4, top = 7.6;
  parts.archWall(-7, 7, WZ, DEP, top, [{ x0: -3.4, x1: 3.4, spring: 4.2, rise: 2.4 }, { x0: 4.3, x1: 6.7, spring: 2.5, rise: 1.3 }]);
  for (const [x0, x1, y] of [[-3.4, 3.4, 6.65], [4.3, 6.7, 3.85]]) gb.plaster.box(x1 - x0, 0.1, DEP - 0.1, (x0 + x1) / 2, y, WZ, C(0xf3ece0));
  for (let x = -6.6; x <= 6.6; x += 1.32) { gb.brick.box(0.45, 0.9, DEP, x, top, WZ, C(0xffffff)); gb.stone.cone(0.3, 0.45, x, top + 0.9, WZ, C(0xe2c9a0), 4); }
  for (const sx of [-1, 1]) {
    const tx = sx * 9;
    gb.brick.box(4, 9.2, 4.6, tx, 0, WZ, C(0xffffff)); kit.addCollider([tx - 2, 0, WZ - 2.3], [tx + 2, 3.5, WZ + 2.3]);
    for (let k = 0; k < 3; k++) gb.stone.box(4.2, 0.16, 4.8, tx, 2.4 + k * 2.4, WZ, C(0xe2c9a0));
    for (const sz of [-1, 1]) { gb.jaali.box(1.2, 1.5, 0.06, tx, 4.4, WZ + sz * 2.33, C(0xffffff)); gb.ajrak.quad([tx - 0.7, 2.6, WZ + sz * 2.38], [tx + 0.7, 2.6, WZ + sz * 2.38], [tx + 0.7, 7.0, WZ + sz * 2.38], [tx - 0.7, 7.0, WZ + sz * 2.38], 0xffffff, [[0, 0], [1.4, 0], [1.4, 4.4], [0, 4.4]]); }
    parts.chhatri(tx, 9.2, WZ, 1.1);
    const a = [sx * 11, WZ - 0.2], b = [sx * 18.4, 13.2]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ry = Math.atan2(b[1] - a[1], b[0] - a[0]);
    gb.brick.box(L, 3.3, 0.5, (a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, C(0xffffff), -ry); gb.stone.box(L, 0.14, 0.68, (a[0] + b[0]) / 2, 3.3, (a[1] + b[1]) / 2, C(PAL.plaster), -ry);
    kit.addLineCollider(a[0], a[1], b[0], b[1], 0.6, 3.4);
  }
  const EXIT = 'EXIT · خروجی راستہ · ٻاهر نڪرڻ جو رستو\nThank you for visiting IIBS — please sign out · Simulated institution';
  gb.stone.box(9.4, 1.3, 0.2, 0, 6.95, WZ - DEP / 2 - 0.05, C(0xe8dcc4)); gb.stone.box(9.4, 1.3, 0.2, 0, 6.95, WZ + DEP / 2 + 0.05, C(0xe8dcc4));
  lab(EXIT, 0, 7.6, WZ - DEP / 2 - 0.17, Math.PI, { size: 0.3, maxWidth: 9, bg: 'rgba(143,29,44,0.96)', border: '#f3e7cf' });
  lab('IIBS · Exit only · صرف باہر جانے کا راستہ\nVisitors enter at the Main Gate (south)', 0, 7.6, WZ + DEP / 2 + 0.17, 0, { size: 0.3, maxWidth: 9, bg: 'rgba(38,52,107,0.96)' });
  for (const sz of [-1, 1]) for (const x of [-4.4, 3.85, 7.2]) parts.lantern(x, 3.7, WZ + sz * (DEP / 2 + 0.35));
  const turn = parts.turnstile(5.0, WZ, 1.6, -1); kit.addCollider([6.65, 0, WZ - 0.6], [7, 1.1, WZ + 0.6]);
  const bar = parts.barrier(3.2, WZ - 3.2, 3.1, -1);

  // sign-out pavilion (north side of the exit lane, i.e. local −x)
  const PX0 = -16, PX1 = -6, PZ0 = -12, PZ1 = 2, PH = 4.4;
  gb.terr.box(PX1 - PX0, 0.1, PZ1 - PZ0, (PX0 + PX1) / 2, -0.02, (PZ0 + PZ1) / 2, C(0xffffff));
  for (const [x, z] of [[PX0, PZ0], [PX1, PZ0], [PX0, PZ1], [PX1, PZ1], [PX1, (PZ0 + PZ1) / 2], [PX0, (PZ0 + PZ1) / 2]]) { gb.stone.cyl(0.22, 0.28, PH, x, 0, z, C(0xf3ece0), 12); kit.addCollider([x - 0.3, 0, z - 0.3], [x + 0.3, 3, z + 0.3]); }
  gb.stone.box(PX1 - PX0 + 1.4, 0.3, PZ1 - PZ0 + 1.4, (PX0 + PX1) / 2, PH, (PZ0 + PZ1) / 2, C(0xe8dcc4)); gb.brick.box(PX1 - PX0 + 1.4, 0.6, 0.3, (PX0 + PX1) / 2, PH + 0.3, PZ0 - 0.55, C(PAL.brickDark));
  gb.brick.box(0.4, PH, PZ1 - PZ0, PX0, 0, (PZ0 + PZ1) / 2, C(0xffffff)); kit.addCollider([PX0 - 0.25, 0, PZ0], [PX0 + 0.25, 3.5, PZ1]);
  gb.jaali.box(0.08, 2.2, PZ1 - PZ0 - 1, PX0 + 0.25, 1.2, (PZ0 + PZ1) / 2, C(0xffffff));
  const DX = -12, DZ = -5;
  gb.wood.box(0.75, 1.05, 3.4, DX, 0, DZ, C(PAL.woodDark)); gb.stone.box(0.9, 0.07, 3.5, DX, 1.05, DZ, C(0xefe9de)); gb.stone.box(0.06, 0.9, 3.2, DX + 0.39, 0.08, DZ, C(PAL.saffron));
  gb.metal.box(0.32, 0.03, 0.45, DX + 0.05, 1.1, DZ - 0.8, C(0xf5f0e6)); gb.metal.cyl(0.03, 0.03, 0.15, DX, 1.1, DZ + 0.6, C(0x26346b), 8);
  kit.addCollider([DX - 0.4, 0, DZ - 1.8], [DX + 0.45, 1.1, DZ + 1.8]);
  lab('Sign-out · رخصتی اندراج · روانگي\nThank you for your visit — شکریہ', PX0 + 0.3, 3.1, DZ, Math.PI / 2, { size: 0.24, maxWidth: 5, bg: 'rgba(38,52,107,0.95)' });
  const host = U.figure(D, { x: DX - 1.1, z: DZ, ry: Math.PI / 2, outfit: 'kurta', lookIndex: 17, pose: 'idle', name: 'Farewell host' });
  for (const z of [PZ0 + 1.5, PZ1 - 1.5]) { gb.wood.box(0.6, 0.08, 2.4, -8, 0.44, z, C(PAL.wood)); for (const sz of [-1, 1]) gb.metal.box(0.5, 0.44, 0.06, -8, 0, z + sz * 1.0, C(PAL.metal)); kit.addCollider([-8.35, 0, z - 1.25], [-7.65, 0.9, z + 1.25]); }
  // lawn + planters south of the lane
  gb.grass.box(10, 0.08, 12, 11, -0.02, -6, C(0x6f8f45));
  for (const [x, z] of [[8, -12], [14, -12], [8, 0], [14, 0]]) { gb.brick.cyl(0.5, 0.4, 0.7, x, 0, z, C(0x9a5a3a), 12); gb.grass.sphere(0.7, x, 1.15, z, C(0x3f6b2a), 10, 1.1); kit.addCollider([x - 0.5, 0, z - 0.5], [x + 0.5, 1, z + 0.5]); }

  const add = (b, mat, opt) => { const m = b.mesh(mat, opt); if (m) g.add(m); return m; };
  add(gb.pave, U.vc('tiles'), { cast: false }); add(gb.terr, U.vc('terrazzo'), { cast: false }); add(gb.brick, U.vc('brick')); add(gb.stone, U.vc('sandstone', { roughness: 0.6 }));
  add(gb.metal, U.vc('metal', { roughness: 0.4, metalness: 0.6 })); add(gb.wood, U.vc('wood')); add(gb.plaster, U.vc('plaster')); add(gb.jaali, U.vc('jaali'));
  add(gb.ajrak, U.vc('ajrak', { side: THREE.DoubleSide })); add(gb.grass, U.vc('grass'), { cast: false });
  parts.finish();

  /* ---------------- the exit flow */
  const outside = () => {
    const p = kit.toWorld([2, 0.18 + 1.65, 35]); // east-road sidewalk, just outside the forecourt
    const c = sim.services.controls; const yaw = kit.worldYaw(Math.PI) ; // face the road (local +Z)
    if (c && c.teleport) c.teleport({ pos: [p.x, p.y, p.z], yaw }); else kit.teleportLocal([2, 1.83, 35], Math.PI);
    if (sim.services.areas) sim.services.areas.set('district');
  };
  const back = () => kit.teleportLocal([0, 1.65, WZ - 5], 0); // inside the arch, facing the campus
  let running = false;
  async function leave(via) {
    if (running || gate.busy) return; running = true;
    try { const ok = await gate.checkOut({ outside }); if (!ok && via === 'walk') back(); } finally { running = false; }
  }
  kit.anchor('inside', [-10, 1.6, -5]); kit.anchor('exhibit', [0, 2, WZ]);
  kit.addInteractable({ id: 'signout', pos: [DX + 1.2, 1.3, DZ], radius: 3.2, label: 'Sign-out desk — leave the grounds', onUse: () => leave('desk') });
  kit.addInteractable({ id: 'turnstile', pos: [5.5, 1.2, WZ - 1.5], radius: 2.6, label: 'Exit turnstile — sign out and leave', onUse: () => leave('desk') });
  kit.addInteractable({ id: 'host', pos: [DX - 1.1, 1.6, DZ], radius: 2.6, label: 'Say goodbye', onUse: () => farewell(true) });

  const local = new THREE.Vector3(), prev = new THREE.Vector3(); let havePrev = false, clock = 0, saidBye = -1e9, toldIn = -1e9;
  function farewell(force) {
    if (!force && clock - saidBye < 60) return; saidBye = clock;
    const text = 'Host: Khuda hafiz! Before you go, the desk can sign you out — and remember to save if you want to continue later.';
    if (host.person && host.person.speak) { try { host.person.speak(text.replace(/^[^:]+:\s*/, '')); if (host.person.setPose) { host.person.setPose('wave'); setTimeout(() => { try { host.person.setPose('idle'); } catch (e) { /* gone */ } }, 2500); } return; } catch (e) { /* caption */ } }
    sim.bus.emit('caption', { text, speaker: 'Farewell host' });
  }
  const playerPos = () => { const c = sim.services.controls; return c && c.pos ? c.pos : (kit.engine && kit.engine.camera ? kit.engine.camera.position : null); };
  let barT = 0;
  updaters.push((dt) => {
    clock += dt; const p = playerPos(); if (!p) return; toLocal(kit, p, local);
    if (Math.hypot(local.x - DX, local.z - DZ) < 6) farewell(false);
    if (havePrev && local.distanceTo(prev) < 3 && prev.z < WZ - 0.9 && local.z >= WZ - 0.9 && Math.abs(local.x) < 7) { if (local.x > 4) turn.push(); leave('walk'); }
    if (havePrev && local.distanceTo(prev) < 3 && prev.z > WZ + 0.9 && local.z <= WZ + 0.9 && Math.abs(local.x) < 7 && clock - toldIn > 20) { toldIn = clock; const t = sim.services.ui && sim.services.ui.toast; if (t) t('This is the Exit Gate — visitors check in at the Main Gate on the south side. You may still walk in.'); }
    prev.copy(local); havePrev = true;
    barT += dt; let car = false; const tr = sim.services.traffic; const vs = tr && (tr.vehicles || (tr.list && tr.list()));
    if (Array.isArray(vs)) for (const v of vs) { const vp = v && (v.pos || v.position); if (!vp) continue; const q = toLocal(kit, vp.isVector3 ? vp : new THREE.Vector3(vp.x, vp.y || 0, vp.z)); if (Math.abs(q.x) < 4 && q.z < WZ + 2 && q.z > WZ - 12) car = true; }
    else car = (barT % 36) > 10 && (barT % 36) < 17;
    bar.setOpen(car); bar.update(dt); turn.update(dt);
  });
  const setTimeOfDay = (tod) => parts.setNight(tod); setTimeOfDay((sim.state && sim.state.timeOfDay) || 'day');
  return { alwaysUpdate: true, update(dt, t) { for (const u of updaters) u(dt, t); }, setTimeOfDay, leave, dispose() { for (const L of parts.lights) if (L.parent) L.parent.remove(L); } };
}

module.exports = { build };
