'use strict';
/**
 * Fauna interaction UI (V2 WS5.4, owner B6): E near an animal opens a radial menu — Feed / Pet / Info / Ride (horses).
 *  · Feed: species-appropriate foods only; the animal approaches according to trust; the satiety model refuses gently.
 *  · Pet: hold the left mouse button on the animal (hand cursor, ray-cast to the skinned body); or hold the on-screen
 *    "Stroke gently" button (keyboard/touch accessible). Reactions: lean in, tail wag, purr, eyes closing, hearts; shy
 *    animals may walk away; watch-only species refuse politely. Every reaction is also given as text (aria-live).
 *  · Info: species card (facts marked "to be verified" until B1 reviews them), trust & satiety meters.
 * createInteractUI(sim, fauna) → { open(animal), close(), petMode, dispose() }
 */
const { h } = require('../ui/dom.js');

const CSS = `
.fauna-radial{position:fixed;left:50%;top:50%;width:300px;height:300px;margin:-150px 0 0 -150px;z-index:60;pointer-events:none;font:14px system-ui,sans-serif}
.fauna-radial .ring{position:absolute;inset:40px;border-radius:50%;background:radial-gradient(circle,rgba(15,23,42,.25),rgba(15,23,42,.7));border:1px solid rgba(248,250,252,.25);backdrop-filter:blur(3px)}
.fauna-radial .ttl{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);text-align:center;color:#f8fafc;width:120px;pointer-events:none;text-shadow:0 1px 2px #000}
.fauna-radial .ttl b{display:block;font-size:13px}.fauna-radial .ttl small{opacity:.8;font-size:11px}
.fauna-radial button{position:absolute;width:86px;height:56px;margin:-28px 0 0 -43px;border-radius:14px;border:1px solid rgba(248,250,252,.35);background:rgba(30,41,59,.92);color:#f8fafc;cursor:pointer;pointer-events:auto;font:600 13px system-ui;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px}
.fauna-radial button:hover,.fauna-radial button:focus-visible{background:rgba(217,119,6,.95);outline:2px solid #fde68a}
.fauna-radial button[disabled]{opacity:.45;cursor:not-allowed}
.fauna-radial button .k{font-size:10px;opacity:.75}
.fauna-sub{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:61;display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:90vw}
.fauna-sub button{border-radius:12px;border:1px solid rgba(248,250,252,.35);background:rgba(30,41,59,.94);color:#f8fafc;padding:8px 12px;font:600 13px system-ui;cursor:pointer}
.fauna-sub button:hover,.fauna-sub button:focus-visible{background:rgba(217,119,6,.95)}
.fauna-msg{position:fixed;left:50%;bottom:112px;transform:translateX(-50%);z-index:61;background:rgba(15,23,42,.88);color:#f8fafc;padding:8px 14px;border-radius:12px;font:14px system-ui;max-width:min(560px,90vw);text-align:center;pointer-events:none;transition:opacity .4s}
.fauna-card{position:fixed;right:18px;top:80px;width:min(340px,86vw);z-index:61;background:rgba(15,23,42,.95);color:#f8fafc;border-radius:16px;padding:14px 16px;border:1px solid rgba(248,250,252,.2);font:13px/1.45 system-ui;box-shadow:0 8px 30px rgba(0,0,0,.4)}
.fauna-card h3{margin:0 0 2px;font-size:16px}.fauna-card i{opacity:.75}.fauna-card .badge{display:inline-block;font-size:10px;padding:1px 6px;border-radius:8px;background:#92400e;margin-left:6px;vertical-align:middle}
.fauna-card .meter{height:6px;border-radius:3px;background:rgba(248,250,252,.15);margin:3px 0 8px;overflow:hidden}.fauna-card .meter span{display:block;height:100%;background:#f59e0b}
.fauna-card button{margin-top:6px;border-radius:10px;border:1px solid rgba(248,250,252,.3);background:#334155;color:#fff;padding:5px 10px;cursor:pointer}
.fauna-heart{position:fixed;z-index:59;pointer-events:none;font-size:20px;animation:faunaHeart 1.4s ease-out forwards}
@keyframes faunaHeart{from{transform:translate(-50%,-50%) scale(.6);opacity:0}20%{opacity:1}to{transform:translate(-50%,-180%) scale(1.15);opacity:0}}
.fauna-ride{position:fixed;left:50%;top:72px;transform:translateX(-50%);z-index:55;background:rgba(15,23,42,.85);color:#f8fafc;padding:6px 14px;border-radius:12px;font:13px system-ui;display:flex;gap:12px;align-items:center}
.fauna-ride b{color:#fbbf24}
@media (prefers-reduced-motion: reduce){.fauna-heart{animation-duration:.01s}}
`;

function createInteractUI(sim, fauna) {
  let style = null;
  if (typeof document !== 'undefined') { style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style); }
  const live = h('div', { class: 'fauna-msg', role: 'status', 'aria-live': 'polite', style: { opacity: 0 } }); document.body.appendChild(live);
  let msgTimer = 0;
  function say(text, ms = 3600) { live.textContent = text; live.style.opacity = 1; clearTimeout(msgTimer); msgTimer = setTimeout(() => { live.style.opacity = 0; }, ms); }
  let radial = null, sub = null, card = null, current = null;
  const st = { petMode: null, holding: false, mouse: { x: 0, y: 0 }, heartT: 0, lastMsg: '' };

  function freeCursor() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }
  function clear() { for (const el of [radial, sub]) if (el && el.parentNode) el.parentNode.removeChild(el); radial = sub = null; }
  function close() { clear(); current = null; endPet(); fauna._uiOpen = false; }
  function closeCard() { if (card && card.parentNode) card.parentNode.removeChild(card); card = null; }

  function open(an) {
    if (!an) return;
    close(); current = an; fauna._uiOpen = true; freeCursor();
    const sp = an.spec; const rideable = !!sp.ride;
    const touch = fauna.touchRule(an);
    const items = [
      ['feed', '🥕', 'Feed', '1', sp.foods.length > 0],
      ['pet', '✋', touch === 'watch' ? 'Watch' : 'Pet', '2', true],
      ['info', 'ℹ️', 'Info', '3', true],
      ['ride', '🐎', 'Ride', '4', rideable],
    ];
    radial = h('div', { class: 'fauna-radial', role: 'menu', 'aria-label': 'Interact with ' + sp.name },
      h('div', { class: 'ring' }), h('div', { class: 'ttl' }, h('b', null, an.name || sp.name), h('small', null, sp.name !== (an.name || sp.name) ? sp.name : 'Esc to close')));
    items.forEach(([id, icon, label, key, ok], i) => {
      const a = -Math.PI / 2 + (i / items.length) * Math.PI * 2;
      const b = h('button', { type: 'button', role: 'menuitem', disabled: !ok, style: { left: (150 + Math.cos(a) * 105) + 'px', top: (150 + Math.sin(a) * 105) + 'px' }, onclick: () => choose(id), title: ok ? label : label + ' is not available for this animal' }, h('span', null, icon + ' ' + label), h('span', { class: 'k' }, '[' + key + ']'));
      radial.appendChild(b);
    });
    document.body.appendChild(radial);
    const first = radial.querySelector('button:not([disabled])'); if (first) first.focus();
  }

  function choose(id) {
    const an = current; if (!an) return;
    if (id === 'feed') {
      clear(); fauna._uiOpen = true;
      sub = h('div', { class: 'fauna-sub', role: 'group', 'aria-label': 'Choose a food' });
      an.spec.foods.forEach((f, i) => { const F = fauna.foods[f]; sub.appendChild(h('button', { type: 'button', onclick: () => { const r = fauna.interact(an, 'feed', { food: f }); say(r.message); close(); } }, (F ? F.icon + ' ' + F.name : f) + ` [${i + 1}]`)); });
      sub.appendChild(h('button', { type: 'button', onclick: close }, 'Cancel [Esc]'));
      document.body.appendChild(sub); const b = sub.querySelector('button'); if (b) b.focus();
    } else if (id === 'pet') startPet(an);
    else if (id === 'info') { showCard(an); close(); }
    else if (id === 'ride') { const r = fauna.interact(an, 'ride'); say(r.message, 5200); close(); }
  }

  function showCard(an) {
    closeCard(); const sp = an.spec; const b = an.brain && an.brain.b;
    const meter = (label, v) => [h('div', null, `${label}: ${Math.round(v * 100)}%`), h('div', { class: 'meter', role: 'meter', 'aria-valuenow': Math.round(v * 100), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label }, h('span', { style: { width: Math.round(v * 100) + '%' } }))];
    const foods = sp.foods.map((f) => (fauna.foods[f] ? fauna.foods[f].name : f)).join(', ');
    card = h('div', { class: 'fauna-card', role: 'dialog', 'aria-label': sp.name + ' information' },
      h('h3', null, (an.name ? an.name + ' — ' : '') + sp.name, sp.info.verify ? h('span', { class: 'badge', title: 'Facts on this card are queued for expert verification' }, 'to be verified') : null),
      h('i', null, sp.info.latin), h('p', null, sp.info.text),
      b ? meter('Trust', b.trust) : null, b ? meter('Full (satiety)', b.satiety) : null,
      h('p', null, sp.foods.length ? 'Suitable foods here: ' + foods + '.' : 'Please do not feed this animal.'),
      h('p', null, { yes: 'Gentle petting is welcome.', trust: 'Shy: it needs to trust you before it can be touched.', watch: 'Watch-only: please admire from a distance.' }[sp.touch] || ''),
      h('small', null, 'Animals here are simulated. Sounds are synthesised approximations.'),
      h('div', null, h('button', { type: 'button', onclick: closeCard }, 'Close')));
    document.body.appendChild(card);
  }

  /* ---- petting */
  const canvas = () => document.getElementById('scene');
  function startPet(an) {
    clear(); fauna._uiOpen = true; freeCursor();
    st.petMode = an; const c = canvas(); if (c) c.style.cursor = 'grab';
    sub = h('div', { class: 'fauna-sub', role: 'group', 'aria-label': 'Petting' });
    const hold = h('button', { type: 'button', 'aria-label': 'Hold to stroke ' + an.spec.name + ' gently' }, '✋ Hold to stroke gently');
    const on = (e) => { e.preventDefault(); st.holding = 'button'; }; const off = () => { if (st.holding === 'button') st.holding = false; };
    hold.addEventListener('pointerdown', on); hold.addEventListener('pointerup', off); hold.addEventListener('pointerleave', off);
    hold.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); st.holding = 'button'; } });
    hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') st.holding = false; });
    sub.appendChild(hold); sub.appendChild(h('button', { type: 'button', onclick: close }, 'Done [Esc]'));
    document.body.appendChild(sub);
    say(fauna.touchRule(an) === 'watch' ? an.spec.name + ' is watch-only. Enjoy watching it from here.' : 'Hold the left mouse button on ' + (an.name || 'the animal') + ' to stroke it gently.', 4200);
  }
  function endPet() { st.petMode = null; st.holding = false; const c = canvas(); if (c) c.style.cursor = ''; }
  const onDown = (e) => {
    if (!st.petMode || e.button !== 0) return;
    if (e.target && e.target.id === 'scene') { e.stopPropagation(); e.preventDefault(); st.holding = 'mouse'; st.mouse.x = e.clientX; st.mouse.y = e.clientY; const c = canvas(); if (c) c.style.cursor = 'grabbing'; }
  };
  const onMove = (e) => { st.mouse.x = e.clientX; st.mouse.y = e.clientY; if (st.petMode && st.holding === 'mouse') e.stopPropagation(); };
  const onUp = () => { if (st.holding === 'mouse') { st.holding = false; const c = canvas(); if (c) c.style.cursor = st.petMode ? 'grab' : ''; } };
  const onKey = (e) => {
    if (!current && !st.petMode) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (radial && /^[1-4]$/.test(e.key)) { e.stopPropagation(); choose(['feed', 'pet', 'info', 'ride'][+e.key - 1]); return; }
    if (sub && !st.petMode && /^[1-9]$/.test(e.key)) { const b = sub.querySelectorAll('button')[+e.key - 1]; if (b) { e.stopPropagation(); b.click(); } }
  };
  window.addEventListener('mousedown', onDown, true); window.addEventListener('mousemove', onMove, true); window.addEventListener('mouseup', onUp, true); window.addEventListener('keydown', onKey, true);

  /** Per-frame: petting ticks (ray-cast while the mouse is held), hearts, feedback. */
  function update(dt) {
    const an = st.petMode; if (!an) return;
    if (!st.holding) return;
    let hit = st.holding === 'button';
    if (!hit) hit = fauna.rayHit(an, st.mouse.x, st.mouse.y);
    if (!hit) return;
    const r = fauna.interact(an, 'pet', { dt });
    if (r.message && r.message !== st.lastMsg) { say(r.message); st.lastMsg = r.message; }
    st.heartT -= dt;
    if (r.ok && st.heartT <= 0) { st.heartT = 0.55; const p = st.holding === 'mouse' ? st.mouse : fauna.screenPos(an); if (p) heart(p.x, p.y - 10, r.reaction === 'purr' ? '💛' : '💗'); }
    if (!r.ok && r.reaction === 'walkAway') { endPet(); clear(); fauna._uiOpen = false; }
  }
  function heart(x, y, ch) {
    if (sim.settings && sim.settings.reducedMotion) return;
    const el = h('div', { class: 'fauna-heart', 'aria-hidden': 'true', style: { left: x + (Math.random() - 0.5) * 30 + 'px', top: y + 'px' } }, ch);
    document.body.appendChild(el); setTimeout(() => el.remove(), 1500);
  }

  /* ---- riding HUD */
  let rideEl = null;
  function rideHud(on, info) {
    if (!on) { if (rideEl) rideEl.remove(); rideEl = null; return; }
    if (!rideEl) { rideEl = h('div', { class: 'fauna-ride', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(rideEl); }
    rideEl.innerHTML = `🐎 <span>${info.name}</span> · gait <b>${info.gait}</b>${info.req !== info.gait ? ' → ' + info.req : ''} · <span>W/S gait · A/D steer · E dismount</span> · calm assist ${info.calm ? 'on' : 'off'} (C)`;
  }

  return {
    open, close, say, update, rideHud, showCard, get petMode() { return st.petMode; }, get isOpen() { return !!(radial || sub); },
    _hold(v) { st.holding = v ? 'button' : false; }, startPet,
    dispose() { close(); closeCard(); rideHud(false); live.remove(); if (style) style.remove(); window.removeEventListener('mousedown', onDown, true); window.removeEventListener('mousemove', onMove, true); window.removeEventListener('mouseup', onUp, true); window.removeEventListener('keydown', onKey, true); },
  };
}

module.exports = { createInteractUI };
