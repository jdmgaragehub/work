'use strict';
/**
 * Options → Audio tab (V2 WS9.3 / WS7, owner B8): master + per-bus sliders and mutes, music controls
 * (on/off, mood, volume, sleep timer), Reduce loud sounds / Calm mode, and the Sound Test: every bird,
 * weather, insect, water, city, footstep and music element with a play button and a live spectrogram.
 * All sounds are synthesised approximations; the tab says so.
 */
const D = require('./dsp.js');
const B = require('./birds.js');
const N = require('./nature.js');

const BUS_LABELS = { music: 'Music', ambience: 'Ambience (wind, weather, area beds)', nature: 'Nature (birds, insects, water)', animals: 'Animals', player: 'Player (footsteps)', city: 'City (traffic)', ui: 'Interface sounds', voice: 'Voice' };

function renderAudioTab(c, sim) {
  const { h, btn, toast } = require('../ui/dom.js');
  const s = sim.settings; const audio = sim.services.audio; const music = sim.services.music; const world = audio && audio.world;
  const save = (key) => { if (sim.saveSettings) sim.saveSettings(); sim.bus.emit('settings:changed', { key }); };
  const row = (...k) => h('div', { class: 'row' }, ...k);
  const check = (label, get, set) => { const cb = h('input', { type: 'checkbox', checked: !!get(), onchange: () => set(cb.checked) }); return h('label', { class: 'f', style: { flexDirection: 'row', gap: '8px', alignItems: 'center', margin: '3px 0' } }, cb, label); };
  const range = (label, value, onInput) => {
    const out = h('output', null, Math.round(value * 100) + '%');
    const inp = h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(value * 100), 'aria-label': label, oninput: () => { out.textContent = inp.value + '%'; onInput(+inp.value / 100); } });
    return h('label', { class: 'f', style: { minWidth: '0', flex: '1' } }, h('span', null, label + ': ', out), inp);
  };
  const ensure = () => { if (audio && !audio.ctx) audio.unlock(); return !!(audio && audio.ctx); };

  if (!audio || !audio.available) { c.appendChild(h('p', { class: 'note' }, 'Web Audio is not available in this browser, so the game is silent. Captions still describe meaningful sounds.')); return; }

  /* ---- master + mixer */
  c.appendChild(h('h3', null, 'Mixer'));
  c.appendChild(row(check('Sound on', () => s.audio !== false, (v) => { s.audio = v; save('audio'); if (v) ensure(); }),
    check('Reduce loud sounds (lower limiter ceiling, softer thunder, peafowl, horns)', () => s.reduceLoud, (v) => { s.reduceLoud = v; save('reduceLoud'); }),
    check('Calm mode (fewer sounds)', () => s.calmMode, (v) => { s.calmMode = v; save('calmMode'); })));
  const grid = h('div', { class: 'grid2' });
  grid.appendChild(range('Master volume', D.clamp(s.volume == null ? 0.6 : s.volume, 0, 1), (v) => { s.volume = v; save('volume'); }));
  for (const b of D.BUSES) {
    const mix = s.audioMix || {}; const mute = s.audioMute || {};
    const v = mix[b] != null ? mix[b] : D.BUS_DEFAULTS[b];
    const cb = h('input', { type: 'checkbox', 'aria-label': 'Mute ' + BUS_LABELS[b], checked: !!mute[b], onchange: () => { s.audioMute = Object.assign({}, s.audioMute, { [b]: cb.checked }); save('audioMute'); } });
    grid.appendChild(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'flex-end' } },
      range(BUS_LABELS[b], v, (x) => { s.audioMix = Object.assign({}, s.audioMix, { [b]: x }); if (audio.applyMix) audio.applyMix(); save('audioMix'); }),
      h('label', { class: 'f', style: { flexDirection: 'row', gap: '4px', alignItems: 'center' } }, cb, 'mute')));
  }
  c.appendChild(grid);
  c.appendChild(h('p', { class: 'note' }, 'A master limiter caps peaks at −1 dBFS (−6 dBFS with Reduce loud sounds). Experiment stimuli bypass the mixer so their calibrated levels stay exact, and world sounds duck to silence during timed experiments.'));

  /* ---- music */
  c.appendChild(h('h3', null, 'Music — ZEHN Calm'));
  if (music) {
    const status = h('p', { class: 'note', 'aria-live': 'polite' });
    const playBtn = btn('', () => { ensure(); music.toggle(); paint(); }, 'teal');
    const paint = () => {
      const st = music.state();
      playBtn.textContent = st.playing ? '■ Stop music' : '▶ Play music';
      status.textContent = (st.playing ? 'Playing' : 'Off') + ` · mood ${st.mood}` + (st.muted ? ' · paused for ' + st.reasons.join(' and ') : '') + (st.scale ? ' · ' + st.scale : '') + (st.sleepLeft != null ? ` · sleep timer ${Math.ceil(st.sleepLeft / 60)} min left` : '');
    };
    const moodSel = h('select', { 'aria-label': 'Music mood', onchange: () => { music.setMood(moodSel.value); paint(); } }, music.moods().map((m) => h('option', { value: m.id, selected: m.id === music.state().mood }, m.label)));
    const sleepSel = h('select', { 'aria-label': 'Sleep timer', onchange: () => { music.setSleepTimer(+sleepSel.value); paint(); } }, [0, 15, 30, 45, 60, 90].map((m) => h('option', { value: m }, m ? m + ' min' : 'Off')));
    c.appendChild(row(playBtn, h('label', { class: 'f' }, 'Mood', moodSel), h('label', { class: 'f' }, 'Sleep timer', sleepSel)));
    c.appendChild(range('Music volume', music.volume(), (v) => music.setVolume(v)));
    c.appendChild(status); paint();
    const off = sim.bus.on('music:state', () => { if (!status.isConnected) { if (typeof off === 'function') off(); return; } paint(); });
    c.appendChild(h('p', { class: 'note' }, 'Generative ambient music: off by default, U toggles it. Scale colours follow the time of day and are inspired by the note sets of some ragas; this is not an authentic raga performance. Music pauses automatically during timed experiments and clinic sessions, and keeps playing when this tab is in the background.'));
  }

  /* ---- sound test */
  c.appendChild(h('h3', null, 'Sound Test'));
  c.appendChild(h('p', { class: 'note' }, 'Every sound in ZEHN is synthesised in your browser — there are no recordings. Bird, insect and weather sounds are procedural APPROXIMATIONS built from published descriptions of pitch, rhythm and contour; they are not exact reproductions of the real species.'));
  const cv = h('canvas', { width: 640, height: 150, 'aria-label': 'Live spectrogram of the audio output (time left to right, frequency bottom to top, 100 Hz to 11 kHz, logarithmic)', role: 'img', style: { width: '100%', height: '150px', background: '#0b0a1e', borderRadius: '6px', display: 'block' } });
  c.appendChild(cv);
  const nowPlaying = h('p', { class: 'note', 'aria-live': 'polite' }, 'Press ▶ to audition a sound. The spectrogram shows the live mix.');
  c.appendChild(nowPlaying);
  spectrogram(cv, audio);

  const item = (label, sub, play) => h('div', { class: 'row', style: { justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,.07)', padding: '2px 0' } },
    h('span', { style: { flex: '1', minWidth: '0' } }, h('b', null, label), sub ? h('span', { class: 'note' }, ' — ' + sub) : null),
    btn('▶', () => { if (!ensure()) { toast('Click once more to enable sound, then press ▶ again.'); return; } const ok = play(); nowPlaying.textContent = ok === false ? 'Could not play this sound right now.' : 'Playing: ' + label + ' (synthesised approximation)'; }, 'teal', { 'aria-label': 'Play ' + label }));
  const group = (title, items) => { const d = h('details', { style: { margin: '4px 0' } }, h('summary', null, title + ` (${items.length})`), items); c.appendChild(d); return d; };

  group('Birds', Object.entries(B.SPECIES).map(([id, sp]) => item(sp.name, `${sp.latin}. ${sp.desc || ''} ~${Math.round(sp.f0[0])}–${Math.round(sp.f0[1])} Hz`, () => !!(world && world.test('bird:' + id)))));
  const groups = {};
  for (const [id, r] of Object.entries(N.SFX)) { if (!r.group) continue; (groups[r.group] = groups[r.group] || []).push(item(r.label, null, () => !!(world && world.test(id)))); }
  for (const g of Object.keys(groups)) group(g, groups[g]);
  if (music) {
    group('Music', [
      ...['pad', 'piano', 'flute', 'drone', 'bells'].map((i) => item({ pad: 'Soft evolving pad', piano: 'Felt-piano-like voice', flute: 'Bansuri-like flute (breath, vibrato)', drone: 'Tanpura-like drone (Karplus–Strong)', bells: 'Glass bells (inharmonic partials)' }[i], null, () => music.preview(i))),
      ...music.moods().map((m) => item('Mood: ' + m.label, 'starts the music in this mood', () => music.play(m.id))),
    ]);
  }
}

/** Scrolling log-frequency spectrogram from the master AnalyserNode. Stops when the canvas leaves the DOM. */
function spectrogram(cv, audio) {
  const g = cv.getContext && cv.getContext('2d');
  if (!g) return;
  const W = cv.width, H = cv.height;
  g.fillStyle = '#0b0a1e'; g.fillRect(0, 0, W, H);
  const lo = Math.log(100), hi = Math.log(11000);
  const col = (v) => { const k = v / 255; const r = Math.round(255 * Math.min(1, k * 1.8)); const gg = Math.round(200 * Math.max(0, k * 1.6 - 0.5)); const b = Math.round(120 * (1 - k) + 40); return `rgb(${r},${gg},${b})`; };
  let data = null;
  const draw = () => {
    if (!cv.isConnected) return;
    requestAnimationFrame(draw);
    const an = audio && audio.analyser;
    g.drawImage(cv, -2, 0);
    g.fillStyle = '#0b0a1e'; g.fillRect(W - 2, 0, 2, H);
    if (an && audio.ctx && audio.ctx.state === 'running') {
      if (!data || data.length !== an.frequencyBinCount) data = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(data);
      const ny = audio.ctx.sampleRate / 2;
      for (let y = 0; y < H; y += 2) {
        const f = Math.exp(lo + (hi - lo) * (1 - y / H));
        const v = data[Math.min(data.length - 1, Math.round((f / ny) * data.length))];
        if (v > 8) { g.fillStyle = col(v); g.fillRect(W - 2, y, 2, 2); }
      }
    }
    g.fillStyle = 'rgba(248,250,252,.55)'; g.font = '10px sans-serif';
    for (const f of [250, 1000, 4000, 8000]) { const y = H * (1 - (Math.log(f) - lo) / (hi - lo)); g.fillRect(0, y, 4, 1); g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), 6, y + 3); }
  };
  requestAnimationFrame(draw);
}

module.exports = { renderAudioTab, BUS_LABELS };
