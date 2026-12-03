'use strict';
/**
 * Activity & Wellbeing Pavilion (B4, WS3.3) — zone 'pavilion'. Local coords, entrance toward +Z (the campus centre).
 * An open timber-and-brick pavilion around a garden court with four working 60–120 s activities, each ending with a
 * short, evidence-graded "why this might help" note and an 'activity:done' {id, zone, seconds} bus event (missions,
 * wellbeing points — never diagnoses):
 *   • Art studio — paint on a canvas (the finished painting appears on the easel in the world)
 *   • Gardening plot — sow, water three times, watch the seedlings grow and bloom
 *   • Chess — play White against a simple, gentle AI (simplified rules: no castling / en passant)
 *   • Yoga & breathing lawn — a 60 s paced-breathing session led by an instructor
 * People here (visitors, patients and staff) do ordinary things — painting, gardening, playing chess, stretching —
 * shown with dignity: no labels, no caricature.
 */

/* ------------------------------------------------------------------ evidence-graded notes (A1 wording: modest / mixed) */
const WHY = {
  art: { claim: 'Art-making can lift mood for some people in the short term and gives a sense of absorption and accomplishment.', grade: 'Evidence: modest & mixed — small studies, varied methods. Not a treatment on its own.' },
  garden: { claim: 'Gardening combines light activity, time outdoors and a sense of care; studies link it with small improvements in mood and stress.', grade: 'Evidence: modest — mostly observational and small trials.' },
  chess: { claim: 'Absorbing games offer social contact and a break from rumination; claims that chess “boosts IQ” are not supported.', grade: 'Evidence: mixed — benefits are mainly social and recreational.' },
  breath: { claim: 'Slow paced breathing (about 6 breaths a minute) can reduce felt stress in the moment for many people.', grade: 'Evidence: modest — short-term effects; mixed for lasting change. Stop if you feel dizzy.' },
  tea: { claim: 'A brief mindful pause — noticing warmth, aroma and taste — is a simple attention exercise that some people find calming.', grade: 'Evidence: mixed — mindfulness research shows small-to-moderate effects with wide variation.' },
};
function factNote(sim, key) {
  const w = WHY[key] || WHY.breath;
  // prefer a verified fact from src/data/facts.json when B1 has added one for this activity
  const facts = (sim && sim.data && sim.data.facts) || null; const ids = { art: 'F-ART', garden: 'F-GARDEN', chess: 'F-CHESS', breath: 'F-BREATH', tea: 'F-MINDFUL' };
  if (Array.isArray(facts)) { const f = facts.find((x) => x && x.id && x.id.indexOf(ids[key]) === 0); if (f) return { claim: f.claim, grade: `Evidence: ${f.confidence || 'n/a'} · replication: ${f.replication || 'n/a'}${f.caveat ? ' — ' + f.caveat : ''}` }; }
  return w;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function noteHTML(sim, key) { const n = factNote(sim, key); return `<div class="note" style="margin-top:.6em;padding:.5em .7em;border-left:3px solid #0f766e;background:rgba(15,118,110,.08)"><b>Why this might help.</b> ${esc(n.claim)}<br><small>${esc(n.grade)}</small></div>`; }
function done(sim, id, zone, seconds, extra) { try { sim.bus.emit('activity:done', Object.assign({ id, zone, seconds: Math.round(seconds || 0) }, extra || {})); } catch (e) { /* ignore */ } }

/* ------------------------------------------------------------------ breathing pacer (shared with the café) */
function breathingPacer(sim, o = {}) {
  const ui = sim.services && sim.services.ui; if (!ui || !ui.modal || typeof document === 'undefined') { done(sim, o.id || 'breath', o.zone, 60); return Promise.resolve(true); }
  const total = o.seconds || 60, inhale = o.inhale || 4, exhale = o.exhale || 6, cyc = inhale + exhale;
  const reduced = !!(sim.settings && (sim.settings.reducedMotion || sim.settings.photosafe));
  const body = document.createElement('div');
  body.innerHTML = `<p>${esc(o.intro || 'Sit comfortably. Breathe in as the circle grows, out as it shrinks. You can stop at any time.')}</p>
    <div style="display:flex;justify-content:center;align-items:center;height:220px"><div data-c style="width:90px;height:90px;border-radius:50%;background:radial-gradient(circle at 40% 35%,#99f6e4,#0f766e);box-shadow:0 0 40px rgba(20,184,166,.45);transition:${reduced ? 'none' : 'width .25s linear,height .25s linear'}"></div></div>
    <p style="text-align:center;font-size:1.3em;margin:.2em 0" data-p aria-live="polite">Get ready…</p><p style="text-align:center" class="note" data-t></p>`;
  const c = body.querySelector('[data-c]'), pl = body.querySelector('[data-p]'), tl = body.querySelector('[data-t]');
  let t0 = 0, timer = null, finished = false, closeFn = null;
  const cues = o.cues || [];
  const tick = () => {
    const t = (performance.now() - t0) / 1000; const left = Math.max(0, total - t); tl.textContent = `${Math.ceil(left)} s left`;
    const u = t % cyc; const phaseIn = u < inhale; const k = phaseIn ? u / inhale : 1 - (u - inhale) / exhale;
    const s = reduced ? 140 : 90 + 110 * k; c.style.width = c.style.height = s + 'px';
    pl.textContent = phaseIn ? `Breathe in… ${Math.ceil(inhale - u)}` : `Breathe out… ${Math.ceil(cyc - u)}`;
    const cue = cues.find((q) => !q.said && t >= q.at); if (cue) { cue.said = true; if (o.onCue) o.onCue(cue.text); }
    if (left <= 0 && !finished) { finished = true; clearInterval(timer); pl.textContent = 'Well done. Notice how you feel now.'; tl.innerHTML = noteHTML(sim, o.why || 'breath'); done(sim, o.id || 'breath', o.zone, total); }
  };
  return ui.modal({ title: o.title || '🌬️ Paced breathing (60 s)', body, onMount: (box, close) => { closeFn = close; t0 = performance.now(); timer = setInterval(tick, 200); tick(); }, actions: [{ label: 'Finish', value: true }] })
    .then((v) => { clearInterval(timer); void closeFn; return finished || v; });
}

/* ------------------------------------------------------------------ chess (simplified, gentle AI) */
const VAL = { p: 1, n: 3, b: 3.2, r: 5, q: 9, k: 0 };
function chessStart() { const r = 'rnbqkbnr'; const b = []; for (let i = 0; i < 64; i++) b.push(null); for (let x = 0; x < 8; x++) { b[x] = 'b' + r[x]; b[8 + x] = 'bp'; b[48 + x] = 'wp'; b[56 + x] = 'w' + r[x]; } return b; }
function chessMoves(b, side, legalOnly = true) {
  const out = []; const opp = side === 'w' ? 'b' : 'w';
  const push = (f, t) => out.push([f, t]);
  for (let i = 0; i < 64; i++) {
    const p = b[i]; if (!p || p[0] !== side) continue; const x = i % 8, y = i >> 3, k = p[1];
    const ray = (dx, dy, slide) => { let cx = x + dx, cy = y + dy; while (cx >= 0 && cx < 8 && cy >= 0 && cy < 8) { const j = cy * 8 + cx; if (!b[j]) push(i, j); else { if (b[j][0] === opp) push(i, j); break; } if (!slide) break; cx += dx; cy += dy; } };
    if (k === 'p') { const d = side === 'w' ? -1 : 1, sy = side === 'w' ? 6 : 1; const f = (y + d) * 8 + x; if (y + d >= 0 && y + d < 8 && !b[f]) { push(i, f); if (y === sy && !b[(y + 2 * d) * 8 + x]) push(i, (y + 2 * d) * 8 + x); } for (const dx of [-1, 1]) { const cx = x + dx, cy = y + d; if (cx >= 0 && cx < 8 && cy >= 0 && cy < 8) { const j = cy * 8 + cx; if (b[j] && b[j][0] === opp) push(i, j); } } }
    else if (k === 'n') for (const [dx, dy] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) ray(dx, dy, false);
    else if (k === 'k') for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (dx || dy) ray(dx, dy, false); }
    else { const dirs = k === 'b' ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : k === 'r' ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]; for (const [dx, dy] of dirs) ray(dx, dy, true); }
  }
  return legalOnly ? out.filter(([f, t]) => !inCheck(applyMove(b, f, t), side)) : out;
}
function applyMove(b, f, t) { const n = b.slice(); n[t] = n[f]; n[f] = null; if (n[t] && n[t][1] === 'p' && (t < 8 || t >= 56)) n[t] = n[t][0] + 'q'; return n; }
function inCheck(b, side) { const k = b.indexOf(side + 'k'); if (k < 0) return true; return chessMoves(b, side === 'w' ? 'b' : 'w', false).some((m) => m[1] === k); }
function material(b) { let s = 0; for (const p of b) if (p) s += (p[0] === 'b' ? 1 : -1) * VAL[p[1]]; return s; }
/** Gentle AI for Black: 1-ply material + a little centre preference and noise (so it is beatable). */
function chessAI(b, rnd) {
  const ms = chessMoves(b, 'b'); if (!ms.length) return null; let best = null, bs = -1e9;
  for (const [f, t] of ms) { const n = applyMove(b, f, t); let s = material(n); const x = t % 8, y = t >> 3; s += 0.15 * (3.5 - Math.abs(3.5 - x)) * 0.2 + 0.1 * (3.5 - Math.abs(3.5 - y)) * 0.2; if (inCheck(n, 'w')) s += 0.3; s += (rnd() - 0.5) * 0.9; if (s > bs) { bs = s; best = [f, t]; } }
  return best;
}
function playChess(sim, o = {}) {
  const ui = sim.services && sim.services.ui; if (!ui || !ui.modal || typeof document === 'undefined') return Promise.resolve(false);
  let b = chessStart(); let sel = -1, moves = 0, over = false; const t0 = performance.now(); let seed = 1234567; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const GL = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' };
  const body = document.createElement('div');
  body.innerHTML = '<p>You play <b>White</b>. Click a piece, then a square. Simplified rules (no castling or en passant). Play as long as you like — around 8 moves completes the activity.</p><div data-b role="grid" aria-label="Chess board" style="display:grid;grid-template-columns:repeat(8,38px);grid-template-rows:repeat(8,38px);width:304px;margin:.4em auto;border:3px solid #5b3a22"></div><p data-s style="text-align:center" aria-live="polite">Your move.</p>';
  const grid = body.querySelector('[data-b]'), st = body.querySelector('[data-s]');
  const render = () => {
    grid.innerHTML = ''; const legal = sel >= 0 ? chessMoves(b, 'w').filter((m) => m[0] === sel).map((m) => m[1]) : [];
    for (let i = 0; i < 64; i++) { const x = i % 8, y = i >> 3; const cell = document.createElement('button'); cell.type = 'button'; cell.setAttribute('aria-label', 'abcdefgh'[x] + (8 - y) + (b[i] ? ' ' + b[i] : ''));
      cell.style.cssText = `width:38px;height:38px;border:0;padding:0;font-size:28px;line-height:38px;cursor:pointer;background:${(x + y) % 2 ? '#b58863' : '#f0d9b5'};color:${b[i] && b[i][0] === 'w' ? '#fff' : '#111'};text-shadow:${b[i] && b[i][0] === 'w' ? '0 0 2px #000,0 0 1px #000' : 'none'};${i === sel ? 'outline:3px solid #0f766e;outline-offset:-3px;' : ''}${legal.includes(i) ? 'box-shadow:inset 0 0 0 4px rgba(15,118,110,.6);' : ''}`;
      cell.textContent = b[i] ? GL[b[i]] : ''; cell.onclick = () => click(i); grid.appendChild(cell); }
  };
  const end = (msg) => { over = true; st.innerHTML = esc(msg) + noteHTML(sim, 'chess'); done(sim, o.id || 'pavilion:chess', o.zone || 'pavilion', (performance.now() - t0) / 1000, { moves }); };
  const click = (i) => {
    if (over) return;
    if (sel < 0 || (b[i] && b[i][0] === 'w')) { sel = b[i] && b[i][0] === 'w' ? i : -1; render(); return; }
    const ok = chessMoves(b, 'w').some((m) => m[0] === sel && m[1] === i); if (!ok) { sel = -1; render(); return; }
    b = applyMove(b, sel, i); sel = -1; moves++; render();
    const bm = chessMoves(b, 'b'); if (!bm.length) { end(inCheck(b, 'b') ? 'Checkmate — well played!' : 'Stalemate — a draw.'); return; }
    st.textContent = 'Thinking…';
    setTimeout(() => { const m = chessAI(b, rnd); if (m) b = applyMove(b, m[0], m[1]); render(); const wm = chessMoves(b, 'w'); if (!wm.length) { end(inCheck(b, 'w') ? 'Checkmate — the AI wins this one. Good game!' : 'Stalemate — a draw.'); return; } st.textContent = inCheck(b, 'w') ? 'Check! Your move.' : 'Your move.'; if (moves === 8 && !over) { st.innerHTML = 'Nice game so far — the activity is complete; keep playing if you like.' + noteHTML(sim, 'chess'); done(sim, o.id || 'pavilion:chess', o.zone || 'pavilion', (performance.now() - t0) / 1000, { moves }); } }, 350);
  };
  render();
  return ui.modal({ title: '♟️ Chess in the pavilion', body, actions: [{ label: 'Close', value: true }] }).then(() => moves);
}

/* ------------------------------------------------------------------ painting */
function paint(sim, o = {}) {
  const ui = sim.services && sim.services.ui; if (!ui || !ui.modal || typeof document === 'undefined') return Promise.resolve(null);
  const W = 480, H = 320; const body = document.createElement('div'); const t0 = performance.now();
  body.innerHTML = `<p>Paint whatever you like — there is no right or wrong. Your finished canvas will hang on the easel.</p>
    <canvas width="${W}" height="${H}" data-c style="width:100%;max-width:${W}px;touch-action:none;border:6px solid #5b3a22;background:#f7f1e3;cursor:crosshair;display:block;margin:auto" aria-label="Painting canvas"></canvas>
    <div data-pal style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:.5em 0"></div>
    <label style="display:block;text-align:center">Brush <input type="range" min="2" max="40" value="12" data-sz></label><div data-n></div>`;
  const cnv = body.querySelector('[data-c]'), g = cnv.getContext('2d'); g.fillStyle = '#f7f1e3'; g.fillRect(0, 0, W, H);
  let col = '#26346b', down = false, last = null, strokes = 0; const sz = body.querySelector('[data-sz]');
  for (const c of ['#26346b', '#8f1d2c', '#e39b2d', '#0f766e', '#6f8f45', '#f3c6d0', '#4a2f1d', '#ffffff', '#111111', '#7dd3fc']) { const bt = document.createElement('button'); bt.type = 'button'; bt.setAttribute('aria-label', 'colour ' + c); bt.style.cssText = `width:28px;height:28px;border-radius:50%;border:2px solid #333;background:${c};cursor:pointer`; bt.onclick = () => { col = c; }; body.querySelector('[data-pal]').appendChild(bt); }
  const pos = (e) => { const r = cnv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  cnv.addEventListener('pointerdown', (e) => { down = true; last = pos(e); strokes++; cnv.setPointerCapture(e.pointerId); });
  cnv.addEventListener('pointermove', (e) => { if (!down) return; const p = pos(e); g.strokeStyle = col; g.lineWidth = +sz.value; g.lineCap = 'round'; g.globalAlpha = 0.85; g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); g.globalAlpha = 1; last = p; });
  cnv.addEventListener('pointerup', () => { down = false; });
  return ui.modal({ title: '🎨 Art studio', body, actions: [{ label: 'Clear', value: 'clear' }, { label: 'Hang it on the easel', value: 'done' }] }).then((v) => {
    if (v === 'clear') return paint(sim, o);
    if (v !== 'done') return null;
    done(sim, o.id || 'pavilion:art', o.zone || 'pavilion', (performance.now() - t0) / 1000, { strokes });
    ui.modal({ title: '🎨 Your painting is on the easel', body: noteHTML(sim, 'art'), actions: [{ label: 'Close', value: null }] });
    return cnv;
  });
}

/* ------------------------------------------------------------------ zone */
const id = 'pavilion';
function build(kit) {
  const { THREE, sim } = kit; const U = kit.util; const PAL = U.PAL; const GB = U.GeoBuilder; const C = (h) => new THREE.Color(h);
  const g = kit.group, D = kit.detail; const updaters = []; const rng = kit.rng;
  const gb = { brick: new GB(), wood: new GB({ uvScale: 0.8 }), stone: new GB({ uvScale: 0.5 }), deck: new GB({ uvScale: 0.4 }), grass: new GB({ uvScale: 0.3 }), soil: new GB({ uvScale: 0.5 }), fabric: new GB({ uvScale: 0.5 }), metal: new GB(), terr: new GB({ uvScale: 0.25 }) };
  const HS = 25;
  const lab = (text, x, y, z, ry, o) => { const m = kit.label3d(text, Object.assign({ size: 0.22, maxWidth: 4 }, o || {})); m.position.set(x, y, z); m.rotation.y = ry || 0; D.add(m); return m; };
  // ground: garden court + brick paths
  gb.grass.box(HS * 2, 0.06, HS * 2, 0, -0.04, 0, C(0x7a9a4e));
  gb.terr.box(4, 0.05, HS * 2, 0, -0.02, 0, C(0xe8d8c0)); gb.terr.box(HS * 2 - 6, 0.05, 4, 0, -0.02, 0, C(0xe8d8c0));
  // the pavilion: an open timber roof on brick piers along the back (−Z) with three bays: art studio, chess, music corner
  const PZ0 = -22, PZ1 = -9, PX = 20, PH = 4.2;
  gb.terr.box(PX * 2, 0.3, PZ1 - PZ0, 0, 0, (PZ0 + PZ1) / 2, C(0xd8cbb4)); kit.addCollider([-PX, 0, PZ0], [PX, 0.3, PZ1]);
  gb.brick.box(PX * 2, PH, 0.5, 0, 0.3, PZ0, C(0xffffff)); kit.addCollider([-PX, 0, PZ0 - 0.3], [PX, 3.5, PZ0 + 0.3]);
  for (let x = -PX; x <= PX + 0.01; x += 5) { gb.brick.box(0.7, PH, 0.7, x, 0.3, PZ1, C(0xffffff)); kit.addCollider([x - 0.35, 0, PZ1 - 0.35], [x + 0.35, 3.5, PZ1 + 0.35]); gb.wood.boxC(0.25, 0.3, PZ1 - PZ0 + 2, x, PH + 0.6, (PZ0 + PZ1) / 2 + 0.5, C(PAL.woodDark), -0.12, 0, 0); }
  for (let k = 0; k < 9; k++) gb.wood.boxC(PX * 2 + 1.4, 0.08, 1.7, 0, PH + 0.45 + k * 0.2, PZ1 + 1 - k * 1.65, C(k % 2 ? 0xb0603f : 0x9a5232), -0.12, 0, 0);
  gb.brick.box(PX * 2 + 1, 0.5, 0.3, 0, PH + 0.3, PZ1 + 0.2, C(PAL.brickDark));
  for (const sx of [-1, 1]) { gb.brick.box(0.5, PH, PZ1 - PZ0, sx * PX, 0.3, (PZ0 + PZ1) / 2, C(0xffffff)); kit.addCollider([sx * PX - 0.3, 0, PZ0], [sx * PX + 0.3, 3.5, PZ1]); }
  for (let k = 0; k < 4; k++) gb.fabric.quad([-PX + 2 + k * 10, 2.6, PZ0 + 0.27], [-PX + 6 + k * 10, 2.6, PZ0 + 0.27], [-PX + 6 + k * 10, 3.9, PZ0 + 0.27], [-PX + 2 + k * 10, 3.9, PZ0 + 0.27], C([PAL.saffron, PAL.teal, PAL.crimson, PAL.indigo][k]));
  lab('Activity & Wellbeing Pavilion\nسرگرمی پویلین · Art · Chess · Garden · Breathing', 0, PH + 1.6, PZ1 + 0.4, 0, { size: 0.36, maxWidth: 9, bg: 'rgba(15,118,110,0.95)' });
  // --- art studio (west bay): easels with canvases, a paint table
  const easelTex = U.canvasTex(512, 340, (c, W, H) => { c.fillStyle = '#f7f1e3'; c.fillRect(0, 0, W, H); const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#f4b860'); gr.addColorStop(0.6, '#e98a5a'); gr.addColorStop(1, '#5a7a4a'); c.fillStyle = gr; c.globalAlpha = 0.85; c.fillRect(20, 20, W - 40, H - 40); c.globalAlpha = 1; c.fillStyle = '#26346b'; c.beginPath(); c.arc(W * 0.7, H * 0.35, 40, 0, 7); c.fill(); c.strokeStyle = '#2f4a2a'; c.lineWidth = 9; for (let k = 0; k < 7; k++) { c.beginPath(); c.moveTo(60 + k * 55, H - 30); c.quadraticCurveTo(70 + k * 55, H - 130, 50 + k * 55 + (k % 2) * 20, H - 170); c.stroke(); } });
  const easels = [];
  for (const [x, z, ry] of [[-15, -14, 0.3], [-11, -15, -0.2], [-7.5, -13.6, 0.1]]) {
    const c = Math.cos(ry), s = Math.sin(ry); const P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    for (const [lx, lz] of [[-0.45, 0.25], [0.45, 0.25], [0, -0.45]]) { const [px, pz] = P(lx, lz); gb.wood.beam([px, 0.3, pz], [x, 2.0, z], 0.05, C(PAL.wood)); }
    const [bx, bz] = P(0, 0.12); gb.wood.box(1.3, 0.05, 0.12, bx, 1.05, bz, C(PAL.wood), ry);
    const cm = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), U.stdMat({ map: easels.length === 0 ? easelTex : U.canvasTex(256, 170, (cc, W, H) => { cc.fillStyle = '#f7f1e3'; cc.fillRect(0, 0, W, H); for (let k = 0; k < 30; k++) { cc.fillStyle = `hsla(${rng.random() * 360},55%,55%,0.7)`; cc.beginPath(); cc.ellipse(rng.random() * W, rng.random() * H, 6 + rng.random() * 30, 4 + rng.random() * 18, rng.random() * 3, 0, 7); cc.fill(); } }), roughness: 0.9 }));
    cm.position.set(bx, 1.5, bz); cm.rotation.set(-0.12, ry, 0); g.add(cm); easels.push(cm);
    kit.addCollider([x - 0.5, 0, z - 0.5], [x + 0.5, 2, z + 0.5]);
  }
  gb.wood.box(2.4, 0.85, 0.9, -12, 0.3, -19.8, C(PAL.woodDark)); for (let k = 0; k < 8; k++) gb.metal.cyl(0.05, 0.05, 0.12, -12.9 + k * 0.25, 1.15, -19.7, C([0xd62828, 0xe39b2d, 0x26346b, 0x0f766e, 0x6f8f45, 0xffffff, 0x111111, 0xf3c6d0][k]), 8); kit.addCollider([-13.2, 0, -20.3], [-10.8, 1.2, -19.3]);
  const painter = U.figure(D, { x: -11.2, z: -13.6, ry: Math.PI - 0.2, outfit: 'kurta', lookIndex: 21, pose: 'idle', name: 'Visitor painting' });
  // --- chess (centre bay): two tables with boards, players
  const chessTex = U.canvasTex(128, 128, (c) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { c.fillStyle = (i + j) % 2 ? '#b58863' : '#f0d9b5'; c.fillRect(i * 16, j * 16, 16, 16); } });
  const boardMat = U.stdMat({ map: chessTex, roughness: 0.5 });
  for (const [x, z] of [[-1.5, -15], [2.5, -15]]) {
    gb.wood.cyl(0.55, 0.55, 0.05, x, 1.0, z, C(PAL.wood), 16); gb.wood.cyl(0.07, 0.12, 0.7, x, 0.3, z, C(PAL.woodDark), 8);
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6).rotateX(-Math.PI / 2), boardMat); bm.position.set(x, 1.056, z); g.add(bm);
    for (let k = 0; k < 10; k++) gb.metal.cyl(0.02, 0.025, 0.06 + (k % 3) * 0.02, x - 0.25 + (k % 5) * 0.12, 1.06, z + (k < 5 ? -0.25 : 0.25), C(k < 5 ? 0x111111 : 0xf5f0e6), 6);
    for (const sz of [-1, 1]) { gb.wood.box(0.45, 0.06, 0.45, x, 0.75, z + sz * 0.85, C(PAL.wood)); for (const [ax, az] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) gb.wood.box(0.04, 0.45, 0.04, x + ax, 0.3, z + sz * 0.85 + az, C(PAL.woodDark)); }
    kit.addCollider([x - 0.6, 0, z - 0.6], [x + 0.6, 1.05, z + 0.6]);
  }
  U.figure(D, { x: -1.5, z: -15.85, ry: 0, outfit: 'shalwar', lookIndex: 33, pose: 'sit', name: 'Chess player' });
  U.figure(D, { x: -1.5, z: -14.15, ry: Math.PI, outfit: 'sweater', lookIndex: 8, pose: 'sit', name: 'Chess player' });
  // --- yoga & breathing lawn (east, open air): mats + instructor
  for (let k = 0; k < 6; k++) { const x = 9 + (k % 3) * 2.6, z = -3 - Math.floor(k / 3) * 3.4; gb.fabric.box(0.8, 0.02, 1.9, x, 0.03, z, C([0x0f766e, 0x8f1d2c, 0x26346b, 0xe39b2d, 0x6d28d9, 0x2f6b3a][k])); }
  gb.deck.box(3.2, 0.3, 2.2, 11.6, 0, 2.2, C(0xb58a5a)); kit.addCollider([10, 0, 1.1], [13.2, 0.3, 3.3]);
  const instructor = U.figure(D, { x: 11.6, y: 0.3, z: 2.2, ry: Math.PI, outfit: 'hijab', lookIndex: 2, pose: 'idle', name: 'Yoga instructor' });
  lab('Yoga & breathing lawn · یوگا\nPress E for a 60-second guided breathing session', 11.6, 2.2, 3.5, 0, { size: 0.16, maxWidth: 3.2, bg: 'rgba(15,118,110,0.95)' });
  // --- gardening plot (west lawn): raised beds, watering can, seedlings that grow
  const BED = { x: -12, z: 1 };
  gb.wood.box(6.4, 0.45, 0.2, BED.x, 0, BED.z - 1.6, C(PAL.woodDark)); gb.wood.box(6.4, 0.45, 0.2, BED.x, 0, BED.z + 1.6, C(PAL.woodDark)); gb.wood.box(0.2, 0.45, 3.4, BED.x - 3.1, 0, BED.z, C(PAL.woodDark)); gb.wood.box(0.2, 0.45, 3.4, BED.x + 3.1, 0, BED.z, C(PAL.woodDark));
  gb.soil.box(6, 0.4, 3, BED.x, 0, BED.z, C(0x4a3424)); for (let k = 0; k < 5; k++) gb.soil.box(5.6, 0.06, 0.18, BED.x, 0.4, BED.z - 1.1 + k * 0.55, C(0x3a2618));
  kit.addCollider([BED.x - 3.2, 0, BED.z - 1.7], [BED.x + 3.2, 0.46, BED.z + 1.7]);
  gb.metal.cyl(0.14, 0.17, 0.32, BED.x + 3.8, 0, BED.z + 1.6, C(0x2f7d7a), 12); gb.metal.rod([BED.x + 3.9, 0.25, BED.z + 1.6], [BED.x + 4.3, 0.42, BED.z + 1.6], 0.025, C(0x2f7d7a));
  const sprGeo = new THREE.ConeGeometry(0.09, 0.4, 6); sprGeo.translate(0, 0.2, 0); const flGeo = new THREE.SphereGeometry(0.09, 8, 6);
  const sprouts = new THREE.InstancedMesh(sprGeo, U.stdMat({ color: 0x4f8a2e, roughness: 0.8 }), 30), blooms = new THREE.InstancedMesh(flGeo, U.stdMat({ color: 0xffffff, roughness: 0.6 }), 30);
  sprouts.castShadow = true; g.add(sprouts); g.add(blooms); const bloomCol = [0xf3c6d0, 0xe39b2d, 0xd62828, 0xfde68a, 0x9d7cd8];
  const seeds = []; for (let i = 0; i < 30; i++) seeds.push({ x: BED.x - 2.6 + (i % 10) * 0.58, z: BED.z - 1.1 + Math.floor(i / 10) * 1.1, s: 0.8 + rng.random() * 0.5 });
  seeds.forEach((sd, i) => blooms.setColorAt(i, C(bloomCol[i % 5])));
  const garden = { stage: 'empty', water: 0, growth: 0, t0: 0 };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  const setGrowth = () => { const gr = garden.growth; seeds.forEach((sd, i) => { const h = garden.stage === 'empty' ? 0.001 : Math.max(0.05, gr) * sd.s; sprouts.setMatrixAt(i, _m.compose(_p.set(sd.x, 0.42, sd.z), _q.identity(), _s.set(0.6 + h, h * 1.6, 0.6 + h))); const b = gr > 0.75 ? (gr - 0.75) * 4 * sd.s : 0.001; blooms.setMatrixAt(i, _m.compose(_p.set(sd.x, 0.42 + h * 0.62, sd.z), _q.identity(), _s.set(b, b, b))); }); sprouts.instanceMatrix.needsUpdate = true; blooms.instanceMatrix.needsUpdate = true; };
  setGrowth();
  const gardener = U.figure(D, { x: BED.x + 1.6, z: BED.z + 2.4, ry: Math.PI, outfit: 'shalwar', lookIndex: 26, pose: 'kneel', name: 'Gardener' });
  lab('Gardening plot · باغبانی\nSow · water · watch it grow (E)', BED.x - 4.6, 1.5, BED.z + 1.6, 0.6, { size: 0.15, maxWidth: 2.6, bg: 'rgba(47,107,58,0.95)' });
  // benches + lanterns + strolling visitors with staff (instanced crowd)
  for (const [x, z, ry] of [[-6, 9, 0], [6, 9, 0], [-20, -4, Math.PI / 2], [20, -4, -Math.PI / 2]]) { gb.wood.box(1.9, 0.08, 0.5, x, 0.44, z, C(PAL.wood), ry); gb.wood.box(1.9, 0.4, 0.06, x - Math.sin(ry) * 0.22, 0.5, z - Math.cos(ry) * 0.22, C(PAL.wood), ry); kit.addCollider([x - 1, 0, z - 1], [x + 1, 0.9, z + 1]); }
  for (const [x, z] of [[-3, 14], [3, 14], [-3, -6], [3, -6]]) { gb.metal.cyl(0.06, 0.09, 3.2, x, 0, z, C(PAL.charcoal), 8); gb.metal.box(0.3, 0.4, 0.3, x, 3.2, z, C(0xfff1d6)); kit.addCollider([x - 0.12, 0, z - 0.12], [x + 0.12, 3, z + 0.12]); }
  let crowd = null;
  if (kit.crowd && kit.crowd.createCrowd) { try { crowd = kit.crowd.createCrowd(THREE, { count: 10, bounds: { minX: -19, maxX: 19, minZ: -7, maxZ: 22 }, paths: [[[0, 22], [0, -6]], [[-19, 0], [19, 0]]], seats: [{ x: -6, z: 9, yaw: Math.PI }, { x: 6, z: 9, yaw: Math.PI }], seed: 'pavilion', tier: kit.tier }); const obj = crowd && (crowd.mesh || crowd.group); if (obj) D.add(obj); } catch (e) { crowd = null; } }
  const add = (b, mat, opt) => { const m = b.mesh(mat, opt); if (m) g.add(m); return m; };
  add(gb.grass, U.vc('grass'), { cast: false }); add(gb.terr, U.vc('terrazzo'), { cast: false }); add(gb.brick, U.vc('brick')); add(gb.wood, U.vc('wood')); add(gb.deck, U.vc('wood'));
  add(gb.stone, U.vc('sandstone')); add(gb.soil, U.vc('concrete', { roughness: 1 }), { cast: false }); add(gb.fabric, U.vc('fabric', { side: THREE.DoubleSide })); add(gb.metal, U.vc('metal', { roughness: 0.4 }));

  /* ---------------- interactions */
  const say = (fig, text) => { if (fig && fig.person && fig.person.speak) { try { fig.person.speak(text); return; } catch (e) { /* caption */ } } sim.bus.emit('caption', { text, speaker: 'Instructor' }); };
  kit.addInteractable({ id: 'art', pos: [-11, 1.4, -12.5], radius: 3, label: 'Art studio — paint a canvas', onUse: () => paint(sim, { zone: id }).then((cnv) => { if (!cnv) return; const t = new THREE.CanvasTexture(cnv); t.colorSpace = THREE.SRGBColorSpace; U.trackTex(t); const m = easels[0].material; m.map = t; m.needsUpdate = true; }) });
  kit.addInteractable({ id: 'chess', pos: [2.5, 1.2, -13.8], radius: 2.8, label: 'Chess — play against a gentle AI', onUse: () => playChess(sim, { zone: id }) });
  kit.addInteractable({ id: 'yoga', pos: [11.6, 1.4, 0.5], radius: 3.4, label: 'Yoga & breathing — 60 s guided session', onUse: () => {
    if (instructor.person && instructor.person.setPose) try { instructor.person.setPose('talk'); } catch (e) { /* ignore */ }
    say(instructor, 'Welcome. Let us breathe together — in for four, out for six. Stop whenever you like.');
    breathingPacer(sim, { id: 'pavilion:breath', zone: id, title: '🧘 Breathing with the instructor (60 s)', why: 'breath', cues: [{ at: 20, text: 'Let your shoulders soften.' }, { at: 40, text: 'Notice the air, cool in, warm out.' }], onCue: (t) => say(instructor, t) })
      .then(() => { if (instructor.person && instructor.person.setPose) try { instructor.person.setPose('idle'); } catch (e) { /* ignore */ } });
  } });
  kit.addInteractable({ id: 'garden', pos: [BED.x, 1.0, BED.z + 2.2], radius: 3.4, label: 'Gardening plot — sow / water', onUse: () => gardenUse() });
  const toast = (m) => { const u = sim.services.ui; if (u && u.toast) u.toast(m); };
  function gardenUse() {
    if (garden.stage === 'empty') { garden.stage = 'sown'; garden.growth = 0.05; garden.water = 0; garden.t0 = performance.now(); setGrowth(); toast('🌱 You sow marigold and zinnia seeds. Water them three times (E).'); return; }
    if (garden.stage === 'sown') { garden.water++; toast(`💧 Watered (${garden.water}/3).${garden.water >= 3 ? ' Now watch them grow…' : ''}`); if (garden.water >= 3) garden.stage = 'growing'; return; }
    if (garden.stage === 'growing') { toast(`🌿 Growing… ${Math.round(garden.growth * 100)}%`); return; }
    if (garden.stage === 'bloom') { const u = sim.services.ui; if (u && u.modal) u.modal({ title: '🌼 Your bed is in bloom', body: '<p>Marigolds and zinnias are flowering. The gardener smiles and offers you a cutting for the café table.</p>' + noteHTML(sim, 'garden'), actions: [{ label: 'Replant', value: 'r' }, { label: 'Close', value: null }] }).then((v) => { if (v === 'r') { garden.stage = 'empty'; garden.growth = 0; setGrowth(); } }); }
  }
  updaters.push((dt) => {
    if (garden.stage === 'growing') { garden.growth = Math.min(1, garden.growth + dt / 60); setGrowth(); if (garden.growth >= 1) { garden.stage = 'bloom'; toast('🌼 Your seedlings have bloomed — come and see (E at the plot).'); done(sim, 'pavilion:garden', id, (performance.now() - garden.t0) / 1000); } }
  });
  kit.anchor('inside', [0, 1.6, -14]); kit.anchor('exhibit', [-11, 1.6, -13]);
  void painter; void gardener;
  return { update(dt, t) { for (const u of updaters) u(dt, t); if (crowd && crowd.update) crowd.update(dt, t); }, dispose() { if (crowd && crowd.dispose) crowd.dispose(); crowd = null; sprGeo.dispose(); flGeo.dispose(); } };
}

module.exports = { build, breathingPacer, playChess, paint, chessMoves, chessAI, chessStart, applyMove, inCheck, factNote, noteHTML, WHY, done };
