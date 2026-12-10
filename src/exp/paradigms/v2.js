'use strict';
/**
 * V2 paradigms (B12): nature_restoration (SART before/after a guided 3-minute walk, Grove vs commercial road,
 * between-subjects by seed) and mood_after_animal_contact (self-report mood sliders before/after an animal
 * interaction; for learning only, not a diagnosis). Contract: docs/EXPERIMENT_API.md. No DOM, no THREE.
 * Simulated participants use "Simulated effect size" values invented here (not from any study); real-study
 * results are only referenced through facts.json ids (F-ART, F-SRT, F-BERMAN08, F-AAI).
 */
const S = require('../../psych/stats.js');
const { apa } = require('../../core/format.js');
const { drawRT } = require('../../psych/participants.js');

const text = (ctx, s, x, y, size = 28, color = '#111', weight = 600, align = 'center') => { ctx.fillStyle = color; ctx.font = `${weight} ${size}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y); };
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
/** Small seeded generator for the simulated class (independent of the run RNG). */
function simRng(seed) {
  let a = 0; const s = String(seed); for (let i = 0; i < s.length; i++) a = (Math.imul(a ^ s.charCodeAt(i), 2654435761) >>> 0);
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const normal = (m, sd) => { let u = 0, v = 0; while (u === 0) u = next(); while (v === 0) v = next(); return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return { next, normal };
}
const groupBy = (rows, key) => { const m = new Map(); for (const r of rows) { const k = r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

// ------------------------------------------------------------------ nature_restoration
const WALK_MS = 180000; // the guided walk lasts 3 minutes of task time (shortened by the runner's time scale in quick mode)
function sartBlock(rng, n, phase, walk, quick) {
  const k = quick ? 4 : 9; // one no-go "3" in every k trials (SART convention: ~1 in 9)
  const out = [];
  for (let i = 0; i < n; i++) {
    const nogo = i % k === k - 1;
    const digit = nogo ? 3 : rng.pick([1, 2, 4, 5, 6, 7, 8, 9]);
    out.push({ condition: `${walk}-${phase}`, phase, walk, digit, size: rng.pick([48, 64, 80, 96, 110]), nogo, stimulus: String(digit), correctResponse: nogo ? null : 'space', dur: 250, timeout: 1150, responseType: 'key', keys: ['space'] });
  }
  // shuffle within the block but keep no-go spread (swap neighbours only)
  for (let i = out.length - 1; i > 0; i--) { const j = Math.max(0, i - rng.int(0, 2)); const t = out[i]; out[i] = out[j]; out[j] = t; }
  return out;
}
function drawScene(ctx, W, H, walk, elapsed) {
  const t = elapsed / 1000;
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.6); g.addColorStop(0, walk === 'grove' ? '#9cc9e8' : '#b9c2cc'); g.addColorStop(1, walk === 'grove' ? '#e3f1f7' : '#dfe3e6');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.6);
  ctx.fillStyle = walk === 'grove' ? '#6f9a52' : '#8a8f94'; ctx.fillRect(0, H * 0.6, W, H * 0.4);
  // path / road converging to the horizon
  ctx.fillStyle = walk === 'grove' ? '#c9b48a' : '#4b4f55';
  ctx.beginPath(); ctx.moveTo(W * 0.47, H * 0.6); ctx.lineTo(W * 0.53, H * 0.6); ctx.lineTo(W * 0.8, H); ctx.lineTo(W * 0.2, H); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 9; i++) {
    const z = ((i / 9 + t * 0.08) % 1); const y = H * 0.6 + z * z * H * 0.4; const s = 0.15 + z * z * 1.6;
    for (const side of [-1, 1]) {
      const x = W / 2 + side * (W * 0.05 + z * z * W * 0.42);
      if (walk === 'grove') {
        ctx.fillStyle = '#5b4632'; ctx.fillRect(x - 4 * s, y - 60 * s, 8 * s, 60 * s);
        ctx.fillStyle = i % 2 ? '#3f7d3a' : '#4f8f45'; ctx.beginPath(); ctx.arc(x, y - 70 * s, 34 * s, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = i % 3 === 0 ? '#a0522d' : i % 3 === 1 ? '#7d8a99' : '#b8a77a'; ctx.fillRect(x - 30 * s, y - 110 * s, 60 * s, 110 * s);
        ctx.fillStyle = '#e8d98c'; ctx.fillRect(x - 24 * s, y - 100 * s, 48 * s, 12 * s);
      }
    }
    if (walk === 'road' && i % 3 === 0) { ctx.fillStyle = i % 2 ? '#c0392b' : '#2e86c1'; const cx = W / 2 + (z - 0.5) * W * 0.3; ctx.fillRect(cx - 22 * s, y - 14 * s, 44 * s, 14 * s); }
    if (walk === 'road') { ctx.fillStyle = '#f2f2f2'; ctx.fillRect(W / 2 - 2 * s, y - 2, 4 * s, 10 * s); }
  }
}

const natureRestoration = {
  id: 'nature_restoration', title: 'Nature restoration (SART before/after a walk)', week: 12, panel: 'restorative', zone: 'grove', apa: '2.4', domain: 'Cog/Applied', hec: 'S4 Environmental Psychology',
  purpose: 'To test whether a short guided walk through the Grove, compared with a walk along the commercial road, changes sustained attention (SART errors) — a classroom version of an Attention Restoration Theory study.',
  instructions: '<p><b>Part 1 — attention task (SART).</b> Digits appear one at a time. Press <kbd>Space</kbd> for every digit <b>except 3</b>. Do nothing when you see 3.</p>' +
    '<p><b>Part 2 — a 3-minute guided walk.</b> The seed assigns you to walk through the <b>Grove</b> or along the <b>commercial road</b>. Follow the path on screen until the timer ends (you may continue early).</p>' +
    '<p><b>Part 3 — the SART again.</b> We compare your errors before and after the walk. Between-subjects: each run gets one walk; compare classmates\' runs, or the labelled simulated class.</p>',
  estimateMin: 7, practice: 4, fix: 200, iti: 250, timeout: 1150, dur: 250, background: '#202020',
  response: { type: 'key', keys: ['space'], labels: { space: 'go' } },
  factRefs: ['F-ART', 'F-SRT', 'F-BERMAN08'],
  buildTrials(rng, opts) {
    const walk = opts.walk || (rng.chance(0.5) ? 'grove' : 'road');
    if (opts.practice) return sartBlock(rng, 6, 'practice', walk, true).map((t) => Object.assign(t, { condition: 'practice' }));
    const n = Math.max(7, opts.trials || (opts.quick ? 19 : 91));
    const nPre = Math.floor((n - 1) / 2), nPost = n - 1 - nPre;
    const walkTrial = { condition: `${walk}-walk`, phase: 'walk', walk, stimulus: walk + ' walk', responseType: 'choice', choices: [{ value: 'done', label: 'Continue — walk finished' }], fix: 0, dur: null, timeout: WALK_MS, animated: true, background: '#9cc9e8', caption: walk === 'grove' ? 'Guided walk through the Grove: birdsong, leaves, water.' : 'Guided walk along the commercial road: traffic, shops, signs.' };
    return sartBlock(rng, nPre, 'pre', walk, opts.quick).concat([walkTrial], sartBlock(rng.fork ? rng.fork('post') : rng, nPost, 'post', walk, opts.quick));
  },
  draw(ctx, t, W, H, elapsed) {
    if (t.phase === 'walk') {
      drawScene(ctx, W, H, t.walk, elapsed || 0);
      const left = Math.max(0, WALK_MS - (elapsed || 0)) / 1000;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(W / 2 - 260, 18, 520, 74);
      text(ctx, t.walk === 'grove' ? 'Walk through the Grove' : 'Walk along the commercial road', W / 2, 40, 24, '#fff', 700);
      text(ctx, `Follow the path — ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} remaining`, W / 2, 72, 18, '#fde68a', 600);
      return;
    }
    text(ctx, String(t.digit), W / 2, H / 2, t.size || 80, '#f5f5f5', 800);
  },
  drawMask(ctx, t, W, H) {
    if (t.phase === 'walk') return;
    ctx.strokeStyle = '#bbb'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(W / 2, H / 2, 40, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W / 2 - 28, H / 2 - 28); ctx.lineTo(W / 2 + 28, H / 2 + 28); ctx.moveTo(W / 2 + 28, H / 2 - 28); ctx.lineTo(W / 2 - 28, H / 2 + 28); ctx.stroke();
  },
  score(t, r) { if (t.phase === 'walk') return null; return t.nogo ? r == null : r === 'space'; },
  simulate(p, t, rng) {
    if (t.phase === 'walk') return { response: 'done', rt: 1500 };
    // Simulated effect size (invented for teaching): fewer no-go errors after the Grove walk, slightly more after the road.
    const pErr = t.phase === 'post' ? (t.walk === 'grove' ? 0.22 : 0.4) : 0.34;
    if (t.nogo) return rng.chance(pErr) ? { response: 'space', rt: drawRT(p, rng, { mu: 330 }).rt } : { response: null, rt: 1150 };
    return rng.chance(0.03) ? { response: null, rt: 1150 } : { response: 'space', rt: drawRT(p, rng, { mu: 360 }).rt };
  },
  analyse(rows) {
    const runs = [];
    for (const [seed, rs] of groupBy(rows.filter((r) => r.condition && !/walk$/.test(r.condition) && r.condition !== 'practice'), 'seed')) {
      const walk = String(rs[0].condition).split('-')[0];
      const rate = (ph) => { const ng = rs.filter((r) => r.condition.endsWith('-' + ph) && r.stimulus === '3'); return ng.length ? 100 * ng.filter((r) => r.response === 'space').length / ng.length : NaN; };
      const goRT = (ph) => { const v = rs.filter((r) => r.condition.endsWith('-' + ph) && r.stimulus !== '3' && r.rt_ms !== '' && r.response === 'space').map((r) => +r.rt_ms); return v.length ? S.mean(v) : NaN; };
      const pre = rate('pre'), post = rate('post');
      runs.push({ seed, walk, pre, post, change: post - pre, rtPre: goRT('pre'), rtPost: goRT('post') });
    }
    const lines = [];
    if (!runs.length) return { lines: ['No SART trials recorded.'], stats: {} };
    const me = runs[runs.length - 1];
    lines.push(`Your walk: ${me.walk === 'grove' ? 'Grove (nature)' : 'commercial road (urban)'}; no-go errors (pressed on 3) before ${fmt(me.pre)}% → after ${fmt(me.post)}% (change ${fmt(me.change)} points; negative = better attention).`);
    lines.push(`Mean go RT before ${fmt(me.rtPre, 0)} ms → after ${fmt(me.rtPost, 0)} ms.`);
    const g = runs.filter((r) => r.walk === 'grove' && Number.isFinite(r.change)).map((r) => r.change), u = runs.filter((r) => r.walk === 'road' && Number.isFinite(r.change)).map((r) => r.change);
    let grove = g, road = u, simulated = false;
    if (g.length < 2 || u.length < 2) {
      simulated = true;
      const R = simRng('class:' + me.seed); // Simulated effect size: invented, not from any study
      grove = Array.from({ length: 20 }, () => R.normal(-6, 12)); road = Array.from({ length: 20 }, () => R.normal(1, 12));
      lines.push('Between-subjects comparison uses a Simulated data class (20 per walk; Simulated effect size, not a real result) because fewer than 2 runs exist per walk. Run it again with other seeds or pool classmates\' CSVs.');
    } else lines.push(`Between-subjects comparison across your ${runs.length} runs (one walk per run).`);
    const res = S.tIndependent(grove, road);
    lines.push(`Change in no-go errors, Grove vs road: M = ${fmt(S.mean(grove))} vs ${fmt(S.mean(road))} points; ${apa.t(res)}${simulated ? ' (Simulated data)' : ''}.`);
    lines.push('Interpretation: one short session cannot test the theory; the published literature is mixed — see the replication badge on fact F-BERMAN08 in the Restorative Environments panel.');
    return { lines, stats: { walk: me.walk, pre: me.pre, post: me.post, change: me.change, t: res.t, p: res.p, d: res.d, simulated },
      chart: (ch) => ch.bar([{ name: 'Grove change', value: S.mean(grove) || 0 }, { name: 'Road change', value: S.mean(road) || 0 }, { name: 'You', value: Number.isFinite(me.change) ? me.change : 0 }], { label: 'Change in SART no-go errors (post − pre)' + (simulated ? ' — Simulated data' : ''), yl: 'points' }) };
  },
};

// ------------------------------------------------------------------ mood_after_animal_contact
const ITEMS = [
  { id: 'mood', prompt: 'How is your mood right now?', lo: 'very low', hi: 'very good' },
  { id: 'calm', prompt: 'How calm or tense do you feel?', lo: 'very tense', hi: 'very calm' },
  { id: 'energy', prompt: 'How energetic do you feel?', lo: 'drained', hi: 'full of energy' },
];
function drawAnimal(ctx, W, H, elapsed) {
  const t = (elapsed || 0) / 1000;
  ctx.fillStyle = '#cfe8c4'; ctx.fillRect(0, H * 0.62, W, H * 0.38);
  const x = W / 2, y = H * 0.6, breathe = 1 + 0.02 * Math.sin(t * 1.6);
  ctx.fillStyle = '#b07a46'; ctx.beginPath(); ctx.ellipse(x, y, 90 * breathe, 48 * breathe, 0, 0, Math.PI * 2); ctx.fill(); // body
  ctx.beginPath(); ctx.arc(x + 95, y - 45, 36, 0, Math.PI * 2); ctx.fill(); // head
  ctx.fillStyle = '#8a5a2e'; ctx.beginPath(); ctx.ellipse(x + 78, y - 72, 12, 24, -0.4, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(x + 116, y - 74, 12, 24, 0.4, 0, Math.PI * 2); ctx.fill(); // ears
  ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(x + 104, y - 50, 4, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x + 128, y - 40, 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5a2e'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  const wag = Math.sin(t * 2.4) * 0.5; ctx.beginPath(); ctx.moveTo(x - 85, y - 10); ctx.lineTo(x - 85 - 50 * Math.cos(wag + 0.8), y - 10 - 50 * Math.sin(wag + 0.8)); ctx.stroke(); // slow tail wag (< 1 Hz)
  for (const dx of [-55, -25, 35, 65]) { ctx.beginPath(); ctx.moveTo(x + dx, y + 30); ctx.lineTo(x + dx, y + 70); ctx.stroke(); }
}
const moodAnimal = {
  id: 'mood_after_animal_contact', title: 'Mood before and after animal contact', week: 12, panel: 'animals', zone: 'grove', apa: '2.4', domain: 'Applied/Methods', hec: 'S5 Health and Sports Psychology',
  purpose: 'To rate your own mood, calm and energy before and after a short, gentle interaction with an animal, and to see why a one-group pre/post design cannot show what caused any change. For learning only, not a diagnosis.',
  instructions: '<p>Rate three feelings with the slider (<kbd>←</kbd>/<kbd>→</kbd>, then <kbd>Enter</kbd>). Then spend about a minute with an animal: if you just fed or petted an animal in the Grove, think back to it; otherwise watch the calm dog on screen. Then rate the same feelings again.</p><p class="note">For learning only, not a diagnosis. Your ratings stay on this device. If you feel low for a long time, talk to someone you trust or use the help options in Settings.</p>',
  estimateMin: 3, practice: 0, fix: 200, iti: 300, timeout: null, background: '#eef6ea',
  response: { type: 'slider', slider: { min: 0, max: 100, step: 1, start: 50, label: 'Rating 0–100' } },
  factRefs: ['F-AAI'],
  buildTrials(rng, opts) {
    const item = (phase, it) => ({ condition: phase, phase, item: it.id, stimulus: it.id, prompt: it.prompt, lo: it.lo, hi: it.hi, responseType: 'slider', slider: { min: 0, max: 100, step: 1, start: 50, label: `${it.prompt} (0 = ${it.lo}, 100 = ${it.hi})` } });
    const contact = { condition: 'contact', phase: 'contact', stimulus: 'animal contact', responseType: 'choice', choices: [{ value: 'fed', label: 'I fed an animal (Grove)' }, { value: 'petted', label: 'I petted an animal (Grove)' }, { value: 'watched', label: 'I watched the dog on screen' }], timeout: 60000, animated: true, fix: 0 };
    return ITEMS.map((it) => item('pre', it)).concat([contact], ITEMS.map((it) => item('post', it)));
  },
  draw(ctx, t, W, H, elapsed, state) {
    if (t.phase === 'contact') {
      drawAnimal(ctx, W, H, elapsed);
      text(ctx, 'Spend about a minute with the animal. Notice its breathing and slow movements.', W / 2, 46, 20, '#1f2937', 600);
      text(ctx, 'Then choose what you did.', W / 2, 76, 18, '#374151', 500);
      return;
    }
    const v = state && Number.isFinite(state.sliderValue) ? state.sliderValue : 50;
    text(ctx, t.phase === 'pre' ? 'Before the animal contact' : 'After the animal contact', W / 2, H * 0.22, 18, '#4b5563', 600);
    text(ctx, t.prompt, W / 2, H * 0.34, 30, '#111', 700);
    const x0 = W / 2 - 220, x1 = W / 2 + 220, y = H * 0.5;
    ctx.fillStyle = '#d1d5db'; ctx.fillRect(x0, y - 4, x1 - x0, 8);
    ctx.fillStyle = '#0f766e'; ctx.fillRect(x0, y - 4, (x1 - x0) * v / 100, 8);
    ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * v / 100, y, 12, 0, Math.PI * 2); ctx.fill();
    text(ctx, t.lo, x0, y + 32, 16, '#374151', 500, 'left'); text(ctx, t.hi, x1, y + 32, 16, '#374151', 500, 'right');
    text(ctx, String(Math.round(v)), W / 2, y + 62, 26, '#0f766e', 800);
    text(ctx, 'For learning only, not a diagnosis.', W / 2, H * 0.86, 14, '#6b7280', 500);
  },
  score() { return null; },
  simulate(p, t, rng) {
    if (t.phase === 'contact') return { response: rng.pick(['fed', 'petted', 'watched']), rt: 1800 };
    const base = { mood: 55, calm: 50, energy: 48 }[t.item] || 50;
    const effect = t.phase === 'post' ? ({ mood: 6, calm: 8, energy: 2 }[t.item] || 0) : 0; // Simulated effect size (invented)
    const v = Math.max(0, Math.min(100, Math.round(rng.normal(base + effect, 10))));
    return { response: v, rt: drawRT(p, rng, { mu: 1400 }).rt };
  },
  analyse(rows) {
    const lines = ['For learning only, not a diagnosis.'];
    const runs = [];
    for (const [seed, rs] of groupBy(rows, 'seed')) {
      const get = (ph, it) => { const r = rs.find((x) => x.condition === ph && x.stimulus === it && x.response !== ''); return r ? +r.response : NaN; };
      const c = rs.find((x) => x.condition === 'contact');
      runs.push({ seed, contact: c && c.response ? c.response : 'none', pre: ITEMS.map((it) => get('pre', it.id)), post: ITEMS.map((it) => get('post', it.id)) });
    }
    if (!runs.length) return { lines: lines.concat('No ratings recorded.'), stats: {} };
    const me = runs[runs.length - 1];
    ITEMS.forEach((it, i) => lines.push(`${it.id}: before ${fmt(me.pre[i], 0)} → after ${fmt(me.post[i], 0)} (change ${fmt(me.post[i] - me.pre[i], 0)})`));
    lines.push(`Contact recorded: ${me.contact}.`);
    let pre = runs.map((r) => r.pre[0]).filter(Number.isFinite), post = runs.map((r) => r.post[0]).filter(Number.isFinite), simulated = false;
    if (pre.length < 3 || pre.length !== post.length) {
      simulated = true;
      const R = simRng('mood:' + me.seed); // Simulated effect size: invented, not from any study
      pre = Array.from({ length: 24 }, () => Math.max(0, Math.min(100, R.normal(55, 12))));
      post = pre.map((v) => Math.max(0, Math.min(100, v + R.normal(5, 9))));
      lines.push('Group test uses a Simulated data class (n = 24; Simulated effect size, not a real result) because fewer than 3 of your runs exist.');
    }
    const res = S.tPaired(post, pre);
    lines.push(`Mood after vs before (paired): ${apa.t(res)}${simulated ? ' (Simulated data)' : ''}.`);
    lines.push('Design check: with no control group, a rise could come from expectations, a break from the task, or regression to the mean — not necessarily the animal. Real evidence on animal-assisted interventions is mixed (fact F-AAI).');
    return { lines, stats: { change: me.post[0] - me.pre[0], t: res.t, p: res.p, simulated },
      chart: (ch) => ch.bar(ITEMS.flatMap((it, i) => [{ name: it.id + ' before', value: Number.isFinite(me.pre[i]) ? me.pre[i] : 0 }, { name: it.id + ' after', value: Number.isFinite(me.post[i]) ? me.post[i] : 0 }]), { label: 'Your ratings before and after animal contact', yl: '0–100' }) };
  },
};

module.exports = [natureRestoration, moodAnimal];
