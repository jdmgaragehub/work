'use strict';
/**
 * Flora species catalogue + tier budgets (B3). PURE: no THREE, no DOM — unit-tested in test/flora.test.js.
 *
 * Every tree is grown by treegen.js from one of these parameter sets. Heights are metres, angles radians.
 * `atlas` names the leaf/flower card cells drawn by flora/textures.js; `bark` names the bark layer.
 * Botanical notes follow WS2.1 (A1/B1 verify): cherry Prunus serrulata, Japanese maple Acer palmatum,
 * semal Bombax ceiba, kachnar Bauhinia variegata, plum/almond Prunus, gulmohar Delonix regia, neem
 * Azadirachta indica, pencil tree Polyalthia longifolia 'Pendula', peepal Ficus religiosa, banyan Ficus
 * benghalensis, date palm Phoenix dactylifera, royal palm Roystonea regia, weeping willow Salix babylonica,
 * bamboo (Bambusa). Values are artistic approximations of real form, not survey data.
 */

/** Leaf / flower card cells in the flora atlas (4 × 4 grid). */
const ATLAS = {
  neem: 0, gulmohar_leaf: 1, maple: 2, cherry: 3, kachnar: 4, plum: 5, semal: 6, gulmohar_flower: 7,
  peepal: 8, pencil: 9, willow: 10, palm: 11, bamboo: 12, banyan: 13, bougainvillea: 14, petals: 15,
};
const ATLAS_GRID = 4;
/** Bark layers (texture array). */
const BARK = { cherry: 0, neem: 1, gulmohar: 2, maple: 3, semal: 4, kachnar: 5, palm: 6, bamboo: 7, ficus: 8, willow: 9 };
const BARK_LAYERS = 10;

/**
 * Branch level spec: n children per parent, spread (angle from parent axis), len (fraction of parent length),
 * start/end (where along the parent children sprout), up (gravitropism: + bends up, − droops), rad (radius ratio).
 */
const SPECIES = {
  neem: {
    name: 'Neem', latin: 'Azadirachta indica', hero: true, height: [12, 16], crownW: 0.85, trunkFrac: 0.34, trunkR: 0.032,
    shape: 'round', flare: 0.45, buttress: 0, lean: 0.04, bark: 'neem',
    levels: [
      { n: 8, spread: [0.55, 0.95], len: 0.52, start: 0.32, end: 0.9, up: 0.35, rad: 0.5, curve: 0.25 },
      { n: 5, spread: [0.5, 0.9], len: 0.55, start: 0.25, end: 1, up: 0.25, rad: 0.55, curve: 0.3 },
      { n: 4, spread: [0.5, 1.0], len: 0.6, start: 0.3, end: 1, up: 0.15, rad: 0.55, curve: 0.3 },
    ],
    leaf: { cell: 'neem', size: 1.25, perTip: 5, hsl: [0.24, 0.55, 0.26], var: 0.04, droop: 0.35 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Dense rounded crown, pinnate serrated leaflets, fissured grey bark, white flower panicles.',
  },
  gulmohar: {
    name: 'Gulmohar', latin: 'Delonix regia', hero: true, height: [9, 12], crownW: 1.55, trunkFrac: 0.26, trunkR: 0.045,
    shape: 'umbrella', flare: 0.6, buttress: 0.5, lean: 0.05, bark: 'gulmohar',
    levels: [
      { n: 6, spread: [0.9, 1.25], len: 0.75, start: 0.75, end: 1, up: -0.05, rad: 0.55, curve: 0.35 },
      { n: 5, spread: [0.5, 0.9], len: 0.55, start: 0.25, end: 1, up: 0.2, rad: 0.5, curve: 0.25 },
      { n: 4, spread: [0.6, 1.1], len: 0.5, start: 0.3, end: 1, up: 0.35, rad: 0.55, curve: 0.2 },
    ],
    leaf: { cell: 'gulmohar_leaf', size: 1.35, perTip: 4, hsl: [0.27, 0.55, 0.3], var: 0.03, droop: 0.1, flat: 0.8 },
    flower: { cell: 'gulmohar_flower', frac: 0.42, size: 0.95 },
    petals: { color: [0.86, 0.17, 0.06], rate: 1 }, carpet: { color: [0.82, 0.16, 0.06], radius: 1.0, density: 1 },
    note: 'Flat umbrella crown, buttressed trunk, feathery bipinnate leaves, flame-red flowers, red petal carpet.',
  },
  cherry: {
    name: 'Cherry', latin: 'Prunus serrulata', hero: true, height: [7, 9.5], crownW: 1.15, trunkFrac: 0.3, trunkR: 0.04,
    shape: 'vase', flare: 0.35, buttress: 0, lean: 0.06, bark: 'cherry',
    levels: [
      { n: 5, spread: [0.55, 0.8], len: 0.7, start: 0.85, end: 1, up: 0.15, rad: 0.6, curve: 0.3 },
      { n: 5, spread: [0.7, 1.15], len: 0.55, start: 0.3, end: 1, up: -0.12, rad: 0.5, curve: 0.25 },
      { n: 4, spread: [0.5, 1.0], len: 0.5, start: 0.3, end: 1, up: 0.05, rad: 0.55, curve: 0.2 },
    ],
    leaf: { cell: 'cherry', size: 0.95, perTip: 5, hsl: [0.95, 0.55, 0.82], var: 0.02, droop: 0.15, bloom: true },
    flower: { cell: 'cherry', frac: 0 },
    petals: { color: [0.98, 0.78, 0.84], rate: 1.4 }, carpet: { color: [0.97, 0.8, 0.86], radius: 1.1, density: 1 },
    note: 'Broad vase crown of layered horizontal limbs, pink-white five-petal blossom clusters, falling petals.',
  },
  maple: {
    name: 'Japanese maple', latin: 'Acer palmatum (crimson)', hero: true, height: [4, 6], crownW: 1.35, trunkFrac: 0.18, trunkR: 0.045,
    shape: 'layered', flare: 0.4, buttress: 0, lean: 0.08, bark: 'maple',
    levels: [
      { n: 4, spread: [0.6, 0.95], len: 0.75, start: 0.6, end: 1, up: 0.1, rad: 0.62, curve: 0.4 },
      { n: 5, spread: [0.9, 1.3], len: 0.55, start: 0.2, end: 1, up: -0.18, rad: 0.5, curve: 0.3 },
      { n: 4, spread: [0.6, 1.1], len: 0.45, start: 0.3, end: 1, up: 0.0, rad: 0.55, curve: 0.2 },
    ],
    leaf: { cell: 'maple', size: 0.85, perTip: 6, hsl: [0.99, 0.75, 0.33], var: 0.025, droop: 0.05, flat: 0.9, glow: 1 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: { color: [0.62, 0.08, 0.07], radius: 0.9, density: 0.5 },
    note: 'Low layered canopy of palmate crimson leaves that glow when back-lit.',
  },
  semal: {
    name: 'Semal (red silk-cotton)', latin: 'Bombax ceiba', hero: true, height: [13, 17], crownW: 0.85, trunkFrac: 0.45, trunkR: 0.035,
    shape: 'tiered', flare: 0.6, buttress: 0.55, lean: 0.02, bark: 'semal',
    levels: [
      { n: 9, spread: [1.25, 1.45], len: 0.34, start: 0.35, end: 0.98, up: 0.12, rad: 0.42, curve: 0.15, whorl: 3 },
      { n: 4, spread: [0.4, 0.8], len: 0.5, start: 0.3, end: 1, up: 0.35, rad: 0.55, curve: 0.2 },
      { n: 3, spread: [0.4, 0.8], len: 0.45, start: 0.4, end: 1, up: 0.45, rad: 0.55, curve: 0.15 },
    ],
    leaf: { cell: 'semal', size: 0.8, perTip: 3, hsl: [0.0, 0.0, 1.0], var: 0.02, droop: 0.0, bare: true },
    flower: { cell: 'semal', frac: 0 },
    petals: { color: [0.8, 0.1, 0.06], rate: 0.5 }, carpet: { color: [0.72, 0.08, 0.05], radius: 0.8, density: 0.6 },
    note: 'Tall straight buttressed trunk with whorled horizontal branches, bare in bloom, big cup-shaped red flowers.',
  },
  kachnar: {
    name: 'Kachnar (orchid tree)', latin: 'Bauhinia variegata', hero: true, height: [6, 8.5], crownW: 1.05, trunkFrac: 0.28, trunkR: 0.035,
    shape: 'round', flare: 0.3, buttress: 0, lean: 0.1, bark: 'kachnar',
    levels: [
      { n: 5, spread: [0.55, 0.95], len: 0.6, start: 0.6, end: 1, up: 0.15, rad: 0.58, curve: 0.45 },
      { n: 4, spread: [0.6, 1.0], len: 0.55, start: 0.3, end: 1, up: 0.0, rad: 0.5, curve: 0.35 },
      { n: 4, spread: [0.5, 1.0], len: 0.5, start: 0.3, end: 1, up: 0.0, rad: 0.55, curve: 0.3 },
    ],
    leaf: { cell: 'kachnar', size: 0.95, perTip: 5, hsl: [0.0, 0.0, 1.0], var: 0.02, droop: 0.2, bloom: true },
    flower: { cell: 'kachnar', frac: 0 },
    petals: { color: [0.86, 0.55, 0.78], rate: 0.6 }, carpet: { color: [0.85, 0.55, 0.78], radius: 1.0, density: 0.7 },
    note: 'Irregular spreading crown, bilobed leaves, pink-purple orchid-like five-petal flowers.',
  },
  plum: {
    name: 'Almond / plum blossom', latin: 'Prunus dulcis / P. domestica', hero: true, height: [5, 7], crownW: 1.15, trunkFrac: 0.24, trunkR: 0.04,
    shape: 'vase', flare: 0.3, buttress: 0, lean: 0.1, bark: 'kachnar',
    levels: [
      { n: 5, spread: [0.55, 0.9], len: 0.65, start: 0.75, end: 1, up: 0.25, rad: 0.58, curve: 0.5 },
      { n: 4, spread: [0.5, 0.95], len: 0.55, start: 0.3, end: 1, up: 0.25, rad: 0.5, curve: 0.4 },
      { n: 4, spread: [0.4, 0.9], len: 0.45, start: 0.3, end: 1, up: 0.3, rad: 0.55, curve: 0.3 },
    ],
    leaf: { cell: 'plum', size: 0.8, perTip: 5, hsl: [0.0, 0.0, 1.0], var: 0.015, droop: 0.05, bloom: true },
    flower: { cell: 'plum', frac: 0 },
    petals: { color: [0.97, 0.95, 0.93], rate: 0.8 }, carpet: { color: [0.96, 0.94, 0.92], radius: 1.0, density: 0.6 },
    note: 'Dark twiggy upright branches smothered in white five-petal blossom.',
  },
  peepal: {
    name: 'Peepal', latin: 'Ficus religiosa', hero: false, height: [13, 17], crownW: 1.15, trunkFrac: 0.28, trunkR: 0.05,
    shape: 'round', flare: 0.7, buttress: 0.35, lean: 0.03, bark: 'ficus',
    levels: [
      { n: 7, spread: [0.6, 1.0], len: 0.6, start: 0.6, end: 1, up: 0.2, rad: 0.55, curve: 0.35 },
      { n: 5, spread: [0.5, 1.0], len: 0.55, start: 0.25, end: 1, up: 0.1, rad: 0.5, curve: 0.3 },
      { n: 3, spread: [0.5, 1.0], len: 0.5, start: 0.3, end: 1, up: 0.0, rad: 0.55, curve: 0.2 },
    ],
    leaf: { cell: 'peepal', size: 1.2, perTip: 5, hsl: [0.25, 0.5, 0.3], var: 0.03, droop: 0.3, tremble: 1.6 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Broad crown of heart-shaped leaves with long drip tips that tremble in the lightest breeze.',
  },
  banyan: {
    name: 'Banyan', latin: 'Ficus benghalensis', hero: false, height: [14, 17], crownW: 2.0, trunkFrac: 0.3, trunkR: 0.085, landmark: true,
    shape: 'umbrella', flare: 0.8, buttress: 0.6, lean: 0.0, bark: 'ficus', aerialRoots: 26,
    levels: [
      { n: 9, spread: [1.05, 1.35], len: 0.85, start: 0.6, end: 1, up: 0.0, rad: 0.5, curve: 0.3 },
      { n: 5, spread: [0.5, 1.0], len: 0.5, start: 0.2, end: 1, up: 0.2, rad: 0.5, curve: 0.3 },
      { n: 3, spread: [0.5, 1.0], len: 0.5, start: 0.3, end: 1, up: 0.15, rad: 0.55, curve: 0.2 },
    ],
    leaf: { cell: 'banyan', size: 1.3, perTip: 5, hsl: [0.26, 0.5, 0.24], var: 0.03, droop: 0.2 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Landmark: vast spreading crown held up by curtains of aerial prop roots.',
  },
  pencil: {
    name: 'Pencil tree (Ashoka)', latin: "Polyalthia longifolia 'Pendula'", hero: false, height: [9, 12], crownW: 0.26, trunkFrac: 0.06, trunkR: 0.022,
    shape: 'columnar', flare: 0.25, buttress: 0, lean: 0.0, bark: 'kachnar',
    levels: [
      { n: 22, spread: [1.2, 1.5], len: 0.13, start: 0.05, end: 0.98, up: -0.55, rad: 0.32, curve: 0.2, taperLen: 0.75 },
      { n: 3, spread: [0.4, 0.8], len: 0.6, start: 0.3, end: 1, up: -0.4, rad: 0.5, curve: 0.2 },
    ],
    leaf: { cell: 'pencil', size: 0.95, perTip: 5, hsl: [0.27, 0.6, 0.22], var: 0.03, droop: 0.9 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Narrow columnar spire of drooping, wavy-edged long leaves; classic avenue tree.',
  },
  willow: {
    name: 'Weeping willow', latin: 'Salix babylonica', hero: false, height: [7, 10], crownW: 1.3, trunkFrac: 0.3, trunkR: 0.045,
    shape: 'weeping', flare: 0.4, buttress: 0, lean: 0.1, bark: 'willow',
    levels: [
      { n: 6, spread: [0.5, 0.9], len: 0.55, start: 0.6, end: 1, up: 0.25, rad: 0.55, curve: 0.3 },
      { n: 6, spread: [0.6, 1.1], len: 0.75, start: 0.3, end: 1, up: -1.0, rad: 0.4, curve: 0.2 },
    ],
    leaf: { cell: 'willow', size: 1.6, perTip: 4, hsl: [0.2, 0.5, 0.36], var: 0.03, droop: 1.0, hang: true },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Long hanging curtains of narrow leaves that swish in the wind (lake edge).',
  },
  date_palm: {
    name: 'Date palm', latin: 'Phoenix dactylifera', hero: false, height: [8, 12], crownW: 0.6, trunkR: 0.03, shape: 'palm', bark: 'palm',
    fronds: 24, frondLen: 3.8, frondArch: 0.55, trunkCurve: 0.08, flare: 0.2,
    leaf: { cell: 'palm', size: 1, perTip: 1, hsl: [0.2, 0.32, 0.36], var: 0.03 }, flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Rough trunk of old leaf bases, crown of stiff grey-green arching fronds.',
  },
  royal_palm: {
    name: 'Royal palm', latin: 'Roystonea regia', hero: false, height: [13, 17], crownW: 0.5, trunkR: 0.022, shape: 'palm', bark: 'palm',
    fronds: 16, frondLen: 4.2, frondArch: 0.9, trunkCurve: 0.0, crownshaft: true, bulge: 0.25, flare: 0.25,
    leaf: { cell: 'palm', size: 1, perTip: 1, hsl: [0.25, 0.5, 0.33], var: 0.03 }, flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Smooth pale column with a green crownshaft and drooping feather fronds.',
  },
  bamboo: {
    name: 'Bamboo clump', latin: 'Bambusa sp.', hero: false, height: [7, 10], crownW: 0.5, trunkR: 0.006, shape: 'clump', bark: 'bamboo',
    culms: 22, flare: 0,
    leaf: { cell: 'bamboo', size: 0.9, perTip: 3, hsl: [0.22, 0.55, 0.36], var: 0.04, droop: 0.6 }, flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Dense clump of segmented culms arching outward with feathery leaf sprays (bamboo clack in wind).',
  },
  shrub: {
    name: 'Flowering shrub', latin: 'mixed (hibiscus, ixora, jasmine)', hero: false, height: [1.1, 1.8], crownW: 1.4, trunkFrac: 0.05, trunkR: 0.04,
    shape: 'bush', flare: 0, buttress: 0, lean: 0.1, bark: 'kachnar',
    levels: [
      { n: 7, spread: [0.35, 0.9], len: 0.85, start: 0.0, end: 0.3, up: 0.25, rad: 0.45, curve: 0.3 },
      { n: 3, spread: [0.5, 1.0], len: 0.5, start: 0.3, end: 1, up: 0.15, rad: 0.5, curve: 0.3 },
    ],
    leaf: { cell: 'banyan', size: 0.5, perTip: 7, hsl: [0.27, 0.55, 0.25], var: 0.04, droop: 0.2 },
    flower: { cell: 'bougainvillea', frac: 0.2, size: 0.45 }, petals: null, carpet: null,
    note: 'Generic flowering shrub for beds and edges.',
  },
  bougainvillea: {
    name: 'Bougainvillea', latin: 'Bougainvillea glabra', hero: false, height: [2.2, 3.2], crownW: 1.5, trunkFrac: 0.05, trunkR: 0.03,
    shape: 'bush', flare: 0, buttress: 0, lean: 0.15, bark: 'kachnar',
    levels: [
      { n: 6, spread: [0.3, 0.8], len: 0.9, start: 0.0, end: 0.3, up: 0.1, rad: 0.45, curve: 0.5 },
      { n: 4, spread: [0.6, 1.2], len: 0.55, start: 0.3, end: 1, up: -0.3, rad: 0.5, curve: 0.4 },
    ],
    leaf: { cell: 'bougainvillea', size: 0.7, perTip: 6, hsl: [0.0, 0.0, 1.0], var: 0.03, droop: 0.4 },
    flower: { cell: null, frac: 0 }, petals: null, carpet: null,
    note: 'Arching cascades of magenta papery bracts.',
  },
};
const SPECIES_IDS = Object.keys(SPECIES);
/** The five R5 headline species (variants count as their group). */
const HEADLINE = { cherry: ['cherry'], red: ['maple', 'semal'], blossom: ['kachnar', 'plum'], gulmohar: ['gulmohar'], neem: ['neem'] };

/* ------------------------------------------------------------ budgets */
const TIERS = ['low', 'medium', 'high', 'ultra'];
/** Per hero tree triangle budget (LOD0) — WS2.1. */
const TREE_TRIS = { low: 2500, medium: 8000, high: 20000, ultra: 30000 };
/** LOD1/LOD2 as a fraction of LOD0; impostor = 2 triangles. */
const LOD_FRAC = [1, 0.36, 0.1];
/** LOD switch distances (m) per tier: [lod0→1, lod1→2, lod2→impostor], fade band ±band/2. */
const LOD_DIST = {
  low: [16, 42, 95], medium: [22, 55, 120], high: [28, 70, 150], ultra: [36, 90, 190],
};
const LOD_BAND = 6;
/** Visible grass blade budget — WS2.2. */
const GRASS_BLADES = { low: 120000, medium: 500000, high: 1200000, ultra: 2000000 };
const GRASS = {
  chunk: 16, nearR: 15, farR: 50, midFrac: 0.4,
  segNear: { low: 3, medium: 4, high: 5, ultra: 6 }, segMid: { low: 2, medium: 2, high: 3, ultra: 3 },
  // average visible chunk counts (empirical: 70° fov, typical pitch) used to turn the blade budget into a density
  visNearChunks: 6, visMidChunks: 24,
};
/** Tree count scale per tier (≥150 hero + ≥400 far at high/ultra; WS2.1). */
const TREE_COUNTS = { low: { hero: 150, far: 400 }, medium: { hero: 160, far: 420 }, high: { hero: 175, far: 460 }, ultra: { hero: 190, far: 520 } };

function tierOf(t) { return TIERS.includes(t) ? t : 'medium'; }
/** Triangle budget for a given LOD level of a hero tree. */
function lodBudget(tier, lod) { return Math.floor(TREE_TRIS[tierOf(tier)] * LOD_FRAC[Math.max(0, Math.min(2, lod))]); }
/** Blades per m² near the camera so that the expected visible blade count meets the tier budget. */
function grassDensity(tier) {
  const B = GRASS_BLADES[tierOf(tier)], c = GRASS.chunk * GRASS.chunk;
  return B / (c * (GRASS.visNearChunks + GRASS.visMidChunks * GRASS.midFrac));
}
/** Instances per 16 m chunk for the near and mid ring. */
function grassPerChunk(tier) {
  const d = grassDensity(tier), c = GRASS.chunk * GRASS.chunk;
  const near = Math.round(d * c); const mid = Math.round(near * GRASS.midFrac);
  return { near, mid, density: d };
}
/** Expected visible blades for given visible chunk counts (budget check). */
function expectedBlades(tier, nearChunks, midChunks) {
  const p = grassPerChunk(tier);
  return p.near * (nearChunks == null ? GRASS.visNearChunks : nearChunks) + p.mid * (midChunks == null ? GRASS.visMidChunks : midChunks);
}
/** Triangles per blade for `seg` segments (quads + a tip triangle). */
function bladeTris(seg) { return (seg - 1) * 2 + 1; }

/** LOD level for distance d with the tier table (no band). 3 = impostor. */
function lodFor(tier, d) { const L = LOD_DIST[tierOf(tier)]; return d < L[0] ? 0 : d < L[1] ? 1 : d < L[2] ? 2 : 3; }
/** All LOD levels that draw an instance at distance d (two inside a cross-fade band). */
function lodsFor(tier, d, band) {
  const L = LOD_DIST[tierOf(tier)], h = (band == null ? LOD_BAND : band) / 2, out = [];
  const edges = [0].concat(L, [Infinity]);
  for (let k = 0; k < 4; k++) { const a = k === 0 ? -1 : edges[k] - h, b = edges[k + 1] + h; if (d >= a && d < b) out.push(k); }
  return out;
}

/* ------------------------------------------------------------ hashing (identical in GLSL, see grass.js) */
/** 32-bit integer hash (lowbias32). */
function hash32(x) {
  x = x >>> 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16; return x >>> 0;
}
/** Hash of (a, b, c) → [0,1). */
function hash3(a, b, c) { return hash32((hash32((hash32(a | 0) ^ (b | 0)) >>> 0) ^ (c | 0)) >>> 0) / 4294967296; }
/** Blade position inside a chunk from chunk integer coords + instance id (mirrors the grass vertex shader). */
function bladePos(cx, cz, id, chunk) {
  chunk = chunk || GRASS.chunk;
  const hc = hash32((Math.imul((cx + 4096) >>> 0, 73856093) ^ Math.imul((cz + 4096) >>> 0, 19349663)) >>> 0);
  const h1 = hash32((hc + (id >>> 0)) >>> 0);
  const h2 = hash32((h1 ^ 0x9e3779b9) >>> 0);
  return [cx * chunk + (h1 / 4294967296) * chunk, cz * chunk + (h2 / 4294967296) * chunk];
}

/** Validate a species entry (used by tests and at build time). Returns a list of problems (empty = valid). */
function validateSpecies(id, s) {
  const p = [];
  if (!s || typeof s !== 'object') return ['missing'];
  if (!Array.isArray(s.height) || !(s.height[0] > 0) || !(s.height[1] >= s.height[0]) || s.height[1] > 40) p.push('height');
  if (!(s.trunkR > 0 && s.trunkR < 0.2)) p.push('trunkR');
  if (!(s.crownW > 0 && s.crownW < 3)) p.push('crownW');
  if (!BARK.hasOwnProperty(s.bark)) p.push('bark');
  if (!s.leaf || !ATLAS.hasOwnProperty(s.leaf.cell)) p.push('leaf.cell');
  if (s.flower && s.flower.cell && !ATLAS.hasOwnProperty(s.flower.cell)) p.push('flower.cell');
  if (['palm', 'clump'].includes(s.shape)) { if (s.shape === 'palm' && !(s.fronds > 4)) p.push('fronds'); if (s.shape === 'clump' && !(s.culms > 3)) p.push('culms'); }
  else {
    if (!Array.isArray(s.levels) || !s.levels.length || s.levels.length > 4) p.push('levels');
    else s.levels.forEach((L, i) => { if (!(L.n >= 1 && L.n <= 40) || !(L.len > 0 && L.len <= 1.2) || !(L.rad > 0 && L.rad <= 1) || !(L.start >= 0 && L.end <= 1 && L.start < L.end) || !Array.isArray(L.spread)) p.push('level' + i); });
    if (!(s.trunkFrac >= 0 && s.trunkFrac < 1)) p.push('trunkFrac');
  }
  return p;
}

module.exports = {
  SPECIES, SPECIES_IDS, HEADLINE, ATLAS, ATLAS_GRID, BARK, BARK_LAYERS, TIERS, TREE_TRIS, LOD_FRAC, LOD_DIST, LOD_BAND,
  GRASS_BLADES, GRASS, TREE_COUNTS, tierOf, lodBudget, grassDensity, grassPerChunk, expectedBlades, bladeTris, lodFor, lodsFor,
  hash32, hash3, bladePos, validateSpecies,
};
