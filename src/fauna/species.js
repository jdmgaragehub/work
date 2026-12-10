'use strict';
/**
 * Fauna species & breed table (V2 WS5.3, owner B6). PURE data — no THREE, no DOM.
 *
 * Every entry: { id, name, group, kind:'quad'|'bird'|'small', habitat, rig:{…}, coat:{…}, gait speeds, foods, touch,
 *   temper:{shy, social, play, calm}, schedule:'diurnal'|'nocturnal'|'crepuscular', voice:{…}, info:{…} }.
 * Info cards: short, plain-language descriptions. Claims marked `verify: true` are queued for B1 (facts & ethics) review;
 * no conservation statistics are stated. Foods are species-appropriate only (no bread for waterfowl; no chocolate,
 * grapes or onion for dogs) — B1 verifies the lists.
 */

// Coat pattern flags read by the fur shader (rig.js): belly (light underside), mask (husky facial mask), saddle (beagle),
// points (siamese / bay legs-mane-tail), stripes (tabby), spots (chital), patches (pinto), socks (white lower legs),
// blaze (white face stripe), dapple (grey horse), muzzle (dark muzzle/mask: pug), cheeks (shiba urajiro), wrinkles.
const C = (base, light, dark, f) => Object.assign({ base, light, dark }, f || {});

const FOODS = {
  dog_treat: { id: 'dog_treat', name: 'dog biscuit (plain, dog-safe)', icon: '🦴' },
  cat_treat: { id: 'cat_treat', name: 'cat treat (meat-based)', icon: '🐟' },
  carrot: { id: 'carrot', name: 'carrot pieces', icon: '🥕' },
  hay: { id: 'hay', name: 'a handful of hay', icon: '🌾' },
  apple: { id: 'apple', name: 'apple slices (no core)', icon: '🍏' },
  pellets: { id: 'pellets', name: 'herbivore pellets', icon: '🟤' },
  leaves: { id: 'leaves', name: 'fresh browse leaves', icon: '🍃' },
  seed: { id: 'seed', name: 'bird seed mix', icon: '🌻' },
  fruit: { id: 'fruit', name: 'chopped fruit', icon: '🍈' },
  grain: { id: 'grain', name: 'duck grain (not bread)', icon: '🌾' },
  lettuce: { id: 'lettuce', name: 'shredded lettuce', icon: '🥬' },
  greens: { id: 'greens', name: 'leafy greens', icon: '🥬' },
  nuts: { id: 'nuts', name: 'unsalted peanuts', icon: '🥜' },
  shrimp: { id: 'shrimp', name: 'flamingo pellets', icon: '🦐' },
  koi_food: { id: 'koi_food', name: 'koi pellets', icon: '🟠' },
};

// ----------------------------------------------------------------------------------------------- quadruped rig params
// sh: shoulder height (m); len: body length (chest→rump, m); dep: chest depth/sh; wid: body width/len;
// leg: thickness; neck: length (m), neckUp: raise angle; head: length (m); muz: muzzle length fraction of head; muzW;
// skull: width/head; ear: type, earS: size (m); tail: type, tailL (m); fur: base fur length (m); mane: neck fur ×;
// hoof: true for ungulates; hindHock: horse/deer-like hind leg; stance: leg spread; jowl: jowl/cheek droop.
const DOG = (o) => Object.assign({ group: 'dog', kind: 'quad', habitat: 'dogGarden', touch: 'yes', schedule: 'diurnal', foods: ['dog_treat', 'carrot'], speeds: { walk: 1.1, trot: 2.4, canter: 4.2, gallop: 7 } }, o);
const CAT = (o) => Object.assign({ group: 'cat', kind: 'quad', habitat: 'catGarden', touch: 'yes', schedule: 'crepuscular', foods: ['cat_treat'], speeds: { walk: 0.7, trot: 1.6, canter: 3, gallop: 6 } }, o);
const HORSE = (o) => Object.assign({ group: 'horse', kind: 'quad', habitat: 'paddock', touch: 'yes', ride: true, schedule: 'diurnal', foods: ['carrot', 'apple', 'hay'], speeds: { walk: 1.6, trot: 3.6, canter: 6, gallop: 10 } }, o);

const SPECIES = {
  /* ------------------------------------------------------------------ dogs */
  chow: DOG({ name: 'Chow Chow', rig: { sh: 0.48, len: 0.5, dep: 0.5, wid: 0.5, leg: 1.25, neck: 0.12, neckUp: 0.7, head: 0.24, muz: 0.32, muzW: 0.9, skull: 0.95, ear: 'small', earS: 0.06, tail: 'curl', tailL: 0.3, fur: 0.06, mane: 2.2, jowl: 0.3, straightHind: true, eyeS: 0.75, tongue: 0x2c2846 },
    coat: C(0xb5602c, 0xd99a5e, 0x7a3a18, { belly: 0.35 }), temper: { shy: 0.3, social: 0.35, play: 0.25, calm: 0.85 },
    voice: { kind: 'dog', f0: 260, form: 0.7, style: 'gruff' },
    info: { latin: 'Canis familiaris', text: 'A sturdy spitz-type breed with a lion-like ruff, deep-set eyes and a stilted, straight-legged gait. It is known for a blue-black tongue and a reserved, dignified temperament.', verify: true } }),
  husky: DOG({ name: 'Siberian Husky', rig: { sh: 0.55, len: 0.58, dep: 0.45, wid: 0.36, leg: 1, neck: 0.15, neckUp: 0.6, head: 0.24, muz: 0.45, muzW: 0.7, skull: 0.8, ear: 'erect', earS: 0.09, tail: 'sickle', tailL: 0.38, fur: 0.035, mane: 1.3, eyeColor: [0x6fb7e8, 0x6fb7e8] },
    coat: C(0x55595f, 0xf1efe9, 0x2c2e31, { belly: 1, mask: 1 }), temper: { shy: 0.1, social: 0.9, play: 0.9, calm: 0.4 },
    voice: { kind: 'dog', f0: 420, form: 1, style: 'howl' },
    info: { latin: 'Canis familiaris', text: 'A medium sled-dog breed from north-east Asia, with erect triangular ears, a facial mask, a sickle-shaped brush tail and often blue or two-coloured eyes. Friendly and very vocal — it "talks" and howls more than it barks.', verify: true } }),
  corgi: DOG({ name: 'Pembroke Welsh Corgi', rig: { sh: 0.27, len: 0.55, dep: 0.55, wid: 0.42, leg: 1.35, neck: 0.1, neckUp: 0.65, head: 0.2, muz: 0.45, muzW: 0.7, skull: 0.85, ear: 'erect', earS: 0.095, tail: 'fluff', tailL: 0.16, fur: 0.035, mane: 1.4, rumpFluff: 1 },
    coat: C(0xc8742c, 0xf3eee4, 0x8a4a1d, { belly: 1, socks: 0.9, blaze: 0.8 }), temper: { shy: 0.15, social: 0.85, play: 0.85, calm: 0.5 },
    voice: { kind: 'dog', f0: 640, form: 1.45, style: 'sharp' },
    info: { latin: 'Canis familiaris', text: 'A small herding dog from Wales: very short legs on a long body, large upright ears, a fox-like face and a famously fluffy rear. Bred to move cattle by nipping at heels, so it is alert and bright.', verify: true } }),
  pug: DOG({ name: 'Pug', rig: { sh: 0.3, len: 0.36, dep: 0.6, wid: 0.6, leg: 1.45, neck: 0.06, neckUp: 0.7, head: 0.15, muz: 0.06, muzW: 1.35, skull: 1.5, ear: 'fold', earS: 0.06, tail: 'tightcurl', tailL: 0.12, fur: 0.012, mane: 1, eyeS: 1.35, jowl: 0.4 },
    coat: C(0xd8b48a, 0xe6cba7, 0x1c1714, { muzzle: 1, wrinkles: 1, earsDark: 1 }), temper: { shy: 0.1, social: 0.95, play: 0.6, calm: 0.75 },
    voice: { kind: 'dog', f0: 560, form: 1.3, style: 'snort' },
    info: { latin: 'Canis familiaris', text: 'A compact toy breed with a short, flat, wrinkled face, large dark eyes and a tightly curled tail. Its short muzzle means it tires and overheats easily, so it needs shade and gentle play.', verify: true } }),
  golden: DOG({ name: 'Golden Retriever', rig: { sh: 0.57, len: 0.62, dep: 0.48, wid: 0.36, leg: 1.05, neck: 0.17, neckUp: 0.55, head: 0.26, muz: 0.46, muzW: 0.75, skull: 0.85, ear: 'drop', earS: 0.11, tail: 'plume', tailL: 0.42, fur: 0.045, mane: 1.3, feather: 1, jowl: 0.15 },
    coat: C(0xd39a4b, 0xeac28a, 0xa86b2c, { belly: 0.4 }), temper: { shy: 0.05, social: 0.95, play: 0.85, calm: 0.75 },
    voice: { kind: 'dog', f0: 330, form: 0.85, style: 'soft' },
    info: { latin: 'Canis familiaris', text: 'A gentle gundog bred to retrieve waterfowl, with a dense golden water-repellent coat, feathered legs and tail and a soft mouth. Often trained as a guide or therapy dog.', verify: true } }),
  beagle: DOG({ name: 'Beagle', rig: { sh: 0.37, len: 0.42, dep: 0.5, wid: 0.38, leg: 1.1, neck: 0.12, neckUp: 0.55, head: 0.2, muz: 0.45, muzW: 0.75, skull: 0.85, ear: 'long', earS: 0.12, tail: 'stern', tailL: 0.24, fur: 0.012, mane: 1, jowl: 0.25 },
    coat: C(0xb7742f, 0xf2efe8, 0x1d1a18, { belly: 1, saddle: 1, socks: 1, blaze: 0.7, tailTip: 1 }), temper: { shy: 0.1, social: 0.9, play: 0.8, calm: 0.5 },
    voice: { kind: 'dog', f0: 480, form: 1.1, style: 'bay' },
    info: { latin: 'Canis familiaris', text: 'A small scent hound with long soft ears and a tricolour coat. Bred to track by scent in packs, it follows its nose and "bays" — a long, musical howl-bark.', verify: true } }),
  shiba: DOG({ name: 'Shiba Inu', rig: { sh: 0.39, len: 0.42, dep: 0.48, wid: 0.36, leg: 1.05, neck: 0.11, neckUp: 0.65, head: 0.19, muz: 0.42, muzW: 0.7, skull: 0.9, ear: 'erect', earS: 0.07, tail: 'curl', tailL: 0.24, fur: 0.03, mane: 1.3 },
    coat: C(0xc66b34, 0xf3e7d3, 0x8f461d, { belly: 1, cheeks: 1 }), temper: { shy: 0.5, social: 0.4, play: 0.5, calm: 0.6 },
    voice: { kind: 'dog', f0: 560, form: 1.2, style: 'sharp' },
    info: { latin: 'Canis familiaris', text: 'A small, fox-like spitz breed from Japan with small triangular ears, a curled tail and cream "urajiro" markings on the cheeks, chest and belly. Independent and clean.', verify: true } }),
  lab: DOG({ name: 'Labrador Retriever', rig: { sh: 0.57, len: 0.6, dep: 0.5, wid: 0.4, leg: 1.12, neck: 0.15, neckUp: 0.55, head: 0.26, muz: 0.46, muzW: 0.82, skull: 0.9, ear: 'drop', earS: 0.09, tail: 'otter', tailL: 0.4, fur: 0.012, mane: 1, jowl: 0.2 },
    coat: C(0x1b1918, 0x24211f, 0x111010, { belly: 0.1 }), temper: { shy: 0.05, social: 0.95, play: 0.9, calm: 0.7 },
    voice: { kind: 'dog', f0: 320, form: 0.85, style: 'soft' },
    info: { latin: 'Canis familiaris', text: 'A friendly retriever with a short, dense coat (black, yellow or chocolate) and a thick "otter" tail used as a rudder when swimming. Widely trained as an assistance dog.', verify: true } }),

  /* ------------------------------------------------------------------ cats */
  cat_ginger: CAT({ name: 'Ginger tabby cat', rig: { sh: 0.25, len: 0.4, dep: 0.42, wid: 0.32, leg: 0.8, neck: 0.07, neckUp: 0.6, head: 0.1, muz: 0.2, muzW: 0.85, skull: 1.18, ear: 'cat', earS: 0.053, tail: 'cat', tailL: 0.3, fur: 0.012, mane: 1, cat: true, eyeColor: [0xc9a43a, 0xc9a43a] },
    coat: C(0xd88a3e, 0xf0c48a, 0xa4521f, { stripes: 1, belly: 0.6 }), temper: { shy: 0.3, social: 0.6, play: 0.7, calm: 0.6 },
    voice: { kind: 'cat', f0: 620 }, info: { latin: 'Felis catus', text: 'A domestic cat with an orange mackerel or classic tabby coat; most ginger cats are male because the orange colour gene is carried on the X chromosome.', verify: true } }),
  cat_siamese: CAT({ name: 'Siamese cat', rig: { sh: 0.25, len: 0.42, dep: 0.38, wid: 0.28, leg: 0.75, neck: 0.08, neckUp: 0.6, head: 0.1, muz: 0.2, muzW: 0.85, skull: 1.18, ear: 'cat', earS: 0.063, tail: 'cat', tailL: 0.32, fur: 0.006, mane: 1, cat: true, eyeColor: [0x4f8fe0, 0x4f8fe0] },
    coat: C(0xeadfca, 0xf6efe2, 0x4a3226, { points: 1 }), temper: { shy: 0.2, social: 0.9, play: 0.8, calm: 0.4 },
    voice: { kind: 'cat', f0: 720, talky: 1 }, info: { latin: 'Felis catus', text: 'A slender breed with a pale body, darker "points" on the face, ears, legs and tail, and blue eyes. The point pattern comes from a temperature-sensitive enzyme: cooler body parts grow darker fur. Famously chatty.', verify: true } }),
  cat_persian: CAT({ name: 'Persian cat', rig: { sh: 0.25, len: 0.4, dep: 0.5, wid: 0.38, leg: 0.9, neck: 0.05, neckUp: 0.6, head: 0.11, muz: 0.08, muzW: 1, skull: 1.3, ear: 'catsmall', earS: 0.035, tail: 'brush', tailL: 0.24, fur: 0.045, mane: 1.4, cat: true, eyeColor: [0xc8742a, 0xc8742a], eyeS: 1.2 },
    coat: C(0xefe9df, 0xf7f3ec, 0xc9bca8, { belly: 0.3 }), temper: { shy: 0.4, social: 0.6, play: 0.25, calm: 0.95 },
    voice: { kind: 'cat', f0: 560 }, info: { latin: 'Felis catus', text: 'A long-haired breed with a round face, short muzzle and a very thick coat that needs daily grooming. Typically calm and quiet.', verify: true } }),
  cat_black: CAT({ name: 'Black cat', rig: { sh: 0.25, len: 0.4, dep: 0.42, wid: 0.3, leg: 0.8, neck: 0.07, neckUp: 0.6, head: 0.1, muz: 0.2, muzW: 0.85, skull: 1.18, ear: 'cat', earS: 0.055, tail: 'cat', tailL: 0.31, fur: 0.01, mane: 1, cat: true, eyeColor: [0xbfbf2e, 0xbfbf2e] },
    coat: C(0x151313, 0x1d1a19, 0x0d0c0c), temper: { shy: 0.45, social: 0.5, play: 0.6, calm: 0.6 },
    voice: { kind: 'cat', f0: 640 }, info: { latin: 'Felis catus', text: 'A domestic cat with a solid black coat and usually gold or green eyes. In some cultures black cats are considered lucky; they are as friendly as any other cat.', verify: true } }),
  cat_coon: CAT({ name: 'Maine Coon-style longhair', rig: { sh: 0.3, len: 0.52, dep: 0.45, wid: 0.32, leg: 0.95, neck: 0.08, neckUp: 0.6, head: 0.1, muz: 0.2, muzW: 0.85, skull: 1.18, ear: 'tufted', earS: 0.068, tail: 'brush', tailL: 0.36, fur: 0.035, mane: 1.8, cat: true, eyeColor: [0x9fae3a, 0x9fae3a] },
    coat: C(0x6c5641, 0xd8c7ad, 0x2e231a, { stripes: 1, belly: 0.8 }), temper: { shy: 0.15, social: 0.8, play: 0.6, calm: 0.85 },
    voice: { kind: 'cat', f0: 820, trill: 1 }, info: { latin: 'Felis catus', text: 'A large, sturdy longhair with a shaggy ruff, tufted ears and a long bushy tail; often called a "gentle giant". It chirps and trills more than it meows.', verify: true } }),

  /* ------------------------------------------------------------------ horses */
  marwari: HORSE({ name: 'Marwari horse', rig: { sh: 1.55, len: 1.5, dep: 0.42, wid: 0.32, leg: 0.95, neck: 0.75, neckUp: 0.95, head: 0.6, muz: 0.55, muzW: 0.75, skull: 0.8, ear: 'marwari', earS: 0.16, tail: 'horse', tailL: 0.75, fur: 0.004, mane: 1, hoof: true, hindHock: true, maneHair: 0x1a1210 },
    coat: C(0x6a3a1c, 0x8a5634, 0x1a1210, { points: 0.9, blaze: 0.9 }), temper: { shy: 0.15, social: 0.75, play: 0.3, calm: 0.85 },
    voice: { kind: 'horse', f0: 520 }, info: { latin: 'Equus caballus', text: 'A hardy riding horse from the Marwar region of Rajasthan, India, best known for ear tips that curve inward until they nearly touch. Historically a cavalry horse; tough in heat and on sand.', verify: true } }),
  arabian: HORSE({ name: 'Arabian horse (grey)', rig: { sh: 1.5, len: 1.42, dep: 0.42, wid: 0.31, leg: 0.9, neck: 0.75, neckUp: 1.0, head: 0.54, muz: 0.5, muzW: 0.68, skull: 0.85, dished: 1, ear: 'horse', earS: 0.13, tail: 'horse', tailL: 0.75, tailHigh: 1, fur: 0.004, mane: 1, hoof: true, hindHock: true, maneHair: 0xd8d6d0 },
    coat: C(0xbdbcb8, 0xe6e5e1, 0x5d5c5a, { dapple: 1, muzzleDarkSoft: 1 }), temper: { shy: 0.25, social: 0.8, play: 0.4, calm: 0.65 },
    voice: { kind: 'horse', f0: 560 }, info: { latin: 'Equus caballus', text: 'An ancient desert breed with a dished face, large eyes, an arched neck and a high-carried tail. Grey Arabians are born dark and lighten with age.', verify: true } }),
  thoroughbred: HORSE({ name: 'Thoroughbred (bay)', rig: { sh: 1.63, len: 1.58, dep: 0.4, wid: 0.29, leg: 0.88, neck: 0.8, neckUp: 0.85, head: 0.62, muz: 0.55, muzW: 0.7, skull: 0.78, ear: 'horse', earS: 0.14, tail: 'horse', tailL: 0.8, fur: 0.003, mane: 1, hoof: true, hindHock: true, maneHair: 0x120c0a },
    coat: C(0x7a3d1c, 0x9a5a30, 0x140d0a, { points: 1, socks: 0.25 }), temper: { shy: 0.3, social: 0.7, play: 0.4, calm: 0.55 },
    voice: { kind: 'horse', f0: 500 }, info: { latin: 'Equus caballus', text: 'A tall, fine-boned breed developed for racing, with long legs and a deep chest. "Bay" means a reddish-brown body with black mane, tail and lower legs.', verify: true } }),
  pinto: HORSE({ name: 'Pinto horse', rig: { sh: 1.5, len: 1.48, dep: 0.44, wid: 0.33, leg: 0.98, neck: 0.72, neckUp: 0.9, head: 0.6, muz: 0.55, muzW: 0.75, skull: 0.8, ear: 'horse', earS: 0.13, tail: 'horse', tailL: 0.75, fur: 0.004, mane: 1, hoof: true, hindHock: true, maneHair: 0x3a2416 },
    coat: C(0xf0ece4, 0xf6f3ee, 0x5a321c, { patches: 1 }), temper: { shy: 0.1, social: 0.85, play: 0.4, calm: 0.85 },
    voice: { kind: 'horse', f0: 520 }, info: { latin: 'Equus caballus', text: '"Pinto" describes a colour pattern, not a breed: large patches of white and another colour. Every pinto\'s pattern is unique.', verify: true } }),
  pony: HORSE({ name: 'Pony', habitat: 'petting', ride: false, rig: { sh: 1.1, len: 1.1, dep: 0.46, wid: 0.36, leg: 1.1, neck: 0.5, neckUp: 0.85, head: 0.45, muz: 0.5, muzW: 0.8, skull: 0.9, ear: 'horse', earS: 0.1, tail: 'horse', tailL: 0.6, fur: 0.02, mane: 1, hoof: true, hindHock: true, maneHair: 0xe8d3a6 },
    coat: C(0x9c5428, 0xbd7a46, 0x6b3417, { blaze: 1 }), speeds: { walk: 1.2, trot: 2.8, canter: 4.6, gallop: 7.5 }, temper: { shy: 0.05, social: 0.9, play: 0.4, calm: 0.95 },
    voice: { kind: 'horse', f0: 700 }, info: { latin: 'Equus caballus', text: 'A small horse under about 14.2 hands (147 cm) at the withers, with a thick mane and coat and a reputation for being clever and sturdy. This one lives in the petting corner.', verify: true } }),

  /* ------------------------------------------------------------------ deer */
  chital: { name: 'Spotted deer (chital)', group: 'deer', kind: 'quad', habitat: 'deerMeadow', touch: 'trust', schedule: 'crepuscular', foods: ['pellets', 'leaves'], speeds: { walk: 1.1, trot: 2.6, canter: 5.5, gallop: 10 },
    rig: { sh: 0.88, len: 0.85, dep: 0.42, wid: 0.27, leg: 0.75, neck: 0.4, neckUp: 0.95, head: 0.27, muz: 0.55, muzW: 0.55, skull: 0.65, ear: 'deer', earS: 0.13, tail: 'deer', tailL: 0.18, fur: 0.004, mane: 1, hoof: true, hindHock: true, antlers: 'chital' },
    coat: C(0xb7652d, 0xf3ece0, 0x4a2a17, { spots: 1, belly: 1, dorsal: 1 }), temper: { shy: 0.75, social: 0.95, play: 0.2, calm: 0.4 },
    voice: { kind: 'deer', f0: 900 }, info: { latin: 'Axis axis', text: 'A deer of the Indian subcontinent with a rufous coat covered in white spots that it keeps into adulthood. Herds graze in open woodland and give a sharp alarm call when they sense danger.', verify: true } },
  fawn: { name: 'Chital fawn', group: 'deer', kind: 'quad', habitat: 'deerMeadow', touch: 'trust', schedule: 'crepuscular', foods: ['pellets'], speeds: { walk: 0.8, trot: 2, canter: 4, gallop: 7 },
    rig: { sh: 0.5, len: 0.45, dep: 0.42, wid: 0.27, leg: 0.7, neck: 0.22, neckUp: 0.95, head: 0.17, muz: 0.45, muzW: 0.6, skull: 0.75, ear: 'deer', earS: 0.1, tail: 'deer', tailL: 0.1, fur: 0.004, mane: 1, hoof: true, hindHock: true, eyeS: 1.2 },
    coat: C(0xbd7035, 0xf3ece0, 0x5a321a, { spots: 1.2, belly: 1 }), temper: { shy: 0.9, social: 1, play: 0.6, calm: 0.3 },
    voice: { kind: 'deer', f0: 1300, fawn: 1 }, info: { latin: 'Axis axis', text: 'A young spotted deer. Fawns stay close to their mothers and the herd; please watch from a distance unless one comes to you.', verify: true } },
  sambar: { name: 'Sambar-style deer', group: 'deer', kind: 'quad', habitat: 'deerMeadow', touch: 'trust', schedule: 'nocturnal', foods: ['pellets', 'leaves'], speeds: { walk: 1.2, trot: 2.8, canter: 5.5, gallop: 9 },
    rig: { sh: 1.25, len: 1.15, dep: 0.45, wid: 0.3, leg: 0.95, neck: 0.5, neckUp: 0.9, head: 0.4, muz: 0.55, muzW: 0.6, skull: 0.6, ear: 'deerwide', earS: 0.17, tail: 'deer', tailL: 0.25, fur: 0.015, mane: 1.8, hoof: true, hindHock: true, antlers: 'sambar' },
    coat: C(0x5c4632, 0x8a7258, 0x2e2217, { belly: 0.3 }), temper: { shy: 0.6, social: 0.4, play: 0.1, calm: 0.6 },
    voice: { kind: 'deer', f0: 420, stag: 1 }, info: { latin: 'Rusa unicolor (style)', text: 'A large, dark-brown deer with a shaggy neck and broad ears; stags carry three-tined antlers. Mostly active at dusk and night in forest.', verify: true } },

  /* ------------------------------------------------------------------ petting corner + small */
  goat: { name: 'Goat', group: 'goat', kind: 'quad', habitat: 'petting', touch: 'yes', schedule: 'diurnal', foods: ['hay', 'leaves', 'carrot'], speeds: { walk: 0.9, trot: 2, canter: 3.5, gallop: 6 },
    rig: { sh: 0.68, len: 0.65, dep: 0.5, wid: 0.32, leg: 0.95, neck: 0.25, neckUp: 0.8, head: 0.24, muz: 0.5, muzW: 0.6, skull: 0.7, ear: 'goat', earS: 0.15, tail: 'goat', tailL: 0.1, fur: 0.018, mane: 1, hoof: true, hindHock: true, horns: 1, beard: 1 },
    coat: C(0xf0ece4, 0xf6f2ea, 0x3d2c20, { patchesSmall: 1 }), temper: { shy: 0.1, social: 0.9, play: 0.8, calm: 0.5 },
    voice: { kind: 'goat', f0: 420 }, info: { latin: 'Capra hircus', text: 'A curious, sociable browser that prefers leaves and shrubs to grass. Goats have rectangular pupils that give a wide field of view.', verify: true } },
  rabbit: { name: 'Rabbit', group: 'rabbit', kind: 'quad', habitat: 'petting', touch: 'yes', schedule: 'crepuscular', foods: ['hay', 'greens', 'carrot'], hop: true, speeds: { walk: 0.5, trot: 1.4, canter: 3, gallop: 6 },
    rig: { sh: 0.16, len: 0.24, dep: 0.7, wid: 0.5, leg: 0.9, neck: 0.03, neckUp: 0.6, head: 0.08, muz: 0.4, muzW: 0.8, skull: 1, ear: 'rabbit', earS: 0.1, tail: 'puff', tailL: 0.04, fur: 0.012, mane: 1, hop: true },
    coat: C(0xa8896a, 0xf1ece4, 0x6a5440, { belly: 1 }), temper: { shy: 0.55, social: 0.7, play: 0.5, calm: 0.4 },
    voice: { kind: 'rabbit', f0: 1200 }, info: { latin: 'Oryctolagus cuniculus', text: 'Rabbits are prey animals: they twitch their noses to sample scents and thump a hind foot to warn others. Hay should make up most of their diet.', verify: true } },
  guinea: { name: 'Guinea pig', group: 'guinea', kind: 'quad', habitat: 'petting', touch: 'yes', schedule: 'diurnal', foods: ['hay', 'greens'], speeds: { walk: 0.35, trot: 0.8, canter: 1.4, gallop: 2 },
    rig: { sh: 0.08, len: 0.2, dep: 0.85, wid: 0.65, leg: 1.1, neck: 0.02, neckUp: 0.4, head: 0.075, muz: 0.35, muzW: 0.9, skull: 1.05, ear: 'petal', earS: 0.025, tail: 'none', tailL: 0, fur: 0.012, mane: 1 },
    coat: C(0xc58a4c, 0xf3ede2, 0x2a2018, { patches: 1 }), temper: { shy: 0.5, social: 0.9, play: 0.3, calm: 0.5 },
    voice: { kind: 'guinea', f0: 1600 }, info: { latin: 'Cavia porcellus', text: 'A small social rodent that "wheeks" when excited and needs fresh vitamin C-rich greens every day because, like humans, it cannot make its own vitamin C.', verify: true } },
  squirrel: { name: 'Indian palm squirrel', group: 'squirrel', kind: 'quad', habitat: 'courtyard', touch: 'watch', schedule: 'diurnal', foods: ['nuts'], speeds: { walk: 0.6, trot: 1.8, canter: 3.2, gallop: 5 },
    rig: { sh: 0.06, len: 0.14, dep: 0.8, wid: 0.5, leg: 0.8, neck: 0.02, neckUp: 0.7, head: 0.05, muz: 0.4, muzW: 0.7, skull: 0.95, ear: 'small', earS: 0.012, tail: 'squirrel', tailL: 0.16, fur: 0.008, mane: 1, hop: true },
    coat: C(0x8a7a66, 0xd8cdbb, 0x2f2720, { stripes3: 1, belly: 0.8 }), temper: { shy: 0.8, social: 0.4, play: 0.6, calm: 0.2 },
    voice: { kind: 'squirrel', f0: 4000 }, info: { latin: 'Funambulus palmarum', text: 'A small, quick squirrel with three pale stripes down its back, common in gardens across South Asia. It chirps a sharp "chip-chip" and flicks its tail when alarmed.', verify: true } },

  /* ------------------------------------------------------------------ birds (rig: bird) */
  bop: { name: 'Bird-of-paradise (Paradisaea-style)', group: 'bird', kind: 'bird', habitat: 'aviary', touch: 'watch', schedule: 'diurnal', foods: [], bird: { size: 0.34, body: 0x6a3a1c, head: 0xe7c94a, throat: 0x1f7a52, wing: 0x5a3018, tail: 0x5a3018, beak: 0x9fb2c0, plumes: 0xf0b43a, wires: 1, irid: 1, display: 'plumes' },
    voice: { kind: 'bird', call: null, f0: 1400 }, info: { latin: 'Paradisaea sp.', text: 'Males of many birds-of-paradise clear a display perch and raise cascades of golden flank plumes to court females. Watch only — please do not touch.', verify: true } },
  parakeet: { name: 'Rose-ringed parakeet', group: 'bird', kind: 'bird', habitat: 'aviary', touch: 'trust', schedule: 'diurnal', foods: ['seed', 'fruit'], bird: { size: 0.4, body: 0x5cbc3a, head: 0x6ccc48, wing: 0x3f9a2a, tail: 0x4aa8a0, beak: 0xc8202a, ring: 1, tailLong: 1 },
    voice: { kind: 'bird', call: 'rose_ringed_parakeet' }, info: { latin: 'Psittacula krameri', text: 'A bright-green parakeet with a red hooked beak and a long tail; males have a black-and-rose neck ring. Common in South Asian cities, often in noisy flocks.', verify: true } },
  macaw: { name: 'Scarlet macaw', group: 'bird', kind: 'bird', habitat: 'aviary', touch: 'trust', schedule: 'diurnal', foods: ['seed', 'fruit', 'nuts'], bird: { size: 0.85, body: 0xd8202a, head: 0xe02a30, wing: 0x2a5ad0, wing2: 0xf2c418, tail: 0xc81e26, beak: 0xe8e0d0, beakDark: 1, face: 0xf3efe8, tailLong: 1.6 },
    voice: { kind: 'parrot', f0: 900, big: 1 }, info: { latin: 'Ara macao', text: 'A large Central and South American parrot with red, yellow and blue plumage and a bare white face. Macaws use their strong beaks and feet to open nuts.', verify: true } },
  macaw_by: { name: 'Blue-and-yellow macaw', group: 'bird', kind: 'bird', habitat: 'aviary', touch: 'trust', schedule: 'diurnal', foods: ['seed', 'fruit', 'nuts'], bird: { size: 0.85, body: 0xf2b418, head: 0x2a7ad8, wing: 0x2a6ad0, tail: 0x2a62c8, beak: 0x1c1c1c, face: 0xf3efe8, tailLong: 1.6 },
    voice: { kind: 'parrot', f0: 850, big: 1 }, info: { latin: 'Ara ararauna', text: 'A large macaw with blue upperparts and a golden-yellow chest; it can learn to imitate sounds.', verify: true } },
  cockatiel: { name: 'Cockatiel', group: 'bird', kind: 'bird', habitat: 'aviary', touch: 'trust', schedule: 'diurnal', foods: ['seed'], bird: { size: 0.32, body: 0x8a8a8a, head: 0xf2dc5a, cheek: 0xf08a3a, wing: 0x7a7a7a, wingBar: 0xf2f2f0, tail: 0x6a6a6a, beak: 0xb8b0a8, crest: 0xf2dc5a, tailLong: 1.1 },
    voice: { kind: 'parrot', f0: 2200, whistle: 1 }, info: { latin: 'Nymphicus hollandicus', text: 'A small Australian parrot with an expressive crest and orange cheek patches. Cockatiels whistle tunes and raise the crest when curious.', verify: true } },
  peafowl: { name: 'Indian peafowl (peacock)', group: 'bird', kind: 'bird', habitat: 'deerMeadow', touch: 'watch', schedule: 'diurnal', foods: ['grain'], bird: { size: 1.0, body: 0x1c4aa8, head: 0x1e56c0, wing: 0x8a6a46, tail: 0x2a6a3a, beak: 0xb0a090, crest: 0x1e56c0, irid: 1, display: 'fan', legLong: 0.4, ground: 1 },
    voice: { kind: 'bird', call: 'indian_peafowl' }, info: { latin: 'Pavo cristatus', text: 'The national bird of India. Males raise and shiver a train of long eye-spotted feathers in a fan to court peahens; their loud "may-awe" call carries far.', verify: true } },
  peahen: { name: 'Indian peafowl (peahen)', group: 'bird', kind: 'bird', habitat: 'deerMeadow', touch: 'watch', schedule: 'diurnal', foods: ['grain'], bird: { size: 0.85, body: 0x8a7a66, head: 0x5a7a5a, wing: 0x7a6a56, tail: 0x6a5a46, beak: 0xb0a090, crest: 0x6a7a5a, legLong: 0.4, ground: 1 },
    voice: { kind: 'bird', call: 'indian_peafowl' }, info: { latin: 'Pavo cristatus', text: 'The female peafowl is mottled brown with a green neck and a small crest — camouflage for sitting on her nest.', verify: true } },
  flamingo: { name: 'Greater flamingo', group: 'bird', kind: 'bird', habitat: 'wetland', touch: 'watch', schedule: 'diurnal', foods: ['shrimp'], bird: { size: 1.2, body: 0xf2b6b0, head: 0xf0a8a2, wing: 0xe86a6a, wingTip: 0x1a1a1a, tail: 0xe8a0a0, beak: 0xf0b8b0, beakTip: 1, legLong: 1.6, neckLong: 1.4, wader: 1 },
    voice: { kind: 'bird', call: 'greater_flamingo' }, info: { latin: 'Phoenicopterus roseus', text: 'Flamingos filter tiny shrimp and algae with their bent beaks held upside down; pigments in that food give them their pink colour.', verify: true } },
  swan: { name: 'Mute swan', group: 'bird', kind: 'bird', habitat: 'lake', touch: 'watch', schedule: 'diurnal', foods: ['grain', 'lettuce'], bird: { size: 1.3, body: 0xf6f5f0, head: 0xf6f5f0, wing: 0xf0efe8, tail: 0xf0efe8, beak: 0xe0702a, knob: 1, neckLong: 1.3, swim: 1 },
    voice: { kind: 'bird', call: 'whooper_swan' }, info: { latin: 'Cygnus olor', text: 'A large white swan with an orange bill and black knob. Despite the name it hisses, snorts and its wings make a loud throbbing sound in flight. Swans and ducks should never be fed bread.', verify: true } },
  duck: { name: 'Mallard duck', group: 'bird', kind: 'bird', habitat: 'lake', touch: 'trust', schedule: 'diurnal', foods: ['grain', 'lettuce'], bird: { size: 0.55, body: 0x8a7a6a, head: 0x1a6a3a, ring: 1, wing: 0x6a5a4a, spec: 0x3a4ad0, tail: 0x2a2a2a, beak: 0xd8c040, irid: 1, swim: 1 },
    voice: { kind: 'duck', f0: 300 }, info: { latin: 'Anas platyrhynchos', text: 'A dabbling duck: it tips head-down to feed on plants and small animals. Drakes have glossy green heads. Offer grain, peas or lettuce — bread is bad for ducks and pollutes ponds.', verify: true } },
  duck_spot: { name: 'Indian spot-billed duck', group: 'bird', kind: 'bird', habitat: 'lake', touch: 'trust', schedule: 'diurnal', foods: ['grain', 'lettuce'], bird: { size: 0.58, body: 0x7a6a58, head: 0xb8a890, wing: 0x5a4a3a, spec: 0x2a8a5a, tail: 0x3a3028, beak: 0x2a2a2a, beakTip: 2, swim: 1 },
    voice: { kind: 'duck', f0: 280 }, info: { latin: 'Anas poecilorhyncha', text: 'A large dabbling duck of South Asian wetlands with a dark bill tipped yellow and a red spot at the base.', verify: true } },
  koel: { name: 'Asian koel', group: 'bird', kind: 'bird', habitat: 'trees', touch: 'watch', schedule: 'diurnal', foods: [], bird: { size: 0.42, body: 0x101216, head: 0x101216, wing: 0x14161a, tail: 0x101216, beak: 0x8ab070, eye: 0xd0202a, irid: 0.5, tailLong: 1.2 },
    voice: { kind: 'bird', call: 'asian_koel' }, info: { latin: 'Eudynamys scolopaceus', text: 'A cuckoo whose rising "ko-el" calls ring out in spring and early summer. The glossy black male has a red eye; it lays its eggs in crows\' nests.', verify: true } },
  cuckoo: { name: 'Common cuckoo', group: 'bird', kind: 'bird', habitat: 'trees', touch: 'watch', schedule: 'diurnal', foods: [], bird: { size: 0.33, body: 0x6a7078, head: 0x6a7078, belly: 0xe8e4dc, bars: 1, wing: 0x5a6068, tail: 0x4a5058, beak: 0x3a3a30, eye: 0xe0b020, tailLong: 1.2 },
    voice: { kind: 'bird', call: 'common_cuckoo' }, info: { latin: 'Cuculus canorus', text: 'Known for the falling two-note "cu-ckoo" call. A grey bird with a barred belly that looks a little like a small hawk in flight.', verify: true } },
  hoopoe: { name: 'Eurasian hoopoe', group: 'bird', kind: 'bird', habitat: 'meadow', touch: 'watch', schedule: 'diurnal', foods: [], bird: { size: 0.27, body: 0xd8955a, head: 0xd8955a, wing: 0x1a1a1a, wingBar: 0xf2efe8, tail: 0x1a1a1a, beak: 0x2a2a2a, beakLong: 1, crest: 0xd8955a, crestTip: 1, ground: 1 },
    voice: { kind: 'bird', call: 'hoopoe' }, info: { latin: 'Upupa epops', text: 'A cinnamon bird with a fan-shaped crest and zebra-striped wings that probes lawns for insects with its long curved bill; it calls a soft "oop-oop-oop".', verify: true } },
  myna: { name: 'Common myna', group: 'bird', kind: 'bird', habitat: 'courtyard', touch: 'watch', schedule: 'diurnal', foods: ['seed'], bird: { size: 0.24, body: 0x5a3e2a, head: 0x14120f, wing: 0x4a3222, wingBar: 0xf2f0ea, tail: 0x241a14, beak: 0xf2c418, eyePatch: 0xf2c418, ground: 1 },
    voice: { kind: 'bird', call: 'common_myna' }, info: { latin: 'Acridotheres tristis', text: 'A confident brown starling with a yellow bill and eye patch that walks rather than hops. Mynas are excellent vocal mimics.', verify: true } },
  bulbul: { name: 'Red-vented bulbul', group: 'bird', kind: 'bird', habitat: 'courtyard', touch: 'watch', schedule: 'diurnal', foods: ['fruit'], bird: { size: 0.2, body: 0x4a4236, head: 0x141210, crest: 0x141210, wing: 0x3e372e, tail: 0x2a2520, vent: 0xc8202a, beak: 0x141210, scaly: 1 },
    voice: { kind: 'bird', call: 'red_vented_bulbul' }, info: { latin: 'Pycnonotus cafer', text: 'A garden bird with a black crested head and a bright red patch under the tail, often heard singing a cheerful "be-care-ful".', verify: true } },
  sparrow: { name: 'House sparrow', group: 'bird', kind: 'bird', habitat: 'courtyard', touch: 'watch', schedule: 'diurnal', foods: ['seed'], bird: { size: 0.15, body: 0x9a7a5a, head: 0x8a8a8a, bib: 0x1a1a1a, wing: 0x7a5232, wingBar: 0xf2f0ea, tail: 0x5a4230, beak: 0x2a2a2a, ground: 1 },
    voice: { kind: 'bird', call: 'house_sparrow' }, info: { latin: 'Passer domesticus', text: 'A small, sociable bird that lives alongside people. Males have a grey crown and black bib; flocks chirp and dust-bathe together.', verify: true } },
  dove: { name: 'Laughing dove', group: 'bird', kind: 'bird', habitat: 'courtyard', touch: 'watch', schedule: 'diurnal', foods: ['seed', 'grain'], bird: { size: 0.26, body: 0xb8876a, head: 0xc0a090, wing: 0x9a7058, wing2: 0x7a8aa0, tail: 0x8a6a58, beak: 0x2a2a2a, ground: 1 },
    voice: { kind: 'bird', call: 'laughing_dove' }, info: { latin: 'Spilopelia senegalensis', text: 'A small pinkish-brown dove with a speckled necklace, whose soft bubbling coo sounds like quiet laughter.', verify: true } },
};
for (const [id, s] of Object.entries(SPECIES)) s.id = id;

/** Small critters & ambient life (rendered as instanced swarms, not rigs). */
const CRITTERS = {
  tortoise: { name: 'Indian star tortoise-style', info: { latin: 'Geochelone sp. (style)', text: 'A slow, grazing tortoise with a domed shell patterned in star-like rays. It basks in the morning sun to warm up.', verify: true } },
  koi: { name: 'Koi', info: { latin: 'Cyprinus rubrofuscus (ornamental)', text: 'Ornamental carp bred for their colours. Koi recognise people who feed them and gather at the surface.', verify: true } },
  butterfly: { name: 'Butterflies', info: { latin: 'Lepidoptera', text: 'Butterflies warm their wings in the sun before flying and taste with their feet.', verify: true } },
  dragonfly: { name: 'Dragonflies', info: { latin: 'Odonata', text: 'Fast aerial hunters that patrol over water; their larvae live in ponds.', verify: true } },
  firefly: { name: 'Fireflies', info: { latin: 'Lampyridae', text: 'Beetles that glow by a chemical reaction (bioluminescence) to signal to mates at dusk.', verify: true } },
  bat: { name: 'Fruit bats & microbats', info: { latin: 'Chiroptera', text: 'Bats come out at dusk; many small bats hunt insects by echolocation, and fruit bats help pollinate trees.', verify: true } },
};

/** Fixed default population (species → [habitat, count]). Courtyard animals live in the campus garden. */
const POPULATION = [
  ['chow', 'dogGarden', 1], ['husky', 'dogGarden', 1], ['corgi', 'dogGarden', 1], ['pug', 'dogGarden', 1], ['golden', 'courtyard', 1],
  ['beagle', 'dogGarden', 1], ['shiba', 'dogGarden', 1], ['lab', 'dogGarden', 1],
  ['cat_ginger', 'courtyard', 1], ['cat_siamese', 'catGarden', 1], ['cat_persian', 'catGarden', 1], ['cat_black', 'courtyard', 1], ['cat_coon', 'catGarden', 1],
  ['marwari', 'paddock', 1], ['arabian', 'paddock', 1], ['thoroughbred', 'paddock', 1], ['pinto', 'paddock', 1],
  ['chital', 'deerMeadow', 5], ['fawn', 'deerMeadow', 2], ['sambar', 'deerMeadow', 1],
  ['goat', 'petting', 3], ['pony', 'petting', 1], ['rabbit', 'petting', 3], ['guinea', 'petting', 3], ['squirrel', 'courtyard', 3],
  ['bop', 'aviary', 2], ['parakeet', 'aviary', 3], ['macaw', 'aviary', 1], ['macaw_by', 'aviary', 1], ['cockatiel', 'aviary', 2],
  ['peafowl', 'deerMeadow', 1], ['peahen', 'deerMeadow', 2], ['flamingo', 'wetland', 5], ['swan', 'lake', 2], ['duck', 'lake', 3], ['duck_spot', 'lake', 2],
  ['koel', 'trees', 1], ['cuckoo', 'trees', 1], ['hoopoe', 'meadow', 1], ['myna', 'courtyard', 3], ['bulbul', 'courtyard', 2], ['sparrow', 'courtyard', 5], ['dove', 'courtyard', 2],
];

/**
 * Default habitats derived around the grove centre when world.habitats (B7) is absent. Pure: (gx, gz) → habitats.
 * The grove is 120 m square, entrance facing the campus (+x side).
 */
function defaultHabitats(gx = -165, gz = 40) {
  const H = (dx, dz, r, extra) => Object.assign({ center: [gx + dx, gz + dz], radius: r }, extra || {});
  return {
    lake: H(-18, -18, 17, { waterY: 0.05 }),
    wetland: H(-36, -6, 9),
    deerMeadow: H(-18, 30, 18),
    aviary: H(26, -32, 10, { height: 7 }),
    dogGarden: H(30, 26, 11, { fence: true }),
    catGarden: H(8, 42, 7, { fence: true }),
    petting: H(36, 2, 8, { fence: true }),
    paddock: H(12, -2, 13, { fence: true }),
    meadow: H(2, 18, 9),
    courtyard: { center: [0, 0], radius: 22, ring: [9, 22] }, // campus garden ring (outside the central plaza)
    trail: [[gx + 12, gz - 16], [gx + 0, gz - 40], [gx - 30, gz - 44], [gx - 46, gz - 20], [gx - 44, gz + 14], [gx - 30, gz + 48], [gx + 4, gz + 52], [gx + 24, gz + 40], [gx + 28, gz + 14], [gx + 22, gz - 2]],
    shelters: [[gx + 20, gz + 8], [gx - 4, gz + 30], [gx + 34, gz - 18]],
  };
}

/** Species-appropriate foods (ids) for a species; never includes bread. */
function foodsFor(id) { const s = SPECIES[id]; return s ? s.foods.slice() : []; }

/** Can the player touch this species given trust 0..1? → 'ok' | 'trust' | 'watch'. */
function touchRule(id, trust) {
  const s = SPECIES[id]; if (!s) return 'watch';
  if (s.touch === 'watch') return 'watch';
  if (s.touch === 'trust' && trust < 0.45) return 'trust';
  return 'ok';
}

module.exports = { SPECIES, CRITTERS, FOODS, POPULATION, defaultHabitats, foodsFor, touchRule };
