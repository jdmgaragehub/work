'use strict';
/**
 * Weather service (B2) — `sim.services.weather` (+ `sim.services.wind`, `sim.services.atmosphere`).
 *
 *   set(id, { duration = 8 s, instant })  · get() → state · cycle(±1) · setClock(hour) · autoCycle(speed | false)
 *   presets() → [{ id, label, icon }] · setOverride({ rain, windSpeed }) (wheel sliders; null clears) · dispose()
 *   state: { id, hour, condition, cloudCover, rain, fog, wind: {speed, dirDeg, gustiness}, wetness, lightning, sunElevDeg, moonPhase }
 *
 * Every parameter cross-fades (smootherstep) — never a pop. Each frame it writes engine.globals
 * (uWindDir/uWindSpeed/uGust/uWet/uDaylight), drives the sky, precipitation, lightning and the surface
 * patch, and keeps world lamps in step (world.setWeather?.(state), world.setTimeOfDay for V1 zones).
 * Events: 'weather:change' {id, state} at the start of a transition, 'weather:lightning'
 * {x, z, distance, strength, soft, thunderDelay} per strike (audio plays thunder after thunderDelay s).
 * Legacy: engine.setTimeOfDay('day'|'dusk'|'night') → clear_noon / evening / night; N cycles those three.
 * Photosensitivity: settings.photosafe or reducedMotion → no bolts/flashes, only a slow soft glow;
 * flashes are capped at 3/s by weathermodel's limiter.
 */
const THREE = require('three');
const wm = require('../sim/weathermodel.js');
const { createWind } = require('../sim/wind.js');
const { Precip } = require('./precip.js');
const { SurfacePatch } = require('./surface.js');
const solar = require('../sim/solar.js');
const lunar = require('../sim/lunar.js');

function createWeather(sim, engine, world) {
  const sky = engine.sky;
  const settings = () => sim.settings || {};
  const seed = (sim.params && sim.params.get && sim.params.get('seed')) || 'zehn';
  let rs = 0; for (const c of String(seed) + ':weather') rs = (Math.imul(rs, 31) + c.charCodeAt(0)) | 0;
  const rnd = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return ((rs >>> 0) % 1e9) / 1e9; };
  const wind = createWind(seed + ':wind');
  const lightning = wm.createLightning(seed + ':lightning');
  const precip = new Precip(engine, rnd);
  const surface = new SurfacePatch(engine, sky);
  surface.scan();

  const startId = (sim.state.weather && wm.PRESETS[sim.state.weather.id]) ? sim.state.weather.id : (wm.MOOD_TO_PRESET[sim.state.timeOfDay] || 'clear_noon');
  let target = wm.resolve(startId);
  let from = target, cur = target, tr = null; // tr = { t, dur }
  let id = startId, wet = target.wetness, auto = false, overrides = {};
  let flashI = 0, glow = 0, glowT = -1, lastLamps = null, nowMs = 0, lastHourMood = null;
  const flashDir = new THREE.Vector3();
  const state = {};

  function buildState() {
    const p = cur;
    Object.assign(state, {
      id, hour: p.hour, condition: p.condition, cloudCover: p.cloudCover, rain: p.rain, fog: p.fog,
      wind: { speed: wind.state.speed, dirDeg: wind.state.dirDeg, gustiness: wind.state.gustiness },
      wetness: wet, lightning: p.lightning > 0, sunElevDeg: sunElevOf(p), moonPhase: lunar.moonPhase({ year: wm.DEFAULT_YEAR, dayOfYear: p.dayOfYear || wm.DEFAULT_DOY, hour: p.hour }).phase,
      mist: p.mist, cloudDark: p.cloudDark, lampsOn: wm.lampsOn(p), transitioning: !!tr,
    });
    return state;
  }

  function sunElevOf(p) { return solar.solarPosition({ year: wm.DEFAULT_YEAR, dayOfYear: p.dayOfYear || wm.DEFAULT_DOY, hour: p.hour }).elevation; }

  function moodForHour() {
    const e = sky.info.sunElev;
    return e < -7 ? 'night' : e < 7 ? 'dusk' : 'day';
  }

  function notifyWorld() {
    const s = buildState();
    const w = sim.services.world || world;
    if (!w) return;
    try {
      if (typeof w.setWeather === 'function') w.setWeather(s);
      else {
        if (w.handles) for (const k of Object.keys(w.handles)) { const hd = w.handles[k]; if (hd && typeof hd.setWeather === 'function') { try { hd.setWeather(s); } catch (e) { /* zone error must not break */ } } }
        if (w.flora && typeof w.flora.setWeather === 'function') w.flora.setWeather(s);
      }
    } catch (e) { console.warn('[weather] world.setWeather failed', e); }
  }

  function applyLamps(force) {
    const on = wm.lampsOn(cur);
    const mood = on ? (sky.info.sunElev < -7 || cur.cloudDark > 0.85 ? 'night' : 'dusk') : 'day';
    if (!force && mood === lastLamps) return;
    lastLamps = mood;
    const w = sim.services.world || world;
    const keep = sim.state.timeOfDay;
    if (w && typeof w.setTimeOfDay === 'function') { try { w.setTimeOfDay(mood); } catch (e) { /* ignore */ } }
    sim.state.timeOfDay = keep || mood;
  }

  function set(newId, opts) {
    opts = opts || {};
    if (!wm.PRESETS[newId]) return false;
    const to = wm.resolve(newId);
    if (auto) to.hour = cur.hour; // auto-cycle keeps the running clock
    from = Object.assign({}, cur); target = to; id = newId;
    if (opts.instant) { cur = to; from = to; tr = null; wet = to.wetness; sky.setParams(withOverrides(cur)); sky._envDirty = true; sky._envTimer = 0; }
    else tr = { t: 0, dur: Math.max(0.5, Math.min(30, opts.duration == null ? 8 : +opts.duration || 8)) };
    sim.state.weather = { id, hour: to.hour };
    sim.state.timeOfDay = wm.moodForPreset(id);
    const st = buildState();
    if (sim.bus) sim.bus.emit('weather:change', { id, state: Object.assign({}, st, { to: newId }) });
    notifyWorld(); applyLamps(true);
    if (opts.instant) frame(0, engine.time);
    return true;
  }

  function withOverrides(p) {
    if (overrides.rain == null && overrides.windSpeed == null) return p;
    const q = Object.assign({}, p);
    if (overrides.rain != null) { q.rain = overrides.rain; if (overrides.rain > 0.05) { q.cloudCover = Math.max(q.cloudCover, 0.85); q.cloudType = Math.max(q.cloudType, 0.6); q.cloudDark = Math.max(q.cloudDark, overrides.rain * 0.5); } }
    if (overrides.windSpeed != null) { q.windSpeed = overrides.windSpeed; q.gustiness = Math.max(q.gustiness, Math.min(0.9, overrides.windSpeed / 14)); }
    return q;
  }

  function frame(dt, t) {
    const s = settings();
    // transition + clock
    if (tr) {
      tr.t += dt;
      const k = wm.ease(tr.t / tr.dur);
      cur = wm.lerpParams(from, target, k);
      if (tr.t >= tr.dur) { cur = target; tr = null; notifyWorld(); }
    }
    if (auto) {
      const dh = dt * auto / 60; // `auto` game-hours per real minute
      target.hour = (target.hour + dh) % 24; if (tr) from.hour = (from.hour + dh) % 24; cur.hour = (cur.hour + dh) % 24;
      if (sim.state.weather) sim.state.weather.hour = cur.hour;
    }
    const p = withOverrides(cur);
    wet = dt > 0 ? wm.stepWetness(wet, p.rain, p.wetness, dt) : wet;
    // wind (shared field) → globals
    wind.set({ speed: p.windSpeed, dirDeg: p.windDir, gustiness: p.gustiness });
    const cam = engine.camera.position;
    const ws = wind.sample(cam.x, cam.z, t);
    const g = engine.globals;
    const sp = Math.hypot(ws.x, ws.z);
    if (sp > 1e-4) g.uWindDir.value.set(ws.x / sp, ws.z / sp); else g.uWindDir.value.set(wind.state.dirX, wind.state.dirZ);
    g.uWindSpeed.value = ws.speed; g.uGust.value = ws.gust * p.gustiness;
    g.uWet.value = wet;
    // lightning (photosafe / reduced motion → soft glow only)
    nowMs += dt * 1000;
    const soft = !!(s.photosafe || s.reducedMotion);
    const evs = lightning.step(dt, nowMs, p.lightning, soft);
    for (const ev of evs) {
      flashDir.set(ev.x, Math.max(80, 900 - ev.distance * 0.1), ev.z).normalize();
      if (soft) { glowT = 0; } else precip.strike(ev, engine.camera, { soft });
      if (sim.bus) sim.bus.emit('weather:lightning', { x: cam.x + ev.x, z: cam.z + ev.z, distance: ev.distance, strength: ev.strength, soft, thunderDelay: wm.thunderDelay(ev.distance) });
    }
    flashI = precip.updateBolts(dt);
    if (glowT >= 0) { glowT += dt; glow = Math.sin(Math.min(1, glowT / 3) * Math.PI) * 0.22; if (glowT > 3) { glowT = -1; glow = 0; } }
    const fl = soft ? glow : flashI * 0.9;
    sky.flash(fl, flashDir);
    // sky + precipitation
    sky.setParams(Object.assign({}, p, { wetness: wet }));
    const amb = sky.info.skyAmbient, sc = sky.info.sunColor;
    const li = sky.light.intensity;
    const dropCol = precip._col || (precip._col = new THREE.Color());
    dropCol.setRGB(amb.r * 0.35 + sc.r * li * 0.05 + fl * 0.9, amb.g * 0.35 + sc.g * li * 0.05 + fl * 0.95, amb.b * 0.38 + sc.b * li * 0.05 + fl);
    precip.update({ rain: p.rain, wind: ws, time: t, cam, light: dropCol, interior: engine._interior || 0, reducedMotion: !!s.reducedMotion, ground: 0 });
    surface.update(dt, t, p.rain * (1 - (engine._interior || 0)));
    g.uDaylight.value = THREE.MathUtils.clamp(sky.state.dayFactor * (1 - sky.info.cloudOcc * 0.5), 0, 1);
    // lamps + legacy mood when the clock moves
    applyLamps(false);
    const hm = moodForHour();
    if (hm !== lastHourMood) { lastHourMood = hm; if (auto) sim.state.timeOfDay = hm; }
  }

  const offUpdate = engine.addUpdate((dt, t) => frame(dt, t));

  // ---- legacy hooks: engine.setTimeOfDay(mood) and the N key
  const origSetTod = engine.setTimeOfDay.bind(engine);
  engine.setTimeOfDay = (mood, instant) => {
    const pid = wm.MOOD_TO_PRESET[mood];
    if (!pid) return false;
    sky.mood = mood;
    set(pid, { instant: !!instant, duration: 6 });
    sim.state.timeOfDay = mood;
    if (sim.bus) sim.bus.emit('time:change', { time: mood, t: mood });
    return true;
  };
  const offs = [];
  if (sim.bus) {
    offs.push(sim.bus.on('input:action', (a) => {
      if (!a) return;
      if (a.action === 'weatherPrev') cycle(-1);
      else if (a.action === 'weatherNext') cycle(1);
    }));
    offs.push(sim.bus.on('load:done', ({ ok }) => {
      const w = sim.state.weather;
      if (ok && w && wm.PRESETS[w.id]) { set(w.id, { instant: true }); if (Number.isFinite(w.hour)) setClock(w.hour); }
    }));
  }

  function cycle(dir) {
    const order = wm.PRESET_ORDER;
    const i = order.indexOf(id);
    const n = order[((i < 0 ? 0 : i) + (dir < 0 ? -1 : 1) + order.length) % order.length];
    set(n);
    const ui = sim.services.ui;
    if (ui && ui.toast) ui.toast(wm.PRESETS[n].icon + ' ' + wm.PRESETS[n].label, 1600);
    return n;
  }

  function setClock(hour) {
    const h = ((+hour % 24) + 24) % 24;
    if (!Number.isFinite(h)) return false;
    target.hour = h; cur = Object.assign({}, cur, { hour: h }); if (tr) from.hour = h;
    if (sim.state.weather) sim.state.weather.hour = h;
    sky._envDirty = true;
    return true;
  }

  const api = {
    set, cycle, setClock,
    get: () => Object.assign({}, buildState(), { wind: Object.assign({}, state.wind) }),
    autoCycle(speed) { auto = speed ? Math.max(0.05, Math.min(240, +speed || 1)) : false; return auto; },
    get autoSpeed() { return auto; },
    presets: () => wm.PRESET_ORDER.map((k) => ({ id: k, label: wm.PRESETS[k].label, icon: wm.PRESETS[k].icon })),
    setOverride(o) { o = o || {}; for (const k of ['rain', 'windSpeed']) if (k in o) overrides[k] = o[k] == null ? null : Math.max(0, +o[k] || 0); if (o.rain === null) overrides.rain = null; return Object.assign({}, overrides); },
    get overrides() { return Object.assign({}, overrides); },
    params: () => Object.assign({}, cur),
    wind, sky, precip, surface,
    patchMaterial: (m) => surface.patch(m),
    rainCount: () => (precip.rainMesh.visible ? Math.round(precip.count * Math.min(1, precip.rainU.uRain.value)) : 0),
    dispose() {
      offUpdate(); for (const o of offs) o();
      engine.setTimeOfDay = origSetTod;
      precip.dispose();
      if (sim.services.weather === api) sim.services.weather = null;
    },
  };
  sim.services.wind = wind;
  sim.services.atmosphere = sky;
  set(startId, { instant: true });
  return api;
}

module.exports = { createWeather };
