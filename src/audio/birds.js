'use strict';
/**
 * Procedural bird calls (V2 WS7.2, owner B8). Pure recipes + an offline renderer (node-testable) +
 * a WebAudio player + a time-of-day / weather chorus scheduler with koel–cuckoo call-and-response.
 *
 * HONESTY: every call here is a SYNTHESISED APPROXIMATION built from published descriptions
 * (pitch range, contour, rhythm). None is a recording, and none is claimed to be a faithful
 * reproduction of the species. Frequencies are documented, rounded ranges (docs/AUDIO_DESIGN.md).
 *
 * A phrase is { species, dur, notes: [note] }; a note is
 *   { t, dur, f: [[u, hz], ...] (pitch contour, u = 0..1 of the note), harm: [a1, a2, ...] (harmonic amps),
 *     fm: {rate, depth} (depth = fraction of f), am: {rate, depth 0..1}, noise: 0..1 (breath / rasp),
 *     nq: noise band Q, gain, a: attack s, r: release s }
 * Fauna (M7) can add species with `registerSpecies(id, recipe)`; `sing()` returns the phrase so a beak
 * animation can follow `notes[i].t / dur`.
 */

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* --------------------------------------------------------------- seeded RNG */
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
/** Small RNG facade: accepts a function, a core Rng ({next}) or a seed. */
function R(r) {
  const f = typeof r === 'function' ? r : r && typeof r.next === 'function' ? () => r.next() : mulberry(hash(r == null ? 'birds' : r));
  return { f, u: (a, b) => a + (b - a) * f(), i: (a, b) => a + Math.floor(f() * (b - a + 1)), p: (arr) => arr[Math.floor(f() * arr.length)], c: (p) => f() < p };
}

const N = (t, dur, f, o = {}) => Object.assign({ t, dur, f, harm: [1], fm: null, am: null, noise: 0, nq: 4, gain: 0.3, a: Math.min(0.02, dur / 4), r: Math.min(0.05, dur / 3) }, o);

/* -------------------------------------------------------------- recipes --- */
/* Each: { name, latin, bus, f0: [lo, hi] (documented fundamental bounds), dur: [lo, hi] phrase s,
 *         when: activity profile id, loud?, ambient (part of the background chorus), caption, gen(rng, o) } */
const SPECIES = {
  asian_koel: {
    name: 'Asian koel', latin: 'Eudynamys scolopaceus', f0: [550, 1550], dur: [5, 45], when: 'koel', ambient: true, signature: true,
    caption: '[an Asian koel calls "ko-el", rising and quickening]',
    desc: 'Male "ko-el": a short note then a rising whistle; bouts of 10–30 calls that accelerate and climb in pitch.',
    gen(r, o = {}) {
      const n = num(o.calls, r.i(10, 30));
      const notes = []; let t = 0;
      const base0 = r.u(640, 720);
      for (let i = 0; i < n; i++) {
        const k = n > 1 ? i / (n - 1) : 0;
        const base = base0 * (1 + 0.32 * Math.pow(k, 1.4)); // climbs through the bout
        const g = 0.2 + 0.12 * k; // and grows louder
        notes.push(N(t, 0.11, [[0, base * 0.96], [1, base]], { harm: [1, 0.16, 0.05], gain: g * 0.8, noise: 0.02, a: 0.015, r: 0.03 }));
        notes.push(N(t + 0.15, 0.34, [[0, base * 1.04], [0.7, base * 1.38], [1, base * 1.42]], { harm: [1, 0.18, 0.06], fm: { rate: 6, depth: 0.004 }, gain: g, noise: 0.03, a: 0.03, r: 0.07 }));
        t += 1.45 * Math.pow(0.6 / 1.45, k) + 0.15 + 0.34; // inter-call gap shrinks from ~1.45 s to ~0.6 s
      }
      return { notes, dur: t };
    },
  },
  common_cuckoo: {
    name: 'Common cuckoo', latin: 'Cuculus canorus', f0: [450, 780], dur: [2, 12], when: 'cuckoo', ambient: true, signature: true,
    caption: '[a cuckoo calls "cu-ckoo"]',
    desc: 'Male "cu-ckoo": two soft hooted notes, the second about a minor-to-major third lower, repeated about once a second.',
    gen(r, o = {}) {
      const n = num(o.calls, r.i(3, 9));
      const f1 = r.u(640, 720), ratio = r.u(0.79, 0.85);
      const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        notes.push(N(t, 0.17, [[0, f1 * 1.01], [1, f1 * 0.98]], { harm: [1, 0.08, 0.02], gain: 0.3, a: 0.025, r: 0.05 }));
        notes.push(N(t + 0.26, 0.3, [[0, f1 * ratio], [1, f1 * ratio * 0.97]], { harm: [1, 0.07, 0.02], gain: 0.27, a: 0.03, r: 0.1 }));
        t += r.u(0.95, 1.25);
      }
      return { notes, dur: t };
    },
  },
  rose_ringed_parakeet: {
    name: 'Rose-ringed parakeet', latin: 'Psittacula krameri', f0: [1600, 4300], dur: [0.3, 2.5], when: 'day', ambient: true,
    caption: '[parakeets screech "kee-ak"]', desc: 'Shrill, rasping "kee-ak" screeches, often in flight.',
    gen(r) {
      const n = r.i(2, 6); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(2200, 2800); const d = r.u(0.12, 0.2);
        notes.push(N(t, d, [[0, f], [0.35, f * 1.28], [1, f * 1.05]], { harm: [1, 0.5, 0.28], fm: { rate: r.u(70, 110), depth: 0.05 }, noise: 0.35, nq: 3, gain: 0.22, a: 0.008, r: 0.03 }));
        t += d + r.u(0.08, 0.25);
      }
      return { notes, dur: t };
    },
  },
  house_crow: {
    name: 'House crow', latin: 'Corvus splendens', f0: [380, 1000], dur: [0.3, 3], when: 'day', ambient: true,
    caption: '[a house crow caws "kaa"]', desc: 'Harsh, nasal "kaa-kaa", rich in harmonics with a raspy grain.',
    gen(r) {
      const n = r.i(1, 4); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(520, 760); const d = r.u(0.24, 0.38);
        notes.push(N(t, d, [[0, f * 0.94], [0.25, f], [1, f * 0.86]], { harm: [1, 0.85, 0.7, 0.5, 0.35, 0.2], am: { rate: r.u(38, 52), depth: 0.35 }, noise: 0.35, nq: 2, gain: 0.2, a: 0.02, r: 0.06 }));
        t += d + r.u(0.15, 0.35);
      }
      return { notes, dur: t };
    },
  },
  common_myna: {
    name: 'Common myna', latin: 'Acridotheres tristis', f0: [700, 4000], dur: [0.4, 4], when: 'day', ambient: true,
    caption: '[a myna chatters: whistles, gurgles and clicks]', desc: 'Varied chatter: gurgles, clicks, whistles and "chuk" notes.',
    gen(r) {
      const n = r.i(4, 9); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const kind = r.p(['whistle', 'gurgle', 'click', 'chuk']);
        if (kind === 'whistle') { const f = r.u(1500, 2600); const d = r.u(0.15, 0.3); notes.push(N(t, d, [[0, f], [1, f * r.u(1.15, 1.4)]], { harm: [1, 0.1], gain: 0.2 })); t += d; }
        else if (kind === 'gurgle') { const f = r.u(900, 1400); const d = r.u(0.18, 0.3); notes.push(N(t, d, [[0, f], [0.5, f * 1.3], [1, f * 0.9]], { harm: [1, 0.4, 0.2], fm: { rate: r.u(25, 40), depth: 0.12 }, noise: 0.1, gain: 0.18 })); t += d; }
        else if (kind === 'click') { const f = r.u(2800, 3800); notes.push(N(t, 0.035, [[0, f], [1, f * 0.9]], { harm: [1, 0.3], noise: 0.5, nq: 2, gain: 0.16, a: 0.002, r: 0.012 })); t += 0.035; }
        else { const f = r.u(800, 1100); notes.push(N(t, 0.08, [[0, f * 1.2], [1, f]], { harm: [1, 0.5, 0.3], noise: 0.2, gain: 0.18, a: 0.004, r: 0.03 })); t += 0.08; }
        t += r.u(0.06, 0.2);
      }
      return { notes, dur: t };
    },
  },
  red_vented_bulbul: {
    name: 'Red-vented bulbul', latin: 'Pycnonotus cafer', f0: [1300, 3300], dur: [0.3, 1.4], when: 'day', ambient: true,
    caption: '[a bulbul sings a cheerful "be-care-ful"]', desc: 'Cheerful short phrase often rendered "be-care-ful".',
    gen(r) {
      const base = r.u(1600, 2000); const pat = r.p([[1, 1.3, 1.15], [1, 1.2, 1.35, 1.1], [1.1, 1.35, 1]]);
      const notes = []; let t = 0;
      for (const k of pat) { const d = r.u(0.09, 0.15); notes.push(N(t, d, [[0, base * k], [1, base * k * r.u(1.04, 1.12)]], { harm: [1, 0.15], gain: 0.24, a: 0.01, r: 0.03 })); t += d + r.u(0.03, 0.07); }
      return { notes, dur: t };
    },
  },
  oriental_magpie_robin: {
    name: 'Oriental magpie-robin', latin: 'Copsychus saularis', f0: [1500, 5000], dur: [1, 5], when: 'day', ambient: true,
    caption: '[a magpie-robin sings a varied, melodious song]', desc: 'Rich, varied whistled song with glides and short trills.',
    gen(r) {
      const n = r.i(6, 12); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(1900, 3800); const d = r.u(0.08, 0.28);
        const trill = r.c(0.25);
        notes.push(N(t, d, [[0, f], [1, clamp(f * r.u(0.75, 1.3), 1700, 4700)]], { harm: [1, 0.08], fm: trill ? { rate: r.u(20, 30), depth: 0.05 } : null, gain: 0.22, a: 0.012, r: 0.04 }));
        t += d + r.u(0.04, 0.16);
      }
      return { notes, dur: t };
    },
  },
  house_sparrow: {
    name: 'House sparrow', latin: 'Passer domesticus', f0: [2400, 5300], dur: [0.3, 2.6], when: 'day', ambient: true,
    caption: '[sparrows chirp "cheep cheep"]', desc: 'Repeated "cheep" chirps, a broad chevron around 3–4 kHz.',
    gen(r) {
      const n = r.i(3, 9); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(3000, 3400); const d = r.u(0.06, 0.1);
        notes.push(N(t, d, [[0, f], [0.4, f * 1.18], [1, f * 0.98]], { harm: [1, 0.28], fm: { rate: 55, depth: 0.03 }, noise: 0.05, gain: 0.2, a: 0.005, r: 0.02 }));
        t += d + r.u(0.08, 0.2);
      }
      return { notes, dur: t };
    },
  },
  laughing_dove: {
    name: 'Laughing dove', latin: 'Spilopelia senegalensis', f0: [300, 650], dur: [1, 3], when: 'day', ambient: true,
    caption: '[a laughing dove coos softly]', desc: 'Soft, bubbling "oo-oo-oo-oo-oo", rising then falling.',
    gen(r) {
      const n = r.i(5, 7); const base = r.u(400, 460); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const k = Math.sin((i / (n - 1)) * Math.PI);
        const f = base * (1 + 0.18 * k); const d = r.u(0.12, 0.19);
        notes.push(N(t, d, [[0, f * 0.97], [1, f]], { harm: [1, 0.06], gain: 0.22, a: 0.03, r: 0.05 }));
        t += d + r.u(0.06, 0.1);
      }
      return { notes, dur: t };
    },
  },
  hoopoe: {
    name: 'Eurasian hoopoe', latin: 'Upupa epops', f0: [380, 660], dur: [0.8, 8], when: 'day', ambient: true,
    caption: '[a hoopoe calls "oop-oop-oop"]', desc: 'Low, soft "oop-oop-oop" in groups of 2–4.',
    gen(r) {
      const groups = r.i(2, 3); const f = r.u(470, 560); const notes = []; let t = 0;
      for (let g = 0; g < groups; g++) {
        const n = r.i(2, 4);
        for (let i = 0; i < n; i++) { notes.push(N(t, 0.12, [[0, f], [1, f * 0.97]], { harm: [1, 0.1, 0.03], gain: 0.25, a: 0.02, r: 0.05 })); t += 0.12 + r.u(0.17, 0.22); }
        t += r.u(0.7, 1.1);
      }
      return { notes, dur: t };
    },
  },
  indian_peafowl: {
    name: 'Indian peafowl', latin: 'Pavo cristatus', f0: [480, 1250], dur: [1, 8], when: 'day', ambient: true, loud: true,
    caption: '[a peacock calls a loud "may-awe"]', desc: 'Loud, far-carrying "may-awe", repeated a few times (attenuated by Reduce loud sounds).',
    gen(r) {
      const n = r.i(2, 5); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(620, 700);
        notes.push(N(t, 0.24, [[0, f], [1, f * 1.55]], { harm: [1, 0.55, 0.38, 0.22], noise: 0.12, gain: 0.3, a: 0.02, r: 0.04 }));
        notes.push(N(t + 0.3, 0.5, [[0, f * 1.45], [1, f * 1.05]], { harm: [1, 0.6, 0.4, 0.25], noise: 0.12, gain: 0.32, a: 0.03, r: 0.12 }));
        t += r.u(1.1, 1.5);
      }
      return { notes, dur: t };
    },
  },
  spotted_owlet: {
    name: 'Spotted owlet', latin: 'Athene brama', f0: [850, 2300], dur: [0.6, 3], when: 'owl', ambient: true,
    caption: '[a spotted owlet chatters at dusk]', desc: 'Harsh, excited chattering "chirurr-chirurr", mostly at dusk and night.',
    gen(r) {
      const n = r.i(6, 14); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) {
        const f = r.u(1150, 1800); const d = r.u(0.06, 0.09);
        notes.push(N(t, d, [[0, f * 1.1], [1, f]], { harm: [1, 0.45, 0.25], am: { rate: 40, depth: 0.4 }, noise: 0.25, nq: 3, gain: 0.2, a: 0.005, r: 0.02 }));
        t += d + r.u(0.04, 0.12) * (1 - 0.4 * i / n);
      }
      return { notes, dur: t };
    },
  },
  black_kite: {
    name: 'Black kite', latin: 'Milvus migrans', f0: [1500, 3100], dur: [0.8, 2.5], when: 'day', ambient: true,
    caption: '[a black kite whistles a shrill trill overhead]', desc: 'Whistling "ewe-wir-r-r-r": a long note then a falling trill.',
    gen(r) {
      const notes = []; const f = r.u(2400, 2700);
      notes.push(N(0, 0.36, [[0, f], [1, f * 0.85]], { harm: [1, 0.1], gain: 0.22, a: 0.03, r: 0.04 }));
      let t = 0.42; const n = r.i(8, 14);
      for (let i = 0; i < n; i++) { const g = f * 0.95 * (1 - 0.22 * i / n); notes.push(N(t, 0.05, [[0, g], [1, g * 0.96]], { harm: [1, 0.1], gain: 0.2 * (1 - 0.4 * i / n), a: 0.006, r: 0.015 })); t += 0.065; }
      return { notes, dur: t };
    },
  },
  rock_pigeon: {
    name: 'Rock pigeon', latin: 'Columba livia', f0: [170, 460], dur: [0.8, 6], when: 'day', ambient: true,
    caption: '[a pigeon coos "oo-roo-oo"]', desc: 'Low, throaty "oo-roo-oo" coo.',
    gen(r) {
      const reps = r.i(1, 3); const notes = []; let t = 0;
      for (let k = 0; k < reps; k++) {
        const f = r.u(250, 290);
        notes.push(N(t, 0.28, [[0, f], [1, f * 1.15]], { harm: [1, 0.18, 0.05], am: { rate: 22, depth: 0.3 }, gain: 0.26, a: 0.04, r: 0.05 }));
        notes.push(N(t + 0.32, 0.6, [[0, f * 1.25], [0.4, f * 1.3], [1, f * 1.02]], { harm: [1, 0.2, 0.05], am: { rate: 24, depth: 0.35 }, gain: 0.28, a: 0.05, r: 0.15 }));
        t += 1.2 + r.u(0.2, 0.6);
      }
      return { notes, dur: t };
    },
  },
  greater_flamingo: {
    name: 'Greater flamingo', latin: 'Phoenicopterus roseus', f0: [430, 1150], dur: [0.6, 3], when: 'water', ambient: false,
    caption: '[flamingos honk, goose-like]', desc: 'Goose-like honking and gabbling (water birds; heard near the lake).',
    gen(r) {
      const n = r.i(3, 6); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) { const f = r.u(600, 860); const d = r.u(0.17, 0.3); notes.push(N(t, d, [[0, f * 0.95], [0.3, f], [1, f * 0.9]], { harm: [1, 0.7, 0.5, 0.3], noise: 0.18, gain: 0.22, a: 0.015, r: 0.05 })); t += d + r.u(0.1, 0.25); }
      return { notes, dur: t };
    },
  },
  whooper_swan: {
    name: 'Swan', latin: 'Cygnus sp. (whooper-like)', f0: [280, 820], dur: [0.6, 4], when: 'water', ambient: false,
    caption: '[a swan gives a bugling honk]', desc: 'Bugle-like "whoop" honks (water birds; heard near the lake).',
    gen(r) {
      const n = r.i(2, 4); const notes = []; let t = 0;
      for (let i = 0; i < n; i++) { const f = r.u(400, 560); const d = r.u(0.3, 0.45); notes.push(N(t, d, [[0, f * 0.92], [0.4, f * 1.06], [1, f]], { harm: [1, 0.6, 0.42, 0.28, 0.18], noise: 0.1, gain: 0.24, a: 0.03, r: 0.08 })); t += d + r.u(0.2, 0.5); }
      return { notes, dur: t };
    },
  },
};

/** Fauna (M7) can add or override a species recipe. */
function registerSpecies(id, recipe) {
  if (!id || !recipe || typeof recipe.gen !== 'function') throw new Error('registerSpecies needs {gen(rng)}');
  SPECIES[id] = Object.assign({ name: id, f0: [100, 8000], dur: [0.05, 30], when: 'day', ambient: false, caption: '[' + id + ' calls]' }, recipe);
}

/** Generate a phrase (pure). rng: function | core Rng | seed string. */
function phrase(species, rng, opts) {
  const sp = SPECIES[species];
  if (!sp) return null;
  const ph = sp.gen(R(rng), opts || {});
  ph.species = species;
  ph.dur = Math.max(ph.dur, ...ph.notes.map((n) => n.t + n.dur));
  return ph;
}

/** Instantaneous contour frequency at u (0..1), log-linear between breakpoints. */
function contourAt(f, u) {
  if (u <= f[0][0]) return f[0][1];
  for (let i = 1; i < f.length; i++) {
    if (u <= f[i][0]) { const [u0, a] = f[i - 1], [u1, b] = f[i]; const k = (u - u0) / ((u1 - u0) || 1); return a * Math.pow(b / a, k); }
  }
  return f[f.length - 1][1];
}

/** Linear attack / hold / linear release envelope of a note at local time x (s). */
function noteEnv(n, x) {
  if (x < 0 || x > n.dur) return 0;
  if (x < n.a) return x / n.a;
  if (x > n.dur - n.r) return Math.max(0, (n.dur - x) / n.r);
  return 1;
}

/**
 * Offline additive render (pure JS, used by tests and docs): mono Float32Array at sampleRate.
 * Harmonics above Nyquist are dropped; noise is a seeded 2-pole resonator at the contour frequency.
 */
function render(ph, sampleRate = 22050, seed = 1) {
  const sr = sampleRate; const len = Math.ceil((ph.dur + 0.05) * sr);
  const out = new Float32Array(len); const rnd = mulberry(seed);
  for (const n of ph.notes) {
    const i0 = Math.floor(n.t * sr), cnt = Math.floor(n.dur * sr);
    let ph1 = 0; let y1 = 0, y2 = 0;
    const hs = n.harm.reduce((s, a) => s + Math.abs(a), 0) || 1;
    for (let j = 0; j < cnt && i0 + j < len; j++) {
      const x = j / sr; const u = x / n.dur;
      let f = contourAt(n.f, u);
      if (n.fm) f *= 1 + n.fm.depth * Math.sin(2 * Math.PI * n.fm.rate * x);
      ph1 += 2 * Math.PI * f / sr;
      let v = 0;
      for (let k = 0; k < n.harm.length; k++) { if ((k + 1) * f >= sr / 2) break; v += n.harm[k] * Math.sin((k + 1) * ph1); }
      v /= hs;
      if (n.noise > 0) {
        const w = Math.min(0.99, 2 * Math.PI * f / sr); const rr = 1 - w / (n.nq || 4);
        const y = (rnd() * 2 - 1) * (1 - rr) * 2 + 2 * rr * Math.cos(w) * y1 - rr * rr * y2; y2 = y1; y1 = y;
        v = v * (1 - n.noise) + y * n.noise;
      }
      if (n.am) v *= 1 - n.am.depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * n.am.rate * x));
      out[i0 + j] += v * n.gain * noteEnv(n, x);
    }
  }
  return out;
}

/** Numeric features of a phrase (pure): fundamental range over all contours (incl. FM), duration, note count. */
function features(ph) {
  let lo = Infinity, hi = 0; let maxGain = 0; let maxHarm = 0;
  for (const n of ph.notes) {
    const fmK = n.fm ? n.fm.depth : 0;
    for (const [, hz] of n.f) { lo = Math.min(lo, hz * (1 - fmK)); hi = Math.max(hi, hz * (1 + fmK)); }
    maxGain = Math.max(maxGain, n.gain); maxHarm = Math.max(maxHarm, n.harm.length);
  }
  return { f0Lo: lo, f0Hi: hi, dur: ph.dur, notes: ph.notes.length, maxGain, maxHarm };
}

/** Zero-crossing pitch estimate (Hz) of a mono buffer segment — coarse, for spectral sanity tests. */
function zcPitch(x, sr, from = 0, to = x.length) {
  let z = 0, last = 0, first = -1, lastI = -1;
  for (let i = Math.max(1, from); i < Math.min(x.length, to); i++) {
    if (x[i - 1] <= 0 && x[i] > 0) { if (first < 0) first = i; lastI = i; z++; }
    last = x[i];
  }
  return z > 1 ? ((z - 1) * sr) / (lastI - first) : 0;
}

/* --------------------------------------------------------- activity model */
const gauss = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) * ((x - m) / s));
/** Diurnal activity 0..~2.5 for a profile at hour (0..24). Dawn chorus peak ≈ 06:00, smaller evening peak. */
function diurnal(profile, hour) {
  const h = ((num(hour, 12) % 24) + 24) % 24;
  const day = h > 5.3 && h < 19.2 ? 1 : 0;
  switch (profile) {
    case 'owl': return 1.6 * gauss(h, 19.3, 0.9) + (h > 19.5 || h < 5 ? 0.8 : 0) + 0.9 * gauss(h, 4.6, 0.6);
    case 'koel': return 2.4 * gauss(h, 6, 1.1) + 0.7 * day + 0.6 * gauss(h, 17.8, 1.2) + (day ? 0 : 0.06);
    case 'cuckoo': return 2.0 * gauss(h, 6.4, 1.2) + 0.6 * day + 0.4 * gauss(h, 18, 1);
    case 'water': return 0.4 + 0.6 * day;
    default: return 2.2 * gauss(h, 6.1, 0.9) + 0.55 * day + 0.9 * gauss(h, 18.2, 0.7);
  }
}
/**
 * Weather multiplier: quiet in storms, nothing in heavy rain, reduced in moderate rain / strong wind.
 * w: weather state ({condition, rain, wind:{speed}, lightning}).
 */
function weatherFactor(w) {
  if (!w) return 1;
  const rain = num(w.rain, 0);
  if (rain >= 0.6) return 0;
  let k = 1 - rain * 1.2;
  if (w.condition === 'stormy' || w.id === 'stormy' || w.lightning) k *= 0.08;
  const ws = num(w.wind && w.wind.speed, 0);
  if (ws > 10) k *= clamp(1 - (ws - 10) / 15, 0.3, 1);
  if (w.condition === 'fog' || w.id === 'misty_morning') k *= 0.8;
  return clamp(k, 0, 1);
}
/** Combined activity for a species (≥0). */
function activity(species, hour, weather) {
  const sp = SPECIES[species]; if (!sp) return 0;
  return diurnal(sp.when, hour) * weatherFactor(weather);
}

/* ---------------------------------------------------------- chorus scheduler */
/** Deterministic fallback perches: tree crowns around the courtyard ring (used until flora provides perches). */
function defaultPerches() {
  const out = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.17; const r = 30 + (i % 3) * 14;
    out.push({ x: Math.sin(a) * r, y: 7 + (i % 4) * 1.3, z: Math.cos(a) * r });
  }
  return out;
}

/**
 * BirdChorus: decides which bird sings, from which perch, when. Pure (no audio): `step(now, ctx)`
 * returns events [{species, perch:{x,y,z}, perchIndex, t, response?}]. ctx = {hour, weather, listener:{x,z},
 * perches, density (0..1, Calm mode lowers it)}. Signature pair: after a koel bout ends, a cuckoo answers
 * from a DIFFERENT perch ≥ 15 m away (and vice versa), mornings and daytime only.
 */
class BirdChorus {
  constructor(seed = 'chorus') {
    this.r = R(seed);
    this.next = {}; // species -> next time
    this.busyUntil = {}; // perch index -> time
    this.pending = null; // {species, at, avoid}
    this.lastSig = null;
  }

  _pickPerch(perches, listener, avoid) {
    const L = listener || { x: 0, z: 0 };
    const near = [];
    perches.forEach((p, i) => { const d = Math.hypot(p.x - L.x, p.z - L.z); if (d < 75) near.push(i); });
    let pool = near.length ? near : perches.map((_, i) => i);
    if (avoid != null) {
      const a = perches[avoid];
      const far = pool.filter((i) => i !== avoid && Math.hypot(perches[i].x - a.x, perches[i].z - a.z) >= 15);
      pool = far.length ? far : pool.filter((i) => i !== avoid);
      if (!pool.length) pool = perches.map((_, i) => i).filter((i) => i !== avoid);
    }
    return pool.length ? this.r.p(pool) : 0;
  }

  step(now, ctx = {}) {
    const perches = ctx.perches && ctx.perches.length ? ctx.perches : defaultPerches();
    const density = clamp(num(ctx.density, 1), 0, 1.5);
    const events = [];
    const hour = num(ctx.hour, 12);
    const sigOK = hour > 4.8 && hour < 19.5;
    // pending call-and-response first
    if (this.pending && now >= this.pending.at) {
      const p = this.pending; this.pending = null;
      if (sigOK && activity(p.species, hour, ctx.weather) > 0.05) {
        const i = this._pickPerch(perches, ctx.listener, p.avoid);
        events.push({ species: p.species, perch: perches[i], perchIndex: i, t: now, response: true });
        this.lastSig = { species: p.species, perchIndex: i, t: now };
      }
    }
    for (const id of Object.keys(SPECIES)) {
      const sp = SPECIES[id];
      if (!sp.ambient) continue;
      const act = activity(id, hour, ctx.weather) * density;
      if (this.next[id] == null) this.next[id] = now + this.r.u(0.5, 12);
      if (now < this.next[id]) continue;
      // mean gap: commoner birds call more often; signature birds less often but in long bouts
      const base = sp.signature ? 45 : id === 'indian_peafowl' ? 120 : id === 'black_kite' ? 70 : 22;
      const gap = act > 0.02 ? base / act : 60;
      this.next[id] = now + gap * this.r.u(0.6, 1.5);
      if (act <= 0.02 || this.r.f() > Math.min(1, act)) continue;
      if (sp.signature && (this.pending || !sigOK)) continue;
      const i = this._pickPerch(perches, ctx.listener, null);
      events.push({ species: id, perch: perches[i], perchIndex: i, t: now });
      if (sp.signature) this.lastSig = { species: id, perchIndex: i, t: now };
    }
    return events;
  }

  /** Called by the player once a signature phrase's length is known: queue the answer. */
  answer(species, perchIndex, endTime) {
    const other = species === 'asian_koel' ? 'common_cuckoo' : species === 'common_cuckoo' ? 'asian_koel' : null;
    if (!other || this.pending) return null;
    if (this.r.f() > 0.75) return null;
    this.pending = { species: other, at: endTime + this.r.u(1.2, 4), avoid: perchIndex };
    return this.pending;
  }
}

/* -------------------------------------------------------------- WebAudio --- */
const waveCache = new WeakMap();
function periodicWave(ctx, harm) {
  let m = waveCache.get(ctx); if (!m) { m = new Map(); waveCache.set(ctx, m); }
  const key = harm.join(',');
  if (m.has(key)) return m.get(key);
  let w = null;
  try {
    const real = new Float32Array(harm.length + 1), imag = new Float32Array(harm.length + 1);
    harm.forEach((a, k) => { imag[k + 1] = a; });
    w = ctx.createPeriodicWave(real, imag);
  } catch (e) { w = null; }
  m.set(key, w);
  return w;
}

/**
 * Schedule a phrase into `dest` at audio time t0 using the AudioEngine's voice/node helpers.
 * Returns the voice (or null when capped). gainScale multiplies every note's gain.
 */
function playPhrase(eng, ph, dest, t0, gainScale = 1) {
  const c = eng.ctx; if (!c) return null;
  const nyq = c.sampleRate / 2;
  return eng._voice((reg, track) => {
    for (const n of ph.notes) {
      const t = t0 + n.t; const end = t + n.dur;
      const env = eng._G(reg, 0, dest);
      const peak = n.gain * gainScale;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(peak, t + n.a);
      env.gain.setValueAtTime(peak, Math.max(t + n.a, end - n.r));
      env.gain.linearRampToValueAtTime(0, end);
      let into = env;
      if (n.am && c.createGain) {
        const amg = eng._G(reg, 1 - n.am.depth / 2, env);
        const lfo = eng._O(reg, 'sine', n.am.rate, eng._G(reg, n.am.depth / 2, amg.gain));
        lfo.start(t); lfo.stop(end + 0.02); track(lfo);
        into = amg;
      }
      const tone = eng._G(reg, 1 - n.noise, into);
      const harm = n.harm.filter((_, k) => (k + 1) * Math.max(...n.f.map((p) => p[1])) < nyq * 0.95);
      const osc = reg(c.createOscillator());
      const pw = harm.length > 1 ? periodicWave(c, harm) : null;
      if (pw && osc.setPeriodicWave) osc.setPeriodicWave(pw); else osc.type = 'sine';
      osc.connect(tone);
      const fq = osc.frequency;
      fq.setValueAtTime(n.f[0][1], t);
      for (let i = 1; i < n.f.length; i++) fq.exponentialRampToValueAtTime(n.f[i][1], t + n.f[i][0] * n.dur);
      if (n.fm) {
        const mean = n.f.reduce((s, p) => s + p[1], 0) / n.f.length;
        const lfo = eng._O(reg, 'sine', n.fm.rate, eng._G(reg, mean * n.fm.depth, fq));
        lfo.start(t); lfo.stop(end + 0.02); track(lfo);
      }
      osc.start(t); osc.stop(end + 0.02); track(osc);
      if (n.noise > 0) {
        const bp = eng._F(reg, 'bandpass', n.f[0][1], n.nq || 4, eng._G(reg, n.noise * 1.6, into));
        for (let i = 1; i < n.f.length; i++) bp.frequency.exponentialRampToValueAtTime(n.f[i][1], t + n.f[i][0] * n.dur);
        const src = eng._N(reg, 'white', bp);
        src.start(t, Math.random()); src.stop(end + 0.02); track(src);
      }
    }
  });
}

module.exports = {
  SPECIES, registerSpecies, phrase, render, features, zcPitch, contourAt, noteEnv, diurnal, weatherFactor, activity,
  BirdChorus, defaultPerches, playPhrase, mulberry, hash,
};
