'use strict';
/**
 * Procedural bird rig (V2 WS5.1/5.2, owner B6): body, articulated neck chain, head with hinged beak, eyes with wet
 * highlight, crest, two-segment wings of feather cards (fold / flap / glide), tail fan, legs with toes, and display
 * plumage (bird-of-paradise flank plumes + tail wires, peafowl train with eye-spots that rises into a shivering fan).
 * Feathers use alpha-tested canvas feather textures; iridescent species use MeshPhysicalMaterial.iridescence.
 *   buildBird(THREE, spec, opts) → { group, anim(dt, t, drive), size, beakTip(), dispose() }
 * drive: { mode:'perch'|'ground'|'fly'|'glide'|'swim'|'wade', flap 0..1, display 0..1, preen, peck, beak 0..1,
 *          look: Vector3|null, oneLeg, sleep, speed }
 */
const _tex = {};
function featherTex(T, kind) {
  if (_tex[kind]) return _tex[kind];
  if (typeof document === 'undefined') return null;
  const W = 64, H = kind === 'plume' || kind === 'train' ? 256 : 128;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  x.clearRect(0, 0, W, H);
  if (kind === 'train') {
    // peacock train feather: barbed shaft with an eye-spot (ocellus) near the tip
    x.strokeStyle = 'rgba(200,210,160,0.9)'; x.lineWidth = 2; x.beginPath(); x.moveTo(W / 2, H); x.lineTo(W / 2, 30); x.stroke();
    for (let y = H; y > 60; y -= 3) { x.strokeStyle = `rgba(${120 + (y % 7) * 5},${160},${90},0.55)`; x.lineWidth = 1; x.beginPath(); x.moveTo(W / 2, y); x.lineTo(W / 2 - 14 - Math.random() * 6, y - 10); x.moveTo(W / 2, y); x.lineTo(W / 2 + 14 + Math.random() * 6, y - 10); x.stroke(); }
    const cy = 44; const ring = (r, c) => { x.fillStyle = c; x.beginPath(); x.ellipse(W / 2, cy, r * 0.82, r, 0, 0, Math.PI * 2); x.fill(); };
    ring(30, '#3c7a32'); ring(25, '#b8862c'); ring(20, '#2a8a6a'); ring(15, '#c08a3a'); ring(11, '#1e58b0'); ring(6, '#141a3a');
  } else if (kind === 'plume') {
    for (let i = 0; i < 90; i++) { const xx = W / 2 + (Math.random() - 0.5) * 50 * (i / 90 + 0.2); x.strokeStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.4})`; x.lineWidth = 1; x.beginPath(); x.moveTo(W / 2, H); x.quadraticCurveTo(xx, H * 0.5, W / 2 + (xx - W / 2) * 1.2, Math.random() * 20); x.stroke(); }
  } else {
    // contour / flight feather: vane with barbs, darker shaft
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(225,225,225,1)');
    x.fillStyle = g; x.beginPath(); x.moveTo(W / 2, 2); x.bezierCurveTo(W - 4, H * 0.15, W - 6, H * 0.8, W / 2 + 3, H); x.lineTo(W / 2 - 3, H); x.bezierCurveTo(6, H * 0.8, 4, H * 0.15, W / 2, 2); x.fill();
    x.globalCompositeOperation = 'destination-out';
    for (let y = 8; y < H; y += 5) { if (Math.random() < 0.22) { x.lineWidth = 1.2; x.beginPath(); x.moveTo(W / 2 + (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 18), y); x.lineTo(W / 2 + (Math.random() < 0.5 ? -1 : 1) * 30, y - 4); x.stroke(); } }
    x.globalCompositeOperation = 'source-over';
    x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 0.7; for (let y = 6; y < H; y += 2.5) { x.beginPath(); x.moveTo(W / 2, y); x.lineTo(4, y - 7); x.moveTo(W / 2, y); x.lineTo(W - 4, y - 7); x.stroke(); }
    x.strokeStyle = 'rgba(40,40,40,0.5)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(W / 2, 2); x.lineTo(W / 2, H); x.stroke();
  }
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; _tex[kind] = t; return t;
}

function buildBird(T, spec, opts = {}) {
  const b = Object.assign({ size: 0.3, body: 0x777777, head: 0x777777, wing: 0x666666, tail: 0x555555, beak: 0x333333 }, spec.bird || {});
  const s = b.size; const disp = []; const mats = {};
  const M = (key, color, extra) => { if (mats[key]) return mats[key]; const Ctor = extra && (extra.iridescence || extra.clearcoat) ? T.MeshPhysicalMaterial : T.MeshStandardMaterial; const m = new Ctor(Object.assign({ color, roughness: 0.75 }, extra || {})); mats[key] = m; disp.push(m); return m; };
  const irid = b.irid ? { iridescence: Math.min(1, b.irid), iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 520], roughness: 0.45 } : null;
  const featherMat = (key, color, kind = 'feather', ir) => { if (mats[key]) return mats[key]; const tex = featherTex(T, kind); const base = { color, map: tex, alphaTest: 0.35, side: T.DoubleSide, roughness: 0.7, transparent: false }; return M(key, color, ir ? Object.assign(base, irid) : base); };
  const geo = (g) => { disp.push(g); return g; };
  const group = new T.Group(); group.name = 'bird:' + spec.id;
  const legH = s * (0.16 + (b.legLong || 0) * 0.5) * (b.swim ? 0.5 : 1);
  const bodyL = s * 0.42, bodyR = s * 0.14 * (b.swim ? 1.35 : 1) * (b.ground ? 1.05 : 1);
  const root = new T.Group(); group.add(root);
  const body = new T.Group(); body.position.y = legH + bodyR * 0.85; root.add(body);
  // body: ellipsoid loft with vertex colours (belly, bars, vent, throat)
  const bg = new T.SphereGeometry(1, 18, 12); bg.scale(bodyR * 0.95, bodyR, bodyL * 0.55);
  const pos = bg.attributes.position; const cols = new Float32Array(pos.count * 3); const cB = new T.Color(b.body), cBel = new T.Color(b.belly || b.body).lerp(new T.Color(0xffffff), b.belly ? 0 : 0.12), cV = b.vent ? new T.Color(b.vent) : null, cT = b.throat ? new T.Color(b.throat) : null, cBib = b.bib ? new T.Color(b.bib) : null;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / bodyR, z = pos.getZ(i) / (bodyL * 0.55); const c = cB.clone();
    if (y < -0.2) c.lerp(cBel, Math.min(1, (-0.2 - y) * 2.5));
    if (b.bars && y < 0) { if (Math.sin(z * 40) > 0.3) c.multiplyScalar(0.55); }
    if (b.scaly && y > -0.2) c.multiplyScalar(0.92 + 0.12 * Math.sin(z * 30 + pos.getX(i) * 60));
    if (cV && z < -0.55 && y < 0) c.lerp(cV, 0.95);
    if (cT && z > 0.6 && y > -0.5) c.lerp(cT, 0.8);
    if (cBib && z > 0.6 && y < 0.3) c.lerp(cBib, 0.9);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  bg.setAttribute('color', new T.BufferAttribute(cols, 3));
  const bodyMesh = new T.Mesh(geo(bg), M('body', 0xffffff, Object.assign({ vertexColors: true }, irid || {}))); bodyMesh.castShadow = true; body.add(bodyMesh);
  // contour feather cards overlapping on the back for texture
  const fMat = featherMat('fback', b.wing, 'feather', !!b.irid); const fG = geo(new T.PlaneGeometry(s * 0.08, s * 0.14)); fG.translate(0, -s * 0.07, 0);
  for (let i = 0; i < 10; i++) { const f = new T.Mesh(fG, fMat); const a = (i % 5 - 2) * 0.28; f.position.set(Math.sin(a) * bodyR * 0.9, Math.cos(a) * bodyR * 0.88, bodyL * (0.05 - Math.floor(i / 5) * 0.16)); f.rotation.set(-Math.PI / 2 + 0.25, 0, -a); body.add(f); }
  // neck chain
  const neckN = b.neckLong ? 4 : 2; const neckSeg = s * (b.neckLong ? 0.13 * b.neckLong : 0.06);
  const neck = []; let parent = body; const nm = M('head', b.head, irid || null);
  const ng = geo(new T.SphereGeometry(1, 12, 8));
  const neck0 = new T.Group(); neck0.position.set(0, bodyR * 0.45, bodyL * 0.42); body.add(neck0); parent = neck0;
  for (let i = 0; i < neckN; i++) {
    const n = new T.Group(); n.position.set(0, i === 0 ? 0 : neckSeg * 0.85, i === 0 ? 0 : neckSeg * 0.25); parent.add(n);
    const r = s * (b.neckLong ? 0.05 : 0.08) * (1 - i * 0.08);
    const sp = new T.Mesh(ng, i === neckN - 1 ? nm : M('body2', b.neckLong ? b.head : b.body, irid || null)); sp.scale.set(r, neckSeg * 0.75, r); sp.position.y = neckSeg * 0.4; n.add(sp); sp.castShadow = true;
    neck.push(n); parent = n;
  }
  const head = new T.Group(); head.position.set(0, neckSeg * 0.9, 0); parent.add(head);
  const hr = s * 0.1 * (b.swim ? 0.95 : 1);
  const hg = geo(new T.SphereGeometry(1, 14, 10)); const hm = new T.Mesh(hg, nm); hm.scale.set(hr, hr * 0.95, hr * 1.12); head.add(hm); hm.castShadow = true;
  if (b.cheek) { const ch = M('cheek', b.cheek); for (const sd of [1, -1]) { const c = new T.Mesh(hg, ch); c.scale.set(hr * 0.1, hr * 0.32, hr * 0.32); c.position.set(sd * hr * 0.93, -hr * 0.05, hr * 0.15); head.add(c); } }
  if (b.face) { const fc = M('face', b.face); for (const sd of [1, -1]) { const c = new T.Mesh(hg, fc); c.scale.set(hr * 0.12, hr * 0.55, hr * 0.6); c.position.set(sd * hr * 0.9, 0, hr * 0.35); head.add(c); } }
  if (b.eyePatch) { const fc = M('patch', b.eyePatch); for (const sd of [1, -1]) { const c = new T.Mesh(hg, fc); c.scale.set(hr * 0.08, hr * 0.3, hr * 0.42); c.position.set(sd * hr * 0.95, hr * 0.12, hr * 0.32); head.add(c); } }
  if (b.ring) { const rc = M('ring', spec.id === 'duck' ? 0xf2f0ea : 0x141010); const rg = geo(new T.TorusGeometry(hr * 0.85, hr * 0.08, 6, 18)); const rm = new T.Mesh(rg, rc); rm.rotation.x = Math.PI / 2 - 0.3; rm.position.set(0, -hr * 0.9, -hr * 0.1); head.add(rm); }
  if (b.knob) { const k = new T.Mesh(hg, M('knob', 0x101010)); k.scale.set(hr * 0.22, hr * 0.25, hr * 0.25); k.position.set(0, hr * 0.15, hr * 1.1); head.add(k); }
  // eyes
  const eyeM = M('eye', b.eye || 0x0b0b0b, { clearcoat: 1, clearcoatRoughness: 0.05, roughness: 0.1 }); const eg = geo(new T.SphereGeometry(hr * 0.2, 10, 8));
  for (const sd of [1, -1]) { const e = new T.Mesh(eg, eyeM); e.position.set(sd * hr * 0.78, hr * 0.22, hr * 0.42); head.add(e); if (b.eye) { const p = new T.Mesh(eg, M('pupil', 0x050505, { clearcoat: 1 })); p.scale.setScalar(0.55); p.position.set(sd * hr * 0.12, 0, hr * 0.05); e.add(p); } }
  // beak: upper + lower (hinged)
  const beakL = (b.ground && s > 0.7 ? 0.45 : 1) * s * (b.beakLong ? 0.24 : spec.id.startsWith('macaw') ? 0.14 : b.swim ? 0.13 : b.wader ? 0.2 : spec.id === 'parakeet' || spec.id === 'cockatiel' ? 0.07 : 0.09);
  const bm = M('beak', b.beak, { roughness: 0.45 }); const bm2 = M('beak2', b.beakDark ? 0x1c1c1c : b.beak, { roughness: 0.5 });
  const beakPivot = new T.Group(); beakPivot.position.set(0, -hr * 0.05, hr * 0.92); head.add(beakPivot);
  const parrot = spec.id.startsWith('macaw') || spec.id === 'parakeet' || spec.id === 'cockatiel';
  let ug; if (parrot) { ug = new T.TubeGeometry(new T.QuadraticBezierCurve3(new T.Vector3(0, hr * 0.25, 0), new T.Vector3(0, hr * 0.45, beakL * 0.9), new T.Vector3(0, -beakL * 0.6, beakL * 0.85)), 8, beakL * 0.32, 8, false); }
  else if (b.swim) { ug = new T.BoxGeometry(hr * 0.75, hr * 0.22, beakL); ug.translate(0, 0, beakL * 0.5); }
  else { ug = new T.ConeGeometry(hr * (b.wader ? 0.3 : 0.32), beakL, 10); ug.rotateX(Math.PI / 2); ug.translate(0, 0, beakL / 2); if (b.beakLong || b.wader) { const p = ug.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i) / beakL; p.setY(i, p.getY(i) - z * z * beakL * (b.wader ? 0.55 : 0.25)); } ug.computeVertexNormals(); } }
  const upper = new T.Mesh(geo(ug), bm); upper.position.y = hr * 0.06; beakPivot.add(upper);
  if (b.beakTip) { const tip = new T.Mesh(geo(new T.SphereGeometry(hr * 0.16, 8, 6)), M('btip', b.beakTip === 1 ? 0x141414 : 0xe8c03a)); tip.position.set(0, b.wader ? -beakL * 0.5 : 0, beakL * 0.95); upper.add(tip); }
  const lower = new T.Group(); lower.position.y = -hr * 0.06; beakPivot.add(lower);
  const lg = b.swim ? (() => { const g = new T.BoxGeometry(hr * 0.65, hr * 0.12, beakL * 0.9); g.translate(0, 0, beakL * 0.45); return g; })() : (() => { const g = new T.ConeGeometry(hr * 0.24, beakL * (parrot ? 0.55 : 0.9), 8); g.rotateX(Math.PI / 2); g.translate(0, 0, beakL * (parrot ? 0.27 : 0.45)); return g; })();
  lower.add(new T.Mesh(geo(lg), bm2));
  // crest
  if (b.crest) {
    const cm = featherMat('crest', b.crest, 'feather'); const cg = geo(new T.PlaneGeometry(hr * 0.5, hr * (spec.id === 'cockatiel' ? 1.9 : spec.id === 'hoopoe' ? 1.5 : spec.id.startsWith('pea') ? 1.4 : 0.9))); cg.translate(0, hr * 0.7, 0);
    const n = spec.id === 'hoopoe' ? 9 : spec.id.startsWith('pea') ? 7 : 5;
    for (let i = 0; i < n; i++) { const c = new T.Mesh(cg, cm); const a = (i / (n - 1) - 0.5); c.position.set(0, hr * 0.7, -hr * 0.2 + a * hr * 0.6); c.rotation.set(spec.id === 'cockatiel' ? -0.4 - a * 0.4 : -0.6 - a * 1.6, Math.PI / 2, 0); head.add(c); if (b.crestTip) { const tip = new T.Mesh(geo(new T.PlaneGeometry(hr * 0.5, hr * 0.3)), M('ctip', 0x141414, { side: T.DoubleSide })); tip.position.y = hr * 1.45; c.add(tip); } }
  }
  // wings: shoulder → arm (coverts) → hand (primaries)
  const wings = [];
  const span = s * (b.swim ? 0.75 : b.wader ? 0.8 : 0.7);
  for (const sd of [1, -1]) {
    const sh = new T.Group(); sh.position.set(sd * bodyR * 0.82, bodyR * 0.35, bodyL * 0.22); body.add(sh);
    const arm = new T.Group(); sh.add(arm); const hand = new T.Group(); hand.position.set(sd * span * 0.42, 0, 0); arm.add(hand);
    const cov = featherMat('wcov', b.wing2 && spec.id === 'macaw' ? b.body : b.wing, 'feather', !!b.irid);
    const prim = featherMat('wprim', b.wingTip || (spec.id === 'macaw' ? b.wing : b.wing), 'feather');
    const sec = featherMat('wsec', b.wing2 || b.wing, 'feather');
    const fgA = geo(new T.PlaneGeometry(span * 0.17, span * 0.42)); fgA.translate(0, -span * 0.2, 0);
    const fgH = geo(new T.PlaneGeometry(span * 0.15, span * 0.55)); fgH.translate(0, -span * 0.27, 0);
    for (let i = 0; i < 6; i++) { const f = new T.Mesh(fgA, i < 2 ? cov : sec); f.position.set(sd * (i * span * 0.07), 0.002 * i, 0); f.rotation.set(-Math.PI / 2, 0, sd * 0.05 * i); arm.add(f); }
    for (let i = 0; i < 7; i++) { const f = new T.Mesh(fgH, prim); f.position.set(sd * (i * span * 0.075), 0.002 * i, 0); f.rotation.set(-Math.PI / 2, 0, sd * (0.15 + i * 0.12)); hand.add(f); }
    if (b.wingBar) { const wb = featherMat('wbar', b.wingBar, 'feather'); const f = new T.Mesh(fgA, wb); f.scale.set(2.2, 0.35, 1); f.position.set(sd * span * 0.18, 0.02, -span * 0.12); f.rotation.x = -Math.PI / 2; arm.add(f); }
    if (b.spec) { const sp = M('spec', b.spec, { iridescence: 1, iridescenceIOR: 1.3, roughness: 0.4, side: T.DoubleSide }); const f = new T.Mesh(geo(new T.PlaneGeometry(span * 0.2, span * 0.1)), sp); f.position.set(sd * span * 0.25, 0.015, -span * 0.25); f.rotation.x = -Math.PI / 2; arm.add(f); }
    wings.push({ sd, sh, arm, hand });
  }
  // tail
  const tail = new T.Group(); tail.position.set(0, bodyR * 0.1, -bodyL * 0.48); body.add(tail);
  const tl = s * 0.35 * (b.tailLong || 1) * (b.swim ? 0.4 : 1); const tm = featherMat('tail', b.tail, 'feather', !!b.irid && !spec.id.startsWith('pea'));
  const tg = geo(new T.PlaneGeometry(s * 0.07 * (b.tailLong > 1.3 ? 0.8 : 1), tl)); tg.translate(0, -tl / 2, 0);
  const tailF = []; const nT = 8;
  for (let i = 0; i < nT; i++) { const f = new T.Mesh(tg, tm); const a = (i / (nT - 1) - 0.5); f.rotation.set(-Math.PI / 2 + 0.15, 0, a * 0.35); f.position.set(a * s * 0.06, i * 0.001, 0); if (b.tailLong > 1) f.scale.y = 1 - Math.abs(a) * 0.6; tail.add(f); tailF.push(f); }
  // display plumage
  const plumes = []; let train = null; const wires = [];
  if (b.display === 'plumes') {
    const pm = featherMat('plume', b.plumes, 'plume'); const pg = geo(new T.PlaneGeometry(s * 0.25, s * 1.0)); pg.translate(0, -s * 0.5, 0);
    for (let i = 0; i < 28; i++) { const sd = i % 2 ? 1 : -1; const p = new T.Group(); p.position.set(sd * bodyR * 0.75, -bodyR * 0.1, -bodyL * 0.05); const f = new T.Mesh(pg, pm); p.add(f); p.userData = { sd, k: (i >> 1) / 14 }; body.add(p); plumes.push(p); }
    const wm = M('wire', 0x141414); for (const sd of [1, -1]) { const cur = new T.CatmullRomCurve3([new T.Vector3(0, 0, 0), new T.Vector3(sd * 0.02, -0.02, -s * 0.5), new T.Vector3(sd * s * 0.25, -s * 0.12, -s * 0.95)]); const w = new T.Mesh(geo(new T.TubeGeometry(cur, 12, 0.003, 4, false)), wm); tail.add(w); wires.push(w); }
  }
  if (b.display === 'fan') {
    train = new T.Group(); train.position.set(0, bodyR * 0.3, -bodyL * 0.45); body.add(train);
    const trm = featherMat('train', 0xffffff, 'train', true); const trg = geo(new T.PlaneGeometry(s * 0.32, s * 1.45)); trg.translate(0, s * 0.72, 0);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 17; i++) { const a = (i / 16 - 0.5); const f = new T.Mesh(trg, trm); f.userData = { a, row }; f.scale.setScalar(1 - row * 0.18); f.position.z = -row * 0.01; train.add(f); }
  }
  // legs + toes
  const legs = [];
  const legM = M('leg', b.wader ? 0xe87a86 : b.swim ? 0xe0902a : 0x8a7a6a, { roughness: 0.6 }); const lgG = geo(new T.CylinderGeometry(s * 0.012 * (b.wader ? 0.8 : 1), s * 0.012, legH, 6)); lgG.translate(0, -legH / 2, 0);
  const toeG = geo(new T.CylinderGeometry(s * 0.007, s * 0.004, s * 0.08, 5)); toeG.rotateX(Math.PI / 2); toeG.translate(0, 0, s * 0.04);
  for (const sd of [1, -1]) {
    const hip = new T.Group(); hip.position.set(sd * bodyR * 0.35, -bodyR * 0.7, 0); body.add(hip);
    const l = new T.Mesh(lgG, legM); hip.add(l); l.castShadow = true;
    const foot = new T.Group(); foot.position.y = -legH + bodyR * 0.15; hip.add(foot);
    for (const a of [-0.5, 0, 0.5, Math.PI]) { const t = new T.Mesh(toeG, legM); t.rotation.y = a; foot.add(t); }
    if (b.swim) { const web = new T.Mesh(geo(new T.CircleGeometry(s * 0.06, 6, -0.8, 1.6)), M('web', 0xe0902a, { side: T.DoubleSide })); web.rotation.x = -Math.PI / 2; foot.add(web); }
    legs.push({ hip, foot, sd });
  }

  /* ---- animation */
  const S = { t: Math.random() * 10, flap: 0, disp: 0, blinkT: 0, look: 0, beak: 0, preen: 0, peck: 0, head: new T.Euler() };
  const lerp = (a, c, k) => a + (c - a) * k;
  function anim(dt, t, d = {}) {
    S.t += dt; const k = 1 - Math.exp(-dt * 6);
    const mode = d.mode || 'perch';
    const flying = mode === 'fly' || mode === 'glide';
    S.flap = lerp(S.flap, flying ? 1 : 0, k);
    S.disp = lerp(S.disp, d.display ? 1 : 0, 1 - Math.exp(-dt * 2));
    const freq = s > 0.8 ? 3.2 : s > 0.4 ? 5 : 9;
    const fl = mode === 'fly' ? Math.sin(S.t * freq * Math.PI * 2) : mode === 'glide' ? 0.15 + Math.sin(S.t * 1.5) * 0.05 : 0;
    for (const w of wings) {
      const open = S.flap;
      // folded: wing laid back along the body; open: spread sideways, flapping about the body axis
      w.sh.rotation.set(0, w.sd * lerp(1.45, 0.0, open), w.sd * lerp(-0.1, fl * 0.9, open));
      w.arm.rotation.set(lerp(0.25, 0, open), 0, 0);
      w.hand.rotation.set(0, w.sd * lerp(-2.3, -0.12 + (mode === 'fly' ? Math.max(0, -fl) * 0.4 : 0), open), w.sd * (mode === 'fly' ? fl * 0.4 : 0) * open);
      // display: parrots and birds-of-paradise half-open wings
      if (d.display && b.display === 'plumes') { w.sh.rotation.y = w.sd * 0.9; w.hand.rotation.y = w.sd * -1.2; }
    }
    // body pose
    body.rotation.x = flying ? -0.08 + (mode === 'fly' ? Math.sin(S.t * freq * Math.PI * 2 + 1) * 0.03 : 0) : (d.display && b.display === 'plumes' ? 0.55 + Math.sin(S.t * 6) * 0.1 : 0) + (d.peck ? 0.35 : 0) - (b.wader && !flying ? 0.1 : 0);
    body.position.y = (flying ? legH * 0.6 : legH + bodyR * 0.85) - (mode === 'swim' ? bodyR * 1.05 : 0) + (mode === 'ground' && d.speed > 0.05 && !b.swim ? Math.abs(Math.sin(S.t * 14)) * s * 0.02 : 0);
    // legs: tucked in flight / swimming, walking cycle on the ground, one leg up for resting flamingos
    for (const L of legs) {
      const walk = mode === 'ground' || mode === 'wade' ? Math.sin(S.t * (b.wader ? 4 : 12) + (L.sd > 0 ? 0 : Math.PI)) * Math.min(1, (d.speed || 0) * 3) * 0.5 : 0;
      const tuck = flying ? 1.3 : mode === 'swim' ? 0.9 + Math.sin(S.t * 3 + L.sd) * 0.4 : 0;
      L.hip.rotation.x = walk + tuck * (b.wader ? 1.2 : 1);
      L.hip.visible = !(mode === 'swim' && !b.swim);
      if (d.oneLeg && L.sd < 0 && !flying) L.hip.rotation.x = 2.6;
    }
    // neck / head: look-at, pecking, preening, dabbling, sleeping (head tucked)
    S.peck = d.peck ? (S.peck + dt * 5) : 0; const peck = d.peck ? Math.max(0, Math.sin(S.peck * Math.PI)) : 0;
    const preen = d.preen ? Math.sin(S.t * 1.8) : 0;
    let ly = 0, lp = 0;
    if (d.look) { const inv = group.matrixWorld.clone().invert(); const lp3 = d.look.clone().applyMatrix4(inv); ly = Math.max(-1.3, Math.min(1.3, Math.atan2(lp3.x, lp3.z))); lp = -Math.atan2(lp3.y - (legH + bodyR * 2), Math.hypot(lp3.x, lp3.z)) * 0.5; }
    else ly = Math.sin(S.t * 0.7) * 0.6 * (Math.sin(S.t * 0.23) > 0 ? 1 : 0.2);
    S.look = lerp(S.look, ly, 1 - Math.exp(-dt * (d.look ? 5 : 12)));
    const sleep = d.sleep ? 1 : 0;
    for (let i = 0; i < neck.length; i++) {
      const n = neck[i]; const f = (i + 1) / neck.length;
      let rx = (b.neckLong ? (i === 0 ? -0.35 : 0.25) : 0) + peck * 0.9 * f + (flying && b.neckLong ? 1.1 / neck.length : 0) + (mode === 'swim' && d.dabble ? 1.2 : 0) + lp * f * 0.5;
      if (b.wader && d.peck) rx += 0.6;
      n.rotation.set(rx + sleep * 0.4, S.look * 0.5 / neck.length + preen * 0.9 * f + sleep * 1.5 / neck.length, 0);
    }
    head.rotation.set((d.display && b.display === 'plumes' ? 0.8 : 0) - peck * 0.2 + lp * 0.5, S.look * 0.5 + preen * 0.6, (d.tilt || 0) + Math.sin(S.t * 0.9) * 0.08);
    // beak open (sync to calls), close when silent
    S.beak = lerp(S.beak, d.beak || 0, 1 - Math.exp(-dt * 30)); lower.rotation.x = S.beak * 0.45; upper.rotation.x = -S.beak * 0.1;
    // tail: bob, spread on landing / display, flick
    const spread = d.display && b.display !== 'fan' ? 1 : flying ? 0.7 : 0.15;
    tailF.forEach((f, i) => { const a = (i / (tailF.length - 1) - 0.5); f.rotation.z = a * (0.35 + spread * 1.2); });
    tail.rotation.x = (mode === 'ground' ? Math.sin(S.t * 3) * 0.08 : 0) + (mode === 'swim' ? -0.4 : 0) + (b.tailLong > 1 && !flying ? 0.35 : 0);
    // display plumage
    if (plumes.length) for (const p of plumes) { const { sd, k: kk } = p.userData; const up = S.disp; p.rotation.set(lerp(-Math.PI * 0.42 - kk * 0.2, -0.3 - kk * 0.9, up) + Math.sin(S.t * 14 + kk * 6) * 0.06 * up, sd * lerp(0.15 + kk * 0.2, 0.5 + kk * 0.8, up), sd * lerp(0.1, 0.9, up) * (0.5 + kk)); }
    if (train) {
      const up = S.disp; const shiver = up > 0.8 ? Math.sin(S.t * 26) * 0.012 : 0;
      for (const f of train.children) { const { a, row } = f.userData; f.rotation.set(lerp(-1.42 + row * 0.03, -0.25 + Math.abs(a) * 0.5 + row * 0.08, up) + shiver, 0, -a * lerp(0.35, 2.9, up)); }
      train.rotation.x = lerp(0, -0.15, up);
    }
  }
  const tip = new T.Vector3();
  return {
    group, anim, size: s, legH, bodyY: legH + bodyR * 0.85, wings, head,
    beakTip() { return upper.getWorldPosition(tip); },
    dispose() { for (const d of disp) { try { d.dispose(); } catch (e) { /* ignore */ } } if (group.parent) group.parent.remove(group); },
  };
}

module.exports = { buildBird, featherTex };
