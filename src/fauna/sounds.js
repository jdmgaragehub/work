'use strict';
/**
 * Procedural animal voices (V2 WS7.3, owner B6). All sounds are synthesised approximations built from oscillators,
 * noise and formant filters at runtime — no recordings. Breed-specific dog recipes (size-dependent pitch & formants),
 * cats (meow / chirp / trill / hiss / ~25 Hz amplitude-modulated purr), horses (whinny, nicker, snort, blow,
 * hoofbeats by surface), deer, parrots (squawk, whistle, simple mimicry), peafowl, ducks, swans, goat, rabbit thump…
 *
 *   RECIPES[id] = { label, group:'Animals', dur, play(eng, dest, t, opts) }   — eng = AudioEngine (eng.ctx)
 *   soundList() → [{id, label, dur}]   ·   register(audio) adds every recipe to the Options → Audio Sound Test
 *   play(audio, id, pos, {size, mood, calm}) → spatial one-shot on the 'animals' bus (pos null = non-spatial)
 *   dogVoice(spec) / moodScale(o) — pure helpers (tested)
 */
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/** Dog voice parameters from breed: fundamental scales inversely with size; formants with skull/muzzle length. */
function dogVoice(spec) {
  const v = (spec && spec.voice) || {}; const sh = (spec && spec.rig && spec.rig.sh) || 0.5;
  const f0 = v.f0 || 900 * Math.pow(0.5 / sh, -0.6) * 0.5;
  return { f0, form: v.form || 1, style: v.style || 'soft', size: sh };
}
/** Volume/pitch from size and mood: content animals are quieter, alarmed louder; Calm mode and Reduce-loud cut gain. */
function moodScale(o = {}) {
  const size = o.size == null ? 1 : o.size;
  const mood = { content: 0.55, curious: 0.8, alarmed: 1.1, playful: 0.9 }[o.mood || 'curious'] || 0.8;
  let gain = clamp(0.5 + 0.35 * Math.log10(1 + size * 4), 0.3, 1.2) * mood;
  if (o.calm) gain *= 0.6; if (o.reduceLoud) gain *= 0.6;
  return { gain, pitch: o.mood === 'alarmed' ? 1.08 : 1 };
}

/* ------------------------------------------------------------------------------------------------ synth helpers */
function ctxOf(eng) { return eng && eng.ctx; }
function noiseBuf(eng) {
  const c = ctxOf(eng); if (eng._faunaNoise && eng._faunaNoise.sampleRate === c.sampleRate) return eng._faunaNoise;
  const n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let s = 12345; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; }
  eng._faunaNoise = b; return b;
}
function env(c, g, t, a, hold, r, peak) {
  const p = g.gain; p.cancelScheduledValues(t); p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + a); p.setValueAtTime(peak, t + a + hold); p.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
}
function gainN(c, v, dest) { const g = c.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; }
function bp(c, f, q, dest, type = 'bandpass') { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; if (dest) n.connect(dest); return n; }
/** Voiced source with pitch contour [[dt, f], ...] (seconds from t), through formants [[f, q, gain]...] with envelope. */
function voice(eng, dest, t, o) {
  const c = ctxOf(eng); const dur = o.dur || 0.3;
  const out = gainN(c, 0, dest); env(c, out, t, o.a || 0.01, Math.max(0, dur - (o.a || 0.01) - (o.r || 0.08)), o.r || 0.08, o.gain || 0.3);
  const mix = gainN(c, 1);
  for (const [f, q, g] of o.formants || [[800, 2, 1]]) { const fg = gainN(c, g, out); mix.connect(bp(c, f, q, fg)); }
  const osc = c.createOscillator(); osc.type = o.wave || 'sawtooth';
  const fr = osc.frequency; fr.setValueAtTime(o.contour[0][1], t);
  for (const [dt, f] of o.contour.slice(1)) fr.exponentialRampToValueAtTime(Math.max(20, f), t + dt);
  let src = osc;
  if (o.vib) { const l = c.createOscillator(); l.frequency.value = o.vib[0]; const lg = gainN(c, o.vib[1]); l.connect(lg); lg.connect(fr); l.start(t); l.stop(t + dur + 0.05); }
  if (o.rough) { // amplitude roughness (growl / gruffness)
    const am = gainN(c, 1 - o.rough[1] * 0.5); const l = c.createOscillator(); l.type = 'square'; l.frequency.value = o.rough[0]; const lg = gainN(c, o.rough[1] * 0.5); l.connect(lg); lg.connect(am.gain); l.start(t); l.stop(t + dur + 0.05);
    osc.connect(am); src = am;
  }
  src.connect(mix);
  if (o.breath) { const n = c.createBufferSource(); n.buffer = noiseBuf(eng); n.loop = true; const ng = gainN(c, o.breath); n.connect(ng); ng.connect(mix); n.start(t, Math.random()); n.stop(t + dur + 0.05); }
  osc.start(t); osc.stop(t + dur + 0.05);
  return dur;
}
/** Filtered noise burst. */
function burst(eng, dest, t, o) {
  const c = ctxOf(eng); const n = c.createBufferSource(); n.buffer = noiseBuf(eng); n.loop = true;
  const f = bp(c, o.f || 1000, o.q || 1, null, o.type || 'bandpass');
  if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.dur || 0.2));
  const g = gainN(c, 0, dest); env(c, g, t, o.a || 0.005, o.hold || 0, o.r || (o.dur || 0.2), o.gain || 0.2);
  n.connect(f); f.connect(g);
  if (o.am) { const l = c.createOscillator(); l.frequency.value = o.am; const lg = gainN(c, 0.5); const am = gainN(c, 0.5); l.connect(lg); lg.connect(am.gain); f.disconnect(); f.connect(am); am.connect(g); l.start(t); l.stop(t + (o.dur || 0.2) + 0.3); }
  n.start(t, Math.random()); n.stop(t + (o.a || 0.005) + (o.hold || 0) + (o.r || o.dur || 0.2) + 0.05);
}
/** Low thump (paw, hoof on grass, rabbit foot). */
function thump(eng, dest, t, o) {
  const c = ctxOf(eng); const osc = c.createOscillator(); osc.type = 'sine';
  osc.frequency.setValueAtTime(o.f || 90, t); osc.frequency.exponentialRampToValueAtTime((o.f || 90) * 0.5, t + (o.dur || 0.1));
  const g = gainN(c, 0, dest); env(c, g, t, 0.003, 0, o.dur || 0.1, o.gain || 0.4); osc.connect(g); osc.start(t); osc.stop(t + (o.dur || 0.1) + 0.05);
  if (o.click) burst(eng, dest, t, { f: o.click, q: 1.2, dur: 0.03, gain: (o.gain || 0.4) * 0.4 });
}

/* ------------------------------------------------------------------------------------------------ recipes */
const VOWEL = { a: [[800, 3, 1], [1250, 4, 0.6], [2600, 6, 0.2]], o: [[500, 3, 1], [900, 4, 0.5], [2400, 6, 0.15]], u: [[350, 3, 1], [700, 4, 0.35]], e: [[500, 3, 1], [1800, 5, 0.6], [2600, 6, 0.25]], i: [[320, 3, 1], [2200, 5, 0.6]], ae: [[700, 3, 1], [1700, 5, 0.5]] };
const F = (v, k) => VOWEL[v].map(([f, q, g]) => [f * k, q, g]);

function bark(eng, dest, t, o) {
  const f0 = o.f0, k = o.form || 1, g = o.gain || 0.35;
  voice(eng, dest, t, { contour: [[0, f0 * 1.15], [0.04, f0 * 1.3], [o.len || 0.16, f0 * 0.8]], dur: o.len || 0.16, a: 0.006, r: 0.07, formants: F(o.vowel || 'a', k), gain: g, breath: 0.25, rough: o.gruff ? [38, 0.8] : null });
  burst(eng, dest, t, { f: 1600 * k, q: 0.8, dur: 0.06, gain: g * 0.35 });
}
const DOG_STYLE = {
  gruff: (eng, d, t, v, g) => { for (let i = 0; i < 2; i++) bark(eng, d, t + i * 0.42, { f0: v.f0, form: v.form, gain: g, len: 0.22, vowel: 'o', gruff: true }); return 1; },
  sharp: (eng, d, t, v, g) => { for (let i = 0; i < 3; i++) bark(eng, d, t + i * 0.2, { f0: v.f0, form: v.form, gain: g * 0.9, len: 0.1, vowel: 'ae' }); return 0.8; },
  soft: (eng, d, t, v, g) => { bark(eng, d, t, { f0: v.f0, form: v.form, gain: g * 0.7, len: 0.2, vowel: 'u' }); bark(eng, d, t + 0.55, { f0: v.f0 * 0.95, form: v.form, gain: g * 0.6, len: 0.22, vowel: 'u' }); return 1; },
  howl: (eng, d, t, v, g) => voice(eng, d, t, { contour: [[0, v.f0], [0.5, v.f0 * 1.5], [1.6, v.f0 * 1.45], [2.4, v.f0 * 1.05]], dur: 2.4, a: 0.25, r: 0.6, formants: F('u', v.form), gain: g * 0.6, vib: [5.5, 10], breath: 0.08, wave: 'triangle' }),
  bay: (eng, d, t, v, g) => { bark(eng, d, t, { f0: v.f0, form: v.form, gain: g, len: 0.14 }); return 0.2 + voice(eng, d, t + 0.2, { contour: [[0, v.f0 * 1.1], [0.3, v.f0 * 1.35], [1.3, v.f0 * 0.95]], dur: 1.3, a: 0.05, r: 0.4, formants: F('o', v.form), gain: g * 0.65, vib: [6, 12], breath: 0.12 }); },
  snort: (eng, d, t, v, g) => { for (let i = 0; i < 3; i++) burst(eng, d, t + i * 0.28, { f: 500, f2: 300, q: 1.5, dur: 0.18, gain: g * 0.45, am: 42 }); bark(eng, d, t + 1, { f0: v.f0, form: v.form, gain: g * 0.6, len: 0.12, vowel: 'ae' }); return 1.2; },
};
const R = {};
const add = (id, label, dur, play, extra) => { R[id] = Object.assign({ id, label, group: 'Animals', dur, play }, extra || {}); };
const DOGS = { chow: ['Chow Chow — deep gruff woof', 'gruff', 260, 0.7], husky: ['Siberian Husky — howl', 'howl', 420, 1], corgi: ['Pembroke Corgi — sharp bark', 'sharp', 640, 1.45], pug: ['Pug — snorts and a small bark', 'snort', 560, 1.3], golden: ['Golden Retriever — soft woof', 'soft', 330, 0.85], beagle: ['Beagle — bay', 'bay', 480, 1.1], shiba: ['Shiba Inu — sharp yip', 'sharp', 560, 1.2], lab: ['Labrador — soft woof', 'soft', 320, 0.85] };
for (const [k, [label, style, f0, form]] of Object.entries(DOGS)) add('dog_' + k, label, 2.4, (eng, d, t, o = {}) => DOG_STYLE[style](eng, d, t, { f0: f0 * (o.pitch || 1), form }, o.gain || 0.35));
add('dog_husky_talk', 'Siberian Husky — "talking" woo-woo', 1.6, (eng, d, t, o = {}) => { const g = o.gain || 0.3; [[0, 420, 560], [0.35, 520, 380], [0.7, 380, 620], [1.05, 600, 420]].forEach(([dt, a, b]) => voice(eng, d, t + dt, { contour: [[0, a], [0.28, b]], dur: 0.3, a: 0.04, r: 0.1, formants: F(dt > 0.6 ? 'o' : 'u', 1), gain: g * 0.6, vib: [7, 8], wave: 'triangle' })); });
add('dog_whine', 'Dog — soft whine', 1.2, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 900], [0.5, 1200], [1.1, 800]], dur: 1.1, a: 0.1, r: 0.3, formants: F('i', 1), gain: (o.gain || 0.3) * 0.35, wave: 'sine', vib: [5, 15] }));
add('dog_pant', 'Dog — panting', 1.6, (eng, d, t, o = {}) => { for (let i = 0; i < 8; i++) burst(eng, d, t + i * 0.19, { f: i % 2 ? 1400 : 1100, q: 1.2, dur: 0.12, gain: (o.gain || 0.3) * 0.2 }); });
add('dog_tail_thump', 'Dog — tail thumping on the ground', 1.2, (eng, d, t, o = {}) => { for (let i = 0; i < 5; i++) thump(eng, d, t + i * 0.22, { f: 75, dur: 0.07, gain: (o.gain || 0.3) * 0.7, click: 600 }); });
add('dog_shake', 'Dog — shaking off water', 1, (eng, d, t, o = {}) => { burst(eng, d, t, { f: 2500, q: 0.6, dur: 0.8, gain: (o.gain || 0.3) * 0.3, am: 14, a: 0.1 }); });
// cats
const meow = (eng, d, t, f0, g, talky) => voice(eng, d, t, { contour: [[0, f0], [0.18, f0 * 1.45], [0.5, f0 * 1.25], [talky ? 0.95 : 0.7, f0 * 0.8]], dur: talky ? 0.95 : 0.7, a: 0.04, r: 0.2, formants: [[700, 3, 1], [1700, 5, 0.8], [3000, 6, 0.3]], gain: g * 0.45, vib: [6, 6], breath: 0.05 });
add('cat_meow', 'Cat — meow', 1, (eng, d, t, o = {}) => meow(eng, d, t, 620 * (o.pitch || 1), o.gain || 0.3, false));
add('cat_meow_siamese', 'Siamese cat — long, talkative meow', 1.2, (eng, d, t, o = {}) => meow(eng, d, t, 720, o.gain || 0.3, true));
add('cat_chirp', 'Cat — chirp', 0.6, (eng, d, t, o = {}) => { for (let i = 0; i < 2; i++) voice(eng, d, t + i * 0.18, { contour: [[0, 900], [0.1, 1500]], dur: 0.11, a: 0.01, r: 0.04, formants: F('e', 1.2), gain: (o.gain || 0.3) * 0.4, wave: 'triangle' }); });
add('cat_trill', 'Cat — trill (rolled "mrrp")', 0.7, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 700], [0.35, 1050]], dur: 0.45, a: 0.03, r: 0.12, formants: F('u', 1.4), gain: (o.gain || 0.3) * 0.45, rough: [26, 0.9], wave: 'triangle' }));
add('cat_hiss', 'Cat — hiss', 1, (eng, d, t, o = {}) => burst(eng, d, t, { f: 4500, q: 0.7, type: 'highpass', dur: 0.8, a: 0.05, gain: (o.gain || 0.3) * 0.3 }));
add('cat_purr', 'Cat — purr (about 25 Hz)', 3, (eng, d, t, o = {}) => {
  // ~25 Hz pulse train (laryngeal) through a low formant, alternating inhale/exhale every ~0.9 s
  const c = ctxOf(eng); const g0 = (o.gain || 0.3) * 0.7;
  for (let k = 0; k < 3; k++) {
    const tt = t + k * 0.95; const out = gainN(c, 0, d); env(c, out, tt, 0.15, 0.55, 0.15, g0 * (k % 2 ? 0.7 : 1));
    const n = c.createBufferSource(); n.buffer = noiseBuf(eng); n.loop = true; const lp = bp(c, 260, 0.9, null, 'lowpass');
    const am = gainN(c, 0); const l = c.createOscillator(); l.type = 'sawtooth'; l.frequency.value = k % 2 ? 23 : 26; const lg = gainN(c, 0.9); l.connect(lg); lg.connect(am.gain);
    n.connect(lp); lp.connect(am); am.connect(out);
    n.start(tt, Math.random()); n.stop(tt + 0.95); l.start(tt); l.stop(tt + 0.95);
  }
}, { am: 25 });
// horses
add('horse_whinny', 'Horse — whinny', 1.8, (eng, d, t, o = {}) => { const f = 520 * (o.pitch || 1); voice(eng, d, t, { contour: [[0, f * 1.6], [0.25, f * 1.9], [1.1, f * 1.1], [1.6, f * 0.7]], dur: 1.6, a: 0.04, r: 0.35, formants: F('i', 1.1), gain: (o.gain || 0.35) * 0.5, vib: [11, f * 0.08], breath: 0.15 }); });
add('horse_nicker', 'Horse — soft nicker', 1, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 120], [0.8, 95]], dur: 0.85, a: 0.05, r: 0.2, formants: F('o', 0.6), gain: (o.gain || 0.35) * 0.6, rough: [9, 1], breath: 0.2 }));
add('horse_snort', 'Horse — snort', 0.6, (eng, d, t, o = {}) => burst(eng, d, t, { f: 900, f2: 400, q: 0.9, dur: 0.45, a: 0.01, gain: (o.gain || 0.35) * 0.5, am: 30 }));
add('horse_blow', 'Horse — relaxed blow', 1, (eng, d, t, o = {}) => burst(eng, d, t, { f: 600, f2: 300, q: 0.7, dur: 0.9, a: 0.1, gain: (o.gain || 0.35) * 0.35, am: 18 }));
const SURF = { grass: { f: 70, click: 0, n: 300 }, dirt: { f: 85, click: 900, n: 500 }, gravel: { f: 90, click: 2600, n: 2600 }, paving: { f: 140, click: 3200, n: 0 }, wood: { f: 180, click: 1400, n: 0 } };
function hoof(eng, d, t, surface, g) {
  const s = SURF[surface] || SURF.grass; thump(eng, d, t, { f: s.f, dur: 0.09, gain: g, click: s.click || null });
  if (s.n) burst(eng, d, t + 0.005, { f: s.n, q: 0.8, dur: surface === 'gravel' ? 0.12 : 0.06, gain: g * (surface === 'gravel' ? 0.5 : 0.25) });
  if (surface === 'wood') thump(eng, d, t, { f: 240, dur: 0.18, gain: g * 0.3 });
}
for (const s of Object.keys(SURF)) add('hoof_' + s, 'Hoofbeats — trot on ' + s, 1.4, (eng, d, t, o = {}) => { for (let i = 0; i < 6; i++) hoof(eng, d, t + i * 0.22 + (i % 2) * 0.02, s, (o.gain || 0.35) * 0.8); });
// deer
add('deer_bleat', 'Spotted deer — bleat', 0.6, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 900], [0.1, 1000], [0.35, 750]], dur: 0.35, a: 0.02, r: 0.12, formants: F('e', 1.2), gain: (o.gain || 0.3) * 0.4, vib: [9, 30] }));
add('deer_alarm', 'Spotted deer — sharp alarm call', 0.5, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 1400], [0.15, 1100]], dur: 0.15, a: 0.005, r: 0.07, formants: F('a', 1.4), gain: (o.gain || 0.3) * 0.6, breath: 0.3 }));
add('deer_fawn', 'Fawn — soft mew', 0.6, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 1300], [0.2, 1500], [0.4, 1100]], dur: 0.4, a: 0.03, r: 0.15, formants: F('i', 1.3), gain: (o.gain || 0.3) * 0.3, wave: 'triangle' }));
add('deer_grunt', 'Stag — soft grunt', 0.6, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 150], [0.3, 120]], dur: 0.35, a: 0.02, r: 0.12, formants: F('o', 0.7), gain: (o.gain || 0.3) * 0.6, rough: [18, 0.7], breath: 0.3 }));
// parrots & birds
add('parrot_squawk', 'Macaw — squawk', 0.8, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 1100], [0.08, 1500], [0.4, 900]], dur: 0.42, a: 0.01, r: 0.1, formants: [[1800, 2, 1], [3200, 4, 0.6]], gain: (o.gain || 0.35) * 0.55, rough: [70, 0.8], breath: 0.6 }));
add('parrot_whistle', 'Cockatiel — whistle', 1.4, (eng, d, t, o = {}) => { [[0, 2200, 2900], [0.3, 2900, 2400], [0.6, 2000, 3100]].forEach(([dt, a, b]) => voice(eng, d, t + dt, { contour: [[0, a], [0.24, b]], dur: 0.25, a: 0.02, r: 0.06, formants: [[2600, 1, 1]], gain: (o.gain || 0.3) * 0.35, wave: 'sine' })); });
add('parrot_mimic', 'Parrot — simple mimicry (a doorbell "ding-dong")', 1.4, (eng, d, t, o = {}) => { voice(eng, d, t, { contour: [[0, 1320], [0.45, 1310]], dur: 0.5, a: 0.01, r: 0.3, formants: [[1300, 1, 1], [2600, 3, 0.3]], gain: (o.gain || 0.3) * 0.35, wave: 'triangle' }); voice(eng, d, t + 0.5, { contour: [[0, 1050], [0.6, 1040]], dur: 0.7, a: 0.01, r: 0.4, formants: [[1050, 1, 1], [2100, 3, 0.3]], gain: (o.gain || 0.3) * 0.35, wave: 'triangle' }); });
add('parakeet_screech', 'Rose-ringed parakeet — screech', 0.8, (eng, d, t, o = {}) => { for (let i = 0; i < 3; i++) voice(eng, d, t + i * 0.2, { contour: [[0, 2600], [0.1, 3100]], dur: 0.12, a: 0.005, r: 0.04, formants: [[3000, 2, 1]], gain: (o.gain || 0.3) * 0.4, rough: [90, 0.6] }); });
add('bop_call', 'Bird-of-paradise — loud "wau" display calls', 1.6, (eng, d, t, o = {}) => { for (let i = 0; i < 4; i++) voice(eng, d, t + i * 0.32, { contour: [[0, 700 + i * 60], [0.2, 900 + i * 60]], dur: 0.22, a: 0.01, r: 0.08, formants: F('a', 1.3), gain: (o.gain || 0.3) * 0.5, breath: 0.2 }); });
add('peafowl', 'Indian peafowl — loud "may-awe"', 1.6, (eng, d, t, o = {}) => { const g = (o.gain || 0.35) * 0.55; for (let i = 0; i < 2; i++) { const tt = t + i * 0.75; voice(eng, d, tt, { contour: [[0, 650], [0.15, 1050], [0.25, 1000]], dur: 0.25, a: 0.01, r: 0.06, formants: F('e', 1.5), gain: g, breath: 0.2 }); voice(eng, d, tt + 0.26, { contour: [[0, 900], [0.35, 600]], dur: 0.36, a: 0.01, r: 0.12, formants: F('a', 1.3), gain: g * 0.9, breath: 0.2 }); } });
add('duck_quack', 'Mallard — quacks', 1.6, (eng, d, t, o = {}) => { for (let i = 0; i < 5; i++) voice(eng, d, t + i * 0.24, { contour: [[0, 300 - i * 15], [0.15, 240 - i * 15]], dur: 0.17, a: 0.008, r: 0.06, formants: [[1100, 4, 1], [2300, 6, 0.6]], gain: (o.gain || 0.3) * (0.6 - i * 0.08), rough: [55, 0.5], breath: 0.25 }); });
add('swan_hiss', 'Mute swan — hiss and snort', 1, (eng, d, t, o = {}) => { burst(eng, d, t, { f: 3500, type: 'highpass', q: 0.7, dur: 0.6, a: 0.05, gain: (o.gain || 0.3) * 0.25 }); burst(eng, d, t + 0.7, { f: 600, q: 1, dur: 0.2, gain: (o.gain || 0.3) * 0.3 }); });
// petting corner
add('goat_bleat', 'Goat — bleat', 1, (eng, d, t, o = {}) => voice(eng, d, t, { contour: [[0, 420], [0.1, 470], [0.7, 380]], dur: 0.7, a: 0.03, r: 0.2, formants: F('e', 1), gain: (o.gain || 0.3) * 0.5, vib: [8, 40], rough: [8, 0.5], breath: 0.15 }));
add('rabbit_thump', 'Rabbit — warning foot thump', 0.5, (eng, d, t, o = {}) => { thump(eng, d, t, { f: 85, dur: 0.08, gain: (o.gain || 0.3) * 0.9 }); });
add('guinea_wheek', 'Guinea pig — "wheek" whistle', 1, (eng, d, t, o = {}) => { for (let i = 0; i < 3; i++) voice(eng, d, t + i * 0.3, { contour: [[0, 1600], [0.2, 2600]], dur: 0.22, a: 0.01, r: 0.06, formants: [[2200, 1, 1]], gain: (o.gain || 0.3) * 0.3, wave: 'triangle' }); });
add('squirrel_chip', 'Palm squirrel — "chip-chip" alarm', 1, (eng, d, t, o = {}) => { for (let i = 0; i < 6; i++) voice(eng, d, t + i * 0.14, { contour: [[0, 4200], [0.04, 3400]], dur: 0.05, a: 0.003, r: 0.03, formants: [[3800, 1, 1]], gain: (o.gain || 0.3) * 0.3, wave: 'square' }); });

/** Species → idle vocal recipe ids. */
const BY_SPECIES = {
  chow: ['dog_chow'], husky: ['dog_husky', 'dog_husky_talk'], corgi: ['dog_corgi'], pug: ['dog_pug'], golden: ['dog_golden'], beagle: ['dog_beagle'], shiba: ['dog_shiba'], lab: ['dog_lab'],
  cat_ginger: ['cat_meow', 'cat_chirp'], cat_siamese: ['cat_meow_siamese'], cat_persian: ['cat_meow'], cat_black: ['cat_meow', 'cat_chirp'], cat_coon: ['cat_trill', 'cat_chirp'],
  marwari: ['horse_nicker', 'horse_snort', 'horse_whinny'], arabian: ['horse_nicker', 'horse_whinny', 'horse_blow'], thoroughbred: ['horse_snort', 'horse_whinny'], pinto: ['horse_nicker', 'horse_blow'], pony: ['horse_nicker', 'horse_snort'],
  chital: ['deer_bleat'], fawn: ['deer_fawn'], sambar: ['deer_grunt'], goat: ['goat_bleat'], rabbit: ['rabbit_thump'], guinea: ['guinea_wheek'], squirrel: ['squirrel_chip'],
  macaw: ['parrot_squawk', 'parrot_mimic'], macaw_by: ['parrot_squawk'], cockatiel: ['parrot_whistle'], bop: ['bop_call'], duck: ['duck_quack'], duck_spot: ['duck_quack'], swan: ['swan_hiss'],
};
const ALARM = { dog: 'dog_corgi', deer: 'deer_alarm', squirrel: 'squirrel_chip', rabbit: 'rabbit_thump' };

function soundList() { return Object.values(R).map((r) => ({ id: r.id, label: r.label, dur: r.dur })); }

/** Add every recipe to the Options → Audio Sound Test (via audio.sfx.add when B8 exposes it). */
function register(audio) {
  if (!audio || !audio.sfx || typeof audio.sfx.add !== 'function') return false;
  for (const r of Object.values(R)) audio.sfx.add('fauna_' + r.id, { group: 'Animals', label: r.label + ' (synthesised approximation)', dur: r.dur, play: (eng, dest, t, o) => r.play(eng, dest, t, o || {}) });
  return true;
}

/** Play recipe `id` at world position (array or {x,y,z}); size/mood/calm scale gain and pitch. Returns duration or 0. */
function play(audio, id, pos, o = {}) {
  const r = R[id]; if (!audio || !audio.ctx || !r) return 0;
  const m = moodScale(o); const opts = { gain: 0.35 * m.gain * (o.gain || 1), pitch: m.pitch * (o.pitch || 1) };
  try {
    if (pos && audio.playAt) {
      const P = Array.isArray(pos) ? pos : [pos.x, pos.y, pos.z];
      const res = audio.playAt(P, 'animals', (dest, t) => r.play(audio, dest, t, opts), r.dur, { ref: 3 + (o.size || 1) * 2, max: 120, reverb: 0.3 });
      return res ? r.dur : 0;
    }
    const dest = audio.busNode ? audio.busNode('animals', false) : null; if (!dest) return 0;
    r.play(audio, dest, audio.ctx.currentTime + 0.02, opts); return r.dur;
  } catch (e) { return 0; }
}

module.exports = { RECIPES: R, BY_SPECIES, ALARM, soundList, register, play, hoof, dogVoice, moodScale, SURF };
