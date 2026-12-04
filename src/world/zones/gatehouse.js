'use strict';
/**
 * Main Gate & Reception (B4, WS3.1) — zone 'gatehouse' at the south of the perimeter wall. Local coords: +Z = street.
 * The wall line crosses the footprint at local z ≈ 14. A grand brick archway (vehicle arch + two pedestrian arches
 * with turnstiles), jaali attic, chhatri-crowned towers, ajrak banners, lanterns, finials and the trilingual sign;
 * animated boom barriers on the vehicle lane; a guard cabin with a guard who greets the player (captioned);
 * the Reception hall with the check-in desk and a receptionist; a small garden with flags of the (fictional) institute.
 * Check-in: walking in through a turnstile, or E at the turnstile / desk (sim.services.gate.checkIn — never blocking).
 */
const { createGateFlow, gateParts, toLocal } = require('../gatehouse.js');

function build(kit) {
  const { THREE, sim, act } = kit; const U = kit.util; const PAL = U.PAL; const GB = U.GeoBuilder; const C = (h) => new THREE.Color(h);
  const g = kit.group, D = kit.detail; const updaters = []; const offs = [];
  const gate = sim.services.gate || (sim.services.gate = createGateFlow(sim));
  const gb = { brick: new GB({ uvScale: 0.5 }), stone: new GB({ uvScale: 0.5 }), metal: new GB(), pave: new GB({ uvScale: 0.35 }), terr: new GB({ uvScale: 0.25 }), wood: new GB(), plaster: new GB(), jaali: new GB({ uvScale: 0.7 }), ajrak: new GB(), glass: new GB(), grass: new GB({ uvScale: 0.3 }), fabric: new GB() };
  const parts = gateParts(kit, gb);
  const WZ = 14; // wall line (local z)
  const lab = (text, x, y, z, ry, o) => { const m = kit.label3d(text, Object.assign({ size: 0.3, maxWidth: 6 }, o || {})); m.position.set(x, y, z); m.rotation.y = ry || 0; g.add(m); return m; };

  /* ---------------- ground */
  gb.pave.box(48, 0.06, 48, 0, -0.05, 0, C(0xd9c3a3));
  gb.terr.box(7.2, 0.012, 48, 0, 0.012, 0, C(0xcfc6b6)); // avenue / vehicle lane
  for (let z = -22; z < 23; z += 3) { gb.pave.box(7.4, 0.004, 0.12, 0, 0.02, z, C(PAL.brickDark)); }
  for (const sx of [-1, 1]) gb.brick.box(0.3, 0.14, 48, sx * 3.75, -0.04, 0, C(PAL.brickDark));
  gb.metal.box(7, 0.012, 0.25, 0, 0.021, WZ + 4.5, C(0xf4f1e8)); // stop line outside the barrier

  /* ---------------- the grand archway (x −13…13, depth 5 centred on the wall line) */
  const DEP = 5, top = 9.4;
  parts.archWall(-9, 9, WZ, DEP, top, [
    { x0: -3.6, x1: 3.6, spring: 4.6, rise: 2.7 },
    { x0: -8.8, x1: -6.2, spring: 2.6, rise: 1.5 }, { x0: 6.2, x1: 8.8, spring: 2.6, rise: 1.5 },
  ]);
  // through-passage soffits + floors (the opening ceilings)
  for (const [x0, x1, y] of [[-3.6, 3.6, 7.3], [-8.8, -6.2, 4.1], [6.2, 8.8, 4.1]]) gb.plaster.box(x1 - x0, 0.1, DEP - 0.1, (x0 + x1) / 2, y, WZ, C(0xf3ece0));
  // towers
  for (const sx of [-1, 1]) {
    const tx = sx * 11;
    gb.brick.box(4, 11.5, 5.6, tx, 0, WZ, C(0xffffff)); kit.addCollider([tx - 2, 0, WZ - 2.8], [tx + 2, 3.5, WZ + 2.8]);
    for (let k = 0; k < 4; k++) gb.stone.box(4.2, 0.18, 5.8, tx, 2.2 + k * 2.6, WZ, C(0xe2c9a0));
    for (const sz of [-1, 1]) { // niches + jaali windows
      gb.metal.box(1.5, 2.4, 0.08, tx, 1.0, WZ + sz * 2.84, C(0x3a2a20)); gb.jaali.box(1.3, 1.6, 0.06, tx, 5.6, WZ + sz * 2.84, C(0xffffff)); gb.stone.box(1.7, 0.16, 0.2, tx, 7.25, WZ + sz * 2.86, C(0xe2c9a0));
      gb.ajrak.quad([tx - 0.8, 3.6, WZ + sz * 2.9], [tx + 0.8, 3.6, WZ + sz * 2.9], [tx + 0.8, 9.0, WZ + sz * 2.9], [tx - 0.8, 9.0, WZ + sz * 2.9], 0xffffff, sz > 0 ? [[0, 0], [1.6, 0], [1.6, 5.4], [0, 5.4]] : null);
      gb.metal.rod([tx - 0.9, 9.05, WZ + sz * 2.95], [tx + 0.9, 9.05, WZ + sz * 2.95], 0.035, C(PAL.saffron));
    }
    for (const [cx, cz] of [[-1.6, -2.4], [1.6, -2.4], [-1.6, 2.4], [1.6, 2.4]]) gb.stone.cone(0.22, 0.9, tx + cx, 11.5, WZ + cz, C(PAL.saffron), 6);
    parts.chhatri(tx, 11.5, WZ, 1.25);
  }
  // attic: jaali gallery + merlons above the central section
  gb.brick.box(18, 0.4, DEP, 0, top, WZ, C(PAL.brickDark));
  for (let x = -8.4; x <= 8.4; x += 1.4) { gb.brick.box(0.5, 1.1, DEP, x, top + 0.4, WZ, C(0xffffff)); gb.stone.cone(0.32, 0.5, x, top + 1.5, WZ, C(0xe2c9a0), 4); }
  for (const sz of [-1, 1]) gb.jaali.box(17, 0.9, 0.08, 0, top + 0.45, WZ + sz * (DEP / 2 - 0.3), C(0xffffff));
  parts.chhatri(0, top + 0.4, WZ, 1.0);
  // sign band (front = street, back = campus), trilingual
  const SIGN = 'Indus Institute of Behavioural Sciences — Simulated Institution\nانڈس انسٹیٹیوٹ آف بیہیویئرل سائنسز — فرضی ادارہ\nسنڌو انسٽيٽيوٽ آف بيهيويئرل سائنسز — فرضي ادارو';
  gb.stone.box(13, 1.75, 0.22, 0, 7.55, WZ + DEP / 2 + 0.05, C(0xe8dcc4)); gb.stone.box(13, 1.75, 0.22, 0, 7.55, WZ - DEP / 2 - 0.05, C(0xe8dcc4));
  lab(SIGN, 0, 8.42, WZ + DEP / 2 + 0.18, 0, { size: 0.36, maxWidth: 12.4, bg: 'rgba(38,52,107,0.96)', border: '#e39b2d' });
  lab(SIGN, 0, 8.42, WZ - DEP / 2 - 0.18, Math.PI, { size: 0.36, maxWidth: 12.4, bg: 'rgba(38,52,107,0.96)', border: '#e39b2d' });
  lab('ENTRY · داخلہ · داخلا\nPedestrians · Visitors check in', -7.5, 3.35, WZ + DEP / 2 + 0.12, 0, { size: 0.15, maxWidth: 2.4, bg: 'rgba(15,118,110,0.95)' });
  lab('ENTRY · داخلہ · داخلا\nPedestrians · Visitors check in', 7.5, 3.35, WZ + DEP / 2 + 0.12, 0, { size: 0.15, maxWidth: 2.4, bg: 'rgba(15,118,110,0.95)' });
  // lanterns flanking every arch (front and back)
  for (const sz of [-1, 1]) for (const x of [-5, 5, -9.3, 9.3]) parts.lantern(x, 3.9, WZ + sz * (DEP / 2 + 0.35));
  // wall stubs from the towers to the perimeter wall ends (the wall circle crosses x = ±24 at local z ≈ 12.8)
  for (const sx of [-1, 1]) {
    const a = [sx * 13, WZ - 0.2], b = [sx * 24.4, 12.6]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ry = Math.atan2(b[1] - a[1], b[0] - a[0]);
    gb.brick.box(L, 3.3, 0.5, (a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, C(0xffffff), -ry); gb.stone.box(L, 0.14, 0.68, (a[0] + b[0]) / 2, 3.3, (a[1] + b[1]) / 2, C(PAL.plaster), -ry);
    kit.addLineCollider(a[0], a[1], b[0], b[1], 0.6, 3.4);
  }
  // turnstiles in the pedestrian arches + barriers on the vehicle lane
  const turn = [parts.turnstile(-7.2, WZ, 1.6, 1), parts.turnstile(7.2, WZ, 1.6, -1)];
  kit.addCollider([-9, 0, WZ - 0.6], [-8.75, 1.1, WZ + 0.6]); kit.addCollider([8.75, 0, WZ - 0.6], [9, 1.1, WZ + 0.6]);
  const barIn = parts.barrier(3.4, WZ + 3.6, 3.3, -1), barOut = parts.barrier(-3.4, WZ - 3.6, 3.3, 1);

  /* ---------------- guard cabin (outside, east of the arch) */
  {
    const x0 = 14.5, x1 = 19, z0 = 15.6, z1 = 19.6;
    gb.plaster.box(x1 - x0, 0.9, z1 - z0, (x0 + x1) / 2, 0, (z0 + z1) / 2, C(0xe8dcc4));
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) gb.brick.box(0.3, 2.6, 0.3, cx, 0, cz, C(PAL.brickDark));
    gb.glass.box(x1 - x0 - 0.3, 1.5, 0.05, (x0 + x1) / 2, 0.95, z1, 0xffffff); gb.glass.box(0.05, 1.5, z1 - z0 - 0.3, x0, 0.95, (z0 + z1) / 2 - 0.6, 0xffffff); gb.glass.box(x1 - x0 - 0.3, 1.5, 0.05, (x0 + x1) / 2, 0.95, z0, 0xffffff);
    gb.plaster.box(0.1, 1.6, z1 - z0, x1, 0.9, (z0 + z1) / 2, C(0xe8dcc4));
    gb.stone.box(x1 - x0 + 1.4, 0.22, z1 - z0 + 1.4, (x0 + x1) / 2, 2.6, (z0 + z1) / 2, C(0xe2c9a0)); gb.brick.box(x1 - x0 + 1.2, 0.4, z1 - z0 + 1.2, (x0 + x1) / 2, 2.82, (z0 + z1) / 2, C(PAL.brickDark));
    gb.wood.box(1.4, 0.75, 0.6, (x0 + x1) / 2 + 0.6, 0, z0 + 0.6, C(PAL.wood)); gb.metal.box(0.5, 0.35, 0.05, (x0 + x1) / 2 + 0.6, 0.78, z0 + 0.5, C(0x1f2937));
    kit.addCollider([x0 - 0.15, 0, z0 - 0.15], [x1 + 0.15, 3, z1 + 0.15]);
    lab('SECURITY · سیکیورٹی · حفاظت', (x0 + x1) / 2, 2.35, z1 + 0.72, 0, { size: 0.16, maxWidth: 3.6, bg: 'rgba(143,29,44,0.95)' });
  }
  const guard = U.figure(D, { x: 13.6, z: 17.4, ry: -0.35, outfit: 'waistcoat', lookIndex: 11, pose: 'idle', name: 'Gate guard' });

  /* ---------------- Reception hall (west of the avenue, open colonnade facing the avenue) */
  const RX0 = -22, RX1 = -7, RZ0 = -19, RZ1 = 3, RH = 5.2;
  gb.terr.box(RX1 - RX0, 0.1, RZ1 - RZ0, (RX0 + RX1) / 2, -0.02, (RZ0 + RZ1) / 2, C(0xffffff));
  gb.brick.box(0.45, RH, RZ1 - RZ0, RX0, 0, (RZ0 + RZ1) / 2, C(0xffffff)); kit.addCollider([RX0 - 0.25, 0, RZ0], [RX0 + 0.25, 3.5, RZ1]);
  for (const zz of [RZ0, RZ1]) {
    for (let x = RX0; x < RX1 - 0.1; x += 3) { gb.brick.box(1.0, RH, 0.45, x + 0.5, 0, zz, C(0xffffff)); gb.jaali.box(2.0, 2.4, 0.1, x + 2, 1.2, zz, C(0xffffff)); gb.brick.box(2.0, 1.2, 0.45, x + 2, 0, zz, C(0xffffff)); gb.brick.box(2.0, RH - 3.6, 0.45, x + 2, 3.6, zz, C(0xffffff)); }
    kit.addCollider([RX0, 0, zz - 0.25], [RX1, 3.5, zz + 0.25]);
  }
  for (let z = RZ0 + 2; z < RZ1; z += 4) { gb.stone.cyl(0.24, 0.3, RH, RX1, 0, z, C(0xf3ece0), 14); gb.stone.box(0.7, 0.3, 0.7, RX1, 0, z, C(0xe2c9a0)); kit.addCollider([RX1 - 0.3, 0, z - 0.3], [RX1 + 0.3, 3, z + 0.3]); }
  gb.stone.box(RX1 - RX0 + 1.6, 0.32, RZ1 - RZ0 + 1.2, (RX0 + RX1) / 2 + 0.4, RH, (RZ0 + RZ1) / 2, C(0xe8dcc4));
  gb.brick.box(RX1 - RX0 + 1.6, 0.8, 0.3, (RX0 + RX1) / 2 + 0.4, RH + 0.3, RZ1 + 0.45, C(PAL.brickDark)); gb.brick.box(RX1 - RX0 + 1.6, 0.8, 0.3, (RX0 + RX1) / 2 + 0.4, RH + 0.3, RZ0 - 0.45, C(PAL.brickDark));
  gb.ajrak.quad([RX1 + 1.2, RH - 0.75, RZ0], [RX1 + 1.2, RH - 0.75, RZ1], [RX1 + 1.2, RH - 0.05, RZ1], [RX1 + 1.2, RH - 0.05, RZ0], 0xffffff, [[0, 0], [22, 0], [22, 0.7], [0, 0.7]]);
  // check-in desk (curved, three segments) + backdrop
  const DX = -16.5, DZ = -8;
  for (let k = -1; k <= 1; k++) { const a = Math.abs(k) * 0.42; gb.wood.box(0.7, 1.05, 2.0, DX - a, 0, DZ + k * 1.95, C(PAL.woodDark), -k * 0.35); gb.stone.box(0.85, 0.07, 2.1, DX - a, 1.05, DZ + k * 1.95, C(0xefe9de), -k * 0.35); gb.stone.box(0.06, 0.9, 1.9, DX - a + 0.37, 0.08, DZ + k * 1.95, C(PAL.saffron), -k * 0.35); }
  for (let k = -1; k <= 1; k++) { gb.metal.box(0.05, 0.35, 0.45, DX - 0.25, 1.12, DZ + k * 1.9, C(0x1f2937)); }
  kit.addCollider([DX - 0.6, 0, DZ - 3.1], [DX + 1.1, 1.1, DZ + 3.1]);
  gb.wood.box(0.15, 3.2, 7.5, RX0 + 0.35, 0.8, DZ, C(PAL.wood));
  lab('Reception · استقبالیہ · استقباليه\nCheck in here — Student · Instructor · Visitor', RX0 + 0.5, 3.0, DZ, Math.PI / 2, { size: 0.26, maxWidth: 6.5, bg: 'rgba(38,52,107,0.95)' });
  const recep = U.figure(D, { x: DX - 1.3, z: DZ, ry: Math.PI / 2, outfit: 'dupatta', lookIndex: 4, pose: 'idle', name: 'Receptionist' });
  // waiting benches, plants, ceiling lights, info screen, map board
  for (let k = 0; k < 3; k++) { const z = RZ0 + 3 + k * 2.2; gb.wood.box(3, 0.08, 0.6, -11.5, 0.44, z, C(PAL.wood)); gb.wood.box(3, 0.5, 0.08, -11.5, 0.5, z - 0.28, C(PAL.wood)); for (const sx of [-1.3, 1.3]) gb.metal.box(0.06, 0.44, 0.5, -11.5 + sx, 0, z, C(PAL.metal)); kit.addCollider([-13, 0, z - 0.35], [-10, 0.9, z + 0.35]); }
  for (const [x, z] of [[-8.2, RZ0 + 1.2], [-8.2, RZ1 - 1.2], [-21, RZ0 + 1.2], [-21, RZ1 - 1.2]]) { gb.brick.cyl(0.42, 0.34, 0.7, x, 0, z, C(0x9a5a3a), 12); gb.grass.sphere(0.65, x, 1.15, z, C(0x3f6b2a), 10, 1.2); kit.addCollider([x - 0.45, 0, z - 0.45], [x + 0.45, 1, z + 0.45]); }
  const lights = new GB(); for (let z = RZ0 + 3; z < RZ1 - 1; z += 4) lights.box(6, 0.06, 0.4, (RX0 + RX1) / 2, RH - 0.15, z, C(0xffffff));
  const lm = lights.mesh(U.nightGlow(U.stdMat({ color: 0xfff2dc, emissive: 0xffd9a0, emissiveIntensity: 0.4 }), { day: 0.4, dusk: 1.3, night: 2.2 }), { cast: false }); if (lm) g.add(lm);
  const mapTex = U.canvasTex(512, 512, (c, W) => {
    c.fillStyle = '#f3e7cf'; c.fillRect(0, 0, W, W); c.strokeStyle = '#8f1d2c'; c.lineWidth = 10; c.strokeRect(5, 5, W - 10, W - 10);
    const S = W / 560, cx = W / 2, cy = W / 2 - 20; c.fillStyle = '#c9d6a8'; c.beginPath(); c.arc(cx, cy, 240 * S, 0, 7); c.fill(); c.strokeStyle = '#8a4630'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#e6dccb'; c.fillRect(cx - 30 * S, cy - 30 * S, 60 * S, 60 * S);
    for (const id of kit.layout.ORDER.concat(kit.layout.V2_ORDER || [])) { const Z = kit.layout.ZONES[id]; const sz = Z.size * S; c.fillStyle = (kit.layout.V2_ORDER || []).includes(id) ? '#0f766e' : '#b0603f'; c.fillRect(cx + Z.center[0] * S - sz / 2, cy + Z.center[2] * S - sz / 2, sz, sz); }
    c.fillStyle = '#26346b'; c.font = '700 22px sans-serif'; c.textAlign = 'center'; c.fillText('IIBS CAMPUS MAP · Simulated institution', cx, 36); c.font = '600 16px sans-serif';
    c.fillText('▲ Main Gate (you are here)', cx, cy + 250 * S + 18); c.fillText('Exit Gate ▶', W - 70, cy - 8); c.fillText('Café', cx + 120 * S, cy + 145 * S - 24); c.fillText('Pavilion', cx + 150 * S, cy - 120 * S - 30); c.fillText('Reading Garden', cx - 120 * S, cy + 160 * S - 24); c.fillText('Forest Garden', cx - 165 * S, cy + 40 * S);
  });
  if (mapTex) { const b = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), U.basicMat({ map: mapTex, toneMapped: false })); b.position.set(-7.5, 1.7, RZ1 + 1.6); g.add(b); gb.wood.box(2.5, 2.6, 0.12, -7.5, 0.45, RZ1 + 1.52, C(PAL.woodDark)); kit.addCollider([-8.8, 0, RZ1 + 1.3], [-6.2, 2.8, RZ1 + 1.75]); }

  /* ---------------- east garden: lawn, small fountain, institute flags, benches */
  gb.grass.box(13, 0.08, 18, 15, -0.02, -9, C(0x6f8f45));
  gb.stone.cyl(2.2, 2.4, 0.55, 15, 0, -9, C(0xe8dcc4), 16); gb.stone.cyl(0.4, 0.5, 1.4, 15, 0.5, -9, C(0xefe9de), 12); gb.stone.cyl(0.9, 0.25, 0.25, 15, 1.9, -9, C(0xefe9de), 16);
  kit.addCollider([12.6, 0, -11.4], [17.4, 0.6, -6.6]);
  const water = new THREE.Mesh(new THREE.CircleGeometry(2.0, 24).rotateX(-Math.PI / 2), kit.mats.get('water')); water.position.set(15, 0.47, -9); g.add(water);
  const flags = [];
  for (let k = 0; k < 3; k++) {
    const x = 10 + k * 4.5, z = 2.5; gb.metal.cyl(0.06, 0.09, 9, x, 0, z, C(0xd8d8d8), 8); gb.metal.sphere(0.14, x, 9.05, z, C(PAL.saffron), 8);
    const fc = U.canvasTex(256, 160, (c, W, H) => { c.fillStyle = ['#26346b', '#8f1d2c', '#0f766e'][k]; c.fillRect(0, 0, W, H); c.fillStyle = '#f3e7cf'; c.font = '700 44px sans-serif'; c.textAlign = 'center'; c.fillText(['IIBS', 'ذہن', 'ZEHN'][k], W / 2, H / 2 + 14); c.strokeStyle = '#e39b2d'; c.lineWidth = 8; c.strokeRect(6, 6, W - 12, H - 12); });
    const fg = new THREE.PlaneGeometry(2.2, 1.4, 10, 1); fg.translate(1.1, 0, 0);
    const f = new THREE.Mesh(fg, U.stdMat({ map: fc, side: THREE.DoubleSide, roughness: 0.9 })); f.position.set(x + 0.06, 8.2, z); g.add(f); flags.push({ f, base: fg.attributes.position.array.slice(), ph: k });
    kit.addCollider([x - 0.12, 0, z - 0.12], [x + 0.12, 3, z + 0.12]);
  }
  for (const z of [-15, -3]) { gb.wood.box(2, 0.08, 0.55, 11, 0.44, z, C(PAL.wood)); for (const sx of [-0.8, 0.8]) gb.metal.box(0.06, 0.44, 0.45, 11 + sx, 0, z, C(PAL.metal)); kit.addCollider([10, 0, z - 0.3], [12, 0.9, z + 0.3]); }

  /* ---------------- merge */
  const add = (b, mat, opt) => { const m = b.mesh(mat, opt); if (m) g.add(m); return m; };
  add(gb.pave, U.vc('tiles'), { cast: false }); add(gb.terr, U.vc('terrazzo'), { cast: false }); add(gb.brick, U.vc('brick')); add(gb.stone, U.vc('sandstone', { roughness: 0.6 }));
  add(gb.metal, U.vc('metal', { roughness: 0.4, metalness: 0.6 })); add(gb.wood, U.vc('wood')); add(gb.plaster, U.vc('plaster')); add(gb.jaali, U.vc('jaali'));
  add(gb.ajrak, U.vc('ajrak', { side: THREE.DoubleSide })); add(gb.glass, U.vc('glass'), { cast: false }); add(gb.grass, U.vc('grass'), { cast: false }); add(gb.fabric, U.vc('fabric'));
  parts.finish();

  /* ---------------- interactions */
  kit.anchor('inside', [-14, 1.6, -8]); kit.anchor('exhibit', [0, 2, WZ]); kit.anchor('insideCam', [-9, 2.2, -2]);
  kit.addInteractable({ id: 'desk', pos: [DX + 1.2, 1.3, DZ], radius: 3.2, label: gate.checkedIn ? 'Reception — your visitor pass' : 'Reception desk — check in', onUse: () => gate.checkIn({ via: 'desk' }) });
  for (const sx of [-1, 1]) kit.addInteractable({ id: 'turnstile' + (sx > 0 ? 'E' : 'W'), pos: [sx * 7.5, 1.2, WZ + 1.5], radius: 2.6, label: 'Turnstile — check in to enter', onUse: () => gate.checkIn({ via: 'turnstile' }) });
  kit.addInteractable({ id: 'guard', pos: [13.6, 1.6, 17.4], radius: 3, label: 'Talk to the gate guard', onUse: () => greet(true) });
  const areas = sim.services.areas; if (areas && areas.addInterior) { const a = kit.toWorld([RX0, 0, RZ0]), b = kit.toWorld([RX1, 0, RZ1]); areas.addInterior('reception', { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) }, { name: 'Reception', ur: 'استقبالیہ', icon: '🏛️', outdoor: 'campus' }); }

  /* ---------------- behaviour */
  const say = (fig, text, speaker) => {
    if (fig && fig.person && fig.person.speak && !sim.settings.muteVoices) { try { fig.person.speak(text.replace(/^[^:]+:\s*/, ''), { rate: 1 }); if (fig.person.setPose) fig.person.setPose('wave'); setTimeout(() => { try { fig.person.setPose('idle'); } catch (e) { /* gone */ } }, 2600); return; } catch (e) { /* fall back to a caption */ } }
    sim.bus.emit('caption', { text, speaker });
  };
  let greeted = -1e9, lastWelcome = -1e9; const local = new THREE.Vector3(), prev = new THREE.Vector3(); let havePrev = false; let clock = 0;
  function greet(force) {
    if (!force && clock - greeted < 45) return; greeted = clock;
    const p = gate.pass;
    say(guard, p && p.active ? `Guard: Welcome back${p.name ? ', ' + p.name : ''}! Your pass ${p.no} is valid — go right in.` : 'Guard: Assalam-o-alaikum, welcome to IIBS! Please check in at the turnstile or at the Reception desk inside — it only takes a moment.', 'Gate guard');
  }
  const playerPos = () => { const c = sim.services.controls; return c && c.pos ? c.pos : (kit.engine && kit.engine.camera ? kit.engine.camera.position : null); };
  let barT = 0;
  updaters.push((dt) => {
    clock += dt; const p = playerPos(); if (!p) return;
    toLocal(kit, p, local);
    // guard greeting when the player approaches from the street side
    if (Math.hypot(local.x - 12, local.z - 19) < 7 && local.z > WZ + 1) greet(false);
    // crossing the gate threshold inward → check-in (never blocking: skipping simply lets you in)
    if (havePrev && local.distanceTo(prev) < 3 && prev.z > WZ + 0.9 && local.z <= WZ + 0.9 && Math.abs(local.x) < 9.2) {
      const ped = Math.abs(local.x) > 6;
      if (ped) turn[local.x < 0 ? 0 : 1].push();
      if (!gate.checkedIn && !gate.busy && clock - lastWelcome > 4) { lastWelcome = clock; gate.checkIn({ via: 'turnstile' }); }
    }
    if (havePrev && local.distanceTo(prev) < 3 && prev.z < WZ - 0.9 && local.z >= WZ - 0.9 && Math.abs(local.x) > 6 && Math.abs(local.x) < 9.2) turn[local.x < 0 ? 0 : 1].push();
    prev.copy(local); havePrev = true;
    // receptionist looks up when the player is at the desk
    if (recep.person && recep.person.setGaze) { const near = Math.hypot(local.x - DX, local.z - DZ) < 6; try { recep.person.setGaze(near ? p : null); } catch (e) { /* ignore */ } }
    // barriers: open for a nearby vehicle (traffic service) — otherwise a calm demo cycle
    barT += dt; let carIn = false, carOut = false;
    const tr = sim.services.traffic; const vs = tr && (tr.vehicles || (tr.list && tr.list()));
    if (Array.isArray(vs)) for (const v of vs) { const vp = v && (v.pos || v.position); if (!vp) continue; const q = toLocal(kit, vp.isVector3 ? vp : new THREE.Vector3(vp.x, vp.y || 0, vp.z)); if (Math.abs(q.x) < 4.5 && q.z > WZ - 2 && q.z < WZ + 14) carIn = true; if (Math.abs(q.x) < 4.5 && q.z < WZ + 2 && q.z > WZ - 14) carOut = true; }
    else { const ph = barT % 40; carIn = ph > 6 && ph < 13; carOut = ph > 24 && ph < 31; }
    barIn.setOpen(carIn); barOut.setOpen(carOut);
  });
  updaters.push((dt) => { for (const t of turn) t.update(dt); barIn.update(dt); barOut.update(dt); });
  // flags flutter with the wind (vertex wave; calm when reduced motion is on)
  updaters.push((dt, t) => {
    if (!act.motionOK()) return; const glob = kit.engine && kit.engine.globals; const ws = glob && glob.uWindSpeed ? glob.uWindSpeed.value : 3;
    for (const F of flags) { const pa = F.f.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { const x = F.base[i * 3]; pa.array[i * 3 + 2] = Math.sin(x * 2.2 - t * (2 + ws * 0.4) + F.ph) * 0.06 * x * (0.4 + Math.min(1.5, ws / 5)); } pa.needsUpdate = true; }
  });
  offs.push(sim.bus.on('gate:checkin', () => { const it = kit.sim.services.world && kit.sim.services.world.interactables.find((q) => q.id === 'gatehouse:desk'); if (it) it.label = 'Reception — your visitor pass (re-check in)'; }));

  const setTimeOfDay = (tod) => parts.setNight(tod);
  setTimeOfDay((sim.state && sim.state.timeOfDay) || 'day');
  return {
    alwaysUpdate: true,
    update(dt, t) { for (const u of updaters) u(dt, t); },
    setTimeOfDay,
    dispose() { for (const o of offs) if (typeof o === 'function') o(); for (const L of parts.lights) if (L.parent) L.parent.remove(L); },
  };
}

module.exports = { build };
