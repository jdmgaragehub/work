'use strict';
/**
 * Weather wheel + shortcut (B2, WS9.2 / R2).
 *  - HUD button (current preset icon + "Weather") in sim.services.ui.hud.tools opens a radial wheel
 *    with the 11 presets, a live time-of-day slider, an auto-cycle toggle, wind and rain sliders.
 *  - Keys: G opens/closes the wheel, [ and ] step to the previous / next preset (input actions
 *    'weather', 'weatherPrev', 'weatherNext'); while the wheel is open 1–9 and 0 pick presets 1–10,
 *    arrow keys move around the ring, Enter/Space picks.
 *  - Options → "Weather & Time" tab (order 20) with the same controls.
 * Everything goes through sim.services.weather (no direct sky access).
 */
const { h, modal, anyModalOpen, toast } = require('./dom.js');

const fmtHour = (x) => { const hh = Math.floor(x), mm = Math.floor((x - hh) * 60); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };

function controls(sim, onChange) {
  const W = sim.services.weather;
  const st = W.get();
  const wrap = h('div', { class: 'ww-controls', style: { display: 'grid', gap: '8px', marginTop: '10px' } });
  const row = (label, input, out) => h('label', { class: 'f', style: { display: 'grid', gridTemplateColumns: '120px 1fr 64px', alignItems: 'center', gap: '8px' } }, h('span', null, label), input, out);
  // time
  const tOut = h('output', null, fmtHour(st.hour));
  const tIn = h('input', { type: 'range', min: 0, max: 23.95, step: 0.05, value: st.hour, 'aria-label': 'Time of day (hours)',
    oninput: () => { W.setClock(+tIn.value); tOut.textContent = fmtHour(+tIn.value); if (onChange) onChange(); } });
  wrap.appendChild(row('🕒 Time of day', tIn, tOut));
  // auto cycle
  const speeds = [['Off', 0], ['Slow (1 h/min)', 1], ['Medium (4 h/min)', 4], ['Fast (24 h/min)', 24]];
  const cur = W.autoSpeed || 0;
  const aSel = h('select', { 'aria-label': 'Auto-cycle the clock', onchange: () => { W.autoCycle(+aSel.value || false); if (onChange) onChange(); } },
    speeds.map(([l, v]) => h('option', { value: v, selected: v === cur }, l)));
  wrap.appendChild(row('🔁 Auto-cycle', aSel, h('span')));
  // wind
  const ov = W.overrides;
  const wOut = h('output', null, ov.windSpeed == null ? 'preset' : ov.windSpeed.toFixed(0) + ' m/s');
  const wIn = h('input', { type: 'range', min: 0, max: 20, step: 0.5, value: ov.windSpeed == null ? st.wind.speed : ov.windSpeed, 'aria-label': 'Wind speed (metres per second)',
    oninput: () => { W.setOverride({ windSpeed: +wIn.value }); wOut.textContent = (+wIn.value).toFixed(0) + ' m/s'; } });
  wrap.appendChild(row('🌬️ Wind', wIn, wOut));
  // rain
  const rOut = h('output', null, ov.rain == null ? 'preset' : Math.round(ov.rain * 100) + '%');
  const rIn = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: ov.rain == null ? st.rain : ov.rain, 'aria-label': 'Rain intensity',
    oninput: () => { W.setOverride({ rain: +rIn.value }); rOut.textContent = Math.round(+rIn.value * 100) + '%'; } });
  wrap.appendChild(row('🌧️ Rain', rIn, rOut));
  const reset = h('button', { type: 'button', class: 'btn', onclick: () => { W.setOverride({ rain: null, windSpeed: null }); wOut.textContent = 'preset'; rOut.textContent = 'preset'; } }, 'Use preset wind and rain');
  wrap.appendChild(reset);
  wrap.appendChild(h('p', { class: 'note', style: { margin: '2px 0 0' } }, 'Lightning respects Photosensitive-safe and Reduced-motion settings (soft glow only, never more than 3 flashes per second).'));
  return { el: wrap, sync: () => { const s = W.get(); tIn.value = s.hour; tOut.textContent = fmtHour(s.hour); } };
}

function installWeatherWheel(sim) {
  const W = sim.services.weather;
  if (!W) throw new Error('weather service unavailable');
  const ui = sim.services.ui;
  const presets = W.presets();
  let open = null;

  // ---- HUD button
  let btnEl = null, iconEl = null;
  const hud = ui && ui.hud;
  if (hud && hud.tools) {
    iconEl = h('span', { class: 'mi', 'aria-hidden': 'true' }, '🌤️');
    btnEl = h('button', { type: 'button', class: 'modebtn', 'data-weather': '1', title: 'Weather & time (G) — [ and ] step presets', 'aria-label': 'Weather and time (key G)', 'aria-haspopup': 'dialog', onclick: () => toggle() },
      iconEl, h('span', { class: 'ml' }, 'Weather'));
    hud.tools.appendChild(btnEl);
  }
  const refreshBtn = () => {
    const s = W.get(); const p = presets.find((x) => x.id === s.id);
    if (iconEl && p) iconEl.textContent = p.icon;
    if (btnEl && p) btnEl.title = `Weather: ${p.label} (G) — [ and ] step presets`;
  };
  refreshBtn();

  function wheelBody(close) {
    const R = 120, size = 2 * R + 76;
    const ring = h('div', { class: 'ww-ring', role: 'listbox', 'aria-label': 'Weather presets', style: { position: 'relative', width: size + 'px', height: size + 'px', margin: '4px auto', maxWidth: '100%' } });
    const center = h('div', { 'aria-live': 'polite', style: { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', textAlign: 'center', width: '120px', pointerEvents: 'none' } });
    const btns = [];
    const showCenter = () => { const s = W.get(); const p = presets.find((x) => x.id === s.id); center.innerHTML = ''; center.append(h('div', { style: { fontSize: '2.2em' } }, p ? p.icon : ''), h('div', { style: { fontWeight: 700 } }, p ? p.label : ''), h('div', { class: 'note' }, fmtHour(s.hour) + ' · sun ' + Math.round(s.sunElevDeg) + '°')); for (const b of btns) b.setAttribute('aria-selected', String(b.dataset.id === s.id)); };
    presets.forEach((p, i) => {
      const a = -Math.PI / 2 + i / presets.length * Math.PI * 2;
      const x = size / 2 + Math.cos(a) * R, y = size / 2 + Math.sin(a) * R;
      const key = i < 9 ? String(i + 1) : i === 9 ? '0' : '';
      const b = h('button', { type: 'button', role: 'option', class: 'ww-opt', 'data-id': p.id, title: p.label + (key ? ` (${key})` : ''), 'aria-label': p.label + (key ? ` (key ${key})` : ''),
        style: { position: 'absolute', left: x + 'px', top: y + 'px', transform: 'translate(-50%,-50%)', width: '72px', height: '64px', borderRadius: '50%', border: '1px solid var(--line, #445)', background: 'var(--glass, rgba(20,20,50,.8))', color: 'inherit', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: '0.72em', lineHeight: '1.1', padding: '2px' },
        onclick: () => { W.set(p.id); setTimeout(showCenter, 30); ctl.sync(); },
        onfocus: () => { b.style.outline = '2px solid var(--saffron, #f59e0b)'; }, onblur: () => { b.style.outline = ''; } },
      h('span', { style: { fontSize: '1.7em' }, 'aria-hidden': 'true' }, p.icon), h('span', null, (key ? key + ' ' : '') + p.label.replace(' Morning', ' Morn.').replace('Windy Sunlight', 'Windy Sun')));
      btns.push(b); ring.appendChild(b);
    });
    ring.appendChild(center);
    const ctl = controls(sim, showCenter);
    const body = h('div', { class: 'ww' }, ring, ctl.el);
    showCenter();
    const timer = setInterval(() => { if (!document.body.contains(body)) { clearInterval(timer); return; } showCenter(); if (W.autoSpeed) ctl.sync(); }, 700);
    // keyboard: digits pick, arrows rotate, G closes
    const onKey = (e) => {
      if (!document.body.contains(body)) { document.removeEventListener('keydown', onKey, true); return; }
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA/.test(tag) && e.key !== 'Escape') return;
      const k = e.key;
      if (/^[0-9]$/.test(k)) {
        const i = k === '0' ? 9 : +k - 1;
        if (presets[i]) { W.set(presets[i].id); setTimeout(showCenter, 30); }
        e.preventDefault(); e.stopPropagation();
      } else if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowUp') {
        const i = btns.indexOf(document.activeElement);
        const n = (i < 0 ? 0 : i + (k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
        btns[n].focus(); e.preventDefault(); e.stopPropagation();
      } else if (k === 'g' || k === 'G') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (k === '[' || k === ']') { W.cycle(k === ']' ? 1 : -1); setTimeout(showCenter, 30); e.preventDefault(); e.stopPropagation(); }
    };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { const s = W.get(); const b = btns.find((x) => x.dataset.id === s.id) || btns[0]; if (b) b.focus(); }, 30);
    return body;
  }

  function toggle() {
    if (open) { open(); return; }
    if (anyModalOpen()) return;
    let closeFn = null;
    const p = modal({ title: 'Weather & time', body: h('div', null), cls: 'weather-wheel', actions: [{ label: 'Done', value: null }],
      onMount: (box, close) => {
        closeFn = close;
        const holder = box.querySelector('div'); // the body placeholder
        holder.appendChild(wheelBody(() => close(null)));
      } });
    open = () => closeFn && closeFn(null);
    if (btnEl) btnEl.setAttribute('aria-expanded', 'true');
    sim.bus.emit('weather:wheel', { open: true });
    p.then(() => { open = null; if (btnEl) btnEl.setAttribute('aria-expanded', 'false'); refreshBtn(); sim.bus.emit('weather:wheel', { open: false }); });
  }

  const offs = [];
  offs.push(sim.bus.on('weather:change', () => refreshBtn()));
  offs.push(sim.bus.on('input:action', (a) => { if (a && a.action === 'weather') { if (!open && anyModalOpen()) return; toggle(); } }));

  // ---- Options tab
  if (sim.services.options && sim.services.options.addTab) {
    sim.services.options.addTab('weather', '🌦️ Weather & Time', (c) => {
      c.appendChild(h('h3', null, 'Weather preset'));
      const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '6px' } });
      const mark = () => { const s = W.get(); for (const b of grid.children) b.setAttribute('aria-pressed', String(b.dataset.id === s.id)); };
      for (const p of presets) grid.appendChild(h('button', { type: 'button', class: 'btn', 'data-id': p.id, 'aria-pressed': 'false', onclick: () => { W.set(p.id); setTimeout(mark, 30); } }, p.icon + ' ' + p.label));
      c.appendChild(grid); mark();
      c.appendChild(h('h3', null, 'Time and conditions'));
      c.appendChild(controls(sim).el);
      c.appendChild(h('p', { class: 'note' }, 'Shortcuts: G opens the weather wheel; [ and ] step through presets; N cycles Clear Noon → Evening → Night. The weather is saved only when you press Save.'));
    }, 20);
  }

  return {
    open: () => { if (!open) toggle(); }, close: () => { if (open) open(); }, toggle, get isOpen() { return !!open; }, button: btnEl,
    dispose() { for (const o of offs) o(); if (btnEl) btnEl.remove(); },
  };
}

module.exports = { installWeatherWheel, fmtHour, toastWeather: toast };
