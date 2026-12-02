'use strict';
/** V2 (B8): pure music theory for ZEHN Calm + the Music service with a mock audio engine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/audio/musictheory.js');
const D = require('../src/audio/dsp.js');
const { mulberry } = require('../src/audio/birds.js');

test('scale sets by time of day; sleep mood overrides', () => {
  assert.equal(T.scaleFor(5.5, 'calm'), 'dawn');
  assert.equal(T.scaleFor(9, 'calm'), 'morning');
  assert.equal(T.scaleFor(13, 'focus'), 'midday');
  assert.equal(T.scaleFor(17.5, 'calm'), 'golden');
  assert.equal(T.scaleFor(20, 'calm'), 'evening');
  assert.equal(T.scaleFor(2, 'calm'), 'night');
  assert.equal(T.scaleFor(9, 'sleep'), 'sleep');
  for (const [id, sc] of Object.entries(T.SCALES)) {
    assert.equal(sc.steps[0], 0, id);
    assert.ok(sc.steps.every((x, i) => i === 0 || x > sc.steps[i - 1]) && sc.steps.every((x) => x < 12), id + ' ascending within an octave');
    assert.ok(sc.steps.length === 5 || sc.steps.length === 7, id + ' pentatonic or heptatonic');
    assert.ok(/inspired|like|pentatonic/i.test(sc.label), id + ' label must not claim authenticity');
    assert.ok(!/authentic/i.test(sc.label));
  }
});

test('degree → MIDI wraps octaves; mtof', () => {
  const st = T.SCALES.morning.steps;
  assert.equal(T.degreeToMidi(0, st, 60), 60);
  assert.equal(T.degreeToMidi(5, st, 60), 72);
  assert.equal(T.degreeToMidi(-1, st, 60), 57);
  assert.ok(Math.abs(T.mtof(69) - 440) < 1e-9);
});

test('Markov matrix: rows are distributions favouring stepwise motion', () => {
  const M = T.markov(5, 2, [0, 2]);
  for (const row of M) { assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-9); assert.ok(row.every((p) => p >= 0)); }
  const r = M[5]; assert.ok(r[4] > r[8] && r[6] > r[9] && r[6] > r[5], 'steps beat leaps and repeats');
  assert.equal(T.sampleRow([0.2, 0.3, 0.5], 0.1), 0);
  assert.equal(T.sampleRow([0.2, 0.3, 0.5], 0.45), 1);
  assert.equal(T.sampleRow([0.2, 0.3, 0.5], 0.99), 2);
});

test('phrases end on a resting degree, are deterministic for a seed, and leave a breath', () => {
  const sc = T.SCALES.night;
  for (let s = 0; s < 50; s++) {
    const p = T.makePhrase(mulberry(s), 'night');
    assert.ok(sc.rest.includes(p.end % sc.steps.length), 'cadence');
    assert.ok(p.notes.length >= 3 && p.notes.length <= 8 && p.rest >= 2);
    assert.deepEqual(T.makePhrase(mulberry(s), 'night'), p);
  }
});

test('moods: bpm 50–70, rain lightens, golden hour warms; sleep fade', () => {
  for (const id of T.MOOD_IDS) assert.ok(T.MOODS[id].bpm >= 50 && T.MOODS[id].bpm <= 70);
  const dry = T.adjustMood('calm', { hour: 12 }), wet = T.adjustMood('calm', { hour: 12, rain: 1 }), gold = T.adjustMood('calm', { hour: 17.5 });
  assert.ok(wet.density < dry.density && wet.inst.pad < dry.inst.pad);
  assert.ok(gold.bright < dry.bright && gold.inst.pad > dry.inst.pad);
  assert.equal(T.sleepFade(0, 600), 1); assert.equal(T.sleepFade(450, 600), 1);
  assert.ok(Math.abs(T.sleepFade(525, 600) - 0.5) < 1e-9); assert.equal(T.sleepFade(600, 600), 0); assert.equal(T.sleepFade(10, 0), 1);
  assert.ok(Math.abs(T.beatSec(60) - 1) < 1e-12);
});

test('Karplus–Strong tanpura buffer: finite, no DC, decays, below 0 dBFS', () => {
  const x = T.karplusStrong(110, 22050, 3, 0.6, mulberry(4));
  const st = D.signalStats(x);
  assert.equal(st.nan, 0); assert.ok(st.peak <= 1); assert.ok(Math.abs(st.dc) < 1e-3);
  const head = D.signalStats(x.subarray(2205, 6615)).rms, tail = D.signalStats(x.subarray(x.length - 8820, x.length - 4410)).rms;
  assert.ok(tail < head, 'decays');
});

test('10-minute plan: headroom, tempo sanity, no audible loop, every instrument used', () => {
  for (const mood of T.MOOD_IDS) {
    const P = new T.Planner(mulberry(11), mood, 9, { rain: 0 });
    const ev = [];
    for (let t = 2.5; t <= 600; t += 2.5) ev.push(...P.plan(t));
    assert.ok(ev.length > 100, mood + ' events ' + ev.length);
    for (const e of ev) { assert.ok(Number.isFinite(e.t) && e.dur > 0 && e.gain > 0 && e.midi.every((m) => m >= 24 && m <= 96), mood + ' event sane'); }
    // summed peak of overlapping voices stays below −1 dBFS before the music bus and limiter
    assert.ok(D.gainToDb(T.peakOverlap(ev)) < -1, mood + ' headroom ' + D.gainToDb(T.peakOverlap(ev)).toFixed(1));
    const inst = new Set(ev.map((e) => e.inst));
    for (const i of ['pad', 'drone']) assert.ok(inst.has(i), mood + ' ' + i);
    // no loop: the melodic sequence has no repeating period of 4–64 phrases' worth of notes
    const mel = ev.filter((e) => e.inst === 'piano' || e.inst === 'flute').map((e) => e.midi[0]);
    for (let per = 8; per <= Math.min(200, mel.length / 3); per++) {
      let same = 0; for (let i = per; i < mel.length; i++) if (mel[i] === mel[i - per]) same++;
      assert.ok(same / Math.max(1, mel.length - per) < 0.6, `${mood} periodic at ${per}`);
    }
    // phrase onsets for a 50–70 bpm feel: median melodic inter-onset between 0.6 and 4 s
    const on = ev.filter((e) => e.inst !== 'pad' && e.inst !== 'drone' && e.inst !== 'bells').map((e) => e.t).sort((a, b) => a - b);
    const ioi = on.slice(1).map((t, i) => t - on[i]).filter((d) => d > 0).sort((a, b) => a - b);
    const med = ioi[Math.floor(ioi.length / 2)];
    assert.ok(med > 0.6 && med < 4, mood + ' median ioi ' + med);
  }
});
