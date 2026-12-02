'use strict';
/**
 * Panel host (A6): the right-hand drawer + left rails. Panel modules are listed in
 * src/ui/panels/index.js; each exports [{id, render(body, api), onClose?}]. Contract: docs/PANEL_API.md.
 */
const dom = require('./dom.js');
const { h } = dom;
const { PANELS, RAILS, byId } = require('./panels/meta.js');
const charts = require('./charts.js');
const format = require('../core/format.js');

function buildApi(sim, host) {
  const factsMod = sim.facts;
  return Object.assign({}, dom, {
    sim, charts, format, apa: format.apa,
    stats: require('../psych/stats.js'), dist: require('../psych/dist.js'), psychometrics: require('../psych/psychometrics.js'),
    sdt: require('../psych/sdt.js'), psychophysics: require('../psych/psychophysics.js'), learning: require('../psych/learning.js'),
    neuron: require('../psych/neuron.js'), participants: require('../psych/participants.js'), timeline: require('../exp/core/timeline.js'),
    face2d: require('../people/face2d.js'), Rng: require('../core/rng.js').Rng,
    fact: (id) => factsMod.get(id), factBadge: (id) => factsMod.badge(factsMod.get(id)), factCite: (id) => factsMod.cite(id),
    /** Render a fact sentence: claim + value + badges + source (the only way panels state study numbers). */
    factLine(id) {
      const f = factsMod.get(id);
      if (!f) return h('p', { class: 'note', html: `[fact ${format.esc(id)} not in facts.json]` });
      return h('p', { class: 'fact', html: `${format.esc(f.claim)}${f.confidence === 'verified' || f.confidence === 'disputed' ? ': <b>' + format.esc(f.value) + '</b>' : ''} ${factsMod.badge(f)} <span class="note">— ${format.esc(f.source)}</span>${f.caveat ? `<br><span class="note">Caveat: ${format.esc(f.caveat)}</span>` : ''}` });
    },
    simLabel: (txt = 'Simulated data') => h('span', { class: 'sim-label' }, txt),
    openPanel: (id) => host.open(id),
    runParadigm: (id, opts) => sim.services.runner.run(id, opts || {}),
    paradigms: () => Array.from(sim.registry.paradigms.values()),
    paradigm: (id) => sim.registry.paradigms.get(id),
    goZone: (z) => sim.services.world && sim.services.world.teleport(z),
    setMode: (m) => sim.services.controls && sim.services.controls.setMode(m),
    emit: (e, p) => sim.bus.emit(e, p),
    glossary: (term) => sim.data.glossary.find((g) => g.term.toLowerCase() === String(term).toLowerCase()),
    service: (name) => sim.services[name] || null,
  });
}

class PanelHost {
  constructor(sim, root) {
    this.sim = sim;
    this.current = null;
    this.modules = new Map();
    for (const group of require('./panels/index.js')) for (const p of group) this.modules.set(p.id, p);
    this.api = buildApi(sim, this);
    this.drawer = h('aside', { class: 'drawer', hidden: true, 'aria-label': 'Dashboard panel', role: 'region' });
    // Compact dock (V2 fix for the overflowing 39-button rail): six group buttons + "All panels".
    // A group opens a flyout grid (scrollable, visible scrollbar); "All panels" opens a searchable launcher.
    this.rail = h('nav', { class: 'dock', 'aria-label': 'Dashboard panel groups' });
    this.fly = h('div', { class: 'flyout', hidden: true, role: 'menu', 'aria-label': 'Panels in group' });
    const GROUP_ICON = { foundations: '🧭', brain: '🧠', thinking: '💡', lifespan: '🌱', practice: '🤝', system: '⚙️' };
    const GROUP_SHORT = { foundations: 'Basics', brain: 'Brain', thinking: 'Think', lifespan: 'Self', practice: 'People', system: 'System' };
    this.groupBtns = {};
    for (const r of RAILS) {
      const b = h('button', { type: 'button', class: 'dock-btn', 'data-group': r.id, 'aria-expanded': 'false', 'aria-haspopup': 'menu', title: `${r.title}${r.weeks ? ' (weeks ' + r.weeks + ')' : ''}`, onclick: () => this.toggleGroup(r.id) },
        h('span', { class: 'ic', 'aria-hidden': 'true' }, GROUP_ICON[r.id]), h('span', { class: 'lbl' }, GROUP_SHORT[r.id]));
      this.groupBtns[r.id] = b;
      this.rail.appendChild(b);
    }
    this.rail.appendChild(h('button', { type: 'button', class: 'dock-btn dock-all', title: 'All panels — search (Tab)', 'aria-label': 'All panels (search)', onclick: () => this.launcher() },
      h('span', { class: 'ic', 'aria-hidden': 'true' }, '🔎'), h('span', { class: 'lbl' }, 'All')));
    root.appendChild(this.fly);
    document.addEventListener('pointerdown', (e) => { if (!this.fly.hidden && !this.fly.contains(e.target) && !this.rail.contains(e.target)) this.closeGroup(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.fly.hidden) { this.closeGroup(); e.stopPropagation(); } }, true);
    sim.bus.on('input:action', (a) => { if (a.action === 'panels' && !dom.anyModalOpen()) this.launcher(); });
    root.appendChild(this.rail);
    root.appendChild(this.drawer);
    sim.registry.panels = this.modules;
  }

  toggle(id) { if (this.current === id) this.close(); else this.open(id); }

  open(id) {
    const meta = byId(id);
    const mod = this.modules.get(id);
    if (!meta || !mod) { dom.toast('Panel not found: ' + id); return; }
    if (this.current && this.modules.get(this.current) && this.modules.get(this.current).onClose) try { this.modules.get(this.current).onClose(); } catch (e) { /* ignore */ }
    this.current = id;
    const ur = this.sim.settings.lang === 'ur' && meta.ur ? h('span', { lang: 'ur', dir: 'rtl', style: { marginLeft: '8px', color: '#fde68a' } }, meta.ur) : null;
    const body = h('div', { class: 'body', tabindex: '0' });
    this.drawer.innerHTML = '';
    this.drawer.appendChild(h('header', null,
      h('div', { style: { flex: 1 } }, h('h2', { id: 'panel-title' }, meta.icon + ' ' + meta.title, ur),
        h('div', { class: 'tags' }, h('span', { class: 'tag apa', title: 'APA Guidelines 3.0 outcome' }, 'APA ' + meta.apa), h('span', { class: 'tag dom', title: 'BPS domain' }, meta.domain === '—' ? 'Skills' : meta.domain), h('span', { class: 'tag hec', title: 'HEC 2025 course' }, 'HEC ' + meta.hec), h('span', { class: 'tag wk' }, meta.week === 'all' || meta.week === '—' ? 'All weeks' : 'Week ' + meta.week))),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Close panel', onclick: () => this.close() }, '✕')));
    this.drawer.appendChild(body);
    this.drawer.setAttribute('aria-labelledby', 'panel-title');
    this.drawer.hidden = false;
    this.closeGroup();
    for (const [gid, b] of Object.entries(this.groupBtns)) b.setAttribute('aria-current', String(meta.rail === gid));
    try { mod.render(body, this.api); } catch (err) { body.appendChild(h('p', { class: 'note' }, 'This panel hit an error: ' + err.message)); console.error(err); }
    this.sim.state.panelsOpened[id] = (this.sim.state.panelsOpened[id] || 0) + 1;
    this.sim.bus.emit('panel:open', { id });
    if (this.sim.services.audio) this.sim.services.audio.ui('open');
  }

  close() {
    if (this.current && this.modules.get(this.current) && this.modules.get(this.current).onClose) try { this.modules.get(this.current).onClose(); } catch (e) { /* ignore */ }
    this.current = null; this.drawer.hidden = true; this.drawer.innerHTML = '';
    for (const b of Object.values(this.groupBtns)) b.setAttribute('aria-current', 'false');
  }

  toggleGroup(gid) { if (!this.fly.hidden && this.fly.dataset.group === gid) this.closeGroup(); else this.openGroup(gid); }

  openGroup(gid) {
    const r = RAILS.find((x) => x.id === gid);
    this.fly.innerHTML = '';
    this.fly.dataset.group = gid;
    this.fly.appendChild(h('div', { class: 'fly-head' }, h('b', null, r.title), r.weeks ? h('span', { class: 'note' }, ' · weeks ' + r.weeks) : null));
    const grid = h('div', { class: 'fly-grid' });
    for (const p of PANELS.filter((x) => x.rail === gid)) {
      grid.appendChild(h('button', { type: 'button', role: 'menuitem', class: 'fly-item', 'data-panel': p.id, 'aria-current': String(this.current === p.id), onclick: () => this.open(p.id) },
        h('span', { class: 'ic', 'aria-hidden': 'true' }, p.icon), h('span', null, p.title), h('small', null, (p.week === 'all' || p.week === '—') ? 'All weeks' : 'Week ' + p.week)));
    }
    this.fly.appendChild(grid);
    this.fly.hidden = false;
    for (const [k, b] of Object.entries(this.groupBtns)) b.setAttribute('aria-expanded', String(k === gid));
    const first = grid.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }

  closeGroup() {
    if (!this.fly || this.fly.hidden) return;
    this.fly.hidden = true; this.fly.innerHTML = '';
    for (const b of Object.values(this.groupBtns)) b.setAttribute('aria-expanded', 'false');
  }

  /** Searchable launcher of all 39 panels (Tab or the dock's "All" button). */
  launcher() {
    this.closeGroup();
    const input = h('input', { type: 'search', placeholder: 'Search panels by name, week (e.g. "week 7") or APA (e.g. "2.4")…', 'aria-label': 'Search panels', autofocus: true, style: { width: '100%' } });
    const grid = h('div', { class: 'fly-grid launcher-grid' });
    let closeFn = () => {};
    const render = () => {
      const q = input.value.trim().toLowerCase();
      grid.innerHTML = '';
      for (const r of RAILS) {
        const items = PANELS.filter((p) => p.rail === r.id && (!q || `${p.title} week ${p.week} apa ${p.apa} ${p.domain} ${p.hec}`.toLowerCase().includes(q)));
        if (!items.length) continue;
        grid.appendChild(h('div', { class: 'launcher-sec' }, r.title));
        for (const p of items) grid.appendChild(h('button', { type: 'button', class: 'fly-item', 'data-panel': p.id, onclick: () => { closeFn(); this.open(p.id); } },
          h('span', { class: 'ic', 'aria-hidden': 'true' }, p.icon), h('span', null, p.title), h('small', null, `APA ${p.apa} · ${p.domain}`)));
      }
      if (!grid.children.length) grid.appendChild(h('p', { class: 'note' }, 'No panel matches.'));
    };
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const b = grid.querySelector('button'); if (b) b.click(); } });
    render();
    return dom.modal({ title: 'All panels', body: h('div', null, input, grid), cls: 'launcher', actions: [{ label: 'Close', value: null }], onMount: (_, c) => { closeFn = () => c(null); } });
  }
}

module.exports = { PanelHost, buildApi };
