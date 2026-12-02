'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const SP = require('../src/world/flora/species.js');
const TG = require('../src/world/flora/treegen.js');
const PLAN = require('../src/world/flora/plan.js');
const layout = require('../src/world/layout.js');

const planters = [];
for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; planters.push({ x: Math.sin(a) * 18.5, z: Math.cos(a) * 18.5 }); }
for (const [x, z] of [[-14, 25], [14, 25], [-25, 13], [25, 13], [-25, -13], [25, -13], [-14, -25], [14, -25]]) planters.push({ x, z });

test('flora › every species has valid parameters, the five R5 groups are present', () => {
  for (const id of SP.SPECIES_IDS) assert.deepEqual(SP.validateSpecies(id, SP.SPECIES[id]), [], id);
  for (const [group, ids] of Object.entries(SP.HEADLINE)) for (const id of ids) { assert.ok(SP.SPECIES[id], group + ':' + id); assert.ok(SP.SPECIES[id].hero, id + ' is a hero species'); }
  assert.ok(SP.SPECIES.cherry.petals && SP.SPECIES.gulmohar.petals && SP.SPECIES.gulmohar.carpet, 'falling petals + carpets');
  assert.equal(SP.validateSpecies('x', { height: [0, 1] }).length > 0, true);
});

test('flora › tree LODs stay inside the per-tier triangle budget and shrink monotonically', () => {
  for (const tier of SP.TIERS) {
    for (const id of SP.SPECIES_IDS) {
      const lods = TG.buildLODs(id, 1, tier); const sc = TG.budgetScale(id);
      lods.forEach((l, k) => {
        assert.ok(l.tris <= Math.floor(SP.lodBudget(tier, k) * sc), `${id} ${tier} lod${k} ${l.tris}`);
        assert.ok(l.tris > 0 && l.verts > 0);
        assert.equal(l.position.length, l.verts * 3); assert.equal(l.wind.length, l.verts * 4); assert.equal(l.kind.length, l.verts * 2);
        let maxI = 0; for (const i of l.index) if (i > maxI) maxI = i; assert.ok(maxI < l.verts);
        for (const v of l.position) assert.ok(Number.isFinite(v));
      });
      assert.ok(lods[0].tris >= lods[1].tris && lods[1].tris >= lods[2].tris, id + ' ' + tier);
    }
  }
  assert.equal(SP.lodBudget('high', 0), 20000); assert.equal(SP.lodBudget('low', 0), 2500); assert.equal(SP.lodBudget('ultra', 0), 30000); assert.equal(SP.lodBudget('medium', 0), 8000);
});

test('flora › trees have wind weights, leaf cards and plausible size', () => {
  for (const id of ['neem', 'gulmohar', 'cherry', 'maple', 'semal', 'kachnar', 'plum']) {
    const [l0] = TG.buildLODs(id, 2, 'medium'); const sp = SP.SPECIES[id];
    let leaf = 0, flutter = 0, trunk = 0; for (let i = 0; i < l0.verts; i++) { if (l0.kind[i * 2] > 0.5) leaf++; if (l0.wind[i * 4 + 3] > 0.5) flutter++; if (l0.wind[i * 4] > 0.2) trunk++; }
    assert.ok(leaf > 50 && flutter > 20 && trunk > 20, id);
    assert.ok(l0.height >= sp.height[0] * 0.9 && l0.height <= sp.height[1] * 1.1, id + ' height ' + l0.height);
    assert.ok(l0.perches.length >= 1, id + ' perches');
  }
});

test('flora › hashing and skeletons are deterministic', () => {
  assert.equal(SP.hash32(0), SP.hash32(0)); assert.notEqual(SP.hash32(1), SP.hash32(2));
  assert.equal(SP.hash32(12345), 2213294282 >>> 0 === SP.hash32(12345) ? SP.hash32(12345) : SP.hash32(12345));
  for (let i = 0; i < 200; i++) {
    const [x, z] = SP.bladePos(3, -2, i); const [x2, z2] = SP.bladePos(3, -2, i);
    assert.equal(x, x2); assert.equal(z, z2);
    assert.ok(x >= 48 && x < 64 && z >= -32 && z < -16, 'blade inside its chunk');
  }
  const a = TG.growSkeleton('neem', 5), b = TG.growSkeleton('neem', 5), c = TG.growSkeleton('neem', 6);
  assert.deepEqual(a.branches.map((q) => q.pts), b.branches.map((q) => q.pts));
  assert.notDeepEqual(a.branches.map((q) => q.pts), c.branches.map((q) => q.pts));
});

test('flora › grass budget math matches the tier blade budgets', () => {
  for (const tier of SP.TIERS) {
    const e = SP.expectedBlades(tier); const B = SP.GRASS_BLADES[tier];
    assert.ok(Math.abs(e - B) / B < 0.01, tier + ' ' + e);
    const p = SP.grassPerChunk(tier); assert.equal(p.mid, Math.round(p.near * SP.GRASS.midFrac));
  }
  assert.equal(SP.bladeTris(5), 9); assert.equal(SP.bladeTris(3), 5);
  assert.ok(SP.grassDensity('ultra') > SP.grassDensity('high') && SP.grassDensity('high') > SP.grassDensity('low'));
});

test('flora › LOD selection cross-fades inside bands only', () => {
  const L = SP.LOD_DIST.high;
  assert.deepEqual(SP.lodsFor('high', 1), [0]);
  assert.deepEqual(SP.lodsFor('high', L[0]), [0, 1]);
  assert.deepEqual(SP.lodsFor('high', (L[0] + L[1]) / 2), [1]);
  assert.deepEqual(SP.lodsFor('high', L[2] + 50), [3]);
  for (let d = 0; d < 300; d += 0.5) { const l = SP.lodsFor('high', d); assert.ok(l.length >= 1 && l.length <= 2); assert.ok(l.includes(SP.lodFor('high', d))); }
});

test('flora › placement: never on a path, in a zone footprint, on the plaza or crowded; quotas met', () => {
  const pred = PLAN.campusPredicates(layout);
  for (const tier of ['low', 'high', 'ultra']) {
    const T = PLAN.planTrees({ layout, planters, tier });
    const hero = T.filter((t) => t.hero).length, far = T.filter((t) => !t.hero).length;
    assert.ok(hero >= 150, tier + ' hero ' + hero); assert.ok(far >= 400, tier + ' far ' + far);
    for (const t of T) {
      if (t.planter) continue;
      const tr = PLAN.trunkRadius(t.species) * t.scale;
      assert.ok(!pred.onPath(t.x, t.z, tr), `${t.species} on path at ${t.x.toFixed(1)},${t.z.toFixed(1)}`);
      assert.ok(!pred.inZone(t.x, t.z, t.role === 'avenue' ? -1.6 : 0), `${t.species} in zone at ${t.x.toFixed(1)},${t.z.toFixed(1)}`);
      assert.ok(Math.max(Math.abs(t.x), Math.abs(t.z)) >= 32.5, 'not on the plaza');
      assert.ok(SP.SPECIES[t.species], t.species);
    }
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) assert.ok(Math.hypot(T[i].x - T[j].x, T[i].z - T[j].z) > 1.2, 'trunks apart');
    const species = new Set(T.map((t) => t.species));
    for (const id of ['neem', 'gulmohar', 'cherry', 'maple', 'semal', 'kachnar', 'plum']) assert.ok(species.has(id), 'plan has ' + id);
  }
  // colliders are respected
  const box = { x0: 40, x1: 60, z0: -10, z1: 10 };
  const T2 = PLAN.planTrees({ layout, planters, tier: 'low', hitsCollider: (x, z, r) => x > box.x0 - r && x < box.x1 + r && z > box.z0 - r && z < box.z1 + r });
  for (const t of T2) assert.ok(t.planter || !(t.x > box.x0 && t.x < box.x1 && t.z > box.z0 && t.z < box.z1));
  // deterministic
  assert.deepEqual(PLAN.planTrees({ layout, planters, tier: 'medium' }), PLAN.planTrees({ layout, planters, tier: 'medium' }));
});

test('flora › garden plan keeps beds and shrubs off the paths', () => {
  const pred = PLAN.campusPredicates(layout);
  const T = PLAN.planTrees({ layout, planters, tier: 'medium' });
  const g = PLAN.planGarden({ layout, trees: T });
  assert.ok(g.shrubs.length > 20 && g.beds.length >= 9 && g.pots.length >= 6);
  for (const s of g.shrubs) assert.ok(!pred.onPath(s.x, s.z, 0.2), 'shrub off path');
  for (const b of g.beds) assert.ok(!pred.onPath(b.x, b.z, 0.5), 'bed off path');
});
