'use strict';
/**
 * Pure audio maths for ZEHN (A10). No WebAudio, no DOM: `node --test` loads it.
 *
 * - dB <-> linear gain conversions (amplitude convention: 20·log10)
 * - stereo panning laws (equal-power, as StereoPannerNode uses; hard pan is exact)
 * - ADSR envelope values and breakpoint lists for AudioParam scheduling
 * - binaural-beat and chirp maths
 * - master-gain resolution from sim.settings
 */

const MIN_DB = -120;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

/** Decibels (re full scale / max) to linear amplitude gain. 0 dB -> 1, -6.02 dB -> 0.5, -20 dB -> 0.1. */
function dbToGain(db) {
  db = num(db, MIN_DB);
  if (db <= MIN_DB) return 0;
  return Math.pow(10, db / 20);
}

/** Linear amplitude gain to decibels. gain <= 0 -> MIN_DB (-120). */
function gainToDb(gain) {
  gain = num(gain, 0);
  if (gain <= 0) return MIN_DB;
  return Math.max(MIN_DB, 20 * Math.log10(gain));
}

/** Power ratio to dB (10·log10). */
function powerToDb(ratio) {
  ratio = num(ratio, 0);
  return ratio <= 0 ? MIN_DB : Math.max(MIN_DB, 10 * Math.log10(ratio));
}

/**
 * Equal-power pan law for a mono source, identical to the WebAudio
 * StereoPannerNode spec: x = (pan + 1) / 2, L = cos(x·π/2), R = sin(x·π/2).
 * pan −1 / +1 give exactly {l:1, r:0} / {l:0, r:1} (dichotic listening needs this).
 */
function equalPowerPan(pan) {
  const p = clamp(num(pan, 0), -1, 1);
  if (p === -1) return { l: 1, r: 0 };
  if (p === 1) return { l: 0, r: 1 };
  const x = (p + 1) / 2;
  return { l: Math.cos((x * Math.PI) / 2), r: Math.sin((x * Math.PI) / 2) };
}

/** Linear pan law (sums to 1; −6 dB in the centre). */
function linearPan(pan) {
  const p = clamp(num(pan, 0), -1, 1);
  return { l: (1 - p) / 2, r: (1 + p) / 2 };
}

/** Crossfade gains for progress t in [0,1] (equal-power). */
function crossfade(t) {
  const x = clamp(num(t, 0), 0, 1);
  return { out: Math.cos((x * Math.PI) / 2), in: Math.sin((x * Math.PI) / 2) };
}

/** Normalise ADSR options. Times in seconds; sustain is a fraction of peak. */
function adsrOpts(o = {}) {
  return {
    a: Math.max(0, num(o.a, 0.005)),
    d: Math.max(0, num(o.d, 0)),
    s: clamp(num(o.s, 1), 0, 1),
    r: Math.max(0, num(o.r, 0.01)),
    peak: Math.max(0, num(o.peak, 1)),
    dur: Math.max(0, num(o.dur, 0.2)), // gate length: release starts at t = dur
  };
}

/** Level the sustain phase would have reached at gate time g (handles gate inside A or D). */
function _gateLevel(t, e) {
  const sus = e.s * e.peak;
  if (t < e.a) return e.a > 0 ? (e.peak * t) / e.a : e.peak;
  if (t < e.a + e.d) return e.d > 0 ? e.peak + (sus - e.peak) * ((t - e.a) / e.d) : sus;
  return sus;
}

/**
 * Envelope value at time t (s) since note-on. Linear segments:
 * attack 0 -> peak, decay peak -> s·peak, hold until dur, release to 0 over r.
 */
function adsr(t, opts) {
  const e = adsrOpts(opts);
  t = num(t, 0);
  if (t < 0) return 0;
  if (t < e.dur) return _gateLevel(t, e);
  const start = _gateLevel(e.dur, e);
  if (e.r <= 0) return 0;
  const k = (t - e.dur) / e.r;
  return k >= 1 ? 0 : start * (1 - k);
}

/** Total audible length of an ADSR note (gate + release). */
function adsrLength(opts) {
  const e = adsrOpts(opts);
  return e.dur + e.r;
}

/**
 * Breakpoints [[t, value], ...] (t relative to note-on) for linearRampToValueAtTime
 * scheduling of the same envelope adsr() evaluates.
 */
function adsrPoints(opts) {
  const e = adsrOpts(opts);
  const pts = [[0, 0]];
  const sus = e.s * e.peak;
  if (e.dur <= e.a) {
    pts.push([e.dur, _gateLevel(e.dur, e)]);
  } else {
    pts.push([e.a, e.peak]);
    if (e.dur <= e.a + e.d) pts.push([e.dur, _gateLevel(e.dur, e)]);
    else {
      if (e.d > 0) pts.push([e.a + e.d, sus]);
      pts.push([e.dur, sus]);
    }
  }
  pts.push([e.dur + e.r, 0]);
  return pts;
}

/** Binaural beat: left ear base, right ear base + beat. Perceived beat = |fR − fL|. */
function binauralFreqs(base, beat) {
  const b = Math.max(1, num(base, 200));
  const d = num(beat, 6);
  return { left: b, right: b + d, beat: Math.abs(d) };
}

/** Beat frequency of two tones (Hz). */
function beatFrequency(f1, f2) {
  return Math.abs(num(f1, 0) - num(f2, 0));
}

/** Instantaneous frequency of a chirp at time t. curve 'exp' (log sweep) or 'lin'. */
function chirpFreqAt(t, f0, f1, dur, curve = 'exp') {
  const T = Math.max(1e-6, num(dur, 1));
  const k = clamp(num(t, 0) / T, 0, 1);
  const a = Math.max(1e-3, num(f0, 200));
  const b = Math.max(1e-3, num(f1, 2000));
  return curve === 'lin' ? a + (b - a) * k : a * Math.pow(b / a, k);
}

/** Frequency ratio of n semitones (12-TET). */
function semitones(n) {
  return Math.pow(2, num(n, 0) / 12);
}

/** MIDI note number to Hz (A4 = 69 = 440 Hz). */
function midiToHz(m) {
  return 440 * Math.pow(2, (num(m, 69) - 69) / 12);
}

/** Master gain from sim.settings: 0 when audio is off, else volume clamped to [0,1] (default 0.6). */
function masterGain(settings) {
  const s = settings || {};
  if (s.audio === false) return 0;
  return clamp(num(s.volume, 0.6), 0, 1);
}

/** Snap a time (s) to the sample grid of a given rate, so scheduled starts are sample-accurate. */
function snapToSample(t, sampleRate) {
  const sr = Math.max(1, num(sampleRate, 48000));
  return Math.round(num(t, 0) * sr) / sr;
}


/* ------------------------------------------------------------------ V2 (B8) */

/** Mixer bus names (docs/V2_CONTRACTS.md). */
const BUSES = ['music', 'ambience', 'nature', 'animals', 'player', 'city', 'ui', 'voice'];
const BUS_DEFAULTS = { music: 0.55, ambience: 0.8, nature: 0.85, animals: 0.8, player: 0.6, city: 0.7, ui: 0.9, voice: 1 };
/** Buses attenuated by "Reduce loud sounds" (they carry the loudest transients: thunder, peafowl, horns). */
const LOUD_BUSES = { ambience: 0.7, animals: 0.6, city: 0.55, nature: 0.8 };

/**
 * Effective linear gain of one mixer bus. vol in [0,1] (slider), muted → 0, master (sim.settings.volume)
 * is applied once at the master node, so it is NOT folded in here. reduceLoud scales the loud buses.
 * The slider is perceptual: gain = vol² (≈ −12 dB at half travel), so 0.5 on the slider sounds "half".
 */
function busGain(name, mix, mute, reduceLoud) {
  const m = mix || {};
  if (mute && mute[name]) return 0;
  const v = clamp(num(m[name], BUS_DEFAULTS[name] != null ? BUS_DEFAULTS[name] : 1), 0, 1);
  return v * v * (reduceLoud && LOUD_BUSES[name] ? LOUD_BUSES[name] : 1);
}

/** Master limiter settings: ceiling −1 dBFS normally, −6 dBFS with "Reduce loud sounds". */
function limiterParams(reduceLoud) {
  return reduceLoud ? { threshold: -14, knee: 0, ratio: 20, attack: 0.002, release: 0.25, ceilingDb: -6 } : { threshold: -6, knee: 2, ratio: 20, attack: 0.002, release: 0.2, ceilingDb: -1 };
}

/**
 * WebAudio PannerNode distance gain (spec formulas). model 'inverse' | 'linear' | 'exponential'.
 * ref = refDistance, max = maxDistance, roll = rolloffFactor.
 */
function distanceGain(d, o = {}) {
  const model = o.model || 'inverse';
  const ref = Math.max(1e-6, num(o.ref, 1));
  const max = Math.max(ref, num(o.max, 10000));
  const roll = Math.max(0, num(o.roll, 1));
  const dist = Math.max(0, num(d, 0));
  if (model === 'linear') { const x = clamp(dist, ref, max); return 1 - roll * (x - ref) / (max - ref || 1); }
  const x = Math.max(dist, ref);
  if (model === 'exponential') return Math.pow(x / ref, -roll);
  return ref / (ref + roll * (x - ref));
}

/**
 * Doppler frequency ratio f'/f for a moving source and listener (c = 343 m/s, air at ~20 °C).
 * Positions/velocities are {x,y,z}. Ratio > 1 while approaching.
 */
function dopplerRatio(srcPos, srcVel, lisPos, lisVel, c = 343) {
  const dx = num(lisPos.x, 0) - num(srcPos.x, 0), dy = num(lisPos.y, 0) - num(srcPos.y, 0), dz = num(lisPos.z, 0) - num(srcPos.z, 0);
  const L = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / L, uy = dy / L, uz = dz / L; // unit vector source → listener
  const vs = (num(srcVel.x, 0) * ux + num(srcVel.y, 0) * uy + num(srcVel.z, 0) * uz); // source speed toward listener
  const vl = (num(lisVel.x, 0) * ux + num(lisVel.y, 0) * uy + num(lisVel.z, 0) * uz); // listener speed away from source
  const lim = c * 0.9;
  return (c - clamp(vl, -lim, lim)) / (c - clamp(vs, -lim, lim));
}

/** Speed of sound (m/s) in air at temperature °C (approximation 331.3·√(1+T/273.15)). */
function speedOfSound(tempC = 20) { return 331.3 * Math.sqrt(1 + num(tempC, 20) / 273.15); }

/** Thunder arrives distance / c seconds after the flash. */
function thunderDelay(distance, c = 343) { return Math.max(0, num(distance, 0)) / c; }

/**
 * Air absorption makes distant thunder a low rumble: a rough low-pass cutoff (Hz) vs distance (m).
 * ~4 kHz crack within 300 m, ~250 Hz rumble beyond 8 km. Approximation for game audio, not a model of the atmosphere.
 */
function thunderCutoff(distance) {
  const d = clamp(num(distance, 1000), 50, 20000);
  return clamp(4000 * Math.pow(300 / Math.max(300, d), 0.85), 180, 4000);
}

/**
 * Dolbear's law (1897), for the snowy tree cricket: chirps per minute ≈ 7.2·T(°C) − 32
 * (= 4·T(°F) − 160). An APPROXIMATION: other species and real crickets vary. Clamped ≥ 0.
 */
function dolbearRate(tempC) { return Math.max(0, 7.2 * num(tempC, 25) - 32); }

/** Inverse of Dolbear's law: temperature (°C) from chirps per minute. */
function dolbearTemp(chirpsPerMin) { return (num(chirpsPerMin, 0) + 32) / 7.2; }

/**
 * Three wind layers from wind speed (m/s) and gust (0..1): low rumble, mid whoosh, high whistle.
 * Returns linear gains (pre-bus) and filter centres. Whistle only appears in strong gusts.
 */
function windLayers(speed, gust = 0) {
  const s = clamp(num(speed, 0), 0, 30), g = clamp(num(gust, 0), 0, 1);
  const eff = s * (1 + 0.6 * g); // gusts swell the effective speed
  const k = clamp(eff / 18, 0, 1);
  return {
    low: { gain: 0.05 + 0.32 * k, freq: 90 + 160 * k },
    mid: { gain: 0.015 + 0.2 * Math.pow(k, 1.3), freq: 420 + 900 * k, q: 0.6 + 0.4 * k },
    high: { gain: eff > 7 ? 0.09 * clamp((eff - 7) / 12, 0, 1) * (0.4 + 0.6 * g) : 0, freq: 1800 + 2200 * k, q: 6 + 6 * g },
    eff,
  };
}

/** Rain layers from intensity (0..1) and indoor factor (0..1): gains for surfaces and drop rate (drops/s). */
function rainLayers(rain, indoor = 0) {
  const r = clamp(num(rain, 0), 0, 1), i = clamp(num(indoor, 0), 0, 1);
  return {
    leaves: 0.16 * Math.pow(r, 0.8) * (1 - i),
    paving: 0.12 * r * (1 - i),
    roof: 0.18 * Math.pow(r, 0.9) * i,
    drops: r > 0.02 ? 6 + 90 * r : 0,
    cutoff: 900 + 7000 * (1 - i), // muffled under a roof
  };
}

/** Occlusion low-pass cutoff (Hz) from an indoor/behind-wall factor 0..1 (exponential between 18 kHz and 700 Hz). */
function occlusionCutoff(f) { const k = clamp(num(f, 0), 0, 1); return 18000 * Math.pow(700 / 18000, k); }

/** Smooth, deterministic gust signal 0..1 from time (s) and gustiness 0..1 (sum of incommensurate sines). */
function gustAt(t, gustiness = 0.4) {
  const x = num(t, 0), g = clamp(num(gustiness, 0.4), 0, 1);
  const v = 0.5 * Math.sin(x * 0.21) + 0.3 * Math.sin(x * 0.53 + 1.3) + 0.2 * Math.sin(x * 1.37 + 0.4);
  return clamp(g * Math.max(0, v) * 1.6, 0, 1);
}

/**
 * Procedural reverb impulse response (stereo, exponentially decaying filtered noise with early reflections).
 * presets: small (room), cafe, hall (library hall), courtyard (open). Pure: returns {L, R, rt60}.
 */
const REVERBS = {
  small: { rt60: 0.45, pre: 0.004, early: [[0.007, 0.5], [0.011, 0.35], [0.017, 0.25]], damp: 0.55, wet: 0.18 },
  cafe: { rt60: 0.8, pre: 0.008, early: [[0.012, 0.4], [0.019, 0.3], [0.031, 0.2]], damp: 0.45, wet: 0.2 },
  hall: { rt60: 2.1, pre: 0.02, early: [[0.023, 0.35], [0.037, 0.3], [0.052, 0.22], [0.07, 0.15]], damp: 0.3, wet: 0.26 },
  courtyard: { rt60: 1.1, pre: 0.03, early: [[0.035, 0.3], [0.06, 0.18], [0.09, 0.1]], damp: 0.5, wet: 0.12 },
  music: { rt60: 3.2, pre: 0.025, early: [[0.03, 0.2], [0.05, 0.15]], damp: 0.25, wet: 0.35 },
};
function makeIR(preset, sampleRate, rand = Math.random) {
  const p = REVERBS[preset] || REVERBS.small;
  const sr = Math.max(8000, num(sampleRate, 48000));
  const len = Math.floor(sr * Math.min(4, p.rt60 * 1.1 + p.pre));
  const L = new Float32Array(len), R = new Float32Array(len);
  const k = Math.log(1000) / p.rt60; // amplitude e^(−k t) reaches −60 dB at rt60
  let lpL = 0, lpR = 0;
  for (let i = Math.floor(p.pre * sr); i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-k * t);
    const damp = clamp(p.damp + t / p.rt60 * 0.4, 0, 0.95); // high frequencies decay faster
    lpL = lpL * damp + (rand() * 2 - 1) * (1 - damp); lpR = lpR * damp + (rand() * 2 - 1) * (1 - damp);
    L[i] = lpL * env; R[i] = lpR * env;
  }
  for (const [dt, a] of p.early) { const i = Math.floor(dt * sr); if (i < len) { L[i] += a; R[Math.min(len - 1, i + Math.floor(0.0007 * sr))] += a * 0.9; } }
  // normalise energy so wet level is preset-independent
  let e = 0; for (let i = 0; i < len; i++) e += L[i] * L[i] + R[i] * R[i];
  const n = e > 0 ? 1 / Math.sqrt(e / 2) * 0.5 : 1;
  for (let i = 0; i < len; i++) { L[i] *= n; R[i] *= n; }
  return { L, R, rt60: p.rt60, wet: p.wet };
}

/** Reverb zone for a campus zone id when the listener is indoors / outdoors. */
function reverbZone(zone, indoor) {
  if (!indoor) return 'courtyard';
  if (zone === 'library' || zone === 'wundt' || zone === 'neuro') return 'hall';
  if (zone === 'cafe' || zone === 'mohalla') return 'cafe';
  return 'small';
}

/** Signal stats used by tests and the Sound Test: peak, DC offset, RMS, NaN count. */
function signalStats(x) {
  let peak = 0, sum = 0, sq = 0, nan = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i]; if (!Number.isFinite(v)) { nan++; continue; } const a = Math.abs(v); if (a > peak) peak = a; sum += v; sq += v * v; }
  const n = Math.max(1, x.length);
  return { peak, peakDb: gainToDb(peak), dc: sum / n, rms: Math.sqrt(sq / n), nan };
}

module.exports = {
  BUSES, BUS_DEFAULTS, LOUD_BUSES, busGain, limiterParams, distanceGain, dopplerRatio, speedOfSound, thunderDelay, thunderCutoff,
  dolbearRate, dolbearTemp, windLayers, rainLayers, occlusionCutoff, gustAt, REVERBS, makeIR, reverbZone, signalStats,
  MIN_DB, clamp, dbToGain, gainToDb, powerToDb, equalPowerPan, linearPan, crossfade,
  adsr, adsrLength, adsrPoints, binauralFreqs, beatFrequency, chirpFreqAt, semitones, midiToHz,
  masterGain, snapToSample,
};
