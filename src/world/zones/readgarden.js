'use strict';
/**
 * Community Library & Reading Garden (B4, WS3.3) — zone 'readgarden'. Local coords, entrance toward +Z.
 * Separate from the Methods & Stats Library (unchanged). A small brick library with tall shelves of ORIGINAL book
 * titles, a librarian, reading nooks under a jaali pergola, and a walled garden courtyard (beds, a chhatri, a
 * small fountain, benches) where visitors and patients read and talk. Interaction: "Read a passage" opens a short,
 * readable passage drawn from src/data/facts.json (with confidence & replication badges) or the glossary; reading
 * three passages emits 'activity:done' {id:'readgarden:read'} (each passage emits 'reading:passage' {id}).
 */
const id = 'readgarden';
const TITLES = [
  'Monsoon Minds', 'The Quiet Neuron', 'Letters from the Indus', 'Small Habits, Long Rivers', 'The Courage to Ask', 'Rumi for Rainy Days',
  'A Field Guide to Feelings', 'Sleep Like the Banyan', 'The Kindness Experiment', 'Chai & Cognition', 'Notes on Attention', 'Bhitai’s Garden',
  'Why We Remember', 'The Patient Gardener', 'Stars over Thar', 'Stories of the Mohalla', 'The Listening Room', 'Ten Walks in Hyderabad',
];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BADGE = { verified: ['#0f766e', 'verified'], strong: ['#0f766e', 'strong'], moderate: ['#b45309', 'moderate'], mixed: ['#b45309', 'mixed'], weak: ['#9f1239', 'weak'], contested: ['#9f1239', 'contested'] };
function badge(label, val) { const b = BADGE[String(val || '').toLowerCase()] || ['#475569', val || 'n/a']; return `<span style="display:inline-block;padding:.1em .5em;margin-right:.4em;border-radius:1em;background:${b[0]};color:#fff;font-size:.8em">${esc(label)}: ${esc(b[1])}</span>`; }

/** Pick passages: facts with a usable claim first, then glossary entries. Deterministic order from a seed. */
function passages(sim) {
  const out = []; const facts = (sim.data && sim.data.facts) || []; const gl = (sim.data && sim.data.glossary) || [];
  for (const f of facts) if (f && f.claim && f.claim.length > 40 && !/APA Guidelines|licen[cs]e|WCAG/i.test(f.claim)) out.push({ kind: 'fact', id: f.id, title: 'Did you know?', text: f.claim, caveat: f.caveat, conf: f.confidence, rep: f.replication, src: f.source });
  for (const g of gl) if (g && g.term && g.def) out.push({ kind: 'term', id: 'G:' + g.term, title: g.term + (g.ur ? ` · ${g.ur}` : ''), text: g.def });
  return out;
}

function build(kit) {
  const { THREE, sim } = kit; const U = kit.util; const PAL = U.PAL; const GB = U.GeoBuilder; const C = (h) => new THREE.Color(h);
  const g = kit.group, D = kit.detail; const rng = kit.rng; const updaters = [];
  const gb = { grass: new GB({ uvScale: 0.3 }), terr: new GB({ uvScale: 0.25 }), brick: new GB(), wood: new GB({ uvScale: 0.8 }), books: new GB(), jaali: new GB({ uvScale: 0.7 }), stone: new GB(), leaf: new GB(), metal: new GB(), fabric: new GB() };
  const lab = (text, x, y, z, ry, o) => { const m = kit.label3d(text, Object.assign({ size: 0.22, maxWidth: 4 }, o || {})); m.position.set(x, y, z); m.rotation.y = ry || 0; D.add(m); return m; };
  gb.grass.box(40, 0.05, 40, 0, -0.04, 0, C(0x7a9a4e));
  // library building (back), garden courtyard (front, walled with jaali)
  U.shell({ w: 24, d: 13, cz: -11.5, h: 6.2, door: 4.5, doorH: 3.4, roof: 'solid', title: false, floorMat: 'woodPolished', winStep: 4, winW: 2.4 });
  lab('Community Library & Reading Garden\nکتب خانہ اور مطالعہ باغ · ڪتب خانو', 0, 5.3, -4.7, 0, { size: 0.36, maxWidth: 9, bg: 'rgba(38,52,107,0.95)', border: '#e39b2d' });
  // shelves with original titles (book spines merged + title plaques)
  const shelfRow = (x0, x1, z, face) => {
    gb.wood.box(x1 - x0, 3.2, 0.45, (x0 + x1) / 2, 0, z, C(PAL.woodDark)); kit.addCollider([x0, 0, z - 0.25], [x1, 3, z + 0.25]);
    for (let s = 0; s < 6; s++) {
      const y = 0.15 + s * 0.5; let x = x0 + 0.08;
      while (x < x1 - 0.12) { const w = 0.04 + rng.random() * 0.05, h = 0.26 + rng.random() * 0.14; gb.books.box(w, h, 0.3, x + w / 2, y, z + face * 0.06, C([0x8f1d2c, 0x26346b, 0x2f7d7a, 0xe39b2d, 0x5b3a22, 0xd8d0c2, 0x3b4252, 0x6f8f45, 0x9d7cd8][Math.floor(rng.random() * 9)]).multiplyScalar(0.8 + rng.random() * 0.3)); x += w + 0.008; if (rng.random() < 0.04) x += 0.25; }
    }
  };
  for (const z of [-17.2]) shelfRow(-11, 11, z, 1);
  for (const x of [-7, 0, 7]) { shelfRow(x - 2.2, x + 2.2, -13.5, 1); shelfRow(x - 2.2, x + 2.2, -12.9, -1); }
  TITLES.slice(0, 6).forEach((t, i) => lab(t, -9 + i * 3.6, 3.4, -16.9, 0, { size: 0.12, maxWidth: 2.6, bg: 'rgba(91,58,34,0.92)', border: '#e39b2d' }));
  // reading tables + lamps inside
  for (const x of [-6, 6]) { gb.wood.box(3, 0.06, 1.2, x, 0.76, -8, C(PAL.wood)); for (const sx of [-1.3, 1.3]) gb.wood.box(0.08, 0.76, 1.0, x + sx, 0, -8, C(PAL.woodDark)); gb.metal.cyl(0.02, 0.02, 0.4, x, 0.82, -8, C(0x2b2a2e), 6); gb.metal.cone(0.15, 0.14, x, 1.22, -8, C(0x0f5f4a), 10); kit.addCollider([x - 1.5, 0, -8.6], [x + 1.5, 0.8, -7.4]); for (let k = 0; k < 3; k++) gb.books.box(0.3, 0.05, 0.22, x - 0.8 + k * 0.7, 0.82, -8 + (k % 2) * 0.2, C([0x26346b, 0x8f1d2c, 0xd8d0c2][k])); }
  const librarian = U.figure(D, { x: 9.2, z: -6.2, ry: -Math.PI / 2 + 0.3, outfit: 'labcoat', lookIndex: 19, pose: 'idle', name: 'Librarian' });
  gb.wood.box(1, 1.0, 2.4, 10.3, 0, -6.2, C(PAL.woodDark)); kit.addCollider([9.8, 0, -7.4], [10.8, 1.05, -5]);
  // garden courtyard: jaali walls with gaps, beds, chhatri reading nook, fountain, benches, pergola
  for (const sx of [-1, 1]) { gb.brick.box(0.4, 0.6, 18, sx * 17, 0, 6, C(0xffffff)); gb.jaali.box(0.12, 1.8, 18, sx * 17, 0.6, 6, C(0xffffff)); gb.stone.box(0.55, 0.12, 18, sx * 17, 2.4, 6, C(0xe8dcc4)); kit.addCollider([sx * 17 - 0.25, 0, -3], [sx * 17 + 0.25, 2.5, 15]); }
  for (const [x0, x1] of [[-17, -3], [3, 17]]) { gb.brick.box(x1 - x0, 0.6, 0.4, (x0 + x1) / 2, 0, 15, C(0xffffff)); gb.jaali.box(x1 - x0, 1.8, 0.12, (x0 + x1) / 2, 0.6, 15, C(0xffffff)); gb.stone.box(x1 - x0, 0.12, 0.55, (x0 + x1) / 2, 2.4, 15, C(0xe8dcc4)); kit.addCollider([x0, 0, 14.75], [x1, 2.5, 15.25]); }
  gb.terr.box(3.2, 0.05, 18, 0, -0.01, 6, C(0xe8d8c0)); gb.terr.box(30, 0.05, 2.6, 0, -0.01, 6, C(0xe8d8c0));
  // flower beds with brick edging (instanced blooms)
  const blooms = [];
  for (const [bx, bz] of [[-9, 1.5], [9, 1.5], [-9, 10.5], [9, 10.5]]) {
    gb.brick.box(9, 0.3, 0.2, bx, 0, bz - 2.2, C(PAL.brickDark)); gb.brick.box(9, 0.3, 0.2, bx, 0, bz + 2.2, C(PAL.brickDark)); gb.brick.box(0.2, 0.3, 4.4, bx - 4.5, 0, bz, C(PAL.brickDark)); gb.brick.box(0.2, 0.3, 4.4, bx + 4.5, 0, bz, C(PAL.brickDark));
    gb.terr.box(8.8, 0.25, 4.2, bx, 0, bz, C(0x4a3424));
    for (let k = 0; k < 40; k++) blooms.push([bx - 4.1 + rng.random() * 8.2, bz - 1.9 + rng.random() * 3.8]);
  }
  const bIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), U.stdMat({ color: 0xffffff, roughness: 0.7 }), blooms.length); const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  const BC = [0xf3c6d0, 0xe39b2d, 0xd62828, 0xfde68a, 0x9d7cd8, 0xffffff, 0x4f7d2e, 0x4f7d2e];
  blooms.forEach(([x, z], i) => { const s = 0.7 + rng.random() * 0.9; bIM.setMatrixAt(i, _m.compose(_p.set(x, 0.3 + s * 0.12, z), _q.identity(), _s.set(s, s * 0.8, s))); bIM.setColorAt(i, C(BC[i % BC.length])); }); bIM.castShadow = true; D.add(bIM);
  // central fountain
  gb.stone.cyl(1.8, 2.0, 0.5, 0, 0, 6, C(0xe8dcc4), 16); gb.stone.cyl(0.25, 0.32, 1.1, 0, 0.5, 6, C(0xefe9de), 10); gb.stone.cyl(0.7, 0.2, 0.18, 0, 1.6, 6, C(0xefe9de), 14);
  kit.addCollider([-2, 0, 4], [2, 0.55, 8]);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.65, 20).rotateX(-Math.PI / 2), kit.mats.get('water')); water.position.set(0, 0.42, 6); g.add(water);
  // chhatri reading nook (east) + pergola with benches (west)
  { const cx = 12, cz = 6; gb.stone.cyl(2.4, 2.6, 0.35, cx, 0, cz, C(0xe2c9a0), 8); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; gb.stone.cyl(0.12, 0.15, 2.6, cx + Math.sin(a) * 2.1, 0.35, cz + Math.cos(a) * 2.1, C(0xefe9de), 8); kit.addCollider([cx + Math.sin(a) * 2.1 - 0.16, 0, cz + Math.cos(a) * 2.1 - 0.16], [cx + Math.sin(a) * 2.1 + 0.16, 3, cz + Math.cos(a) * 2.1 + 0.16]); } gb.stone.cyl(2.5, 2.5, 0.22, cx, 2.95, cz, C(0xe2c9a0), 8); gb.stone.sphere(2.1, cx, 3.15, cz, C(0xf3ece0), 16, 0.7); gb.stone.cone(0.15, 0.8, cx, 4.5, cz, C(PAL.saffron), 6); for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.5; gb.fabric.box(1.2, 0.3, 0.5, cx + Math.sin(a) * 1.3, 0.35, cz + Math.cos(a) * 1.3, C([PAL.crimson, PAL.teal, PAL.saffron][k]), a); } }
  for (let z = 2; z <= 11; z += 3) { gb.wood.box(0.18, 2.8, 0.18, -13.5, 0, z, C(PAL.woodDark)); gb.wood.box(0.18, 2.8, 0.18, -10.5, 0, z, C(PAL.woodDark)); gb.wood.box(3.4, 0.14, 0.14, -12, 2.8, z, C(PAL.wood)); }
  for (let x = -13.5; x <= -10.5; x += 0.5) gb.wood.box(0.08, 0.1, 10, x, 2.95, 6.5, C(PAL.wood));
  for (let k = 0; k < 40; k++) gb.leaf.sphere(0.3 + rng.random() * 0.2, -13.5 + rng.random() * 3, 3.05 + rng.random() * 0.2, 2 + rng.random() * 9, C(rng.random() < 0.25 ? 0xd94f70 : 0x3f7a2a), 6);
  for (const z of [3.5, 6.5, 9.5]) { gb.wood.box(0.5, 0.08, 2, -12.8, 0.44, z, C(PAL.wood)); gb.wood.box(0.06, 0.45, 2, -13.05, 0.5, z, C(PAL.wood)); for (const sz of [-0.85, 0.85]) gb.metal.box(0.45, 0.44, 0.06, -12.8, 0, z + sz, C(PAL.metal)); kit.addCollider([-13.1, 0, z - 1.05], [-12.5, 0.9, z + 1.05]); }
  // readers (humanoid + seated instanced visitors)
  U.figure(D, { x: -12.7, z: 6.5, ry: Math.PI / 2, outfit: 'hijab', lookIndex: 6, pose: 'sit', name: 'Reader' });
  let crowd = null; const seats = [{ x: -12.7, z: 3.5, yaw: Math.PI / 2 }, { x: -12.7, z: 9.5, yaw: Math.PI / 2 }, { x: 12, z: 7.3, yaw: Math.PI }, { x: 11, z: 5.2, yaw: 0.8 }];
  if (kit.crowd && kit.crowd.createCrowd) { try { crowd = kit.crowd.createCrowd(THREE, { count: 7, bounds: { minX: -15, maxX: 15, minZ: -2, maxZ: 13 }, paths: [[[0, 14], [0, -2]], [[-15, 6], [15, 6]]], seats, seed: 'readgarden', tier: kit.tier }); const obj = crowd && (crowd.mesh || crowd.group); if (obj) D.add(obj); } catch (e) { crowd = null; } }
  const add = (b, mat, opt) => { const m = b.mesh(mat, opt); if (m) g.add(m); return m; };
  add(gb.grass, U.vc('grass'), { cast: false }); add(gb.terr, U.vc('terrazzo'), { cast: false }); add(gb.brick, U.vc('brick')); add(gb.wood, U.vc('wood')); add(gb.books, U.vc('paper', { roughness: 0.85 }));
  add(gb.jaali, U.vc('jaali')); add(gb.stone, U.vc('sandstone')); add(gb.leaf, U.vc('grass', { roughness: 0.8 })); add(gb.metal, U.vc('metal', { roughness: 0.4 })); add(gb.fabric, U.vc('fabric'));

  /* ---------------- reading */
  const list = passages(sim); let idx = Math.floor(rng.random() * Math.max(1, list.length)); let read = 0; const seen = new Set();
  function readPassage() {
    const ui = sim.services.ui; if (!ui || !ui.modal) return;
    if (!list.length) { ui.toast && ui.toast('📖 The shelves are being catalogued — try the Methods & Stats Library meanwhile.'); return; }
    const p = list[idx % list.length]; idx += 7; // stride through the catalogue
    if (!seen.has(p.id)) { seen.add(p.id); read++; sim.bus.emit('reading:passage', { id: p.id, zone: id }); }
    const badges = p.kind === 'fact' ? `<p>${badge('Confidence', p.conf)}${badge('Replication', p.rep)}</p>` : '<p><span class="note">From the IIBS glossary</span></p>';
    const body = `<p style="font-size:1.08em;line-height:1.55">${esc(p.text)}</p>${p.caveat ? `<p class="note">Caveat: ${esc(p.caveat)}</p>` : ''}${badges}${p.src ? `<p class="note">Source: ${esc(p.src)}</p>` : ''}<p class="note">Passages read this visit: ${read}${read < 3 ? ' (read 3 to complete the reading activity)' : ' ✓'}</p>`;
    if (read === 3) sim.bus.emit('activity:done', { id: 'readgarden:read', zone: id, passages: read });
    ui.modal({ title: '📖 ' + p.title, body, actions: [{ label: 'Close', value: null }, { label: 'Next passage', value: 'next' }] }).then((v) => { if (v === 'next') readPassage(); });
  }
  kit.addInteractable({ id: 'read', pos: [0, 1.4, -11.2], radius: 3.4, label: 'Read a passage (psychology & wellbeing facts)', onUse: readPassage });
  kit.addInteractable({ id: 'nook', pos: [12, 1.3, 6], radius: 3.2, label: 'Reading nook — read a passage', onUse: readPassage });
  kit.addInteractable({ id: 'librarian', pos: [9.2, 1.6, -6.2], radius: 2.8, label: 'Ask the librarian for a recommendation', onUse: () => { const t = TITLES[Math.floor(rng.random() * TITLES.length)]; const text = `Try “${t}” — and the fact cards by the window are good for a short read.`; if (librarian.person && librarian.person.speak) { try { librarian.person.speak(text); return; } catch (e) { /* caption */ } } sim.bus.emit('caption', { text, speaker: 'Librarian' }); } });
  kit.anchor('inside', [0, 1.6, -9]); kit.anchor('exhibit', [0, 1.6, 6]);
  return { update(dt, t) { for (const u of updaters) u(dt, t); if (crowd && crowd.update) crowd.update(dt, t); }, dispose() { if (crowd && crowd.dispose) crowd.dispose(); crowd = null; bIM.geometry.dispose(); } };
}

module.exports = { build, passages, TITLES };
