'use strict';
/**
 * World audio (V2 WS7.1/7.2, owner B8): weather-driven wind / leaves / rain / thunder, insects, frogs,
 * fountain and city beds, footsteps and grass swish, and the spatial bird chorus. Driven each frame by
 * engine.addUpdate → WorldAudio.update(dt). All synthesis is procedural (approximations, not recordings).
 *
 * Reads (all optional, guarded): sim.services.weather.get() (B2 contract), engine.globals.uGust/uWindSpeed,
 * world.flora.trees / perches (B3), world.onPath / zoneAt, sim.services.controls (pos, vel, grounded, mode).
 * Emits: 'bird:call' {species, pos, dur, notes}, captions via the AudioEngine.
 * Recipe registry: SFX (one-shots used by the world and the Sound Test). M7 fauna may add entries with addSfx().
 */
const D = require('./dsp.js');
const B = require('./birds.js');

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = D.clamp;
const FLY = { neuro: 1, photo: 1, drone: 1, director: 1, tour: 1 };

/** Default weather when the weather service is absent: a calm, clear day (hour follows V1 day/dusk/night). */
function defaultWeather(sim) {
  const tod = (sim && sim.state && sim.state.timeOfDay) || 'day';
  const hour = tod === 'night' ? 23 : tod === 'dusk' ? 18.6 : 10.5;
  return { id: tod === 'night' ? 'night' : tod === 'dusk' ? 'evening' : 'clear_noon', hour, condition: 'clear', cloudCover: 0.2, rain: 0, fog: 0, wind: { speed: 2.5, dirDeg: 220, gustiness: 0.35 }, wetness: 0, lightning: false };
}

/** Rough air temperature (°C) for insects, from hour and weather (a game approximation for a warm South-Asian climate). */
function airTemp(w) {
  const h = num(w.hour, 12);
  let t = 26 + 6 * Math.sin(((h - 9) / 24) * Math.PI * 2);
  t -= 4 * num(w.rain, 0) + 2 * num(w.cloudCover, 0);
  return clamp(t, 12, 38);
}

/** Leaf rustle colour per tree species: band centre, Q, flutter (AM Hz), clack (bamboo/palm). */
const LEAVES = {
  neem: { freq: 4200, q: 1.3, flutter: 0, label: 'neem: fine rustle' },
  gulmohar: { freq: 2600, q: 0.8, flutter: 0, label: 'gulmohar: soft' },
  peepal: { freq: 3300, q: 1.1, flutter: 13, label: 'peepal: flutter' },
  bamboo: { freq: 2200, q: 1, flutter: 0, clack: 900, label: 'bamboo: rustle and clack' },
  palm: { freq: 1700, q: 1.6, flutter: 7, clack: 1400, label: 'palm: clatter' },
  willow: { freq: 2000, q: 0.5, flutter: 0, long: true, label: 'willow: swish' },
  cherry: { freq: 3600, q: 1, flutter: 0, label: 'cherry / blossom: light rustle' },
  default: { freq: 3000, q: 1, flutter: 0, label: 'generic leaves' },
};
const leafFor = (sp) => { const s = String(sp || '').toLowerCase(); for (const k of Object.keys(LEAVES)) if (s.includes(k)) return LEAVES[k]; if (/blossom|sakura|red/.test(s)) return LEAVES.cherry; return LEAVES.default; };

/* ---------------------------------------------------------------- one-shots */
/** Swelling filtered-noise voice (attack/hold/release), optional AM flutter and filter sweep. */
function swell(eng, dest, t, o) {
  const dur = Math.max(0.05, num(o.dur, 1));
  return eng._voice((reg, track) => {
    const env = eng._G(reg, 0, dest);
    const a = Math.min(num(o.a, dur * 0.35), dur * 0.8);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(num(o.gain, 0.05), t + a);
    env.gain.linearRampToValueAtTime(0, t + dur);
    let into = env;
    if (o.flutter) {
      const am = eng._G(reg, 0.6, env);
      const lfo = eng._O(reg, 'sine', o.flutter, eng._G(reg, 0.4, am.gain));
      lfo.start(t); lfo.stop(t + dur + 0.05); track(lfo); into = am;
    }
    const f = eng._F(reg, o.ftype || 'bandpass', num(o.freq, 2000), num(o.q, 1), into);
    if (o.freq2) { f.frequency.setValueAtTime(o.freq, t); f.frequency.exponentialRampToValueAtTime(o.freq2, t + dur); }
    const src = eng._N(reg, o.color || 'pink', f);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05); track(src);
  });
}

const SFX = {
  wind_gust: { group: 'Weather', label: 'Wind gust (three layers)', dur: 5, play(eng, dest, t) {
    const L = D.windLayers(14, 1);
    swell(eng, dest, t, { color: 'brown', ftype: 'lowpass', freq: L.low.freq, q: 0.7, dur: 5, gain: L.low.gain * 0.6, a: 2 });
    swell(eng, dest, t, { color: 'pink', freq: 500, freq2: L.mid.freq, q: L.mid.q, dur: 5, gain: L.mid.gain, a: 2.2 });
    swell(eng, dest, t + 0.8, { color: 'white', freq: 2200, freq2: L.high.freq, q: 9, dur: 3.5, gain: 0.03, a: 1.5 });
  } },
  rain: { group: 'Weather', label: 'Rain on leaves and paving', dur: 5, play(eng, dest, t) {
    swell(eng, dest, t, { color: 'pink', ftype: 'highpass', freq: 2500, q: 0.5, dur: 5, gain: 0.12, a: 1 });
    swell(eng, dest, t, { color: 'white', freq: 5000, q: 0.6, dur: 5, gain: 0.05, a: 1 });
    for (let i = 0; i < 60; i++) SFX.drop.play(eng, dest, t + Math.random() * 4.6);
  } },
  drop: { group: null, label: 'Rain drop', dur: 0.05, play(eng, dest, t, o = {}) {
    eng._burst(dest, t, { color: 'white', dur: 0.012 + Math.random() * 0.02, gain: num(o.gain, 0.03) * (0.4 + Math.random()), ftype: 'bandpass', freq: 2500 + Math.random() * 4500, q: 2, pan: Math.random() * 1.6 - 0.8, attack: 0.0008 });
  } },
  roof_rain: { group: 'Weather', label: 'Rain on a roof (indoors)', dur: 5, play(eng, dest, t) {
    swell(eng, dest, t, { color: 'brown', ftype: 'lowpass', freq: 700, q: 0.5, dur: 5, gain: 0.25, a: 1 });
    for (let i = 0; i < 40; i++) eng._burst(dest, t + Math.random() * 4.6, { color: 'white', dur: 0.03, gain: 0.02, ftype: 'lowpass', freq: 900, q: 1, attack: 0.001 });
  } },
  thunder: { group: 'Weather', label: 'Thunder (2 km away, delay shown in caption)', dur: 8, play(eng, dest, t, o = {}) {
    const dist = num(o.distance, 2000); const cut = D.thunderCutoff(dist);
    const g = 0.5 / (1 + dist / 1500);
    if (dist < 1200) swell(eng, dest, t, { color: 'white', freq: 3000, q: 0.7, dur: 0.25, gain: g * 0.8, a: 0.005 });
    const n = 3 + Math.floor(Math.random() * 3); let tt = t + (dist < 1200 ? 0.08 : 0);
    for (let i = 0; i < n; i++) { const d = 1.2 + Math.random() * 2.2; swell(eng, dest, tt, { color: 'brown', ftype: 'lowpass', freq: cut, q: 0.6, dur: d, gain: g * (1 - i / (n + 1)), a: 0.15 + Math.random() * 0.4 }); tt += d * (0.35 + Math.random() * 0.4); }
  } },
  crickets: { group: 'Insects', label: 'Crickets at night (Dolbear rate at 24 °C, approximate)', dur: 5, play(eng, dest, t) {
    const per = 60 / D.dolbearRate(24);
    for (let k = 0; k * per < 4.8; k++) SFX.cricket.play(eng, dest, t + k * per, { pan: -0.4 });
    for (let k = 0; k * per < 4.6; k++) SFX.cricket.play(eng, dest, t + 0.21 + k * per * 1.07, { pan: 0.5, freq: 4300 });
  } },
  cricket: { group: null, label: 'One cricket chirp', dur: 0.12, play(eng, dest, t, o = {}) {
    const f = num(o.freq, 4600);
    for (let i = 0; i < 3; i++) eng._blip(dest, t + i * 0.032, { freq: f, dur: 0.02, gain: num(o.gain, 0.02), attack: 0.002, pan: num(o.pan, 0) });
  } },
  cicadas: { group: 'Insects', label: 'Cicadas by day (pulsed buzz)', dur: 6, play(eng, dest, t) {
    eng._voice((reg, track) => {
      const env = eng._G(reg, 0, dest);
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.03, t + 1.6); env.gain.setValueAtTime(0.03, t + 4.5); env.gain.linearRampToValueAtTime(0, t + 6);
      const am = eng._G(reg, 0.5, env);
      const lfo = eng._O(reg, 'square', 96, eng._G(reg, 0.5, am.gain));
      const bp = eng._F(reg, 'bandpass', 5800, 3, am);
      const src = eng._N(reg, 'white', bp);
      for (const s of [lfo, src]) { s.start(t); s.stop(t + 6.05); track(s); }
    });
  } },
  frogs: { group: 'Insects', label: 'Frogs after rain', dur: 5, play(eng, dest, t) {
    for (let i = 0; i < 6; i++) SFX.frog.play(eng, dest, t + i * 0.75 + Math.random() * 0.3, { pan: i % 2 ? 0.4 : -0.3 });
  } },
  frog: { group: null, label: 'One frog croak', dur: 0.3, play(eng, dest, t, o = {}) {
    const f = num(o.freq, 360 + Math.random() * 120);
    eng._voice((reg, track) => {
      const env = eng._G(reg, 0, o.pan ? eng._P(reg, o.pan, dest) : dest);
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(num(o.gain, 0.05), t + 0.02); env.gain.linearRampToValueAtTime(0, t + 0.24);
      const am = eng._G(reg, 0.4, env);
      const lfo = eng._O(reg, 'square', 32, eng._G(reg, 0.6, am.gain));
      const bp = eng._F(reg, 'bandpass', f * 2.2, 3, am);
      const o1 = eng._O(reg, 'sawtooth', f, bp);
      o1.frequency.setValueAtTime(f, t); o1.frequency.linearRampToValueAtTime(f * 0.85, t + 0.24);
      for (const s of [o1, lfo]) { s.start(t); s.stop(t + 0.26); track(s); }
    });
  } },
  fountain: { group: 'Water', label: 'Courtyard fountain', dur: 5, play(eng, dest, t) {
    swell(eng, dest, t, { color: 'pink', freq: 1800, q: 0.4, dur: 5, gain: 0.12, a: 0.6 });
    swell(eng, dest, t, { color: 'white', ftype: 'highpass', freq: 4500, q: 0.5, dur: 5, gain: 0.025, a: 0.6 });
  } },
  city: { group: 'City', label: 'Distant traffic beyond the wall', dur: 6, play(eng, dest, t) {
    swell(eng, dest, t, { color: 'brown', ftype: 'lowpass', freq: 220, q: 0.7, dur: 6, gain: 0.3, a: 2 });
    eng._blip(dest, t + 2.5, { freq: 410, dur: 0.35, gain: 0.006, type: 'square', pan: 0.6 });
  } },
};
for (const [k, v] of Object.entries(LEAVES)) {
  SFX['leaves_' + k] = { group: k === 'default' ? null : 'Leaves', label: 'Leaves — ' + v.label, dur: 2, play(eng, dest, t, o = {}) {
    const d = v.long ? 1.8 : 0.6 + Math.random() * 0.9; const g = num(o.gain, 0.06);
    swell(eng, dest, t, { color: 'pink', freq: v.freq * (0.9 + Math.random() * 0.2), q: v.q, dur: d, gain: g, a: d * 0.4, flutter: v.flutter });
    if (v.clack) for (let i = 0; i < 3 + Math.random() * 4; i++) eng._burst(dest, t + Math.random() * d, { color: 'white', dur: 0.025, gain: g * 0.6, ftype: 'bandpass', freq: v.clack * (0.8 + Math.random() * 0.4), q: 7, attack: 0.001 });
  } };
}
/** Footsteps by surface. */
const SURF = {
  grass: { freq: 2400, q: 0.7, dur: 0.16, thump: 85, color: 'pink' },
  paving: { freq: 1900, q: 1.4, dur: 0.06, thump: 120, click: 3400, color: 'white' },
  gravel: { freq: 3000, q: 0.9, dur: 0.14, thump: 100, grains: 6, color: 'white' },
  stone: { freq: 1500, q: 1.6, dur: 0.05, thump: 130, click: 4200, color: 'white' },
  wood: { freq: 650, q: 3, dur: 0.08, thump: 160, color: 'pink' },
  carpet: { freq: 450, q: 0.7, dur: 0.09, thump: 90, color: 'pink', ftype: 'lowpass' },
};
function footstep(eng, dest, t, surface, o = {}) {
  const s = SURF[surface] || SURF.paving; const run = !!o.run; const g = (run ? 0.09 : 0.06) * (0.85 + Math.random() * 0.3);
  const pan = num(o.pan, 0); const v = 0.9 + Math.random() * 0.2;
  eng._blip(dest, t, { freq: s.thump * v, freq2: s.thump * 0.6, dur: 0.07, gain: g * 0.9, pan });
  if (s.grains) for (let i = 0; i < s.grains; i++) eng._burst(dest, t + Math.random() * 0.09, { color: 'white', dur: 0.012, gain: g * 0.5, ftype: 'bandpass', freq: s.freq * (0.7 + Math.random() * 0.6), q: 3, pan, attack: 0.001 });
  else eng._burst(dest, t + 0.004, { color: s.color, dur: s.dur * (run ? 0.8 : 1), gain: g * 0.7, ftype: s.ftype || 'bandpass', freq: s.freq * v, q: s.q, pan, attack: 0.003 });
  if (s.click) eng._burst(dest, t + 0.006, { color: 'white', dur: 0.012, gain: g * 0.25, ftype: 'bandpass', freq: s.click * v, q: 4, pan, attack: 0.0006 });
  if (o.wet) eng._burst(dest, t + 0.01, { color: 'white', dur: 0.12, gain: g * 0.45, ftype: 'highpass', freq: 3200, q: 0.7, pan, attack: 0.004 });
  if (o.swish) swell(eng, dest, t - 0.05, { color: 'pink', ftype: 'highpass', freq: 3000, q: 0.5, dur: 0.3, gain: g * 0.35, a: 0.12 });
}
for (const k of Object.keys(SURF)) {
  SFX['steps_' + k] = { group: 'Footsteps', label: 'Footsteps — ' + k, dur: 3, play(eng, dest, t) { for (let i = 0; i < 6; i++) footstep(eng, dest, t + i * 0.5, k, { pan: i % 2 ? 0.12 : -0.12, swish: k === 'grass' }); } };
}
SFX.steps_wet = { group: 'Footsteps', label: 'Footsteps — wet paving, running', dur: 2.2, play(eng, dest, t) { for (let i = 0; i < 6; i++) footstep(eng, dest, t + i * 0.34, 'paving', { pan: i % 2 ? 0.12 : -0.12, wet: true, run: true }); } };

/** M7 fauna can register more one-shot recipes. */
function addSfx(id, recipe) { if (recipe && typeof recipe.play === 'function') SFX[id] = Object.assign({ group: 'Animals', label: id, dur: 2 }, recipe); }

/* ------------------------------------------------------------- WorldAudio */
class WorldAudio {
  constructor(sim, audio, engine) {
    this.sim = sim; this.audio = audio; this.engine = engine || null;
    this.chorus = new B.BirdChorus((sim && sim.seed != null ? sim.seed : 'zehn') + ':chorus');
    this.rand = B.mulberry(B.hash(String(sim && sim.seed) + ':birdcalls'));
    this.beds = null; this.acc = { slow: 0, birds: 0 }; this.stepDist = 0; this.stepSide = 1;
    this.nextDrop = 0; this.nextCricket = []; this.nextFrog = 0; this.nextRustle = 0;
    this.lastW = null; this.recentRain = 0; this.t = 0;
    this._offs = [];
    const bus = sim && sim.bus;
    if (bus && bus.on) {
      const on = (ev, fn) => { const off = bus.on(ev, (p) => { try { fn(p || {}); } catch (e) { /* never throw into the bus */ } }); this._offs.push(typeof off === 'function' ? off : () => bus.off && bus.off(ev, fn)); };
      on('weather:lightning', (p) => this.thunder(p));
    }
    if (this.engine && this.engine.addUpdate) this._rm = this.engine.addUpdate((dt) => { try { this.update(dt); } catch (e) { if ((this._err = (this._err || 0) + 1) < 3) console.warn('[audio] world update', e); } });
  }

  weather() {
    const ws = this.sim.services && this.sim.services.weather;
    let st = null;
    try { st = ws && typeof ws.get === 'function' ? ws.get() : null; } catch (e) { st = null; }
    if (!st) return defaultWeather(this.sim);
    if (st.hour == null) st = Object.assign({}, st, { hour: defaultWeather(this.sim).hour });
    return st;
  }

  perches() {
    const w = this.sim.services && this.sim.services.world;
    const p = w && w.flora && w.flora.perches;
    if (Array.isArray(p) && p.length) return p;
    return this._defP || (this._defP = B.defaultPerches());
  }

  trees() {
    const w = this.sim.services && this.sim.services.world;
    const t = w && w.flora && w.flora.trees;
    if (Array.isArray(t) && t.length) return t;
    return this._defT || (this._defT = this.perches().map((p, i) => ({ x: p.x, z: p.z, species: i % 3 === 0 ? 'gulmohar' : 'neem', height: p.y + 2 })));
  }

  /* ------------------------------------------------------------ beds */
  _buildBeds() {
    const a = this.audio, c = a.ctx;
    const reg = (n) => n;
    const loop = (color, ftype, freq, q, dest) => {
      const g = a._G(reg, 0, dest); const f = a._F(reg, ftype, freq, q, g); const s = a._N(reg, color, f);
      s.start(0, Math.random() * 1.5);
      return { g, f, s };
    };
    const amb = a.busNode('ambience', true), ambIn = a.busNode('ambience', false), nat = a.busNode('nature', true);
    const b = {
      windLow: loop('brown', 'lowpass', 150, 0.7, amb),
      windMid: loop('pink', 'bandpass', 600, 0.7, amb),
      windHigh: loop('white', 'bandpass', 2600, 8, amb),
      rainLeaves: loop('pink', 'highpass', 2500, 0.5, amb),
      rainPave: loop('white', 'bandpass', 5000, 0.6, amb),
      rainRoof: loop('brown', 'lowpass', 700, 0.5, ambIn),
    };
    // cicadas: pulsed band of noise, swelling in waves
    const cg = a._G(reg, 0, nat); const am = a._G(reg, 0.5, cg);
    const lfo = a._O(reg, 'square', 96, a._G(reg, 0.5, am.gain)); lfo.start();
    const swellL = a._O(reg, 'sine', 0.09, a._G(reg, 0.35, am.gain)); swellL.start();
    const cs = a._N(reg, 'white', a._F(reg, 'bandpass', 5800, 3, am)); cs.start(0, Math.random());
    b.cicada = { g: cg, s: [lfo, swellL, cs] };
    // fountain (spatial, at the courtyard centre)
    const fs = a.spatial({ bus: 'nature', pos: [0, 1.2, 0], ref: 3, max: 120, roll: 1.4, reverb: 0.3 });
    if (fs.ok) { const f1 = loop('pink', 'bandpass', 1800, 0.4, fs.input); f1.g.gain.value = 0.13; const f2 = loop('white', 'highpass', 4500, 0.5, fs.input); f2.g.gain.value = 0.03; b.fountain = { src: fs, s: [f1.s, f2.s] }; }
    // city beyond the wall (spatial, follows the nearest wall point)
    const cs2 = a.spatial({ bus: 'city', pos: [0, 2, 130], ref: 40, max: 2000, roll: 1, reverb: 0.1, hrtf: false });
    if (cs2.ok) { const r1 = loop('brown', 'lowpass', 220, 0.7, cs2.input); r1.g.gain.value = 0.25; b.city = { src: cs2, s: [r1.s] }; }
    // crickets: three persistent spatial sources in the grass near the listener
    b.crickets = [0, 1, 2].map((i) => a.spatial({ bus: 'nature', pos: [0, 0.2, 0], ref: 2, max: 60, reverb: 0.2, hrtf: i === 0 }));
    b.frogs = a.spatial({ bus: 'nature', pos: [3, 0.3, 3], ref: 3, max: 80, reverb: 0.3, hrtf: false });
    this.beds = b;
  }

  _set(param, v, tc = 0.4) { try { param.setTargetAtTime(v, this.audio.ctx.currentTime, tc); } catch (e) { /* ignore */ } }

  /* ----------------------------------------------------------- update */
  update(dt) {
    const a = this.audio;
    if (!a || !a.ctx || !a.buses || a.ctx.state !== 'running') return;
    dt = Math.min(0.25, Math.max(0, num(dt, 0.016)));
    this.t += dt;
    if (!this.beds) this._buildBeds();
    const eng = this.engine, cam = eng && eng.camera;
    let pos = { x: 0, y: 1.65, z: 18 };
    if (cam) {
      pos = cam.position; const e = cam.matrixWorld && cam.matrixWorld.elements;
      const fwd = e ? { x: -e[8], y: -e[9], z: -e[10] } : { x: 0, y: 0, z: -1 };
      const up = e ? { x: e[4], y: e[5], z: e[6] } : { x: 0, y: 1, z: 0 };
      a.updateListener(pos, fwd, up, dt);
    }
    this.pos = pos;
    this._footsteps(dt, pos);
    this.acc.slow += dt; this.acc.birds += dt;
    if (this.acc.slow >= 0.25) { const st = this.acc.slow; this.acc.slow = 0; this._slow(st, pos); }
    if (this.acc.birds >= 0.5) { this.acc.birds = 0; this._birds(pos); }
  }

  _indoor(pos) {
    const eng = this.engine;
    if (eng && typeof eng._interior === 'number') return eng._interior;
    const ud = eng && eng.scene && eng.scene.userData;
    try { return ud && typeof ud.interiorAt === 'function' && ud.interiorAt(pos) ? 1 : 0; } catch (e) { return 0; }
  }

  _zone(pos) { const w = this.sim.services && this.sim.services.world; try { return w && w.zoneAt ? w.zoneAt(pos) : this.sim.state.zone; } catch (e) { return 'courtyard'; } }

  _slow(st, pos) {
    const a = this.audio, b = this.beds, s = this.sim.settings || {};
    const w = this.weather(); this.lastW = w;
    const indoor = this._indoor(pos); const zone = this._zone(pos);
    a.setEnvironment({ indoor, zone });
    const calm = s.calmMode ? 0.7 : 1;
    // wind: read the same gust the grass and trees use when the weather service drives engine.globals
    const g = this.engine && this.engine.globals;
    const hasWx = !!(this.sim.services && this.sim.services.weather);
    const speed = hasWx && g && g.uWindSpeed ? num(g.uWindSpeed.value, num(w.wind && w.wind.speed, 2.5)) : num(w.wind && w.wind.speed, 2.5);
    const gust = hasWx && g && g.uGust ? num(g.uGust.value, 0) : D.gustAt(this.t, num(w.wind && w.wind.gustiness, 0.35));
    const L = D.windLayers(speed, gust); this.wind = { speed, gust, eff: L.eff };
    this._set(b.windLow.g.gain, L.low.gain * calm); this._set(b.windLow.f.frequency, L.low.freq);
    this._set(b.windMid.g.gain, L.mid.gain * calm); this._set(b.windMid.f.frequency, L.mid.freq); this._set(b.windMid.f.Q, L.mid.q);
    // whistle is strongest around structures: near buildings / the wall, and indoors through gaps
    const r = Math.hypot(pos.x, pos.z); const nearStruct = r > 40 || indoor > 0.5 ? 1 : 0.5;
    this._set(b.windHigh.g.gain, L.high.gain * nearStruct * calm); this._set(b.windHigh.f.frequency, L.high.freq); this._set(b.windHigh.f.Q, L.high.q);
    // rain
    const rain = num(w.rain, 0); const RL = D.rainLayers(rain, indoor);
    this._set(b.rainLeaves.g.gain, RL.leaves); this._set(b.rainPave.g.gain, RL.paving); this._set(b.rainRoof.g.gain, RL.roof);
    if (rain > 0.15) this.recentRain = 600; else this.recentRain = Math.max(0, this.recentRain - st);
    const now = a.ctx.currentTime; const dest = a.busNode('ambience', true);
    if (RL.drops > 0 && indoor < 0.6) {
      if (this.nextDrop < now) this.nextDrop = now;
      let guard = 0;
      while (this.nextDrop < now + 0.3 && guard++ < 40) { SFX.drop.play(a, dest, this.nextDrop, { gain: 0.012 + 0.025 * rain }); this.nextDrop += -Math.log(1 - Math.random()) / RL.drops; }
    }
    // insects
    const hour = num(w.hour, 12); const temp = airTemp(w); this.temp = temp;
    const night = hour < 5.3 || hour > 19.3; const dayHeat = hour > 9 && hour < 17.5 && temp > 27 && rain < 0.05;
    this._set(b.cicada.g.gain, dayHeat ? 0.022 * clamp((temp - 27) / 6, 0.3, 1) * calm : 0, 1.5);
    if (night && rain < 0.3 && b.crickets[0].ok) {
      const rate = D.dolbearRate(temp); const per = 60 / Math.max(20, rate);
      b.crickets.forEach((src, i) => {
        if (!src.ok) return;
        if (!src._home || Math.hypot(src._home.x - pos.x, src._home.z - pos.z) > 25) { const ang = i * 2.1 + Math.random(); src._home = { x: pos.x + Math.sin(ang) * (6 + i * 4), z: pos.z + Math.cos(ang) * (6 + i * 4) }; src.setPosition(src._home.x, 0.2, src._home.z); }
        if (indoor > 0.6) return;
        let n = this.nextCricket[i] || now; if (n < now) n = now + Math.random() * per;
        let guard = 0;
        while (n < now + 0.3 && guard++ < 8) { SFX.cricket.play(a, src.input, n, { freq: 4300 + i * 260, gain: 0.03 * calm }); n += per * (0.97 + 0.06 * Math.random()) * (1 + i * 0.04); }
        this.nextCricket[i] = n;
      });
    }
    // frogs after rain (evening / night / overcast)
    const frogTime = this.recentRain > 0 || num(w.wetness, 0) > 0.35;
    if (frogTime && (night || hour > 17.5 || num(w.cloudCover, 0) > 0.6) && rain < 0.5 && indoor < 0.6 && b.frogs.ok && now > this.nextFrog) {
      b.frogs.setPosition(pos.x + 8 * Math.sin(this.t * 0.01), 0.3, pos.z + 8 * Math.cos(this.t * 0.01));
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) SFX.frog.play(a, b.frogs.input, now + 0.05 + i * (0.5 + Math.random() * 0.4), { gain: 0.06 * calm });
      this.nextFrog = now + 3 + Math.random() * 6 / calm;
      a._caption('[frogs croak after the rain]', 'frogs', 90);
    }
    // city: nearest point on the perimeter, louder as you approach the gate / wall
    if (b.city) { const k = r > 1 ? 1 / r : 0; b.city.src.setPosition(pos.x * k * 130 || 0, 2, r > 1 ? pos.z * k * 130 : 130); }
    // leaves: rustle bursts in nearby trees, rate follows the wind
    if (indoor < 0.6 && now > this.nextRustle) {
      const near = this.trees().filter((tr) => Math.hypot(tr.x - pos.x, tr.z - pos.z) < 28);
      if (near.length) {
        const tr = near[Math.floor(Math.random() * near.length)];
        const id = 'leaves_' + (Object.keys(LEAVES).find((k) => leafFor(tr.species) === LEAVES[k]) || 'default');
        const h = num(tr.height, 8);
        a.playAt([tr.x, h * 0.75, tr.z], 'nature', (d, t0) => SFX[id].play(a, d, t0, { gain: (0.03 + 0.08 * clamp(L.eff / 14, 0, 1)) * calm }), 2.2, { ref: 4, max: 80, reverb: 0.3, hrtf: false });
      }
      const rate = clamp(0.25 + L.eff * 0.18, 0.25, 4) * (near.length ? 1 : 0.2);
      this.nextRustle = now + -Math.log(1 - Math.random()) / rate;
    }
  }

  /* -------------------------------------------------------- footsteps */
  _footsteps(dt, pos) {
    const c = this.sim.services && this.sim.services.controls;
    if (!c || !c.vel || FLY[c.mode] || c.flight) { this.stepDist = 0; return; }
    const sp = Math.hypot(c.vel.x, c.vel.z);
    if (!c.grounded || sp < 0.4) { this.stepDist = Math.min(this.stepDist, 0.3); return; }
    const run = sp > 4.2; const stride = run ? 1.15 : 0.72;
    this.stepDist += sp * dt;
    if (this.stepDist < stride) return;
    this.stepDist -= stride;
    const a = this.audio; const w = this.lastW || this.weather();
    const indoor = this._indoor(pos); const zone = this._zone(pos);
    const world = this.sim.services.world;
    let surf = 'grass';
    if (indoor > 0.5) surf = zone === 'library' || zone === 'clinic' || zone === 'childdev' ? 'carpet' : zone === 'wundt' ? 'wood' : 'stone';
    else { try { if (Math.max(Math.abs(pos.x), Math.abs(pos.z)) < 32 || (world && world.onPath && world.onPath(pos.x, pos.z, 0))) surf = 'paving'; } catch (e) { /* ignore */ } }
    const wet = indoor < 0.5 && num(w.wetness, num(w.rain, 0)) > 0.3;
    this.stepSide = -this.stepSide;
    footstep(a, a.busNode('player', false), a._at(0), surf, { run, wet, pan: 0.1 * this.stepSide, swish: surf === 'grass' });
    this.lastSurface = surf;
    if (world && world.flora && typeof world.flora.trample === 'function' && surf === 'grass') { try { world.flora.trample(pos.x, pos.z, 0.6, 0.6); } catch (e) { /* ignore */ } }
  }

  /* ------------------------------------------------------------ thunder */
  thunder(p = {}) {
    const a = this.audio; if (!a || !a.ctx) return;
    const dist = num(p.distance, 2000); const delay = D.thunderDelay(dist);
    const t = a._at(delay);
    const pos = this.pos || { x: 0, z: 0 };
    const dx = num(p.x, pos.x + 1) - pos.x; const dz = num(p.z, pos.z) - pos.z;
    const pan = clamp(Math.sin(Math.atan2(dx, -dz)) * 0.6, -0.6, 0.6);
    const dest = a._P((n) => n, pan, a.busNode('ambience', true));
    SFX.thunder.play(a, dest, t, { distance: dist });
    a._captionLater(`[thunder rumbles, about ${(dist / 1000).toFixed(1)} km away]`, 'thunder', 8, t);
    return { delay, cutoff: D.thunderCutoff(dist) };
  }

  /* -------------------------------------------------------------- birds */
  _birds(pos) {
    const a = this.audio, s = this.sim.settings || {};
    const w = this.lastW || this.weather();
    const evs = this.chorus.step(a.ctx.currentTime, { hour: num(w.hour, 12), weather: w, listener: pos, perches: this.perches(), density: s.calmMode ? 0.5 : 1 });
    for (const ev of evs) {
      const p = ev.perch; const res = this.sing(ev.species, [p.x, p.y, p.z], { perchIndex: ev.perchIndex });
      if (res && B.SPECIES[ev.species].signature && !ev.response) this.chorus.answer(ev.species, ev.perchIndex, a.ctx.currentTime + res.dur);
    }
  }

  /**
   * Sing one phrase of `species` at world position [x,y,z] (or {x,y,z}); null pos = non-spatial (Sound Test).
   * Returns {species, phrase, dur, t0} and emits 'bird:call' {species, pos, dur, notes} so fauna (M7) can sync beaks.
   */
  sing(species, pos, opts = {}) {
    const a = this.audio; const sp = B.SPECIES[species];
    if (!a || !a.ctx || !sp) return null;
    const ph = B.phrase(species, this.rand, opts.phrase);
    const s = this.sim.settings || {};
    const gain = num(opts.gain, 1) * (sp.loud && s.reduceLoud ? 0.4 : 1);
    let t0 = null;
    const P = pos == null ? null : Array.isArray(pos) ? pos : [pos.x, pos.y, pos.z];
    if (P) {
      const r = a.playAt(P, opts.bus || 'nature', (dest, t) => { t0 = t; B.playPhrase(a, ph, dest, t, gain); }, ph.dur, { ref: sp.loud ? 14 : 8, max: 700, reverb: 0.45 });
      if (!r) return null;
    } else { t0 = a._at(0); B.playPhrase(a, ph, opts.dest || a.busNode(opts.bus || 'nature', false), t0, gain); }
    const bus = this.sim.bus;
    if (bus && bus.emit) bus.emit('bird:call', { species, pos: P, dur: ph.dur, notes: ph.notes.map((n) => [n.t, n.dur]) });
    a._captionLater(sp.caption, 'bird:' + species, opts.force ? 0 : 40, t0);
    return { species, phrase: ph, dur: ph.dur, t0 };
  }

  /** Sound Test: play an SFX recipe id or 'bird:<species>' straight into a bus (non-spatial). */
  test(id) {
    const a = this.audio; if (!a || !a.ctx) return null;
    if (id.startsWith('bird:')) return this.sing(id.slice(5), null, { force: true, phrase: { calls: id.includes('koel') ? 10 : undefined } });
    const r = SFX[id]; if (!r) return null;
    const bus = /steps/.test(id) ? 'player' : /city/.test(id) ? 'city' : /thunder|wind|rain/.test(id) ? 'ambience' : 'nature';
    const t = a._at(0.02);
    r.play(a, a.busNode(bus, false), t, {});
    if (id === 'thunder') a._caption(`[thunder from 2 km: it arrives ${D.thunderDelay(2000).toFixed(1)} s after the flash]`);
    else a._caption('[sound test: ' + r.label + ' — synthesised approximation]');
    return { id, dur: r.dur };
  }

  dispose() {
    if (this._rm) this._rm();
    for (const off of this._offs) { try { off(); } catch (e) { /* ignore */ } }
    const b = this.beds; this.beds = null;
    if (b) {
      for (const k of Object.keys(b)) {
        const v = b[k];
        const list = Array.isArray(v) ? v : [v];
        for (const x of list) {
          if (!x) continue;
          for (const s of [].concat(x.s || [])) { try { s.stop(); } catch (e) { /* ignore */ } }
          if (x.src) x.src.dispose();
          if (x.ok) x.dispose();
          if (x.g) { try { x.g.disconnect(); } catch (e) { /* ignore */ } }
        }
      }
    }
  }
}

module.exports = { WorldAudio, SFX, addSfx, LEAVES, SURF, leafFor, defaultWeather, airTemp, footstep, swell };
