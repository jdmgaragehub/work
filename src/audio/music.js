'use strict';
/**
 * "ZEHN Calm" generative ambient music (V2 WS7.4, owner B8). Service: `sim.services.music`.
 *
 *   play(mood?) · stop() · toggle() · setMood(mood) · setVolume(0..1) · setSleepTimer(minutes|0)
 *   state() → {playing, mood, volume, muted, reasons[], scale, sleepLeft}
 *   playing (bool) · moods() · preview(inst)  (Sound Test)
 *
 * OFF BY DEFAULT. U toggles it (input:action 'music'); Options → Audio has mood, volume and a sleep timer.
 * Instruments are all synthesised: soft pad (detuned saws, slow filter), felt-piano-like voice, bansuri-like
 * flute (breath + delayed vibrato + pitch scoop), tanpura-like drone (Karplus–Strong buffers), glass bells.
 * Scales are raga-INSPIRED colours by time of day (see musictheory.js) — never claimed as authentic raga.
 * Auto-mutes during timed experiments (exp:start → exp:complete / exp:withdrawn) and clinic sessions so it
 * never confounds reaction-time data, then resumes. Keeps playing with the tab hidden (AudioEngine.keepAlive).
 * Emits 'music:state' on every change.
 */
const T = require('./musictheory.js');
const B = require('./birds.js');

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const TICK_MS = 250;
const XFADE = 4; // s crossfade on mood change

class Music {
  constructor(sim, audio, world) {
    this.sim = sim; this.audio = audio; this.world = world || null;
    const s = sim.settings || (sim.settings = {});
    if (!s.music || typeof s.music !== 'object') s.music = {};
    this.cfg = s.music;
    if (!T.MOODS[this.cfg.mood]) this.cfg.mood = 'calm';
    this.playing = false; // off by default: never auto-starts at boot (even if a previous session left it on)
    this.reasons = new Set(); // auto-mute reasons: 'experiment', 'clinic'
    this.session = null; this.sleep = null; this._ks = new Map();
    this.rand = B.mulberry(B.hash(String(sim.seed) + ':music'));
    this._offs = [];
    const bus = sim.bus;
    if (bus && bus.on) {
      const on = (ev, fn) => { const off = bus.on(ev, (p) => { try { fn(p || {}); } catch (e) { /* ignore */ } }); this._offs.push(typeof off === 'function' ? off : () => bus.off && bus.off(ev, fn)); };
      on('exp:start', () => this._mute('experiment', true));
      on('exp:complete', () => this._mute('experiment', false));
      on('exp:withdrawn', () => this._mute('experiment', false));
      on('client:turn', () => this._mute('clinic', true));
      on('client:session:end', () => this._mute('clinic', false));
      on('input:action', (a) => { if (a.action === 'music') this.toggle(true); });
    }
    if (audio) audio.music = this;
    this._tickId = setInterval(() => { try { this._tick(); } catch (e) { /* never break the page */ } }, TICK_MS);
    if (this._tickId && this._tickId.unref) this._tickId.unref(); // node tests: never keep the process alive
  }

  moods() { return T.MOOD_IDS.map((id) => ({ id, label: T.MOODS[id].label })); }

  get ctx() { return this.audio && this.audio.ctx; }

  _weather() {
    const ws = this.sim.services && this.sim.services.weather;
    try { const st = ws && ws.get && ws.get(); if (st) return st; } catch (e) { /* ignore */ }
    const tod = (this.sim.state && this.sim.state.timeOfDay) || 'day';
    return { hour: tod === 'night' ? 23 : tod === 'dusk' ? 18.6 : 10.5, rain: 0 };
  }

  state() {
    const sl = this.sleep && this.ctx ? Math.max(0, this.sleep.T - (this.ctx.currentTime - this.sleep.t0)) : null;
    return { playing: this.playing, mood: this.cfg.mood, volume: this.volume(), muted: this.reasons.size > 0, reasons: [...this.reasons], scale: this.session ? T.SCALES[this.session.planner.scaleId].label : null, sleepLeft: sl };
  }

  _emit() { const b = this.sim.bus; if (b && b.emit) b.emit('music:state', this.state()); }

  volume() { const m = this.sim.settings.audioMix; return m && m.music != null ? m.music : require('./dsp.js').BUS_DEFAULTS.music; }

  setVolume(v) {
    const s = this.sim.settings; s.audioMix = Object.assign({}, s.audioMix, { music: Math.max(0, Math.min(1, num(v, 0.55))) });
    if (this.audio && this.audio.applyMix) this.audio.applyMix();
    if (this.sim.saveSettings) this.sim.saveSettings();
    this._emit();
  }

  play(mood) {
    if (mood && T.MOODS[mood]) this.cfg.mood = mood;
    const a = this.audio;
    if (!a) return false;
    if (!a.ctx) a.unlock();
    if (!a.ctx || !a.buses) { this._want = true; return false; } // will start on the first gesture
    if (this.playing && this.session && this.session.mood === this.cfg.mood) return true;
    this.playing = true; this._want = false; this.cfg.on = true;
    this._newSession();
    if (a.ctx.state === 'suspended') { try { const p = a.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
    a.refreshHidden && a.refreshHidden();
    this._save(); this._emit();
    return true;
  }

  stop() {
    this._want = false;
    if (!this.playing) { this.cfg.on = false; this._emit(); return; }
    this.playing = false; this.cfg.on = false; this.sleep = null;
    this._fadeOut(this.session, 2.5); this.session = null;
    if (this.audio && this.audio.refreshHidden) this.audio.refreshHidden();
    this._save(); this._emit();
  }

  toggle(announce) {
    if (this.playing) this.stop(); else this.play();
    if (announce) {
      const ui = this.sim.services && this.sim.services.ui;
      const msg = this.playing ? `ZEHN Calm music on — ${T.MOODS[this.cfg.mood].label} (U to stop; Options → Audio for mood and volume)` : 'ZEHN Calm music off';
      if (ui && ui.toast) ui.toast(msg); else if (this.audio) this.audio._caption('[' + msg + ']');
    }
    return this.playing;
  }

  setMood(mood) {
    if (!T.MOODS[mood]) return false;
    this.cfg.mood = mood; this._save();
    if (this.playing && this.audio && this.audio.ctx) this._newSession();
    this._emit();
    return true;
  }

  /** Sleep timer in minutes (0 / null = off). The last quarter fades out, then music stops. */
  setSleepTimer(min) {
    const m = num(min, 0);
    this.sleep = m > 0 && this.ctx ? { t0: this.ctx.currentTime, T: m * 60 } : null;
    this._pendingSleep = m > 0 && !this.ctx ? m : 0;
    this._emit();
  }

  _save() { if (this.sim.saveSettings) { try { this.sim.saveSettings(); } catch (e) { /* ignore */ } } }

  _mute(reason, on) {
    const had = this.reasons.size > 0;
    if (on) this.reasons.add(reason); else this.reasons.delete(reason);
    const has = this.reasons.size > 0;
    if (had === has || !this.session || !this.ctx) { if (had !== has) this._emit(); return; }
    const g = this.session.mute.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.setTargetAtTime(has ? 0 : 1, t, has ? 0.05 : 1.2);
    if (!has) this.session.base = t + 0.3 - this.session.planner.t; // resume the score where it paused
    this._emit();
  }

  /* --------------------------------------------------------------- graph */
  _newSession() {
    const a = this.audio, c = a.ctx; const reg = (n) => n;
    const old = this.session;
    const out = a._G(reg, 0, a.buses.music);
    const mute = a._G(reg, this.reasons.size ? 0 : 1, out);
    const dry = a._G(reg, 1, mute);
    let rev = null;
    if (c.createConvolver) {
      try {
        const ir = require('./dsp.js').makeIR('music', c.sampleRate, B.mulberry(7));
        const buf = c.createBuffer(2, ir.L.length, c.sampleRate);
        buf.getChannelData(0).set(ir.L); buf.getChannelData(1).set(ir.R);
        rev = c.createConvolver(); rev.normalize = false; rev.buffer = buf;
        const wet = a._G(reg, 0.55, mute); rev.connect(wet);
      } catch (e) { rev = null; }
    }
    const t = c.currentTime;
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(1, t + (old ? XFADE : 2));
    const w = this._weather();
    const planner = new T.Planner(this.rand, this.cfg.mood, num(w.hour, 12), w);
    this.session = { mood: this.cfg.mood, out, mute, dry, rev, planner, base: t + 0.25, hourAt: t, nature: null };
    if (T.MOODS[this.cfg.mood].nature) this._natureBed(this.session);
    if (old) this._fadeOut(old, XFADE);
  }

  _fadeOut(sess, sec) {
    if (!sess || !this.ctx) return;
    const t = this.ctx.currentTime; const g = sess.out.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec);
    sess.dead = true;
    this.audio._later((sec + 6) * 1000, () => {
      if (sess.nature) for (const s of sess.nature) { try { s.stop(); } catch (e) { /* ignore */ } }
      for (const n of [sess.out, sess.mute, sess.dry, sess.rev]) { try { if (n) n.disconnect(); } catch (e) { /* ignore */ } }
    });
  }

  /** Nature mood: a soft stream texture under the music. */
  _natureBed(sess) {
    const a = this.audio; const reg = (n) => n;
    const g = a._G(reg, 0.05, sess.dry);
    const f = a._F(reg, 'bandpass', 1100, 0.35, g);
    const s = a._N(reg, 'pink', f); s.start(0, Math.random());
    const l = a._O(reg, 'sine', 0.07, a._G(reg, 0.02, g.gain)); l.start();
    sess.nature = [s, l];
  }

  /* ----------------------------------------------------------- scheduler */
  _tick() {
    const a = this.audio;
    if (this._want && a && a.ctx && a.buses) { this.play(); if (this._pendingSleep) this.setSleepTimer(this._pendingSleep); }
    // safety: mute while the experiment runner or a clinic session is active even if an event was missed
    const sv = this.sim.services || {};
    const expOn = !!(sv.runner && sv.runner.active); const clinOn = !!(sv.clinic && sv.clinic.active);
    if (expOn && !this.reasons.has('experiment')) this._mute('experiment', true);
    // an experiment that ended without its event: release after the runner has been idle for 5 s
    if (!expOn && sv.runner && this.reasons.has('experiment')) { this._idleRun = (this._idleRun || 0) + TICK_MS; if (this._idleRun > 5000) this._mute('experiment', false); } else this._idleRun = 0;
    if (clinOn !== this.reasons.has('clinic')) this._mute('clinic', clinOn);
    const sess = this.session;
    if (!this.playing || !sess || !a || !a.ctx || a.ctx.state !== 'running') return;
    const now = a.ctx.currentTime;
    if (this.sleep) {
      const el = now - this.sleep.t0; const k = T.sleepFade(el, this.sleep.T);
      sess.out.gain.setTargetAtTime(k, now, 0.5);
      if (k <= 0.001) { this.stop(); return; }
    }
    if (this.reasons.size) return; // paused: nothing scheduled while muted
    // re-pick the scale set as the in-game hour moves (every 30 s)
    if (now - sess.hourAt > 30) { sess.hourAt = now; const w = this._weather(); sess.planner.setMood(sess.mood, num(w.hour, 12), w); }
    const hidden = typeof document !== 'undefined' && document.hidden;
    const look = hidden ? 4 : 2.5; // hidden tabs throttle timers to ~1 s, so schedule further ahead
    const until = now + look - sess.base;
    if (until <= sess.planner.t) return;
    const evs = sess.planner.plan(until);
    for (const e of evs) { const t = sess.base + e.t; if (t < now) continue; try { this._note(sess, e, t); } catch (err) { /* ignore one bad note */ } }
  }

  _note(sess, e, t) {
    const fn = { pad: this._pad, piano: this._piano, flute: this._flute, drone: this._drone, bells: this._bells }[e.inst];
    if (fn) fn.call(this, sess, e, t);
  }

  _send(reg, sess, node, amt) { if (sess.rev) { const g = this.audio._G(reg, amt); node.connect(g); g.connect(sess.rev); } }

  _pad(sess, e, t) {
    const a = this.audio; const bright = sess.planner.m.bright;
    a._voice((reg, track) => {
      const env = a._G(reg, 0, sess.dry); this._send(reg, sess, env, 0.8);
      const lp = a._F(reg, 'lowpass', 500 + 1300 * bright, 0.5, env);
      const att = 3.5, rel = 4.5, end = t + e.dur;
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(e.gain, t + att);
      env.gain.setValueAtTime(e.gain, Math.max(t + att, end - rel)); env.gain.linearRampToValueAtTime(0, end);
      lp.frequency.setValueAtTime(400 + 900 * bright, t); lp.frequency.linearRampToValueAtTime(600 + 1500 * bright, t + e.dur * 0.5); lp.frequency.linearRampToValueAtTime(400 + 900 * bright, end);
      for (const m of e.midi) {
        for (const det of [-7, 6]) {
          const o = a._O(reg, 'sawtooth', T.mtof(m), a._G(reg, 0.33, lp)); o.detune.value = det;
          o.start(t); o.stop(end + 0.05); track(o);
        }
      }
    });
  }

  _piano(sess, e, t) {
    const a = this.audio; const f = T.mtof(e.midi[0]);
    a._voice((reg, track) => {
      const env = a._G(reg, 0, sess.dry); this._send(reg, sess, env, 0.6);
      const lp = a._F(reg, 'lowpass', Math.min(4000, f * 4), 0.4, env);
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(e.gain, t + 0.012);
      env.gain.setTargetAtTime(e.gain * 0.35, t + 0.012, 0.25); env.gain.setTargetAtTime(0.0001, t + 0.5, Math.max(0.4, e.dur / 3));
      const end = t + e.dur + 1;
      for (const [k, g, type] of [[1, 1, 'sine'], [2, 0.22, 'triangle'], [3, 0.07, 'sine'], [4.02, 0.03, 'sine']]) {
        if (f * k > 8000) continue;
        const o = a._O(reg, type, f * k, a._G(reg, g, lp)); o.start(t); o.stop(end); track(o);
      }
      // felt "thump" of the hammer
      const th = a._N(reg, 'pink', a._F(reg, 'lowpass', 300, 0.7, a._G(reg, 0.25, env))); th.start(t, Math.random()); th.stop(t + 0.04); track(th);
    });
  }

  _flute(sess, e, t) {
    const a = this.audio; const f = T.mtof(e.midi[0]); const end = t + e.dur;
    a._voice((reg, track) => {
      const env = a._G(reg, 0, sess.dry); this._send(reg, sess, env, 0.9);
      const att = Math.min(0.18, e.dur / 3);
      env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(e.gain, t + att);
      env.gain.setValueAtTime(e.gain * 0.9, Math.max(t + att, end - 0.3)); env.gain.linearRampToValueAtTime(0, end);
      const o = a._O(reg, 'sine', f, env);
      o.frequency.setValueAtTime(f * 0.982, t); o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.25, e.dur / 3)); // gentle scoop (meend-like glide)
      const o2 = a._O(reg, 'triangle', f * 2, a._G(reg, 0.08, env));
      // vibrato fades in after the note settles
      const vg = a._G(reg, 0); vg.connect(o.frequency); const vg2 = a._G(reg, 0); vg2.connect(o2.frequency);
      const lfo = a._O(reg, 'sine', 4.8 + Math.random() * 0.8); lfo.connect(vg); lfo.connect(vg2);
      vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(0, t + 0.45); vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.max(0.5, e.dur * 0.7));
      vg2.gain.setValueAtTime(0, t); vg2.gain.linearRampToValueAtTime(f * 0.012, t + Math.max(0.5, e.dur * 0.7));
      // breath noise
      const br = a._N(reg, 'white', a._F(reg, 'bandpass', Math.min(6000, f * 2.5), 1.5, a._G(reg, 0.12, env)));
      for (const s of [o, o2, lfo, br]) { s.start(t, s === br ? Math.random() : undefined); s.stop(end + 0.05); track(s); }
    });
  }

  _ksBuffer(midi) {
    const key = midi; if (this._ks.has(key)) return this._ks.get(key);
    const c = this.ctx; const data = T.karplusStrong(T.mtof(midi), c.sampleRate, 4.5, 0.62, B.mulberry(midi), 0.2);
    const buf = c.createBuffer(1, data.length, c.sampleRate); buf.getChannelData(0).set(data);
    if (this._ks.size > 24) this._ks.clear();
    this._ks.set(key, buf); return buf;
  }

  _drone(sess, e, t) {
    const a = this.audio; const c = a.ctx;
    if (!c.createBuffer) return;
    const buf = this._ksBuffer(e.midi[0]);
    a._voice((reg, track) => {
      const g = a._G(reg, e.gain, sess.dry); this._send(reg, sess, g, 0.5);
      const lp = a._F(reg, 'lowpass', 3800, 0.5, g);
      const s = reg(c.createBufferSource()); s.buffer = buf; s.connect(lp);
      s.start(t); s.stop(t + Math.min(e.dur, buf.duration || 4.5)); track(s);
    });
  }

  _bells(sess, e, t) {
    const a = this.audio; const f = T.mtof(e.midi[0]);
    const dest = a._G((n) => n, 1, sess.dry); if (sess.rev) { const g = a._G((n) => n, 1.2, sess.rev); dest.connect(g); }
    a._bell(dest, t, { freq: f, gain: e.gain, decay: e.dur, partials: [[1, 1], [2.76, 0.35], [5.4, 0.15], [8.93, 0.06]] });
    a._later((t - a.ctx.currentTime + e.dur + 2) * 1000, () => { try { dest.disconnect(); } catch (er) { /* ignore */ } });
  }

  /** Sound Test: audition one instrument (pad, piano, flute, drone, bells) for a few seconds. */
  preview(inst) {
    const a = this.audio; if (!a) return false;
    if (!a.ctx) a.unlock();
    if (!a.ctx || !a.buses) return false;
    const reg = (n) => n;
    const sess = { dry: a._G(reg, 1, a.buses.music), rev: null, planner: { m: T.adjustMood('calm', {}) } };
    const t = a._at(0.05); const sc = T.SCALES.morning; const tonic = 50;
    const notes = { pad: [{ inst: 'pad', midi: T.padChord(0, sc.steps, tonic), dur: 7, gain: 0.06 }],
      piano: [0, 2, 4, 3, 1].map((d, i) => ({ inst: 'piano', midi: [T.degreeToMidi(d + 5, sc.steps, tonic)], dur: 1.2, gain: 0.14, at: i * 0.7 })),
      flute: [0, 1, 2, 1].map((d, i) => ({ inst: 'flute', midi: [T.degreeToMidi(d + 5, sc.steps, tonic + 12)], dur: 1.3, gain: 0.12, at: i * 1.3 })),
      drone: T.dronePattern(sc.steps, tonic).map((m, i) => ({ inst: 'drone', midi: [m], dur: 4.5, gain: 0.1, at: i * 1.1 })),
      bells: [0, 2, 4].map((d, i) => ({ inst: 'bells', midi: [T.degreeToMidi(d + 10, sc.steps, tonic)], dur: 3, gain: 0.06, at: i * 0.9 })) }[inst];
    if (!notes) return false;
    for (const e of notes) this._note(sess, e, t + (e.at || 0));
    a._later(12000, () => { try { sess.dry.disconnect(); } catch (e) { /* ignore */ } });
    a._caption('[sound test: music — ' + inst + ' (synthesised)]');
    return true;
  }

  dispose() {
    clearInterval(this._tickId);
    for (const off of this._offs) { try { off(); } catch (e) { /* ignore */ } }
    if (this.session) this._fadeOut(this.session, 0.3);
    this.session = null; this.playing = false;
  }
}

module.exports = { Music };
