'use strict';
/**
 * Drone FPV HUD (B9, WS8.2). An original, generic overlay (no real product's look): battery % + time left,
 * altitude above ground, horizontal / vertical speed, distance home, heading tape + compass, artificial horizon,
 * gimbal pitch scale, signal bars, satellites, flight mode, autopilot, REC timer, zoom/EV, warnings, tour captions,
 * letterbox bars and a column of touch-friendly buttons. Values come from droneflight.hud() — one source of truth.
 *
 *   const hud = createDroneHUD(parent, actions)   // actions: { takeoff, rth, mode, autopilot, photo, record, chase, exit, saveVideo }
 *   hud.show(bool) · hud.update(values, extra) · hud.caption(text) · hud.letterbox(bool) · hud.flash() · hud.dispose()
 */

const CSS = `
.dhud{position:fixed;inset:0;pointer-events:none;z-index:25;font:600 13px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;color:#e6fffb;text-shadow:0 1px 2px rgba(0,0,0,.85)}
.dhud[hidden],.dhud [hidden]{display:none!important}
.dhud.chase canvas.hz{display:none}
.dhud .lb{position:absolute;left:0;right:0;height:9vh;background:#000;transition:transform .5s ease;pointer-events:none}
.dhud .lb.t{top:0;transform:translateY(-100%)}.dhud .lb.b{bottom:0;transform:translateY(100%)}
.dhud.letterbox .lb.t,.dhud.letterbox .lb.b{transform:none}
.dhud .tl,.dhud .tr{position:absolute;top:86px;display:flex;flex-direction:column;gap:4px}
.dhud .tl{left:84px}.dhud .tr{right:14px;align-items:flex-end}
.dhud .chip{background:rgba(6,30,34,.55);border:1px solid rgba(94,234,212,.45);border-radius:8px;padding:3px 8px;display:inline-flex;gap:8px;align-items:center;white-space:nowrap}
.dhud .chip b{color:#fff;font-weight:700}
.dhud .mode{color:#0b1b1e;background:#5eead4;border-color:#5eead4}
.dhud .mode.sport{background:#fbbf24;border-color:#fbbf24}.dhud .mode.cine{background:#a5b4fc;border-color:#a5b4fc}
.dhud .bat{width:46px;height:12px;border:1.5px solid #e6fffb;border-radius:3px;position:relative}
.dhud .bat i{position:absolute;left:1px;top:1px;bottom:1px;background:#34d399;border-radius:1px}
.dhud .bat.low i{background:#f59e0b}.dhud .bat.crit i{background:#ef4444}
.dhud .bars{display:inline-flex;gap:2px;align-items:flex-end;height:12px}
.dhud .bars i{width:3px;background:rgba(230,255,251,.3);border-radius:1px}.dhud .bars i.on{background:#e6fffb}
.dhud .rec{color:#fecaca}.dhud .rec .dot{width:9px;height:9px;border-radius:50%;background:#ef4444;display:inline-block;animation:dhudblink 1s steps(2) infinite}
@keyframes dhudblink{50%{opacity:.25}}
body.reduced-motion .dhud .rec .dot{animation:none}
.dhud .ml,.dhud .mr{position:absolute;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:10px}
.dhud .ml{left:calc(50% - 250px);align-items:flex-end}.dhud .mr{left:calc(50% + 175px)}
.dhud .big{font-size:22px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums}
.dhud .lab{font-size:10px;letter-spacing:.12em;color:#99f6e4;text-transform:uppercase}
.dhud canvas.hz{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.dhud canvas.cmp{position:absolute;left:50%;top:82px;transform:translateX(-50%)}
.dhud .warn{position:absolute;left:50%;top:calc(50% + 120px);transform:translateX(-50%);display:flex;flex-direction:column;gap:4px;align-items:center}
.dhud .warn span{background:rgba(120,53,15,.75);border:1px solid #f59e0b;color:#fde68a;border-radius:6px;padding:2px 10px;font-weight:700;letter-spacing:.06em}
.dhud .warn span.red{background:rgba(127,29,29,.8);border-color:#ef4444;color:#fecaca}
.dhud .cap{position:absolute;left:50%;bottom:118px;transform:translateX(-50%);max-width:min(720px,86vw);text-align:center;background:rgba(6,30,34,.6);border-radius:10px;padding:6px 14px;font-weight:600}
.dhud .cap:empty{display:none}
.dhud .foot{position:absolute;left:50%;bottom:92px;transform:translateX(-50%);display:flex;gap:8px}
.dhud .btns{position:absolute;right:12px;top:43%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px;pointer-events:auto}
.dhud .btns button{pointer-events:auto;min-width:88px;display:flex;gap:6px;align-items:center;background:rgba(6,30,34,.72);color:#e6fffb;border:1px solid rgba(94,234,212,.5);border-radius:8px;padding:5px 8px;font:600 12px system-ui,sans-serif;cursor:pointer}
.dhud .btns button:hover,.dhud .btns button:focus-visible{background:rgba(15,118,110,.9);outline:2px solid #fbbf24}
.dhud .btns button.on{background:#0f766e;border-color:#5eead4}
.dhud .btns kbd{font:600 10px ui-monospace,monospace;opacity:.75;margin-left:auto}
.dhud .shutter{position:absolute;inset:0;box-shadow:inset 0 0 0 6px rgba(255,255,255,.65);opacity:0;transition:opacity .25s}
.dhud .shutter.on{opacity:1;transition:none}
.dhud .note{position:absolute;left:14px;bottom:92px;font-size:10px;color:#99f6e4;opacity:.8;max-width:260px;font-weight:500}
@media (max-width:760px){.dhud .ml{left:12px;top:auto;bottom:150px;transform:none}.dhud .mr{left:auto;right:110px;top:auto;bottom:150px;transform:none}.dhud canvas.hz{width:180px;height:180px}.dhud .note{display:none}}
`;

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function createDroneHUD(parent, actions) {
  actions = actions || {};
  if (!document.getElementById('dhud-css')) { const st = el('style'); st.id = 'dhud-css'; st.textContent = CSS; document.head.appendChild(st); }
  const root = el('div', 'dhud'); root.hidden = true; root.setAttribute('role', 'region'); root.setAttribute('aria-label', 'Drone flight display');
  const lbT = el('div', 'lb t'), lbB = el('div', 'lb b');
  const shutter = el('div', 'shutter');
  // top-left: mode, autopilot, link
  const tl = el('div', 'tl');
  const modeC = el('span', 'chip mode', 'NORMAL');
  const apC = el('span', 'chip', 'MANUAL');
  const sigC = el('span', 'chip'); const bars = el('span', 'bars'); for (let i = 0; i < 5; i++) { const b = el('i'); b.style.height = (4 + i * 2) + 'px'; bars.appendChild(b); }
  const sigT = el('span'); sigC.append('LINK', bars, sigT);
  const satC = el('span', 'chip', '');
  tl.append(modeC, apC, sigC, satC);
  // top-right: battery, time, rec
  const tr = el('div', 'tr');
  const batC = el('span', 'chip'); const bat = el('span', 'bat'); const batFill = el('i'); bat.appendChild(batFill); const batT = el('b', null, '100%'); const tleft = el('span', null, ''); batC.append(bat, batT, tleft);
  const recC = el('span', 'chip rec'); const recDot = el('span', 'dot'); const recT = el('b', null, '0:00'); recC.append(recDot, 'REC', recT); recC.hidden = true;
  const zoomC = el('span', 'chip', '1.0×  EV 0.0');
  const saveV = el('button'); saveV.hidden = true;
  tr.append(batC, recC, zoomC);
  // mid readouts
  const ml = el('div', 'ml'), mr = el('div', 'mr');
  const ro = (box, lab) => { const w = el('div'); const v = el('div', 'big', '0'); w.append(el('div', 'lab', lab), v); box.appendChild(w); return v; };
  const hsV = ro(ml, 'H.S m/s'), vsV = ro(ml, 'V.S m/s');
  const altV = ro(mr, 'ALT m (AGL)'), distV = ro(mr, 'HOME m');
  // canvases
  const hz = el('canvas', 'hz'); hz.width = 260; hz.height = 260; hz.setAttribute('aria-hidden', 'true');
  const cmp = el('canvas', 'cmp'); cmp.width = 380; cmp.height = 40; cmp.setAttribute('aria-hidden', 'true');
  const warn = el('div', 'warn'); warn.setAttribute('aria-live', 'assertive');
  const cap = el('div', 'cap'); cap.setAttribute('aria-live', 'polite');
  const note = el('div', 'note', 'Altitude ceiling (120 m) and geofence are illustrative game rules, not aviation advice.');
  // buttons
  const btns = el('div', 'btns');
  const mk = (icon, label, key, fn) => { const b = el('button'); b.type = 'button'; b.append(el('span', null, icon), el('span', null, label)); if (key) b.appendChild(el('kbd', null, key)); b.title = label + (key ? ' (' + key + ')' : ''); b.setAttribute('aria-label', label + (key ? ' (key ' + key + ')' : '')); b.addEventListener('click', (e) => { e.stopPropagation(); if (fn) fn(); }); btns.appendChild(b); return b; };
  const B = {
    takeoff: mk('⏫', 'Take off', 'Space', actions.takeoff), rth: mk('🏠', 'Return home', 'L', actions.rth), mode: mk('⚙', 'Flight mode', 'X', actions.mode),
    auto: mk('🛰', 'Autopilot', 'Y', actions.autopilot), photo: mk('📷', 'Photo', 'K', actions.photo), rec: mk('⏺', 'Record', 'R', actions.record),
    chase: mk('🎥', 'Chase view', 'V', actions.chase), exit: mk('↩', 'Exit drone', 'F', actions.exit),
  };
  saveV.type = 'button'; saveV.addEventListener('click', (e) => { e.stopPropagation(); if (actions.saveVideo) actions.saveVideo(); }); btns.appendChild(saveV);
  const foot = el('div', 'foot');
  root.append(lbT, lbB, cmp, hz, tl, tr, ml, mr, warn, cap, foot, btns, note, shutter);
  parent.appendChild(root);

  const hx = hz.getContext('2d'), cx = cmp.getContext('2d');
  let lastWarn = '';

  function drawHorizon(v) {
    const W = hz.width, H = hz.height, c = hx, R = 108;
    c.clearRect(0, 0, W, H);
    c.save(); c.translate(W / 2, H / 2);
    // stabilised camera: the horizon line shows the gimbal view (pitch) + aircraft roll indicator
    const ppd = R / 40; // pixels per degree of pitch
    const pitchDeg = v.gimbal || 0;
    c.save(); c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.clip();
    c.rotate(-(v.tiltR || 0));
    c.translate(0, pitchDeg * ppd);
    c.strokeStyle = 'rgba(230,255,251,.85)'; c.fillStyle = 'rgba(230,255,251,.85)'; c.lineWidth = 1.5; c.font = '600 10px system-ui,sans-serif'; c.textAlign = 'right';
    c.beginPath(); c.moveTo(-R, 0); c.lineTo(-22, 0); c.moveTo(22, 0); c.lineTo(R, 0); c.stroke();
    for (let d = -90; d <= 30; d += 10) {
      if (d === 0) continue; const y = -d * ppd, w = d % 20 === 0 ? 34 : 20;
      c.setLineDash(d < 0 ? [4, 3] : []); c.beginPath(); c.moveTo(-w, y); c.lineTo(-10, y); c.moveTo(10, y); c.lineTo(w, y); c.stroke(); c.setLineDash([]);
      if (d % 20 === 0) c.fillText(String(d), -w - 3, y + 3);
    }
    c.restore();
    // roll arc + pointer
    c.strokeStyle = 'rgba(94,234,212,.7)'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, R, -Math.PI * 0.75, -Math.PI * 0.25); c.stroke();
    for (const a of [-45, -30, -15, 0, 15, 30, 45]) { const r = (a - 90) * Math.PI / 180; c.beginPath(); c.moveTo(Math.cos(r) * R, Math.sin(r) * R); c.lineTo(Math.cos(r) * (R - (a % 30 === 0 ? 9 : 5)), Math.sin(r) * (R - (a % 30 === 0 ? 9 : 5))); c.stroke(); }
    const rr = -(v.tiltR || 0) - Math.PI / 2; c.fillStyle = '#fbbf24';
    c.beginPath(); c.moveTo(Math.cos(rr) * (R - 12), Math.sin(rr) * (R - 12)); c.lineTo(Math.cos(rr + 0.05) * (R - 22), Math.sin(rr + 0.05) * (R - 22)); c.lineTo(Math.cos(rr - 0.05) * (R - 22), Math.sin(rr - 0.05) * (R - 22)); c.fill();
    // fixed reticle
    c.strokeStyle = '#fbbf24'; c.lineWidth = 2; c.beginPath(); c.moveTo(-30, 0); c.lineTo(-10, 0); c.lineTo(-5, 6); c.moveTo(30, 0); c.lineTo(10, 0); c.lineTo(5, 6); c.stroke();
    c.beginPath(); c.arc(0, 0, 2, 0, Math.PI * 2); c.fillStyle = '#fbbf24'; c.fill();
    // gimbal scale (right): −90 … +20
    const gx = R + 18, top = -70, bot = 70, span = 110;
    c.strokeStyle = 'rgba(230,255,251,.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(gx, top); c.lineTo(gx, bot); c.stroke();
    const y0 = top + (20 / span) * (bot - top); c.beginPath(); c.moveTo(gx - 5, y0); c.lineTo(gx + 5, y0); c.stroke();
    const gy = top + ((20 - pitchDeg) / span) * (bot - top);
    c.fillStyle = '#5eead4'; c.beginPath(); c.moveTo(gx - 3, gy); c.lineTo(gx - 11, gy - 5); c.lineTo(gx - 11, gy + 5); c.fill();
    c.textAlign = 'left'; c.fillStyle = '#e6fffb'; c.fillText(Math.round(pitchDeg) + '°', gx + 6, gy + 3);
    c.restore();
  }

  function drawCompass(v) {
    const W = cmp.width, H = cmp.height, c = cx; c.clearRect(0, 0, W, H);
    const hdg = v.heading || 0, ppd = 2.2;
    c.save(); c.fillStyle = 'rgba(6,30,34,.45)'; c.fillRect(0, 0, W, 26);
    c.strokeStyle = 'rgba(230,255,251,.8)'; c.fillStyle = '#e6fffb'; c.font = '600 11px system-ui,sans-serif'; c.textAlign = 'center'; c.lineWidth = 1.2;
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = Math.floor((hdg - 90) / 5) * 5; d <= hdg + 90; d += 5) {
      const x = W / 2 + (d - hdg) * ppd, dd = ((d % 360) + 360) % 360;
      if (x < 4 || x > W - 4) continue;
      const major = dd % 15 === 0;
      c.beginPath(); c.moveTo(x, 26); c.lineTo(x, major ? 17 : 21); c.stroke();
      if (names[dd] != null) { c.fillStyle = dd === 0 ? '#fbbf24' : '#e6fffb'; c.fillText(names[dd], x, 13); c.fillStyle = '#e6fffb'; }
      else if (dd % 30 === 0) c.fillText(String(dd), x, 13);
    }
    // home bearing marker
    if (v.homeBearing != null) {
      let d = v.homeBearing - hdg; d = ((d + 540) % 360) - 180;
      const x = W / 2 + Math.max(-86, Math.min(86, d)) * ppd;
      c.fillStyle = '#34d399'; c.font = '700 10px system-ui,sans-serif'; c.fillText('H', x, 37);
    }
    c.fillStyle = '#fbbf24'; c.beginPath(); c.moveTo(W / 2, 27); c.lineTo(W / 2 - 6, 35); c.lineTo(W / 2 + 6, 35); c.fill();
    c.restore();
  }

  function update(v, x) {
    x = x || {};
    root.dataset.battery = v.battery; root.dataset.agl = v.agl; root.dataset.dist = v.dist; root.dataset.heading = v.heading; root.dataset.mode = v.mode;
    modeC.textContent = v.mode.toUpperCase(); modeC.className = 'chip mode ' + v.mode.toLowerCase();
    apC.textContent = x.autopilot ? '🛰 ' + x.autopilot.toUpperCase() : v.phase === 'rth' ? '🏠 RTH' : v.phase === 'landed' ? 'ON PAD' : v.phase === 'takeoff' ? 'TAKE-OFF' : v.phase === 'landing' ? 'LANDING' : 'MANUAL';
    const sig = x.signal == null ? 5 : x.signal;
    Array.from(bars.children).forEach((b, i) => b.classList.toggle('on', i < sig));
    sigT.textContent = ''; satC.textContent = '🛰 ' + (x.sats || 0) + ' SAT';
    batFill.style.width = Math.max(0, Math.min(100, v.battery)) * 0.42 + 'px';
    bat.className = 'bat' + (v.battery < 10 ? ' crit' : v.battery < 20 ? ' low' : '');
    batT.textContent = v.battery + '%'; tleft.textContent = mmss(v.timeLeftS);
    hsV.textContent = v.hSpeed.toFixed(1); vsV.textContent = (v.vSpeed > 0 ? '+' : '') + v.vSpeed.toFixed(1);
    altV.textContent = v.agl.toFixed(1); distV.textContent = String(v.dist);
    zoomC.textContent = (x.zoom || 1).toFixed(1) + '×  EV ' + ((x.ev || 0) >= 0 ? '+' : '') + (x.ev || 0).toFixed(1) + (x.nd ? '  ND' : '');
    recC.hidden = !x.recording; if (x.recording) recT.textContent = mmss(x.recSecs);
    saveV.hidden = !x.videoReady; if (x.videoReady) saveV.textContent = '⬇ Save video (' + x.videoReady + ')';
    B.takeoff.lastChild.previousSibling.textContent = v.phase === 'landed' ? 'Take off' : 'Land';
    B.takeoff.firstChild.textContent = v.phase === 'landed' ? '⏫' : '⏬';
    B.rth.classList.toggle('on', v.phase === 'rth'); B.auto.classList.toggle('on', !!x.autopilot); B.rec.classList.toggle('on', !!x.recording); B.chase.classList.toggle('on', !!x.chase); root.classList.toggle('chase', !!x.chase);
    const ws = v.warnings.join('|');
    if (ws !== lastWarn) {
      lastWarn = ws; warn.innerHTML = '';
      for (const w of v.warnings) { const s = el('span', /CRITICAL|GEOFENCE$|LIMIT/.test(w) ? 'red' : '', w); warn.appendChild(s); }
    }
    drawHorizon({ gimbal: x.gimbalDeg || 0, tiltR: v.tiltR }); drawCompass({ heading: v.heading, homeBearing: x.homeBearing });
  }

  return {
    root, buttons: B,
    show(on) { root.hidden = !on; },
    update,
    caption(t) { cap.textContent = t || ''; },
    letterbox(on) { root.classList.toggle('letterbox', !!on); },
    flash() { shutter.classList.add('on'); setTimeout(() => shutter.classList.remove('on'), 60); },
    dispose() { if (root.parentNode) root.parentNode.removeChild(root); },
  };
}

module.exports = { createDroneHUD };
