'use strict';
/**
 * Pure music theory for "ZEHN Calm" (V2 WS7.4, owner B8). No WebAudio, no DOM: node-testable.
 *
 * Scale sets are modal / pentatonic collections with RAGA-INSPIRED COLOURS chosen by time of day.
 * They borrow the note sets associated with some ragas' traditional times, but the music is
 * generative ambient, NOT an authentic raga performance (no chalan, pakad, gamak grammar or tala).
 */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

/** Scale sets: semitone offsets from the tonic (Sa). `rest` = stable degrees phrases may end on. */
const SCALES = {
  dawn: { label: 'Dawn colour (inspired by Bhairav’s note set)', steps: [0, 1, 4, 5, 7, 8, 11], rest: [0, 4] },
  morning: { label: 'Morning (major pentatonic, Bhupali-like colour)', steps: [0, 2, 4, 7, 9], rest: [0, 2] },
  midday: { label: 'Midday (Sarang-like colour)', steps: [0, 2, 5, 7, 10], rest: [0, 3] },
  golden: { label: 'Golden hour (inspired by Yaman’s note set, Lydian)', steps: [0, 2, 4, 6, 7, 9, 11], rest: [0, 4] },
  evening: { label: 'Evening (Kafi-like colour, Dorian)', steps: [0, 2, 3, 5, 7, 9, 10], rest: [0, 4] },
  night: { label: 'Night (Malkauns-like pentatonic colour)', steps: [0, 3, 5, 8, 10], rest: [0, 2] },
  sleep: { label: 'Sleep (minor pentatonic, low register)', steps: [0, 3, 5, 7, 10], rest: [0, 3] },
};

/** Pick a scale set by hour (0–24) and mood. Sleep mood always uses the sleep set. */
function scaleFor(hour, mood) {
  if (mood === 'sleep') return 'sleep';
  const h = ((num(hour, 12) % 24) + 24) % 24;
  if (h >= 4.5 && h < 7) return 'dawn';
  if (h >= 7 && h < 11) return 'morning';
  if (h >= 11 && h < 16) return 'midday';
  if (h >= 16 && h < 18.8) return 'golden';
  if (h >= 18.8 && h < 21.5) return 'evening';
  return 'night';
}

/** Moods: tempo feel (bpm 50–70), note density (phrases per minute), instrument weights, register. */
const MOODS = {
  calm: { label: 'Calm', bpm: 60, density: 1, inst: { pad: 1, piano: 0.8, flute: 0.5, drone: 0.7, bells: 0.35 }, tonic: 50, bright: 0.6 },
  focus: { label: 'Focus', bpm: 66, density: 0.6, inst: { pad: 1, piano: 0.6, flute: 0.15, drone: 0.5, bells: 0.2 }, tonic: 52, bright: 0.45 },
  sleep: { label: 'Sleep', bpm: 50, density: 0.35, inst: { pad: 1, piano: 0.25, flute: 0.1, drone: 0.6, bells: 0.1 }, tonic: 45, bright: 0.3 },
  nature: { label: 'Nature', bpm: 56, density: 0.55, inst: { pad: 0.7, piano: 0.3, flute: 0.8, drone: 0.4, bells: 0.4 }, tonic: 50, bright: 0.55, nature: true },
};
const MOOD_IDS = Object.keys(MOODS);

/**
 * Weather / light adjustment: lighter in rain (fewer notes, less pad), warmer at golden hour
 * (lower brightness, more pad). Returns a new mood object.
 */
function adjustMood(mood, w) {
  const m = JSON.parse(JSON.stringify(MOODS[mood] || MOODS.calm));
  const rain = clamp(num(w && w.rain, 0), 0, 1);
  if (rain > 0) { m.density *= 1 - 0.45 * rain; m.inst.pad *= 1 - 0.35 * rain; m.inst.bells *= 1 + 0.5 * rain; m.bright *= 1 + 0.15 * rain; }
  const h = num(w && w.hour, 12);
  if (h >= 16.5 && h < 19) { m.bright *= 0.8; m.inst.pad *= 1.15; m.inst.flute *= 1.1; }
  return m;
}

/** MIDI note of scale degree d (may be negative / above the octave) for tonic midi and a step list. */
function degreeToMidi(d, steps, tonic) {
  const n = steps.length; const oct = Math.floor(d / n); const i = ((d % n) + n) % n;
  return tonic + 12 * oct + steps[i];
}

/** 12-TET MIDI → Hz. */
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * First-order Markov transition matrix over scale degrees 0..span-1 (span = steps × octaves):
 * strong weight on stepwise motion, some on thirds, small leaps rare, repeats rare, and a pull
 * toward resting degrees. Rows sum to 1.
 */
function markov(nSteps, octaves = 2, restIdx = [0]) {
  const span = nSteps * octaves; const M = [];
  for (let a = 0; a < span; a++) {
    const row = [];
    for (let b = 0; b < span; b++) {
      const d = Math.abs(b - a);
      let w = d === 0 ? 0.15 : d === 1 ? 3 : d === 2 ? 1.2 : d === 3 ? 0.45 : d <= 5 ? 0.12 : 0.02;
      if (restIdx.includes(b % nSteps)) w *= 1.35;
      if (b < 1 || b > span - 2) w *= 0.6; // keep away from the edges
      row.push(w);
    }
    const s = row.reduce((x, y) => x + y, 0);
    M.push(row.map((x) => x / s));
  }
  return M;
}

/** Sample the next state from a probability row with uniform u in [0,1). */
function sampleRow(row, u) {
  let acc = 0;
  for (let i = 0; i < row.length; i++) { acc += row[i]; if (u < acc) return i; }
  return row.length - 1;
}

/** Note-length choices in beats (long and sparse). */
const LENGTHS = [1, 1.5, 2, 2, 3, 4];

/**
 * Generate one phrase: [{deg, beats}] of length 3..7, ending on a resting degree, with a breath
 * (rest beats) after it. rand() is a uniform [0,1) function (seeded).
 */
function makePhrase(rand, scaleId, state = {}) {
  const sc = SCALES[scaleId] || SCALES.calm || SCALES.morning;
  const n = sc.steps.length; const M = state.M || markov(n, 2, sc.rest);
  let deg = num(state.last, n + sc.rest[0]);
  const len = 3 + Math.floor(rand() * 5);
  const notes = [];
  for (let i = 0; i < len; i++) {
    deg = sampleRow(M[clamp(deg, 0, M.length - 1)], rand());
    notes.push({ deg, beats: LENGTHS[Math.floor(rand() * LENGTHS.length)] });
  }
  // cadence: move to the nearest resting degree
  const last = notes[notes.length - 1];
  let best = last.deg, bd = 99;
  for (let d = 0; d < 2 * n; d++) if (sc.rest.includes(d % n) && Math.abs(d - last.deg) < bd) { bd = Math.abs(d - last.deg); best = d; }
  if (best !== last.deg) notes.push({ deg: best, beats: 3 + Math.floor(rand() * 2) });
  else last.beats = Math.max(last.beats, 3);
  const rest = 2 + Math.floor(rand() * 6);
  return { notes, rest, end: notes[notes.length - 1].deg };
}

/** Seconds per beat for a bpm, with small free-tempo drift (±6 %) from rand(). */
function beatSec(bpm, rand) { const b = clamp(num(bpm, 60), 40, 80); return (60 / b) * (rand ? 0.94 + 0.12 * rand() : 1); }

/** Pad chord (MIDI list) built from scale degrees root, +2, +4 (stacked thirds in the scale) with an open voicing. */
function padChord(rootDeg, steps, tonic) {
  return [rootDeg, rootDeg + 2, rootDeg + 4].map((d, i) => degreeToMidi(d, steps, tonic - 12 + (i === 0 ? 0 : 0)));
}

/** Tanpura-like drone pattern: Pa (or Ma/Ni when the scale lacks Pa), Sa', Sa', Sa (MIDI). */
function dronePattern(steps, tonic) {
  const fifth = steps.includes(7) ? 7 : steps.includes(5) ? 5 : steps.includes(11) ? -1 : 7;
  return [tonic - 12 + fifth, tonic, tonic, tonic - 12];
}

/** Sleep timer fade: gain multiplier at elapsed s for a timer of T s (last 25 % fades out, cosine). */
function sleepFade(elapsed, T) {
  const t = num(elapsed, 0), D = num(T, 0);
  if (!(D > 0)) return 1;
  const start = D * 0.75;
  if (t <= start) return 1;
  if (t >= D) return 0;
  const k = (t - start) / (D - start);
  return 0.5 + 0.5 * Math.cos(Math.PI * k);
}

/**
 * Karplus–Strong plucked string (tanpura-like with "jawari" brightness): Float32Array of `seconds`.
 * brightness 0..1 lowers the averaging filter's damping; buzz adds a slight nonlinearity.
 */
function karplusStrong(freq, sampleRate, seconds, brightness = 0.6, rand = Math.random, buzz = 0.15) {
  const sr = num(sampleRate, 44100); const f = clamp(num(freq, 110), 20, sr / 4);
  const len = Math.max(1, Math.floor(sr * num(seconds, 3)));
  const P = Math.max(2, Math.round(sr / f));
  const buf = new Float32Array(P);
  for (let i = 0; i < P; i++) buf[i] = rand() * 2 - 1;
  const out = new Float32Array(len);
  const b = clamp(num(brightness, 0.6), 0, 1);
  const decay = 0.996 + 0.0035 * b; // per-period loss
  let idx = 0, prev = 0;
  for (let i = 0; i < len; i++) {
    const cur = buf[idx];
    let nx = decay * (b * cur + (1 - b) * 0.5 * (cur + prev));
    if (buzz > 0) nx = nx + buzz * 0.02 * Math.sign(nx) * nx * nx; // gentle "jawari" buzz
    prev = cur; buf[idx] = clamp(nx, -1, 1); out[i] = cur;
    idx = (idx + 1) % P;
  }
  // fade-in 4 ms and remove DC
  let m = 0; for (let i = 0; i < len; i++) m += out[i]; m /= len;
  const fi = Math.floor(sr * 0.004);
  for (let i = 0; i < len; i++) { out[i] -= m; if (i < fi) out[i] *= i / fi; }
  const fo = Math.min(len, Math.floor(sr * 0.05));
  for (let i = 0; i < fo; i++) out[len - 1 - i] *= i / fo;
  let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(out[i]));
  if (pk > 0.9) for (let i = 0; i < len; i++) out[i] *= 0.9 / pk;
  return out;
}

/**
 * Plan `seconds` of the generative score (pure): returns events [{t, inst, midi[], dur, gain}].
 * Used by the live scheduler (in chunks) and by tests (10-minute headroom/repetition checks).
 */
class Planner {
  constructor(rand, mood = 'calm', hour = 12, weather = null) {
    this.rand = rand; this.t = 0; this.setMood(mood, hour, weather);
    this.next = { phrase: 1 + rand() * 3, pad: 0, drone: 0.5, bells: 8 + rand() * 10 };
    this.last = null; this.padDeg = 0; this.droneI = 0;
  }

  setMood(mood, hour, weather) {
    this.mood = MOODS[mood] ? mood : 'calm';
    this.hour = num(hour, 12);
    this.m = adjustMood(this.mood, Object.assign({ hour: this.hour }, weather || {}));
    this.scaleId = scaleFor(this.hour, this.mood);
    this.sc = SCALES[this.scaleId];
    this.M = markov(this.sc.steps.length, 2, this.sc.rest);
  }

  /** Events with start t in [this.t, until). */
  plan(until) {
    const ev = []; const r = this.rand; const m = this.m; const sc = this.sc; const tonic = m.tonic;
    while (true) {
      const k = Object.keys(this.next).reduce((a, b) => (this.next[a] <= this.next[b] ? a : b));
      const t = this.next[k];
      if (t >= until) break;
      if (k === 'phrase') {
        const ph = makePhrase(r, this.scaleId, { M: this.M, last: this.last });
        this.last = ph.end;
        const inst = r() < m.inst.flute / (m.inst.flute + m.inst.piano + 1e-6) ? 'flute' : 'piano';
        const bs = beatSec(m.bpm, r);
        let tt = t;
        const oct = inst === 'flute' ? 12 : 0;
        for (const n of ph.notes) {
          const d = n.beats * bs;
          ev.push({ t: tt, inst, midi: [degreeToMidi(n.deg, sc.steps, tonic + oct)], dur: inst === 'flute' ? d * 0.95 : d * 1.6, gain: (inst === 'flute' ? 0.09 : 0.09) * (0.8 + 0.4 * r()) });
          tt += d;
        }
        this.next.phrase = tt + ph.rest * bs / Math.max(0.15, m.density);
      } else if (k === 'pad') {
        const dur = 10 + r() * 8;
        if (m.inst.pad > 0.05) {
          this.padDeg = [0, 3, 4, 5, 2][Math.floor(r() * 5)] % sc.steps.length;
          ev.push({ t, inst: 'pad', midi: padChord(this.padDeg, sc.steps, tonic), dur: dur + 4, gain: 0.04 * m.inst.pad });
        }
        this.next.pad = t + dur;
      } else if (k === 'drone') {
        const pat = dronePattern(sc.steps, tonic);
        const bs = beatSec(m.bpm, null);
        if (m.inst.drone > 0.05) ev.push({ t, inst: 'drone', midi: [pat[this.droneI % 4]], dur: 4.5, gain: 0.07 * m.inst.drone });
        this.droneI++;
        this.next.drone = t + bs * (this.droneI % 4 === 0 ? 2.2 : 1.1);
      } else {
        if (m.inst.bells > 0.05) {
          const deg = sc.rest[Math.floor(r() * sc.rest.length)] + sc.steps.length * 2;
          ev.push({ t, inst: 'bells', midi: [degreeToMidi(deg, sc.steps, tonic)], dur: 4, gain: 0.05 * m.inst.bells });
        }
        this.next.bells = t + (14 + r() * 26) / Math.max(0.2, m.inst.bells + 0.3);
      }
    }
    this.t = until;
    return ev;
  }
}

/** Upper bound of the summed peak gain of overlapping events at any instant (headroom check). */
function peakOverlap(events) {
  const pts = [];
  for (const e of events) { const g = e.gain * e.midi.length; pts.push([e.t, g], [e.t + e.dur, -g]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, max = 0; for (const [, g] of pts) { cur += g; if (cur > max) max = cur; }
  return max;
}

module.exports = { SCALES, MOODS, MOOD_IDS, scaleFor, adjustMood, degreeToMidi, mtof, markov, sampleRow, makePhrase, beatSec, padChord, dronePattern, sleepFade, karplusStrong, Planner, peakOverlap, LENGTHS };
