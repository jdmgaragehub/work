'use strict';
/**
 * Entry & exit flow (B4, WS3.1) — sim.services.gate. Never asks for mandatory personal data, never blocks a player
 * who declines, never saves automatically.
 *
 *   const gate = createGateFlow(sim)
 *   gate.checkIn({ via })   → Promise<pass|null>   modal: role (Student / Instructor / Visitor), optional display name,
 *                                                   content & consent reminder, optional campus map; issues a visitor
 *                                                   pass (HUD chip) and emits 'gate:checkin' {role, name?, pass}
 *                                                   (a returning pass gets a one-click quick path)
 *   gate.checkOut({ outside }) → Promise<bool>       confirm leave → Save reminder [Save] [Continue without saving]
 *                                                   [Cancel] → session summary + certificate link → emits 'gate:checkout'
 *                                                   and calls outside() to place the player on the street
 *   gate.pass  → sim.state.visitorPass | null       gate.checkedIn → bool       gate.busy → a flow is open
 */
const ROLES = [
  { id: 'student', label: 'Student', ur: 'طالب علم', icon: '🎓' },
  { id: 'instructor', label: 'Instructor', ur: 'استاد', icon: '🧑‍🏫' },
  { id: 'visitor', label: 'Visitor', ur: 'مہمان', icon: '🪪' },
];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Display names are optional and purely cosmetic: trimmed, length-capped, control characters removed. */
function cleanName(s) { return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); }
function passNo(seed) { let a = 2166136261; const s = String(seed); for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619); return 'IIBS-' + String((a >>> 0) % 9000 + 1000); }

function createGateFlow(sim) {
  const ui = () => (sim.services && sim.services.ui) || {};
  const session = { start: Date.now(), zones: new Set(), exps: 0, activities: 0, checkinAt: null };
  const offs = [];
  if (sim.bus && sim.bus.on) {
    offs.push(sim.bus.on('zone:enter', (p) => { if (p && p.zone) session.zones.add(p.zone); }));
    offs.push(sim.bus.on('exp:complete', () => { session.exps++; }));
    offs.push(sim.bus.on('activity:done', () => { session.activities++; }));
  }
  const gate = {
    busy: false, session,
    get pass() { return (sim.state && sim.state.visitorPass) || null; },
    get checkedIn() { const p = gate.pass; return !!(p && p.active); },
    checkIn, checkOut,
    dispose() { for (const o of offs) if (typeof o === 'function') o(); },
  };

  function issue(role, name, via) {
    const R = ROLES.find((r) => r.id === role) || ROLES[2];
    const prev = gate.pass;
    const pass = { active: true, role: R.id, roleLabel: R.label, icon: R.icon, name: cleanName(name) || '', no: (prev && prev.no) || passNo(Date.now() + ':' + Math.random()), issuedAt: new Date().toISOString(), visits: ((prev && prev.visits) || 0) + 1 };
    sim.state.visitorPass = pass; session.checkinAt = Date.now();
    sim.bus.emit('gate:checkin', { role: pass.role, name: pass.name || undefined, pass: Object.assign({}, pass), via: via || 'desk' });
    const t = ui().toast; if (t) t(`${R.icon} Checked in as ${R.label}${pass.name ? ' — ' + pass.name : ''}. Pass ${pass.no} is shown in the status bar.`);
    return pass;
  }

  async function checkIn(o = {}) {
    if (gate.busy) return null; const modal = ui().modal; if (!modal || typeof document === 'undefined') return issue('visitor', '', o.via);
    gate.busy = true;
    try {
      const prev = gate.pass;
      if (prev && !prev.active) { // returning pass: quick path
        const v = await modal({ title: '🪪 Welcome back to IIBS', body: `<p>Your pass <b>${esc(prev.no)}</b> (${esc(prev.roleLabel)}${prev.name ? ' — ' + esc(prev.name) : ''}) is on file for this session.</p><p class="note">Simulated institution · nothing leaves this device.</p>`,
          actions: [{ label: 'Skip — just walk in', value: 'skip' }, { label: 'Change details', value: 'edit' }, { label: 'Re-activate my pass', value: 'quick' }] });
        if (v === 'quick') return issue(prev.role, prev.name, o.via || 'quick');
        if (v !== 'edit') { declined(); return null; }
      }
      const body = document.createElement('div');
      body.innerHTML = `
        <p>Welcome to the <b>Indus Institute of Behavioural Sciences</b> — a <b>simulated institution</b> for learning psychology.</p>
        <fieldset style="border:0;padding:0;margin:.4em 0"><legend><b>I am visiting as</b></legend>
          ${ROLES.map((r, i) => `<label style="display:inline-flex;gap:.35em;align-items:center;margin:.2em .9em .2em 0"><input type="radio" name="gate-role" value="${r.id}"${(prev ? prev.role === r.id : i === 2) ? ' checked' : ''}> ${r.icon} ${r.label} <span lang="ur" dir="rtl">(${r.ur})</span></label>`).join('')}
        </fieldset>
        <label style="display:block;margin:.4em 0">Display name <span class="note">(optional — shown only on your pass)</span><br>
          <input type="text" name="gate-name" maxlength="24" autocomplete="off" placeholder="leave blank to stay anonymous" value="${esc(prev ? prev.name : '')}" style="width:100%;max-width:22em"></label>
        <div class="note" style="margin:.6em 0;padding:.5em .7em;border-left:3px solid #e39b2d;background:rgba(227,155,45,.08)">
          <b>Content &amp; consent reminder.</b> Some exhibits and simulated clients discuss mental-health topics such as stress, low mood and anxiety.
          Every experiment asks for consent first and you may pause, skip or withdraw at any time. Nothing here diagnoses you.
          Support resources are always one click away (🤝 Support in the status bar).</div>
        <label style="display:flex;gap:.4em;align-items:center"><input type="checkbox" name="gate-map" checked> Pick up a campus map (shows the minimap)</label>`;
      const v = await modal({ title: '🏛️ Reception — check in', body, actions: [{ label: 'Not now — let me in', value: 'skip' }, { label: 'I understand — check in', value: (box) => ({ role: (box.querySelector('input[name=gate-role]:checked') || {}).value || 'visitor', name: (box.querySelector('input[name=gate-name]') || {}).value || '', map: !!(box.querySelector('input[name=gate-map]') || {}).checked }) }] });
      if (!v || v === 'skip') { declined(); return null; }
      const pass = issue(v.role, v.name, o.via);
      if (v.map) { const hud = ui().hud; if (hud && hud.mini) hud.mini.hidden = false; }
      return pass;
    } finally { gate.busy = false; }
  }
  function declined() {
    const t = ui().toast; if (t) t('No problem — you can walk in without checking in. The reception desk is open any time.');
    sim.bus.emit('gate:declined', {});
  }

  async function checkOut(o = {}) {
    if (gate.busy) return false; const modal = ui().modal;
    const finish = () => {
      const p = gate.pass; if (p) p.active = false;
      sim.bus.emit('gate:checkout', { pass: p ? Object.assign({}, p) : null, minutes: Math.round((Date.now() - (session.checkinAt || session.start)) / 60000) });
      if (typeof o.outside === 'function') { try { o.outside(); } catch (e) { /* ignore */ } }
    };
    if (!modal || typeof document === 'undefined') { finish(); return true; }
    gate.busy = true;
    try {
      const go = await modal({ title: '🚪 Leave the institute grounds?', body: '<p>You are at the sign-out desk of the Exit Gate. Leaving takes you out to the street in the Commercial District. You can come back in through the Main Gate any time.</p>', actions: [{ label: 'Stay on campus', value: false }, { label: 'Leave the grounds', value: true }] });
      if (!go) return false;
      const sv = await modal({ title: '💾 Save before you go?', body: '<p><b>ZEHN never saves automatically.</b> If you want to continue later from where you are now, save your progress on this device first.</p>', dismissable: true,
        actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Continue without saving', value: 'nosave' }, { label: '💾 Save', value: 'save' }] });
      if (!sv || sv === 'cancel') return false;
      if (sv === 'save') { const hud = ui().hud; if (hud && typeof hud.save === 'function') hud.save(); }
      // session summary + certificate link
      const st = sim.state || {}; const mins = Math.max(1, Math.round((Date.now() - (session.checkinAt || session.start)) / 60000));
      const missionsDone = st.missions ? Object.values(st.missions).filter((m) => m && m.done).length : 0;
      const p = gate.pass;
      const body = document.createElement('div');
      body.innerHTML = `<p>Thank you for visiting${p && p.name ? ', <b>' + esc(p.name) + '</b>' : ''}! · <span lang="ur" dir="rtl">آنے کا شکریہ</span></p>
        <ul style="margin:.3em 0 .6em 1.1em;line-height:1.6">
          <li>⏱ Time this visit: <b>${mins}</b> min</li>
          <li>📍 Places explored: <b>${session.zones.size}</b></li>
          <li>🧪 Experiments completed: <b>${session.exps}</b></li>
          <li>🌿 Wellbeing activities: <b>${session.activities}</b></li>
          <li>⭐ ${esc(st.xp || 0)} XP · Level ${esc(st.level || 1)} · missions done: ${missionsDone}</li>
          <li>💾 ${sv === 'save' ? 'Progress saved on this device.' : 'Not saved — progress from this visit will be lost when you close the tab.'}</li>
        </ul>${p ? `<p class="note">Pass ${esc(p.no)} signed out.</p>` : ''}`;
      const scoring = sim.services && sim.services.scoring;
      const acts = [{ label: 'Step outside', value: 'out' }];
      if (scoring && typeof scoring.certificate === 'function') acts.unshift({ label: '🎓 Show my certificate', value: 'cert' });
      const v = await modal({ title: '👋 Session summary', body, actions: acts, dismissable: false });
      finish();
      if (v === 'cert') {
        try {
          const c = scoring.certificate(st.certName || (p && p.name) || '');
          const r = await modal({ title: 'Your ZEHN certificate (simulated institution)', body: c, actions: [{ label: 'Close', value: null }].concat(scoring.downloadCertificate ? [{ label: 'Download PNG', value: 'png' }] : []) });
          if (r === 'png') scoring.downloadCertificate(st.certName || (p && p.name) || '');
        } catch (e) { /* certificate optional */ }
      }
      return true;
    } finally { gate.busy = false; }
  }
  return gate;
}

/* ------------------------------------------------------------------ shared gate architecture (zone builders) */
/**
 * gateParts(kit, gb) — helpers used by zones/gatehouse.js and zones/exitgate.js. Local coords: +Z = outside (street).
 *   archWall(x0, x1, z, depth, top, openings[{x0, x1, spring, rise}], color)  brick wall with pointed (Mughal) arches
 *   turnstile(x, z, w)  → {update(dt, active)}      tripod turnstile (cabinet + rotating arms)
 *   barrier(x, z, len, dir) → {setOpen(bool), update(dt)}   animated boom barrier (collider lifts with the arm)
 *   chhatri(x, y, z, r)  domed kiosk crown with saffron finial   lantern(x, y, z) → PointLight (on at dusk/night)
 */
function gateParts(kit, gb) {
  const { THREE } = kit; const PAL = kit.util.PAL; const C = (h) => new THREE.Color(h);
  const lights = []; const lanternMat = kit.util.nightGlow(kit.util.stdMat({ color: 0xffe6b0, emissive: 0xffb04a, emissiveIntensity: 0.1, roughness: 0.4 }), { day: 0.1, dusk: 1.8, night: 3.0 });
  const lanternGB = new kit.util.GeoBuilder();
  function archY(x, a) { const hw = (a.x1 - a.x0) / 2, cx = (a.x0 + a.x1) / 2; const u = Math.min(1, Math.abs(x - cx) / hw); return a.spring + a.rise * Math.pow(Math.max(0, 1 - Math.pow(u, 1.7)), 0.62); }
  function archWall(x0, x1, z, depth, top, openings, color) {
    const col = color != null ? C(color) : C(0xffffff); const ops = (openings || []).slice().sort((p, q) => p.x0 - q.x0); let x = x0;
    for (const a of ops) {
      if (a.x0 > x) { gb.brick.box(a.x0 - x, top, depth, (x + a.x0) / 2, 0, z, col); kit.addCollider([x, 0, z - depth / 2], [a.x0, Math.min(top, 3.5), z + depth / 2]); }
      const n = 18, w = (a.x1 - a.x0) / n;
      for (let k = 0; k < n; k++) { const xm = a.x0 + (k + 0.5) * w; const y = archY(xm, a); gb.brick.box(w + 0.01, top - y, depth, xm, y, z, col); }
      // sandstone voussoir band + keystone, both faces
      for (let k = 0; k < n; k++) { const xa = a.x0 + k * w, xb = xa + w; const ya = archY(xa, a), yb = archY(xb, a); const ang = Math.atan2(yb - ya, w); for (const sz of [-1, 1]) gb.stone.boxC(Math.hypot(w, yb - ya) + 0.02, 0.32, 0.08, (xa + xb) / 2, (ya + yb) / 2 + 0.1, z + sz * (depth / 2 + 0.03), C(0xe2c9a0), 0, 0, ang); }
      for (const sz of [-1, 1]) { gb.stone.box(0.34, 0.5, 0.1, (a.x0 + a.x1) / 2, a.spring + a.rise - 0.05, z + sz * (depth / 2 + 0.05), C(0xd9b27a)); gb.stone.box(0.25, a.spring, 0.12, a.x0 + 0.12, 0, z + sz * (depth / 2 + 0.04), C(0xe2c9a0)); gb.stone.box(0.25, a.spring, 0.12, a.x1 - 0.12, 0, z + sz * (depth / 2 + 0.04), C(0xe2c9a0)); }
      x = a.x1;
    }
    if (x1 > x) { gb.brick.box(x1 - x, top, depth, (x + x1) / 2, 0, z, col); kit.addCollider([x, 0, z - depth / 2], [x1, Math.min(top, 3.5), z + depth / 2]); }
    for (const sz of [-1, 1]) { gb.stone.box(x1 - x0 + 0.3, 0.22, 0.2, (x0 + x1) / 2, top, z + sz * depth / 2, C(0xe8dcc4)); gb.brick.box(x1 - x0, 0.4, 0.12, (x0 + x1) / 2, 0, z + sz * (depth / 2 + 0.05), C(PAL.brickDark)); }
  }
  function chhatri(x, y, z, r) {
    gb.stone.box(r * 2.3, 0.2, r * 2.3, x, y, z, C(0xe8dcc4));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) gb.stone.cyl(0.09 * r * 2, 0.11 * r * 2, r * 1.6, x + sx * r * 0.85, y + 0.2, z + sz * r * 0.85, C(0xe8dcc4), 8);
    gb.stone.box(r * 2.2, 0.22, r * 2.2, x, y + 0.2 + r * 1.6, z, C(0xe2c9a0));
    gb.stone.sphere(r * 0.95, x, y + 0.42 + r * 1.6, z, C(0xf3ece0), 14, 0.9);
    gb.stone.cone(0.12 * r, r * 0.9, x, y + 0.42 + r * 2.4, z, C(PAL.saffron), 6); gb.stone.sphere(0.1 * r, x, y + 0.4 + r * 2.4, z, C(PAL.saffron), 8);
  }
  function lantern(x, y, z) {
    lanternGB.box(0.3, 0.45, 0.3, x, y - 0.45, z, C(0xffffff)); gb.metal.box(0.38, 0.06, 0.38, x, y, z, C(0x2b2a2e)); gb.metal.cone(0.24, 0.22, x, y + 0.06, z, C(0x2b2a2e), 4); gb.metal.box(0.36, 0.05, 0.36, x, y - 0.5, z, C(0x2b2a2e));
    gb.metal.rod([x, y + 0.28, z], [x, y + 0.6, z], 0.02, C(0x2b2a2e));
    const L = new THREE.PointLight(0xffc27a, 0, 9, 1.8); L.position.copy(kit.toWorld([x, y - 0.25, z])); kit.group.parent ? kit.group.parent.add(L) : kit.group.add(L); lights.push(L); return L;
  }
  function turnstile(x, z, w, sideSign) {
    const T = THREE; const g = new T.Group(); g.position.set(x, 0, z); kit.group.add(g);
    const cab = new kit.util.GeoBuilder(); cab.box(0.34, 1.0, 1.1, 0, 0, 0, C(0xb8bcc2)); cab.box(0.38, 0.05, 1.14, 0, 1.0, 0, C(0x2b2a2e)); cab.box(0.06, 0.12, 0.2, sideSign * 0.18, 0.86, 0.3, C(0x22c55e));
    const cm = cab.mesh(kit.util.vc('metal', { roughness: 0.35 })); g.add(cm);
    const hub = new T.Group(); hub.position.set(sideSign * 0.2, 0.92, 0); hub.rotation.z = sideSign * -0.62; g.add(hub);
    const armGeo = new T.CylinderGeometry(0.025, 0.025, w * 0.48, 8); armGeo.translate(0, w * 0.24, 0); const armMat = kit.util.vc('metal', { roughness: 0.2 });
    for (let k = 0; k < 3; k++) { const a = new T.Mesh(armGeo, armMat); a.rotation.x = k * Math.PI * 2 / 3; a.castShadow = true; hub.add(a); }
    kit.addCollider([x - 0.17, 0, z - 0.55], [x + 0.17, 1.05, z + 0.55]);
    let spin = 0, target = 0;
    return { group: g, push() { target += Math.PI * 2 / 3; }, update(dt) { if (spin < target) { spin = Math.min(target, spin + dt * 4); hub.rotation.x = spin; } } };
  }
  function barrier(x, z, len, dir) {
    const T = THREE; const post = new kit.util.GeoBuilder(); post.box(0.45, 1.05, 0.45, x, 0, z, C(0xe8b23a)); post.box(0.5, 0.06, 0.5, x, 1.05, z, C(0x2b2a2e)); post.box(0.3, 0.3, 0.3, x - dir * 0.3, 0.75, z, C(0x2b2a2e));
    kit.group.add(post.mesh(kit.util.vc('plastic', { roughness: 0.4 })));
    const pivot = new T.Group(); pivot.position.set(x, 0.95, z); kit.group.add(pivot);
    const arm = new kit.util.GeoBuilder(); const segs = Math.round(len / 0.5);
    for (let k = 0; k < segs; k++) arm.box(0.5, 0.11, 0.08, dir * (0.25 + k * 0.5 + 0.2), -0.055, 0, C(k % 2 ? 0xd62828 : 0xf4f1e8));
    arm.box(0.1, 0.5, 0.06, dir * (len - 0.2), -0.55, 0, C(0x9a9ea3));
    const am = arm.mesh(kit.util.vc('plastic', { roughness: 0.35 })); pivot.add(am);
    const col = kit.addCollider([Math.min(x, x + dir * len), 0, z - 0.1], [Math.max(x, x + dir * len), 1.05, z + 0.1]);
    const boxes = Array.isArray(col) ? col : [col]; const y0 = boxes.map((b) => [b.min.y, b.max.y]);
    let ang = 0, open = false; kit.addCollider([x - 0.25, 0, z - 0.25], [x + 0.25, 1.05, z + 0.25]);
    return {
      setOpen(v) { open = !!v; },
      get open() { return open; },
      update(dt) {
        const tgt = open ? Math.PI / 2 * 0.95 : 0; const sp = kit.util.motionOK() ? 1.4 : 10; ang += Math.max(-sp * dt, Math.min(sp * dt, tgt - ang)); pivot.rotation.z = dir * ang;
        boxes.forEach((b, i) => { if (ang > 0.4) { b.min.y = 50; b.max.y = 51; } else { b.min.y = y0[i][0]; b.max.y = y0[i][1]; } });
      },
    };
  }
  function finish() { const m = lanternGB.mesh(lanternMat, { cast: false }); if (m) kit.group.add(m); }
  function setNight(tod) { for (const L of lights) L.intensity = tod === 'night' ? 6 : tod === 'dusk' ? 3 : 0; }
  return { archWall, chhatri, lantern, turnstile, barrier, finish, setNight, lights };
}

/** World position → zone-local coordinates (group may be rotated). */
function toLocal(kit, p, out) { out = out || new kit.THREE.Vector3(); out.copy(p); return kit.group.worldToLocal(out); }

module.exports = { createGateFlow, gateParts, toLocal, ROLES, cleanName, passNo };
