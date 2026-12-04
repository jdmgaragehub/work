'use strict';
/**
 * Campus layout (A0/A2). Y-up, metres. The Central Courtyard (60 × 60 m) sits at the origin;
 * nine zone buildings ring it at radius 78 m. Each zone owns a 40 × 40 m footprint centred on `center`
 * with its entrance facing the courtyard. `yaw` = direction the entrance faces (radians, 0 = +Z).
 */
const R = 78;
let V2_ZONES_REF = null; // set below once V2 zones are defined
const ORDER = ['wundt', 'explab', 'neuro', 'sleep', 'learning', 'childdev', 'clinic', 'mohalla', 'library'];
const NAMES = {
  courtyard: ['Central Courtyard', 'مرکزی صحن'], wundt: ['Wundt Hall', 'ونڈٹ ہال'], explab: ['Experimental Lab Wing', 'تجرباتی لیب'],
  neuro: ['Neuro Atrium', 'نیورو ایٹریم'], sleep: ['Sleep & Consciousness Lab', 'نیند لیب'], learning: ['Learning Lab', 'سیکھنے کی لیب'],
  childdev: ['Child Development Suite', 'بچوں کی نشوونما'], clinic: ['Counselling & Clinic Centre', 'کلینک'], mohalla: ['Social Psychology Plaza — Mohalla', 'محلہ'],
  library: ['Methods & Stats Library', 'لائبریری'],
};
const ZONES = { courtyard: { id: 'courtyard', center: [0, 0, 0], yaw: 0, size: 60 } };
ORDER.forEach((id, i) => {
  const a = (i / ORDER.length) * Math.PI * 2; // wundt at north (−Z)
  const x = Math.sin(a) * R, z = -Math.cos(a) * R;
  ZONES[id] = { id, center: [x, 0, z], yaw: Math.atan2(-x, -z), size: 40 };
});
for (const id of Object.keys(ZONES)) { ZONES[id].name = NAMES[id][0]; ZONES[id].ur = NAMES[id][1]; }
/** Entry point: 24 m from centre toward the courtyard, facing the building. */
function entry(id) {
  const z = ZONES[id];
  if (z && z.yaw != null && V2_ZONES_REF && V2_ZONES_REF[id]) { const [x, , zz] = z.center; const hs = z.size / 2 + 6; const fx = Math.sin(z.yaw), fz = Math.cos(z.yaw); return { pos: [x + fx * hs, 1.65, zz + fz * hs], yaw: z.yaw }; } // stand outside the entrance, facing in
  if (id === 'courtyard') return { pos: [5, 1.65, 24], yaw: 0.2 };
  const [x, , zz] = z.center; const len = Math.hypot(x, zz);
  return { pos: [x - (x / len) * 24, 1.65, zz - (zz / len) * 24], yaw: Math.atan2(x, zz) + Math.PI };
}
function zoneAt(x, z) {
  let best = 'courtyard', bd = 34;
  for (const id of ORDER) { const c = ZONES[id].center; const d = Math.max(Math.abs(x - c[0]), Math.abs(z - c[2])); if (d < 26 && d < bd) { bd = d; best = id; } }
  return Math.max(Math.abs(x), Math.abs(z)) < 34 ? 'courtyard' : best;
}
/* ---------------- V2 extended campus (docs/V2_CONTRACTS.md §Layout) ----------------
 * The inner campus (ring zones, R = 78) keeps its V1 geometry. The OUTER PERIMETER WALL moves to
 * WALL_RADIUS = 240 m (V1 wall at 116 m becomes a low garden boundary with wide openings).
 * New zones sit in the annulus 116–240 m; the outside DISTRICT lies beyond the wall (south and east roads).
 * size = square footprint (m). gate = main entry (south), exitGate = exit (east).
 */
const WALL_RADIUS = 240;
const V2_ZONES = {
  gatehouse: { id: 'gatehouse', center: [0, 0, 226], yaw: 0, size: 48, name: 'Main Gate & Reception', ur: 'مرکزی دروازہ' },
  exitgate:  { id: 'exitgate',  center: [226, 0, 0], yaw: Math.PI / 2, size: 36, name: 'Exit Gate', ur: 'خروجی دروازہ' },
  grove:     { id: 'grove',     center: [-165, 0, 40], yaw: -Math.PI / 2, size: 120, name: 'Forest Garden & Mini Zoo', ur: 'باغ اور چڑیا گھر' },
  cafe:      { id: 'cafe',      center: [120, 0, 145], yaw: Math.PI * 0.8, size: 40, name: 'Chai Café & Terrace', ur: 'چائے کیفے' },
  pavilion:  { id: 'pavilion',  center: [150, 0, -120], yaw: Math.PI * 0.25, size: 50, name: 'Activity & Wellbeing Pavilion', ur: 'سرگرمی پویلین' },
  readgarden:{ id: 'readgarden',center: [-120, 0, 160], yaw: -Math.PI * 0.8, size: 40, name: 'Community Library & Reading Garden', ur: 'کتب خانہ باغ' },
};
const V2_ORDER = Object.keys(V2_ZONES);
for (const id of ['grove', 'cafe', 'pavilion', 'readgarden']) { const c = V2_ZONES[id].center; V2_ZONES[id].yaw = Math.atan2(-c[0], -c[2]); } // entrances face the campus centre
for (const id of V2_ORDER) ZONES[id] = V2_ZONES[id];
V2_ZONES_REF = V2_ZONES;
ZONES.district = { id: 'district', center: [0, 0, 300], yaw: Math.PI, size: 0, name: 'Commercial District', ur: 'تجارتی علاقہ' };
/** Outside district (beyond the wall). Roads are polylines of [x, z] in metres; lanes = per direction. */
const DISTRICT = { bounds: { minX: -380, maxX: 380, minZ: -380, maxZ: 420 }, name: 'Commercial District', ur: 'تجارتی علاقہ' };
const ROADS = [
  { id: 'main',   lanes: 2, width: 15, median: 2, pts: [[-380, 268], [0, 268], [380, 268]] },          // south commercial main road (4 lanes + median)
  { id: 'east',   lanes: 1, width: 9, median: 0, pts: [[268, -380], [268, 0], [268, 268]] },           // east road past the exit gate
  { id: 'cross',  lanes: 1, width: 9, median: 0, pts: [[-150, 268], [-150, 420]] },                     // cross road into the blocks
  { id: 'cross2', lanes: 1, width: 9, median: 0, pts: [[150, 268], [150, 420]] },
  { id: 'back',   lanes: 1, width: 9, median: 0, pts: [[-380, 360], [-150, 360], [150, 360], [380, 360]] },
];
const ROUNDABOUT = { center: [0, 330], radius: 18 };                                                     // chowk south of the main gate
function zoneAtV2(x, z) {
  for (const id of V2_ORDER) { const c = V2_ZONES[id].center, hs = V2_ZONES[id].size / 2; if (Math.abs(x - c[0]) < hs && Math.abs(z - c[2]) < hs) return id; }
  const r = Math.hypot(x, z);
  if (r > WALL_RADIUS) return 'district';
  return zoneAt(x, z);
}
module.exports = { ZONES, ORDER, NAMES, entry, zoneAt: zoneAtV2, zoneAtV1: zoneAt, RING_RADIUS: R, WALL_RADIUS, V2_ZONES, V2_ORDER, DISTRICT, ROADS, ROUNDABOUT };
