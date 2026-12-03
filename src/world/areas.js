'use strict';
/**
 * Area system (B4) — sim.services.areas. Tracks where the player is at the coarse level the audio mix, the HUD,
 * traffic / pedestrian radii and streaming care about: 'campus' (inside the perimeter wall), 'district' (outside),
 * or an interior id ('chai', 'bakery', 'bookshop', 'cafe', 'reception' …) registered by a builder.
 *
 *   const areas = createAreas(sim, world, engine)
 *   areas.current                       // 'campus' | 'district' | <interior id>
 *   areas.outdoor                       // 'campus' | 'district' (the area the current interior belongs to)
 *   areas.set(area)                     // force (e.g. after a scripted teleport)
 *   areas.on(fn(area, prev))            // subscribe; returns an unsubscribe function
 *   areas.addInterior(id, {minX,maxX,minZ,maxZ} | test(x,z), {name, ur, icon, outdoor})
 *   areas.at(x, z)                      // classify a point (pure lookup, no events)
 * Events: 'area:enter' {area, prev, outdoor}; 'area:mix' {area, traffic, nature, reverb} (audio mix hint for B8).
 */
const layout = require('./layout.js');

const NAMES = {
  campus: ['Campus', 'کیمپس', '🏛️'], district: ['Commercial District', 'تجارتی علاقہ', '🏙️'],
};
const MIX = {
  campus: { traffic: 0.18, nature: 1, reverb: 0.1, crowd: 0.4 },
  district: { traffic: 1, nature: 0.35, reverb: 0.15, crowd: 1 },
  interior: { traffic: 0.12, nature: 0.1, reverb: 0.45, crowd: 0.5 },
};

function createAreas(sim, world, engine) {
  const interiors = [];
  const subs = new Set();
  const WR = layout.WALL_RADIUS || 240;
  let chip = null;
  const areas = {
    current: null, outdoor: 'campus', interiors,
    at(x, z) {
      for (const it of interiors) if (it.test(x, z)) return it.id;
      return Math.hypot(x, z) > WR + 0.6 ? 'district' : 'campus';
    },
    outdoorOf(id) { const it = interiors.find((q) => q.id === id); return it ? it.outdoor : (id === 'district' ? 'district' : 'campus'); },
    nameOf(id) { const it = interiors.find((q) => q.id === id); if (it) return [it.name, it.ur || '', it.icon || '🚪']; return NAMES[id] || [id, '', '📍']; },
    addInterior(id, rect, o = {}) {
      const test = typeof rect === 'function' ? rect : (x, z) => x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
      const rec = { id, test, name: o.name || id, ur: o.ur || '', icon: o.icon || '🚪', outdoor: o.outdoor || 'district' };
      const i = interiors.findIndex((q) => q.id === id); if (i >= 0) interiors[i] = rec; else interiors.push(rec);
      return rec;
    },
    removeInterior(id) { const i = interiors.findIndex((q) => q.id === id); if (i >= 0) interiors.splice(i, 1); },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    set(area, force) {
      if (!area || (area === areas.current && !force)) return;
      const prev = areas.current; areas.current = area; areas.outdoor = areas.outdoorOf(area);
      if (sim.state) sim.state.area = area;
      const kind = area === 'campus' || area === 'district' ? area : 'interior';
      const mix = Object.assign({ area }, MIX[kind]); if (kind === 'interior' && areas.outdoor === 'district') mix.traffic = 0.3;
      try { sim.bus.emit('area:enter', { area, prev, outdoor: areas.outdoor }); } catch (e) { /* listener error must not break */ }
      try { sim.bus.emit('area:mix', mix); } catch (e) { /* ignore */ }
      for (const fn of subs) { try { fn(area, prev); } catch (e) { /* ignore */ } }
      renderChip();
    },
    dispose() { if (off) off(); if (chip && chip.remove) chip.remove(); subs.clear(); },
  };

  function renderChip() {
    if (typeof document === 'undefined') return;
    const hud = sim.services.ui && sim.services.ui.hud;
    if (!chip && hud && hud.top) {
      chip = document.createElement('span'); chip.className = 'hud-chip area'; chip.setAttribute('aria-live', 'polite');
      const zoneChip = hud.c && hud.c.zone; if (zoneChip && zoneChip.after) zoneChip.after(chip); else hud.top.appendChild(chip);
    }
    if (!chip) return;
    const [en, ur, icon] = areas.nameOf(areas.current || 'campus');
    const pass = sim.state && sim.state.visitorPass;
    chip.textContent = '';
    chip.append(icon + ' ' + en);
    if (pass && pass.active) { const b = document.createElement('b'); b.textContent = ' · 🪪 ' + pass.roleLabel; b.title = 'Visitor pass ' + pass.no + (pass.name ? ' — ' + pass.name : ''); chip.append(b); }
    chip.title = en + (ur ? ' — ' + ur : '');
  }
  areas.refreshChip = renderChip;

  let acc = 0; const _p = { x: 0, z: 0 };
  const tick = (dt) => {
    acc += dt || 0.016; if (acc < 0.2) return; acc = 0;
    const cam = engine && engine.camera; if (!cam) return;
    const c = sim.services.controls; const p = c && c.pos ? c.pos : cam.position;
    _p.x = p.x; _p.z = p.z;
    areas.set(areas.at(_p.x, _p.z));
  };
  let off = null;
  if (engine && typeof engine.addUpdate === 'function') off = engine.addUpdate(tick);
  if (sim.bus && sim.bus.on) sim.bus.on('gate:checkin', renderChip), sim.bus.on('gate:checkout', renderChip);
  areas.set('campus', true);
  void world;
  return areas;
}

module.exports = { createAreas, MIX };
