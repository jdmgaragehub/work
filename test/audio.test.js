'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/audio/dsp.js');
const { AudioEngine } = require('../src/audio/audio.js');
const { EventBus } = require('../src/core/bus.js');

const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);

// ---------------------------------------------------------------- dsp.js
test('dB <-> gain round trip and reference points', () => {
  close(D.dbToGain(0), 1);
  close(D.dbToGain(-20), 0.1);
  close(D.dbToGain(-40), 0.01);
  close(D.dbToGain(-6.0206), 0.5, 1e-4);
  assert.equal(D.dbToGain(-200), 0);
  assert.equal(D.gainToDb(0), D.MIN_DB);
  for (const db of [-60, -33.3, -12, -3, 0, 6]) close(D.gainToDb(D.dbToGain(db)), db, 1e-9, `db ${db}`);
  close(D.powerToDb(2), 3.0103, 1e-4);
});

test('equal-power pan: hard pan is exact, centre is -3 dB, power constant', () => {
  assert.deepEqual(D.equalPowerPan(-1), { l: 1, r: 0 });
  assert.deepEqual(D.equalPowerPan(1), { l: 0, r: 1 });
  assert.deepEqual(D.equalPowerPan(-5), { l: 1, r: 0 }, 'clamped');
  const c = D.equalPowerPan(0);
  close(c.l, Math.SQRT1_2, 1e-12); close(c.r, Math.SQRT1_2, 1e-12);
  close(D.gainToDb(c.l), -3.0103, 1e-4);
  for (const p of [-0.9, -0.3, 0.2, 0.75]) { const g = D.equalPowerPan(p); close(g.l * g.l + g.r * g.r, 1, 1e-12); }
  const lin = D.linearPan(0.5); close(lin.l + lin.r, 1);
  const x = D.crossfade(0.5); close(x.in * x.in + x.out * x.out, 1, 1e-12);
});

test('ADSR envelope values, breakpoints and length', () => {
  const o = { a: 0.1, d: 0.1, s: 0.5, r: 0.2, peak: 1, dur: 1 };
  assert.equal(D.adsr(-0.01, o), 0);
  close(D.adsr(0.05, o), 0.5);
  close(D.adsr(0.1, o), 1);
  close(D.adsr(0.15, o), 0.75);
  close(D.adsr(0.5, o), 0.5);
  close(D.adsr(1.1, o), 0.25);
  assert.equal(D.adsr(1.3, o), 0);
  close(D.adsrLength(o), 1.2);
  const pts = D.adsrPoints(o);
  assert.deepEqual(pts.map((p) => p[0]).map((t) => +t.toFixed(9)), [0, 0.1, 0.2, 1, 1.2]);
  for (const [t, v] of pts) close(D.adsr(t, o), v, 1e-9, `pt ${t}`);
  // gate shorter than attack: release starts from the partial level
  const short = { a: 0.2, d: 0, s: 1, r: 0.1, dur: 0.1 };
  close(D.adsr(0.1, short), 0.5); close(D.adsr(0.15, short), 0.25);
});

test('binaural beat and chirp maths', () => {
  assert.deepEqual(D.binauralFreqs(200, 6), { left: 200, right: 206, beat: 6 });
  assert.equal(D.binauralFreqs(400, 10).right - D.binauralFreqs(400, 10).left, 10);
  assert.equal(D.beatFrequency(440, 444), 4);
  close(D.chirpFreqAt(0, 100, 1600, 2), 100);
  close(D.chirpFreqAt(1, 100, 1600, 2), 400, 1e-9, 'exp sweep midpoint is geometric mean');
  close(D.chirpFreqAt(1, 100, 1600, 2, 'lin'), 850);
  close(D.chirpFreqAt(5, 100, 1600, 2), 1600, 1e-9, 'clamped at end');
  close(D.semitones(12), 2); close(D.midiToHz(69), 440); close(D.midiToHz(57), 220);
});

test('master gain follows settings.audio / settings.volume; sample snapping', () => {
  assert.equal(D.masterGain({ audio: false, volume: 0.9 }), 0);
  assert.equal(D.masterGain({ audio: true, volume: 0.4 }), 0.4);
  assert.equal(D.masterGain({ volume: 3 }), 1);
  assert.equal(D.masterGain({}), 0.6);
  assert.equal(D.masterGain(null), 0.6);
  const t = D.snapToSample(1.23456789, 48000);
  close(t * 48000, Math.round(t * 48000), 1e-6);
  assert.ok(Math.abs(t - 1.23456789) <= 0.5 / 48000);
});

// ------------------------------------------------------- mock WebAudio
function mockAudio() {
  const log = { nodes: [], panners: [], starts: [], ctx: null };
  const param = (v) => ({ value: v, events: [], setValueAtTime(x, t) { this.events.push(['set', x, t]); }, linearRampToValueAtTime(x, t) { this.events.push(['lin', x, t]); }, exponentialRampToValueAtTime(x, t) { this.events.push(['exp', x, t]); }, setTargetAtTime(x, t, c) { this.events.push(['target', x, t, c]); }, cancelScheduledValues() {} });
  const node = (kind, extra = {}) => { const n = Object.assign({ kind, conns: [], connect(d) { this.conns.push(d); return d; }, disconnect() { this.conns = []; } }, extra); log.nodes.push(n); return n; };
  const src = (kind, extra) => node(kind, Object.assign({ start(t, off) { log.starts.push({ kind, t, node: this }); }, stop(t) { this.stopAt = t; } }, extra));
  class Ctx {
    constructor() { this.currentTime = 10.0; this.sampleRate = 48000; this.state = 'running'; this.destination = node('dest'); log.ctx = this; }
    createGain() { return node('gain', { gain: param(1) }); }
    createOscillator() { return src('osc', { type: 'sine', frequency: param(440) }); }
    createBufferSource() { return src('buf', { buffer: null, loop: false }); }
    createBiquadFilter() { return node('filter', { type: 'lowpass', frequency: param(350), Q: param(1) }); }
    createStereoPanner() { const p = node('panner', { pan: param(0) }); log.panners.push(p); return p; }
    createDynamicsCompressor() { return node('comp', { threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0) }); }
    createChannelMerger() { return node('merger'); }
    createBuffer(ch, n) { const d = new Float32Array(n); return { getChannelData: () => d }; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  return { Ctx, log };
}

function makeSim() {
  return { bus: new EventBus(), settings: { audio: true, volume: 0.5, captions: true }, state: { zone: null } };
}

test('no WebAudio: every method is a silent no-op', () => {
  const sim = makeSim();
  const a = new AudioEngine(sim); // node: no window, no AudioContext
  assert.equal(a.available, false);
  assert.equal(a.unlock(), false);
  const h = a.tone({ freq: 1000, dur: 0.1, pan: -1 });
  assert.equal(h.ok, false); h.stop();
  assert.equal(a.noise({ dur: 0.1 }).ok, false);
  assert.equal(a.chirp({}).ok, false);
  assert.equal(a.binaural(200, 6, 4).ok, false);
  assert.equal(a.toneAtDb(1000, -20).ok, false);
  assert.equal(a.ui('click'), false);
  assert.equal(a.ambience('courtyard'), false);
  assert.doesNotThrow(() => { sim.bus.emit('zone:enter', { zone: 'mohalla' }); sim.bus.emit('exp:start', {}); sim.bus.emit('xp:gain', { n: 5 }); a.duck(true); a.stopAll(); a.dispose(); });
});

test('tone: hard pan exact, dB gain, sample-accurate when offsets', () => {
  const { Ctx, log } = mockAudio();
  const a = new AudioEngine(makeSim(), { AudioContext: Ctx });
  assert.ok(a.unlock());
  const L = a.tone({ freq: 1000, dur: 0.2, pan: -1, gain: 0.3 });
  const R = a.tone({ freq: 1000, dur: 0.2, pan: 1, db: -20, when: 0.5 });
  assert.ok(L.ok && R.ok);
  const pans = log.panners.slice(-2).map((p) => p.pan.value);
  assert.deepEqual(pans, [-1, 1]);
  close(R.start - L.start, 0.5, 1 / 48000, 'offset');
  for (const t of [L.start, R.start]) close(t * 48000, Math.round(t * 48000), 1e-6, 'on sample grid');
  assert.ok(L.start > log.ctx.currentTime, 'scheduled in the future');
  // the envelope peak of R is 10^(-20/20) = 0.1
  const oscR = log.starts.filter((s) => s.kind === 'osc').pop().node;
  const envR = oscR.conns[0];
  const peak = Math.max(...envR.gain.events.map((e) => e[1]));
  close(peak, 0.1, 1e-12);
  close(R.end - R.start, 0.2, 1e-9, 'gated duration');
  const n = a.noise({ dur: 0.25, gain: 0.08, when: 0.4, pan: 1 });
  close(n.start - L.start, 0.4, 1 / 48000);
  const b = a.binaural(200, 6, 4);
  assert.ok(b.ok);
  const freqs = log.starts.filter((s) => s.kind === 'osc').slice(-2).map((s) => s.node.frequency.value);
  assert.deepEqual(freqs, [200, 206]);
  assert.deepEqual(log.panners.slice(-2).map((p) => p.pan.value), [-1, 1]);
  a.dispose();
});

test('bus wiring: captions, ducking, zone ambience, settings', () => {
  const { Ctx } = mockAudio();
  const sim = makeSim();
  const caps = [];
  sim.bus.on('caption', (p) => caps.push(p.text));
  const a = new AudioEngine(sim, { AudioContext: Ctx });
  a.unlock();
  for (const z of AudioEngine.ZONES) { sim.bus.emit('zone:enter', { zone: z }); assert.equal(a.zone, z); assert.ok(a.bed && a.bed.zone === z, z); }
  assert.ok(caps.some((c) => /mohalla/.test(c)));
  sim.bus.emit('badge:earned', { id: 'x' });
  assert.ok(caps.includes('[badge earned fanfare]'));
  for (const n of AudioEngine.UI_SOUNDS) assert.doesNotThrow(() => a.ui(n));
  sim.bus.emit('exp:start', { paradigm: 'dichotic' });
  assert.equal(a.ducked, true);
  assert.deepEqual(a.ambBus.gain.events.pop().slice(0, 2), ['target', 0]);
  sim.bus.emit('exp:complete', { paradigm: 'dichotic' });
  assert.equal(a.ducked, false);
  sim.settings.captions = false; const before = caps.length;
  a.ui('success'); assert.equal(caps.length, before, 'no captions when disabled');
  sim.settings.audio = false; sim.bus.emit('settings:changed', {});
  assert.deepEqual(a.master.gain.events.pop().slice(0, 2), ['target', 0]);
  // ambience scheduler runs without throwing for every zone
  for (const z of AudioEngine.ZONES) { sim.settings.audio = true; a.ambience(z); a.ctx.currentTime += 30; a._tick(); a._tick(); }
  assert.ok(a.voiceCount <= 40);
  a.dispose();
});

// ------------------------------------------------------------ V2 (B8)
function mockAudioV2() {
  const m = mockAudio();
  const { log } = m;
  const param = (v) => ({ value: v, events: [], setValueAtTime(x, t) { this.events.push(['set', x, t]); }, linearRampToValueAtTime(x, t) { this.events.push(['lin', x, t]); }, exponentialRampToValueAtTime(x, t) { this.events.push(['exp', x, t]); }, setTargetAtTime(x, t, c) { this.value = x; this.events.push(['target', x, t, c]); }, cancelScheduledValues() {} });
  const node = (kind, extra = {}) => { const n = Object.assign({ kind, conns: [], connect(d) { this.conns.push(d); return d; }, disconnect() { this.conns = []; } }, extra); log.nodes.push(n); return n; };
  class Ctx2 extends m.Ctx {
    constructor() { super(); this.listener = { positionX: param(0), positionY: param(0), positionZ: param(0), forwardX: param(0), forwardY: param(0), forwardZ: param(-1), upX: param(0), upY: param(1), upZ: param(0) }; }
    createPanner() { return node('panner3d', { positionX: param(0), positionY: param(0), positionZ: param(0) }); }
    createConvolver() { return node('convolver', { buffer: null }); }
    createAnalyser() { return node('analyser', { fftSize: 2048, frequencyBinCount: 1024, getByteFrequencyData() {} }); }
    createPeriodicWave() { return {}; }
    createOscillator() { const o = super.createOscillator(); o.detune = param(0); o.setPeriodicWave = () => {}; return o; }
    createBuffer(ch, n, sr) { const d = []; for (let i = 0; i < ch; i++) d.push(new Float32Array(n)); return { duration: n / (sr || 48000), getChannelData: (i) => d[i] }; }
  }
  return { Ctx: Ctx2, log };
}

test('V2 mixer maths: bus gains, mutes, Reduce loud sounds, limiter ceiling', () => {
  assert.deepEqual(D.BUSES, ['music', 'ambience', 'nature', 'animals', 'player', 'city', 'ui', 'voice']);
  close(D.busGain('nature', { nature: 0.5 }), 0.25, 1e-12, 'perceptual square law');
  close(D.busGain('ui', {}), D.BUS_DEFAULTS.ui ** 2, 1e-12);
  assert.equal(D.busGain('music', { music: 1 }, { music: true }), 0, 'muted');
  close(D.busGain('city', { city: 1 }, null, true), D.LOUD_BUSES.city, 1e-12, 'reduce loud');
  close(D.busGain('voice', { voice: 1 }, null, true), 1, 1e-12, 'voice untouched');
  assert.equal(D.busGain('ambience', { ambience: 7 }), 1, 'clamped');
  assert.ok(D.limiterParams(true).ceilingDb < D.limiterParams(false).ceilingDb);
  assert.ok(D.limiterParams(false).ceilingDb <= -1);
});

test('V2 spatial maths: distance models, Doppler, thunder delay/filter, Dolbear, wind and rain layers, occlusion', () => {
  close(D.distanceGain(2, { ref: 2 }), 1); close(D.distanceGain(20, { ref: 2 }), 0.1, 1e-12, 'inverse');
  close(D.distanceGain(0.5, { ref: 2 }), 1, 1e-12, 'inside ref');
  close(D.distanceGain(51, { model: 'linear', ref: 1, max: 101 }), 0.5, 1e-12);
  close(D.distanceGain(8, { model: 'exponential', ref: 2, roll: 2 }), 1 / 16, 1e-12);
  const lis = { x: 0, y: 0, z: 0 }, still = { x: 0, y: 0, z: 0 };
  close(D.dopplerRatio({ x: -100, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }, lis, still), 343 / 323, 1e-12, 'approaching source');
  close(D.dopplerRatio({ x: 100, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }, lis, still), 343 / 363, 1e-12, 'receding source');
  close(D.dopplerRatio({ x: 0, y: 0, z: 50 }, { x: 20, y: 0, z: 0 }, lis, still), 1, 1e-12, 'transverse: no shift');
  close(D.thunderDelay(3430), 10); assert.ok(D.thunderCutoff(8000) < D.thunderCutoff(500));
  close(D.speedOfSound(20), 343.2, 0.2);
  close(D.dolbearRate(25), 148, 1e-9); close(D.dolbearTemp(D.dolbearRate(18)), 18, 1e-9);
  const calm = D.windLayers(1, 0), gale = D.windLayers(15, 1);
  assert.ok(gale.low.gain > calm.low.gain && gale.mid.gain > calm.mid.gain && gale.high.gain > 0 && calm.high.gain === 0);
  assert.ok(D.windLayers(8, 1).eff > D.windLayers(8, 0).eff, 'gusts swell');
  const out = D.rainLayers(1, 0), inn = D.rainLayers(1, 1);
  assert.ok(out.leaves > 0 && inn.leaves === 0 && inn.roof > 0 && D.rainLayers(0).drops === 0);
  close(D.occlusionCutoff(0), 18000, 1e-6); close(D.occlusionCutoff(1), 700, 1e-6);
  for (const p of Object.keys(D.REVERBS)) {
    const ir = D.makeIR(p, 8000, mulberryT(1));
    const st = D.signalStats(ir.L);
    assert.equal(st.nan, 0, p); assert.ok(st.peak > 0, p);
    const n = ir.L.length; const e1 = D.signalStats(ir.L.subarray(0, n >> 2)).rms, e4 = D.signalStats(ir.L.subarray(n - (n >> 2))).rms;
    assert.ok(e4 < e1 * 0.2, p + ' decays');
  }
  assert.equal(D.reverbZone('library', true), 'hall'); assert.equal(D.reverbZone('library', false), 'courtyard'); assert.equal(D.reverbZone('explab', true), 'small');
});
function mulberryT(s) { return require('../src/audio/birds.js').mulberry(s); }

test('V2 engine: buses routed, spatial panner on synthetic geometry, listener, occlusion, Doppler binding', () => {
  const { Ctx, log } = mockAudioV2();
  const sim = makeSim(); sim.settings.audioMix = { nature: 0.5 };
  const a = new AudioEngine(sim, { AudioContext: Ctx });
  assert.ok(a.unlock());
  for (const b of D.BUSES) assert.ok(a.buses[b], b);
  close(a.buses.nature.gain.value, 0.25, 1e-12);
  assert.ok(a.analyser && a.limiter && a.rev, 'analyser, limiter, reverb');
  assert.ok(a.limiter.conns.includes(a.master), 'limiter feeds master');
  assert.ok(a.stimBus.conns.includes(a.master), 'stimuli bypass the limiter');
  // a source 10 m to the east, listener at origin looking north (−Z)
  const s = a.spatial({ bus: 'nature', pos: [10, 0, 0], ref: 2 });
  assert.ok(s.ok);
  assert.equal(s.panner.panningModel, 'HRTF'); assert.equal(s.panner.distanceModel, 'inverse');
  assert.equal(s.panner.positionX.value, 10);
  assert.ok(s.panner.conns.includes(a.occl.nature), 'outdoor sources go through occlusion');
  a.updateListener({ x: 1, y: 1.6, z: 2 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, 0.016);
  assert.equal(a.ctx.listener.positionX.value, 1); assert.equal(a.ctx.listener.forwardZ.value, -1);
  a.setEnvironment({ indoor: 1, zone: 'library' });
  close(a.occl.city.frequency.events.pop()[1], 700, 1e-6, 'indoors: outdoor sounds muffled');
  assert.equal(a.rev.preset, 'hall');
  a.setEnvironment({ indoor: 0, zone: 'courtyard' });
  assert.equal(a.rev.preset, 'courtyard');
  const p = { value: 100, setTargetAtTime(v) { this.value = v; } };
  s.setPosition(-50, 0, 0); s.setVelocity(30, 0, 0); s.bindDoppler(p, 100);
  a.updateListener({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, 0.016);
  assert.ok(p.value > 100, 'approaching car pitches up');
  s.dispose();
  // mixer follows settings
  sim.settings.audioMute = { nature: true }; a.applyMix();
  assert.equal(a.buses.nature.gain.events.pop()[1], 0);
  sim.settings.reduceLoud = true; a.applyMix();
  assert.equal(a.limiter.threshold.value, D.limiterParams(true).threshold);
  a.dispose();
  void log;
});

test('V2 hidden tab: suspends only when nothing plays and music is off', () => {
  const { Ctx } = mockAudioV2();
  const a = new AudioEngine(makeSim(), { AudioContext: Ctx });
  a.unlock();
  a._setHidden(true); assert.equal(a.ctx.state, 'suspended', 'idle: suspended');
  a._setHidden(false); assert.equal(a.ctx.state, 'running');
  a.music = { playing: true };
  a._setHidden(true); assert.equal(a.ctx.state, 'running', 'music keeps the context alive');
  assert.deepEqual(a.ambBus.gain.events.pop().slice(0, 2), ['target', 0], 'world beds fade while hidden');
  a.music.playing = false; a.refreshHidden(); assert.equal(a.ctx.state, 'suspended');
  a.dispose();
});

test('V2 music service: off by default, U toggles, auto-mutes for experiments and clinic, sleep timer, moods', () => {
  const { Ctx } = mockAudioV2();
  const sim = makeSim(); sim.seed = 1; sim.services = {}; sim.saveSettings = () => {};
  const a = new AudioEngine(sim, { AudioContext: Ctx }); sim.services.audio = a;
  const { installAudioV2 } = require('../src/audio/v2.js');
  const music = installAudioV2(sim, null);
  const states = []; sim.bus.on('music:state', (s) => states.push(s));
  assert.equal(music.playing, false, 'off by default');
  sim.bus.emit('input:action', { action: 'music' });
  assert.equal(music.playing, true, 'U toggles on');
  music._tick(); a.ctx.currentTime += 3; music._tick();
  assert.ok(music.session.planner.t > 0, 'scheduler advances');
  sim.bus.emit('exp:start', { paradigm: 'stroop' });
  assert.equal(music.state().muted, true); assert.deepEqual(music.state().reasons, ['experiment']);
  const t0 = music.session.planner.t; a.ctx.currentTime += 5; music._tick();
  assert.equal(music.session.planner.t, t0, 'nothing scheduled while muted');
  sim.bus.emit('exp:complete', {});
  assert.equal(music.state().muted, false, 'resumes');
  sim.services.clinic = { active: 'c1' }; music._tick(); assert.deepEqual(music.state().reasons, ['clinic']);
  sim.services.clinic.active = null; music._tick(); assert.equal(music.state().muted, false);
  const s1 = music.session; music.setMood('sleep'); assert.notEqual(music.session, s1, 'crossfade to a new session'); assert.equal(music.state().mood, 'sleep');
  music.setVolume(0.8); close(a.buses.music.gain.events.pop()[1], 0.64, 1e-9);
  music.setSleepTimer(1); a.ctx.currentTime += 61; music._tick();
  assert.equal(music.playing, false, 'sleep timer stops the music');
  assert.ok(states.length > 4);
  for (const i of ['pad', 'piano', 'flute', 'drone', 'bells']) assert.ok(music.preview(i), i);
  // world audio + birds API
  assert.ok(a.birds && a.birds.species().length >= 14);
  const calls = []; sim.bus.on('bird:call', (p) => calls.push(p));
  const r = a.birds.sing('asian_koel', [5, 8, -10]);
  assert.ok(r && r.dur > 5 && calls[0].species === 'asian_koel' && calls[0].dur === r.dur);
  for (const id of a.sfx.list()) assert.ok(a.sfx.play(id), id);
  music.dispose(); a.world.dispose(); a.dispose();
});

test('V2 world audio: per-frame update with weather, footsteps, thunder delay, chorus', () => {
  const { Ctx } = mockAudioV2();
  const sim = makeSim(); sim.seed = 2; sim.saveSettings = () => {};
  const updates = [];
  const engine = { addUpdate(fn) { updates.push(fn); return () => {}; }, camera: { position: { x: 0, y: 1.65, z: 20 }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }, globals: { uWindSpeed: { value: 12 }, uGust: { value: 0.8 } }, _interior: 0 };
  const controls = { mode: 'walk', grounded: true, vel: { x: 1.4, y: 0, z: 0 } };
  let wx = { id: 'night', hour: 23, condition: 'clear', rain: 0.3, wind: { speed: 12, dirDeg: 90, gustiness: 0.6 }, wetness: 0.5, lightning: false, cloudCover: 0.3 };
  sim.services = { controls, weather: { get: () => wx }, world: { zoneAt: () => 'courtyard', onPath: () => true } };
  const a = new AudioEngine(sim, { AudioContext: Ctx }); sim.services.audio = a;
  require('../src/audio/v2.js').installAudioV2(sim, engine);
  assert.ok(a.unlock());
  assert.equal(updates.length, 1);
  for (let i = 0; i < 120; i++) { a.ctx.currentTime += 1 / 30; updates[0](1 / 30); }
  const w = a.world;
  assert.ok(w.beds, 'beds built');
  assert.ok(w.wind.speed === 12 && w.wind.gust === 0.8, 'wind follows engine.globals');
  assert.equal(w.lastSurface, 'paving');
  const last = (pr) => (pr.events.length ? pr.events[pr.events.length - 1][1] : pr.value);
  assert.ok(last(w.beds.windHigh.g.gain) > 0, 'whistle in a strong gusty wind');
  assert.ok(last(w.beds.rainLeaves.g.gain) > 0);
  const th = w.thunder({ distance: 1715, x: 100, z: 0 });
  close(th.delay, 5, 1e-9);
  wx = Object.assign({}, wx, { rain: 0, hour: 6.2, id: 'dawn' });
  let sung = 0; sim.bus.on('bird:call', () => sung++);
  for (let i = 0; i < 2400; i++) { a.ctx.currentTime += 0.25; updates[0](0.25); }
  assert.ok(sung > 5, 'dawn chorus sings: ' + sung);
  a.world.dispose(); a.dispose();
});
