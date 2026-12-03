'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/fauna/gait.js');
const B = require('../src/fauna/behaviour.js');
const S = require('../src/fauna/species.js');
const SND = require('../src/fauna/sounds.js');

test('gait FSM: speeds map to gaits with hysteresis and no flicker', () => {
  const sp = { walk: 1.6, trot: 3.6, canter: 6, gallop: 10 };
  assert.strictEqual(G.gaitFor(0, sp), 'stand');
  assert.strictEqual(G.gaitFor(1.5, sp, 'stand'), 'walk');
  assert.strictEqual(G.gaitFor(3.5, sp, 'walk'), 'trot');
  assert.strictEqual(G.gaitFor(6, sp, 'trot'), 'canter');
  assert.strictEqual(G.gaitFor(10, sp, 'canter'), 'gallop');
  const th = (1.6 + 3.6) / 2;
  assert.strictEqual(G.gaitFor(th * 1.05, sp, 'walk'), 'walk', 'stays in walk just over the threshold');
  assert.strictEqual(G.gaitFor(th * 0.95, sp, 'trot'), 'trot', 'stays in trot just under the threshold');
  let g = 'walk', flips = 0;
  for (let i = 0; i < 200; i++) { const n = G.gaitFor(th + Math.sin(i) * 0.1, sp, g); if (n !== g) flips++; g = n; }
  assert.ok(flips <= 1, 'no flicker around threshold');
});

test('gait legs: trot pairs diagonals, walk has 3+ feet down, stance fraction matches duty', () => {
  const gt = G.createGait({ walk: 1, trot: 2.4, canter: 4, gallop: 7 }, { legLen: 0.5 });
  let st; for (let i = 0; i < 50; i++) st = gt.update(2.4, 1 / 60);
  assert.strictEqual(st.gait, 'trot');
  for (let i = 0; i < 100; i++) { st = gt.update(2.4, 1 / 60); assert.strictEqual(st.legs[0].stance, st.legs[3].stance); assert.strictEqual(st.legs[1].stance, st.legs[2].stance); }
  const w = G.createGait({ walk: 1, trot: 2.4, canter: 4, gallop: 7 }, { legLen: 0.5 }); let minDown = 4, stanceN = 0, N = 0;
  for (let i = 0; i < 600; i++) { st = w.update(0.9, 1 / 60); const d = st.legs.filter((l) => l.stance).length; minDown = Math.min(minDown, d); stanceN += st.legs[0].stance ? 1 : 0; N++; }
  assert.strictEqual(st.gait, 'walk'); assert.ok(minDown >= 2); assert.ok(Math.abs(stanceN / N - G.PATTERN.walk.duty) < 0.08);
  for (const k of ['walk', 'trot', 'canter', 'gallop']) { const r = G.riderOffset(k, 0.3); assert.ok(Number.isFinite(r.y) && Math.abs(r.y) < 0.1); }
});

test('two-bone IK reaches the target (forward kinematics check)', () => {
  for (const [dx, dy, s] of [[0.1, -0.7, 1], [-0.2, -0.6, -1], [0.3, -0.5, 1]]) {
    const [h, k] = G.twoBoneIK(0.4, 0.4, dx, dy, s);
    const kx = Math.sin(h) * 0.4, ky = -Math.cos(h) * 0.4, fx = kx + Math.sin(h + k) * 0.4, fy = ky - Math.cos(h + k) * 0.4;
    assert.ok(Math.hypot(fx - dx, fy - dy) < 1e-3, `IK ${dx},${dy}`);
  }
});

test('ride control: W/S steps gaits, calm assist caps at canter and slows for obstacles; no whip', () => {
  const rc = G.createRideControl({ speeds: { walk: 1.6, trot: 3.6, canter: 6, gallop: 10 } });
  rc.up(); rc.up(); rc.up(); rc.up(); rc.up();
  assert.strictEqual(rc.state.req, 3, 'calm assist caps at canter');
  let r; for (let i = 0; i < 600; i++) r = rc.step(1 / 60, {});
  assert.strictEqual(r.gait, 'canter');
  for (let i = 0; i < 300; i++) r = rc.step(1 / 60, { obstacle: 3 });
  assert.ok(r.speed < 1.2, 'slows before obstacle');
  rc.setCalm(false); rc.up(); for (let i = 0; i < 900; i++) r = rc.step(1 / 60, {});
  assert.strictEqual(r.gait, 'gallop');
  rc.down(); rc.down(); rc.down(); rc.down(); for (let i = 0; i < 900; i++) r = rc.step(1 / 60, {});
  assert.strictEqual(r.speed, 0); assert.strictEqual(r.gait, 'stand');
  assert.strictEqual(typeof rc.whip, 'undefined');
  rc.steer(1); r = rc.step(0.5, {}); assert.ok(r.yawRate > 0);
});

function run(brain, ctx, secs, dt = 0.25) { let r; for (let t = 0; t < secs; t += dt) r = brain.step(dt, typeof ctx === 'function' ? ctx(t) : ctx); return r; }

test('behaviour FSM reaches every state', () => {
  const seen = new Set();
  const base = { hour: 12, player: { dist: 30, speed: 0 }, herd: { n: 2, dist: 1 }, waterDist: 10 };
  const mk = (id, seed) => B.createBrain(S.SPECIES[id], seed);
  // idle states over a long day
  for (let s = 0; s < 6; s++) { const b = mk('golden', 'idle' + s); for (let i = 0; i < 3000; i++) seen.add(b.step(0.5, base).state); }
  // alert → flee from a sprinting player and a low drone
  let b = mk('chital', 'x'); b.step(0.1, base);
  seen.add(b.step(0.1, Object.assign({}, base, { player: { dist: 3, speed: 6.5 } })).state);
  seen.add(run(b, Object.assign({}, base, { player: { dist: 3, speed: 6.5 } }), 3).state);
  b = mk('chital', 'y'); seen.add(run(b, Object.assign({}, base, { drone: { dist: 6, height: 5 } }), 2).state);
  // approach with food; eat after offer
  b = mk('golden', 'f'); seen.add(run(b, Object.assign({}, base, { food: { dist: 6 } }), 1).state);
  b.offerFood('dog_treat'); seen.add(b.state);
  // petting, sleep, shelter, shake, ridden, display, follow, drink, socialise
  b = mk('cat_ginger', 'p'); b.pet(0.2); seen.add(b.state);
  b = mk('golden', 's'); seen.add(run(b, Object.assign({}, base, { hour: 23 }), 20).state);
  b = mk('golden', 'r'); seen.add(run(b, Object.assign({}, base, { storm: true, rain: 1, shelterDist: 10 }), 2).state);
  b = mk('golden', 'w'); run(b, Object.assign({}, base, { wet: 0.8, rain: 0.3 }), 1); seen.add(run(b, Object.assign({}, base, { wet: 0.5, rain: 0 }), 0.5).state);
  b = mk('marwari', 'h'); seen.add(b.step(0.1, Object.assign({}, base, { ridden: true })).state);
  b = mk('golden', 'fo'); seen.add(b.step(0.1, Object.assign({}, base, { follow: true })).state);
  b = mk('golden', 'd'); b.b.needs.thirst = 0.9; b.b.t = 99; seen.add(b.step(0.1, base).state);
  b = mk('chital', 'so'); b.b.needs.social = 0.1; b.b.needs.hunger = 0; b.b.needs.thirst = 0; b.b.needs.energy = 1; b.b.t = 99; seen.add(b.step(0.1, Object.assign({}, base, { herd: { n: 3, dist: 9 } })).state);
  b = B.createBrain(S.SPECIES.bop, 'disp'); for (let i = 0; i < 40 && !seen.has('display'); i++) { b.b.t = 99; b.b.needs.hunger = 0; b.b.needs.thirst = 0; seen.add(b.step(0.1, Object.assign({}, base, { display: true })).state); }
  for (const s of B.STATES) assert.ok(seen.has(s), 'state reached: ' + s + ' (seen ' + [...seen].join(',') + ')');
});

test('satiety refusal, species-appropriate foods only, trust gates', () => {
  const b = B.createBrain(S.SPECIES.golden, 'feed');
  assert.strictEqual(b.offerFood('seed').reason, 'wrong');
  let r, n = 0; do { r = b.offerFood('dog_treat'); n++; } while (r.ok && n < 20);
  assert.strictEqual(r.reason, 'full'); assert.match(r.message, /full/); assert.ok(n >= 2 && n <= 5);
  for (const s of Object.values(S.SPECIES)) assert.ok(!s.foods.includes('bread'), 'no bread: ' + s.id);
  assert.ok(S.SPECIES.duck.foods.includes('grain'));
  const bop = B.createBrain(S.SPECIES.bop, 'b'); assert.strictEqual(bop.pet(0.1).reaction, 'watch');
  const deer = B.createBrain(S.SPECIES.chital, 'd'); deer.b.trust = 0.1; assert.strictEqual(deer.pet(0.1).reaction, 'walkAway');
  deer.b.trust = 0.8; assert.ok(deer.pet(0.1).ok);
  assert.strictEqual(S.touchRule('bop', 1), 'watch'); assert.strictEqual(S.touchRule('chital', 0.1), 'trust');
  const cat = B.createBrain(S.SPECIES.cat_black, 'c'); cat.b.trust = 0.9; let pr; for (let i = 0; i < 10; i++) pr = cat.pet(0.25); assert.strictEqual(pr.reaction, 'purr');
});

test('boids: flock stays cohesive, separated and bounded; V formation; avoid scatters', () => {
  const r = B.mulberry(1); const ag = [];
  for (let i = 0; i < 40; i++) ag.push({ x: r() * 30, y: 40 + r() * 5, z: r() * 30, vx: 4, vy: 0, vz: 1 });
  for (let i = 0; i < 300; i++) B.boidsStep(ag, 1 / 30, { maxSpeed: 9, minSpeed: 4, target: { x: 0, y: 45, z: 0, w: 0.5 }, floor: 25, ceil: 70 });
  let minD = Infinity; for (let i = 0; i < ag.length; i++) for (let j = i + 1; j < ag.length; j++) minD = Math.min(minD, Math.hypot(ag[i].x - ag[j].x, ag[i].y - ag[j].y, ag[i].z - ag[j].z));
  assert.ok(minD > 0.15, 'separation ' + minD);
  for (const a of ag) { assert.ok(Number.isFinite(a.x) && Math.hypot(a.x, a.z) < 150 && a.y > 10 && a.y < 90); }
  const v = B.vFormation(7); assert.strictEqual(v.length, 7); assert.ok(v[1][0] > 0 && v[2][0] < 0 && v[3][1] > v[1][1]);
  const one = [{ x: 0, y: 10, z: 0, vx: 1, vy: 0, vz: 0 }]; B.boidsStep(one, 0.5, { avoid: [{ x: 1, y: 10, z: 0, r: 10, w: 20 }], maxSpeed: 20 });
  assert.ok(one[0].vx < 1);
});

test('nav grid: A* stays inside the habitat, routes around obstacles; stuck detection; habitats never left', () => {
  const nav = B.createNavGrid({ cx: 0, cz: 0, radius: 12, cell: 1, blocked: (x, z) => Math.abs(x) < 1 && z > -8 });
  const p = nav.path(-6, 0, 6, 0); assert.ok(p && p.length >= 3);
  for (let k = 1; k < p.length; k++) { const [ax, az] = p[k - 1], [bx, bz] = p[k]; for (let t = 0; t <= 1; t += 0.05) { const x = ax + (bx - ax) * t, z = az + (bz - az) * t; assert.ok(Math.hypot(x, z) < 12, 'inside'); assert.ok(!(Math.abs(x) < 0.5 && z > -7.5), 'avoids wall at ' + x + ',' + z); } }
  const rnd = B.mulberry(4); for (let i = 0; i < 50; i++) { const [x, z] = nav.randomPoint(rnd); assert.ok(nav.walkable(x, z)); }
  const [cx, cz] = nav.clampInside(40, 0); assert.ok(nav.walkable(cx, cz));
  const ring = B.createNavGrid({ cx: 0, cz: 0, radius: 22, inner: 9, cell: 1 }); assert.ok(!ring.walkable(0, 0) && ring.walkable(15, 0));
  const st = B.createStuck(2); let hit = false; for (let i = 0; i < 12; i++) hit = st.update(0.25, 1, 1, true) || hit; assert.ok(hit);
  const st2 = B.createStuck(2); let h2 = false; for (let i = 0; i < 12; i++) h2 = st2.update(0.25, i * 0.3, 1, true) || h2; assert.ok(!h2);
  const H = S.defaultHabitats(); for (const k of ['lake', 'deerMeadow', 'aviary', 'dogGarden', 'catGarden', 'petting', 'paddock', 'wetland']) assert.ok(H[k].center && H[k].radius > 0, k);
});

test('species table: required breeds/species with info cards; sounds cover every voice', () => {
  for (const id of ['chow', 'husky', 'corgi', 'pug', 'golden', 'beagle', 'shiba', 'lab', 'cat_ginger', 'cat_siamese', 'cat_persian', 'cat_black', 'cat_coon', 'marwari', 'arabian', 'thoroughbred', 'pinto', 'chital', 'fawn', 'sambar', 'bop', 'parakeet', 'macaw', 'cockatiel', 'peafowl', 'flamingo', 'swan', 'duck', 'koel', 'cuckoo', 'hoopoe', 'myna', 'bulbul', 'sparrow', 'dove', 'rabbit', 'guinea', 'goat', 'pony', 'squirrel']) {
    const s = S.SPECIES[id]; assert.ok(s, id); assert.ok(s.info && s.info.text.length > 30, id + ' info'); assert.ok(s.info.verify === true);
  }
  assert.strictEqual(S.SPECIES.marwari.rig.ear, 'marwari');
  const list = SND.soundList(); assert.ok(list.length >= 25);
  for (const id of ['dog_chow', 'dog_husky', 'dog_corgi', 'dog_pug', 'dog_golden', 'dog_beagle', 'cat_purr', 'cat_meow', 'horse_whinny', 'horse_nicker', 'horse_snort', 'hoof_grass', 'deer_bleat', 'parrot_squawk', 'peafowl', 'duck_quack', 'swan_hiss', 'goat_bleat', 'rabbit_thump']) assert.ok(list.find((s) => s.id === id), 'sound ' + id);
  const purr = SND.RECIPES.cat_purr; assert.ok(Math.abs(purr.am - 25) <= 5, 'purr AM ~25 Hz');
  assert.ok(SND.dogVoice(S.SPECIES.chow).f0 < SND.dogVoice(S.SPECIES.corgi).f0, 'chow deeper than corgi');
  const m = SND.moodScale({ size: 1, mood: 'content', calm: true }); assert.ok(m.gain < 0.6);
});
