'use strict';
/**
 * Options menu (V2, WS9.3). `sim.services.options`:
 *   addTab(id, title, render(container, sim), order?)  — subsystems plug in their own tab
 *   open(tabId?) · close()
 * Opens with the O key (input:action 'options'), the HUD "More" menu, or the Esc-free ⚙ button.
 * Built-in tabs: Graphics (tier, post-FX toggles, render scale, diagnostics + "Copy diagnostics"),
 * Accessibility, Controls (key map). Settings persist via sim.saveSettings() — display settings only,
 * never game progress (manual Save/Load rule).
 */
const { h, btn, toast, modal, anyModalOpen } = require('./dom.js');

const KEYMAP = [
  ['1–7', 'Modes: Walk · Director · Participant · Clinic · Social · Neuro · Tour'], ['W A S D / arrows', 'Move (Shift run, C crouch)'],
  ['Mouse', 'Look (click the 3D view; Esc frees the cursor)'], ['E', 'Use / interact'], ['Tab', 'All panels (search)'], ['T', 'RAAHI AI tutor'],
  ['O', 'Options'], ['M', 'Minimap'], ['N', 'Day / dusk / night (Clear Noon · Evening · Night)'], ['G', 'Weather wheel (1–9, 0 pick a preset while open)'], ['[ ]', 'Previous / next weather preset'], ['P', 'Photo mode'], ['F', 'Drone (in flight: X flight mode · R record · K or P photo · L return home · Y autopilot · I waypoint · B letterbox · wheel gimbal · + − zoom · ; \' exposure · V chase view)'], ['V', 'Camera view: POV + body · POV hands · third person · over shoulder'], ['H', 'Hide HUD'], ['U', 'Music on / off (ZEHN Calm)'], ['J', "Participant's Journey"], ['F1', 'Help'],
];

class Options {
  constructor(sim) {
    this.sim = sim;
    this.tabs = [];
    this.addTab('graphics', '🎨 Graphics', (c) => this._graphics(c), 10);
    this.addTab('access', '♿ Accessibility', (c) => this._access(c), 80);
    this.addTab('controls', '⌨️ Controls', (c) => this._controls(c), 90);
    sim.bus.on('input:action', (a) => { if (a.action === 'options' && !anyModalOpen()) this.open(); });
    this._perfOverlay();
  }

  addTab(id, title, render, order = 50) {
    this.tabs = this.tabs.filter((t) => t.id !== id);
    this.tabs.push({ id, title, render, order });
    this.tabs.sort((a, b) => a.order - b.order);
  }

  keymap() { return KEYMAP.slice(); }

  open(tabId) {
    const nav = h('div', { class: 'opt-tabs', role: 'tablist' });
    const pane = h('div', { class: 'opt-pane', role: 'tabpanel' });
    const show = (id) => {
      const t = this.tabs.find((x) => x.id === id) || this.tabs[0];
      for (const b of nav.children) b.setAttribute('aria-selected', String(b.dataset.tab === t.id));
      pane.innerHTML = '';
      try { t.render(pane, this.sim); } catch (e) { pane.appendChild(h('p', { class: 'note' }, 'This tab hit an error: ' + e.message)); console.error(e); }
    };
    for (const t of this.tabs) nav.appendChild(h('button', { type: 'button', role: 'tab', class: 'opt-tab', 'data-tab': t.id, onclick: () => show(t.id) }, t.title));
    const body = h('div', { class: 'opt-wrap' }, nav, pane);
    setTimeout(() => show(tabId || this.tabs[0].id), 0);
    this.sim.bus.emit('options:open', { tab: tabId || this.tabs[0].id });
    return modal({ title: 'Options', body, cls: 'options', actions: [{ label: 'Done', value: null }] }).then(() => this.sim.saveSettings());
  }

  _graphics(c) {
    const sim = this.sim, eng = sim.services.engine, s = sim.settings;
    c.appendChild(h('h3', null, 'Quality'));
    const sel = h('select', { 'aria-label': 'Quality tier', onchange: () => { s.quality = sel.value; if (eng) eng.setQuality(sel.value); sim.saveSettings(); } },
      ['auto', 'low', 'medium', 'high', 'ultra'].map((t) => h('option', { value: t, selected: (s.quality || 'auto') === t }, t[0].toUpperCase() + t.slice(1))));
    c.appendChild(h('label', { class: 'f' }, 'Quality tier (Auto never promotes itself to Ultra)', sel));
    c.appendChild(h('h3', null, 'Effects'));
    const grid = h('div', { class: 'grid2' });
    for (const k of Object.keys(s.toggles || {})) {
      const cb = h('input', { type: 'checkbox', checked: !!s.toggles[k], onchange: () => { s.toggles[k] = cb.checked; if (eng && eng.setToggle) eng.setToggle(k, cb.checked); sim.saveSettings(); } });
      grid.appendChild(h('label', { class: 'f', style: { flexDirection: 'row', gap: '6px', alignItems: 'center' } }, cb, k));
    }
    c.appendChild(grid);
    c.appendChild(h('h3', null, 'Diagnostics'));
    const pre = h('pre', { class: 'stat-out' }, this.diagnostics());
    c.appendChild(pre);
    c.appendChild(h('div', { class: 'row' },
      btn('Refresh', () => { pre.textContent = this.diagnostics(); }),
      btn('Copy diagnostics', async () => {
        const txt = this.diagnostics();
        try { await navigator.clipboard.writeText(txt); toast('Diagnostics copied — paste them to report real-GPU performance.'); } catch (e) { pre.textContent = txt; toast('Clipboard blocked — select the text above and copy it.'); }
        sim.bus.emit('diagnostics:copy', {});
      }, 'teal'),
      btn(document.body.classList.contains('perf-on') ? 'Hide FPS overlay' : 'Show FPS overlay', (e) => { document.body.classList.toggle('perf-on'); e.target.textContent = document.body.classList.contains('perf-on') ? 'Hide FPS overlay' : 'Show FPS overlay'; })));
  }

  diagnostics() {
    const sim = this.sim, eng = sim.services.engine, st = (eng && eng.stats) || {};
    const lines = {
      build: window.__ZEHN_BUILD__ && window.__ZEHN_BUILD__.built, ua: navigator.userAgent, gpu: st.gpu, tier: st.tier, auto: st.auto,
      fps: st.fps != null ? +st.fps.toFixed(1) : null, frameMs: st.frameMs != null ? +st.frameMs.toFixed(2) : null, drawCalls: st.drawCalls, triangles: st.triangles,
      geometries: st.geometries, textures: st.textures, programs: st.programs, size: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, passes: st.passes,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      services: Object.entries(sim.services).filter(([, v]) => !v).map(([k]) => k), weather: sim.state.weather && sim.state.weather.id,
    };
    return JSON.stringify(lines, null, 1);
  }

  _access(c) {
    const sim = this.sim, s = sim.settings;
    const opts = [['reducedMotion', 'Reduced motion'], ['dyslexia', 'Dyslexia-friendly spacing'], ['cbSafe', 'Colour-blind-safe palette'], ['captions', 'Captions'],
      ['photosafe', 'Photosensitive-safe (no flicker or flashes)'], ['conference', 'Conference / projector mode'], ['calmMode', 'Calm mode (fewer sounds, crowds and motion)'],
      ['animalFree', 'Animal-free mode (hide animals)'], ['reduceLoud', 'Reduce loud sounds']];
    for (const [k, label] of opts) {
      const cb = h('input', { type: 'checkbox', checked: !!s[k], onchange: () => { s[k] = cb.checked; sim.saveSettings(); sim.bus.emit('settings:changed', { key: k }); } });
      c.appendChild(h('label', { class: 'f', style: { flexDirection: 'row', gap: '8px', alignItems: 'center', margin: '4px 0' } }, cb, label));
    }
  }

  _controls(c) {
    c.appendChild(h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Key'), h('th', null, 'Action'))),
      h('tbody', null, this.keymap().map(([k, a]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, a))))));
  }

  _perfOverlay() {
    const el = h('div', { class: 'perf-overlay', 'aria-hidden': 'true' });
    document.body.appendChild(el);
    try { if (new URLSearchParams(location.search).get('perf')) document.body.classList.add('perf-on'); } catch (e) { /* no URL */ }
    setInterval(() => {
      if (!document.body.classList.contains('perf-on')) return;
      const st = (this.sim.services.engine && this.sim.services.engine.stats) || {};
      el.textContent = `${st.fps != null ? st.fps.toFixed(0) : '–'} fps · ${st.frameMs != null ? st.frameMs.toFixed(1) : '–'} ms · ${st.drawCalls ?? '–'} calls · ${st.triangles != null ? Math.round(st.triangles / 1000) + 'k' : '–'} tris · ${st.tier || ''}`;
    }, 500);
  }
}

module.exports = { Options, KEYMAP };
