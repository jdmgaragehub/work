'use strict';
/**
 * Pure animal behaviour (V2 WS5.4, owner B6): needs + seeded personality + FSM, satiety & trust, petting reactions,
 * boids (Reynolds 1987) for herds/packs and sky flocks, grid navmesh + A*, stuck detection. No THREE, no DOM.
 *
 *   const b = createBrain(spec, seed)          // spec from species.js
 *   b.step(dt, ctx) → { state, speed, target?, look?, changed }
 *   b.offerFood(foodId) → { ok, reason, message }   (satiety & trust model; species-appropriate foods only)
 *   b.pet(dt) → { ok, reaction, message }           (held stroke; may walk away)
 *   boidsStep(agents, dt, params) · createNavGrid(o) · createStuck(timeout)
 *
 * ctx: { hour, rain, storm, wet, night, pos:{x,z}, player:{x,z,speed,dist}, drone:{dist,height}|null, loud,
 *        food:{dist}|null, herd:{n, dist}, shelterDist, ridden, calm, display }
 */
const STATES = ['forage', 'wander', 'rest', 'drink', 'groom', 'play', 'socialise', 'alert', 'flee', 'approach', 'eat',
  'sleep', 'shelter', 'shake', 'display', 'petted', 'ridden', 'follow'];
const MOVING = { forage: 0.35, wander: 0.5, drink: 0.4, play: 1.4, socialise: 0.6, flee: 3.2, approach: 0.7, shelter: 1.4, follow: 0.8 };

function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/** Seeded personality: species temperament ± individual variation. */
function personality(spec, seed) {
  const r = mulberry(hash(seed + ':pers'));
  const t = Object.assign({ shy: 0.4, social: 0.5, play: 0.4, calm: 0.6 }, spec.temper || {});
  const j = (v) => clamp(v + (r() - 0.5) * 0.3, 0, 1);
  return { shy: j(t.shy), social: j(t.social), play: j(t.play), calm: j(t.calm), curiosity: j(0.5 + (0.5 - t.shy) * 0.6) };
}

function isAsleepHour(schedule, hour) {
  const h = ((hour % 24) + 24) % 24;
  if (schedule === 'nocturnal') return h > 9 && h < 16;
  if (schedule === 'crepuscular') return (h > 1 && h < 4.5) || (h > 12.5 && h < 14.5);
  return h >= 21.5 || h < 5;
}

function createBrain(spec, seed = 'a') {
  const rnd = mulberry(hash(seed + ':brain'));
  const pers = personality(spec, seed);
  const b = {
    spec, pers, rnd, state: 'wander', t: 0, dur: 4 + rnd() * 6,
    needs: { hunger: 0.2 + rnd() * 0.4, thirst: rnd() * 0.5, energy: 0.6 + rnd() * 0.4, social: 0.5 + rnd() * 0.5 },
    trust: clamp(0.9 - pers.shy * 0.9 + (spec.touch === 'trust' ? -0.15 : 0), 0.02, 1),
    satiety: 0.15 + rnd() * 0.2, feeds: [], lastShakeWet: 0, wasWet: 0, petTime: 0, fedTime: -99, now: 0,
    reaction: null,
  };
  function go(s, dur) { const changed = s !== b.state; b.state = s; b.t = 0; b.dur = dur == null ? 3 + rnd() * 6 : dur; return changed; }

  /** Highest-priority applicable state for this tick. */
  function decide(ctx) {
    const s = b.state, n = b.needs, p = pers;
    if (ctx.ridden) return 'ridden';
    if (ctx.follow) return 'follow';
    // threats
    const pl = ctx.player || {}; const dr = ctx.drone;
    const sprint = pl.speed > 5 && pl.dist < 4 + p.shy * 8 && !ctx.calm;
    const droneClose = dr && dr.dist < 14 && dr.height < 10;
    const loud = !!ctx.loud && (pl.dist == null || pl.dist < 30);
    const threat = sprint || droneClose || loud;
    if (s === 'flee') { if (b.t < 3 || (threat && b.t < 10)) return 'flee'; }
    if (threat) {
      if (s === 'alert' && b.t > 1.2 - p.calm * 0.6) return 'flee';
      if (droneClose && p.shy > 0.5) return 'flee';
      if (s === 'petted' || s === 'eat') return 'alert';
      return 'alert';
    }
    if (s === 'alert' && b.t < 1.5) return 'alert';
    // petting is driven from pet(); keep while recently stroked
    if (s === 'petted' && b.now - b.petTime < 1.2) return 'petted';
    // food in hand: approach by trust; eat once close
    if (s === 'eat' && b.t < b.dur) return 'eat';
    if (ctx.food && ctx.food.dist < 14 && b.satiety < 0.75 && b.trust >= 0.12 + p.shy * 0.35) {
      return ctx.food.dist > (ctx.food.reach || 1.2) ? 'approach' : 'approach';
    }
    // weather
    if (ctx.storm || ctx.rain > 0.6) { if (ctx.shelterDist != null && ctx.shelterDist > 2) return 'shelter'; return 'rest'; }
    if (s === 'shake' && b.t < 1.6) return 'shake';
    if (spec.group === 'dog' && b.wasWet > 0.35 && (ctx.wet || 0) < b.wasWet - 0.05 && !ctx.rain) { b.wasWet = 0; return 'shake'; }
    // schedule
    const night = ctx.hour != null ? isAsleepHour(spec.schedule, ctx.hour) : false;
    if (night) return 'sleep';
    // continue current timed state
    if (b.t < b.dur && s !== 'sleep' && s !== 'petted' && s !== 'approach' && s !== 'shelter' && s !== 'alert' && s !== 'flee' && s !== 'ridden' && s !== 'follow') {
      if (s === 'rest' && n.energy < 0.95) return 'rest';
      if (s !== 'rest') return s;
    }
    // needs
    if (n.energy < 0.25) return 'rest';
    if (n.thirst > 0.75 && ctx.waterDist != null) return 'drink';
    if (n.hunger > 0.6) return 'forage';
    if (ctx.display && rnd() < 0.5) return 'display';
    if (n.social < 0.3 && ctx.herd && ctx.herd.n > 0 && ctx.herd.dist > 3) return 'socialise';
    const r = rnd();
    if (r < p.play * 0.25 && n.energy > 0.6) return 'play';
    if (r < 0.35) return 'groom';
    if (r < 0.55) return 'rest';
    if (r < 0.8) return 'forage';
    return 'wander';
  }

  function step(dt, ctx = {}) {
    b.now += dt; b.t += dt;
    const n = b.needs; const s0 = b.state;
    // needs dynamics (minutes-scale so they change during a visit)
    const act = MOVING[s0] || 0;
    n.hunger = clamp(n.hunger + dt * (0.0035 - (s0 === 'forage' ? 0.012 : 0) - (s0 === 'eat' ? 0.03 : 0)), 0, 1);
    n.thirst = clamp(n.thirst + dt * (0.003 + act * 0.002) - (s0 === 'drink' && b.t > 1.5 ? dt * 0.08 : 0), 0, 1);
    n.energy = clamp(n.energy + dt * ((s0 === 'rest' || s0 === 'sleep') ? 0.02 : -(0.0015 + act * 0.004)), 0, 1);
    const herdNear = ctx.herd && ctx.herd.n > 0 && ctx.herd.dist < 6;
    n.social = clamp(n.social + dt * (herdNear || s0 === 'petted' ? 0.02 : -0.003 * (0.5 + pers.social)), 0, 1);
    b.satiety = clamp(b.satiety - dt * 0.0012, 0, 1);
    if ((ctx.wet || 0) > b.wasWet) b.wasWet = ctx.wet;
    // trust changes: a sprinting player or a low drone costs trust; calm presence slowly builds it
    const pl = ctx.player || {};
    if (pl.speed > 5 && pl.dist < 6) b.trust = clamp(b.trust - dt * 0.05, 0, 1);
    else if (pl.dist != null && pl.dist < 4 && pl.speed < 1.5) b.trust = clamp(b.trust + dt * 0.004 * (1 - pers.shy * 0.5), 0, 1);
    const want = decide(ctx);
    let changed = false;
    if (want !== b.state) {
      const dur = { eat: 3, shake: 1.6, groom: 4 + rnd() * 4, play: 5 + rnd() * 5, rest: 8 + rnd() * 12, display: 8 + rnd() * 6, alert: 2, flee: 4 }[want];
      changed = go(want, dur);
    }
    let speed = MOVING[b.state] || 0;
    if (b.state === 'flee') speed = 1;
    if (ctx.calm) speed *= 0.7;
    return { state: b.state, speed, changed, t: b.t };
  }

  /** Dry-run of offerFood: the reason it would give, without changing any state. */
  function checkFood(foodId) {
    if (!spec.foods || spec.foods.length === 0) return 'watch';
    if (!spec.foods.includes(foodId)) return 'wrong';
    if (b.satiety >= 0.75) return 'full';
    if (b.trust < 0.12 + pers.shy * 0.35) return 'shy';
    return 'eat';
  }
  /** Feeding (hand-feeding). Returns {ok, reason:'eat'|'full'|'wrong'|'shy'|'watch', message}. */
  function offerFood(foodId) {
    const name = spec.name || 'The animal';
    if (!spec.foods || spec.foods.length === 0 || spec.touch === 'watch' && !spec.foods.includes(foodId)) return { ok: false, reason: 'watch', message: `${name} is a watch-only animal here — enjoy it from a distance.` };
    if (!spec.foods.includes(foodId)) return { ok: false, reason: 'wrong', message: `That food is not suitable for ${name.toLowerCase()}.` };
    if (b.satiety >= 0.75) return { ok: false, reason: 'full', message: `${name} is full and turns away politely. Too many treats are bad for animals — let it rest.` };
    if (b.trust < 0.12 + pers.shy * 0.35) { b.trust = clamp(b.trust + 0.06, 0, 1); return { ok: false, reason: 'shy', message: `${name} is curious but not sure yet. Stay still and calm — it is learning to trust you.` }; }
    b.satiety = clamp(b.satiety + 0.22, 0, 1);
    b.needs.hunger = clamp(b.needs.hunger - 0.3, 0, 1);
    b.trust = clamp(b.trust + 0.12, 0, 1);
    b.fedTime = b.now;
    go('eat', 3);
    return { ok: true, reason: 'eat', message: `${name} gently takes the food from your hand.` };
  }

  /** One petting tick while the player holds the mouse on the body. */
  function pet(dt) {
    const name = spec.name || 'The animal';
    if (spec.touch === 'watch') return { ok: false, reaction: 'watch', message: `${name} is watch-only. Admire it from here.` };
    if (spec.touch === 'trust' && b.trust < 0.45) {
      // a shy animal steps away; trust still grows a little from your calm presence
      if (b.state !== 'wander') go('wander', 4);
      b.trust = clamp(b.trust + dt * 0.01, 0, 1);
      return { ok: false, reaction: 'walkAway', message: `${name} steps away — it needs more trust first. Try offering food calmly.` };
    }
    if (pers.shy > 0.6 && b.trust < 0.3) { go('wander', 4); return { ok: false, reaction: 'walkAway', message: `${name} walks away; it would rather not be touched right now.` }; }
    if (b.state === 'flee' || b.state === 'alert') return { ok: false, reaction: 'busy', message: `${name} is startled — give it space.` };
    b.petTime = b.now;
    if (b.state !== 'petted') go('petted', 99); else b.t += dt;
    b.trust = clamp(b.trust + dt * 0.05, 0, 1);
    b.needs.social = clamp(b.needs.social + dt * 0.05, 0, 1);
    const g = spec.group; const k = b.t;
    let reaction = 'lean', message = `${name} leans into your hand.`;
    if (g === 'dog') { reaction = k > 1.5 ? 'wag' : 'lean'; message = k > 1.5 ? `${name} wags its tail and closes its eyes happily.` : message; }
    else if (g === 'cat') { reaction = k > 1 ? 'purr' : 'lean'; message = k > 1 ? `${name} purrs and slowly blinks — a sign of trust.` : `${name} rubs its cheek against your hand.`; }
    else if (g === 'horse') { reaction = 'nuzzle'; message = `${name} lowers its head and relaxes; its ears soften.`; }
    else if (g === 'deer') { reaction = 'calm'; message = `${name} stays still and lets you stroke its neck.`; }
    else if (g === 'bird') { reaction = 'fluff'; message = `${name} fluffs its feathers and leans its head toward you.`; }
    else if (g === 'goat') { reaction = 'nuzzle'; message = `${name} nibbles your sleeve and leans in.`; }
    else if (g === 'rabbit' || g === 'guinea') { reaction = 'calm'; message = `${name} flattens contentedly${g === 'guinea' ? ' and makes a soft purring rumble' : ''}.`; }
    b.reaction = reaction;
    return { ok: true, reaction, message, eyesClosed: k > 1.2 };
  }

  return { b, pers, step, offerFood, checkFood, pet, get state() { return b.state; }, set state(v) { go(v); }, force: go };
}

/* ------------------------------------------------------------------------------------------------ boids (3D) */
/**
 * In-place boids step. agents: [{x,y,z,vx,vy,vz}], params: {sep, ali, coh, radius, sepR, maxSpeed, minSpeed,
 * target:{x,y,z,w}, avoid:[{x,y,z,r,w}], floor, ceil, planar}. Spatial hashing keeps it ~O(n).
 */
function boidsStep(agents, dt, P = {}) {
  const R = P.radius || 8, R2 = R * R, sepR2 = (P.sepR || 2) ** 2;
  const grid = new Map(); const key = (x, y, z) => Math.floor(x / R) + ',' + Math.floor(y / R) + ',' + Math.floor(z / R);
  for (let i = 0; i < agents.length; i++) { const a = agents[i]; const k = key(a.x, a.y || 0, a.z); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  const maxS = P.maxSpeed || 10, minS = P.minSpeed || 0;
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i]; const ay = a.y || 0;
    let n = 0, cx = 0, cy = 0, cz = 0, ax = 0, ay2 = 0, az = 0, sx = 0, sy = 0, sz = 0;
    const gx = Math.floor(a.x / R), gy = Math.floor(ay / R), gz = Math.floor(a.z / R);
    for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) for (let iz = -1; iz <= 1; iz++) {
      const cell = grid.get((gx + ix) + ',' + (gy + iy) + ',' + (gz + iz)); if (!cell) continue;
      for (const j of cell) {
        if (j === i) continue; const o = agents[j];
        const dx = o.x - a.x, dy = (o.y || 0) - ay, dz = o.z - a.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R2) continue;
        n++; cx += dx; cy += dy; cz += dz; ax += o.vx; ay2 += o.vy || 0; az += o.vz;
        if (d2 < sepR2 && d2 > 1e-6) { sx -= dx / d2; sy -= dy / d2; sz -= dz / d2; }
      }
    }
    let fx = 0, fy = 0, fz = 0;
    if (n) {
      const c = P.coh == null ? 0.6 : P.coh, al = P.ali == null ? 0.8 : P.ali, se = P.sep == null ? 1.5 : P.sep;
      fx += (cx / n) * c * 0.2 + (ax / n - a.vx) * al * 0.5 + sx * se * 2;
      fy += (cy / n) * c * 0.2 + (ay2 / n - (a.vy || 0)) * al * 0.5 + sy * se * 2;
      fz += (cz / n) * c * 0.2 + (az / n - a.vz) * al * 0.5 + sz * se * 2;
    }
    if (P.target) { const t = P.target, w = t.w == null ? 0.3 : t.w; fx += (t.x - a.x) * w * 0.05; fy += ((t.y == null ? ay : t.y) - ay) * w * 0.05; fz += (t.z - a.z) * w * 0.05; }
    for (const o of P.avoid || []) {
      const dx = a.x - o.x, dy = ay - (o.y || 0), dz = a.z - o.z, d = Math.hypot(dx, dy, dz);
      if (d < o.r && d > 1e-3) { const k = (o.w || 6) * (1 - d / o.r) / d; fx += dx * k; fy += dy * k; fz += dz * k; }
    }
    if (P.floor != null && ay < P.floor) fy += (P.floor - ay) * 0.8;
    if (P.ceil != null && ay > P.ceil) fy -= (ay - P.ceil) * 0.8;
    if (P.planar) fy = 0;
    a.vx += fx * dt; a.vz += fz * dt; if (!P.planar) a.vy = (a.vy || 0) + fy * dt;
    const sp = Math.hypot(a.vx, a.vy || 0, a.vz);
    if (sp > maxS) { const k = maxS / sp; a.vx *= k; a.vz *= k; if (a.vy) a.vy *= k; }
    else if (sp < minS && sp > 1e-6) { const k = minS / sp; a.vx *= k; a.vz *= k; if (a.vy) a.vy *= k; }
  }
  for (const a of agents) { a.x += a.vx * dt; a.z += a.vz * dt; if (!P.planar) a.y = (a.y || 0) + (a.vy || 0) * dt; }
  return agents;
}

/** V-formation slot offsets (egrets): leader at 0, alternating left/right behind. Returns [[side, back], ...]. */
function vFormation(n, spacing = 2.2, angle = 0.6) {
  const out = [[0, 0]];
  for (let i = 1; i < n; i++) { const k = Math.ceil(i / 2), side = i % 2 ? 1 : -1; out.push([side * k * spacing * Math.sin(angle), k * spacing * Math.cos(angle)]); }
  return out;
}

/* ------------------------------------------------------------------------------------------------ navigation */
/**
 * Grid navmesh over a circular (or ring) habitat. o: {cx, cz, radius, inner=0, cell=1, blocked(x,z)→bool}.
 * → { cols, rows, walkable(x,z), path(ax,az,bx,bz) → [[x,z]...] | null, randomPoint(rnd), clampInside(x,z) → [x,z], inside(x,z) }
 */
function createNavGrid(o) {
  const cell = o.cell || 1, R = o.radius, inner = o.inner || 0;
  const cols = Math.ceil((R * 2) / cell), rows = cols;
  const x0 = o.cx - R, z0 = o.cz - R;
  const grid = new Uint8Array(cols * rows);
  const inside = (x, z) => { const d = Math.hypot(x - o.cx, z - o.cz); return d <= R - cell * 0.5 && d >= inner + cell * 0.5; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
    grid[j * cols + i] = inside(x, z) && !(o.blocked && o.blocked(x, z)) ? 1 : 0;
  }
  const ci = (x) => clamp(Math.floor((x - x0) / cell), 0, cols - 1), cj = (z) => clamp(Math.floor((z - z0) / cell), 0, rows - 1);
  const ok = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows && grid[j * cols + i] === 1;
  const walkable = (x, z) => ok(Math.floor((x - x0) / cell), Math.floor((z - z0) / cell));
  const cx = (i) => x0 + (i + 0.5) * cell, cz = (j) => z0 + (j + 0.5) * cell;
  function nearestOpen(i, j) {
    if (ok(i, j)) return [i, j];
    for (let r = 1; r < Math.max(cols, rows); r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; if (ok(i + di, j + dj)) return [i + di, j + dj];
    }
    return null;
  }
  function los(a, b) { // grid line-of-sight (DDA-ish sampling)
    const [ai, aj] = a, [bi, bj] = b; const n = Math.max(Math.abs(bi - ai), Math.abs(bj - aj)) * 2 + 1;
    for (let k = 0; k <= n; k++) { const t = k / n; if (!ok(Math.round(ai + (bi - ai) * t), Math.round(aj + (bj - aj) * t))) return false; }
    return true;
  }
  function path(ax, az, bx, bz) {
    const s = nearestOpen(ci(ax), cj(az)), g = nearestOpen(ci(bx), cj(bz)); if (!s || !g) return null;
    const N = cols * rows, gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const open = []; const si = s[1] * cols + s[0], gi = g[1] * cols + g[0];
    const hf = (i, j) => { const dx = Math.abs(i - g[0]), dy = Math.abs(j - g[1]); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    gs[si] = 0; open.push([hf(s[0], s[1]), si]);
    let iter = 0;
    while (open.length && iter++ < 20000) {
      // binary-heap-free min extraction is fine for habitat-sized grids (≤ 60×60)
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, cur] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (closed[cur]) continue; closed[cur] = 1;
      if (cur === gi) break;
      const i = cur % cols, j = (cur / cols) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue; const ni = i + di, nj = j + dj; if (!ok(ni, nj)) continue;
        if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue; // no corner cutting
        const nk = nj * cols + ni; if (closed[nk]) continue;
        const ng = gs[cur] + (di && dj ? 1.414 : 1);
        if (ng < gs[nk]) { gs[nk] = ng; from[nk] = cur; open.push([ng + hf(ni, nj), nk]); }
      }
    }
    if (from[gi] < 0 && gi !== si) return null;
    const cells = []; for (let k = gi; k >= 0; k = from[k]) { cells.push([k % cols, (k / cols) | 0]); if (k === si) break; }
    cells.reverse();
    // string-pulling smoothing
    const out = [cells[0]]; let anchor = cells[0];
    for (let k = 2; k < cells.length; k++) { if (!los(anchor, cells[k])) { anchor = cells[k - 1]; out.push(anchor); } }
    if (cells.length > 1) out.push(cells[cells.length - 1]);
    return out.map(([i, j]) => [cx(i), cz(j)]);
  }
  function randomPoint(rnd) {
    for (let k = 0; k < 60; k++) { const a = rnd() * Math.PI * 2, r = inner + Math.sqrt(rnd()) * (R - inner); const x = o.cx + Math.cos(a) * r, z = o.cz + Math.sin(a) * r; if (walkable(x, z)) return [x, z]; }
    const n = nearestOpen(ci(o.cx + inner + 1), cj(o.cz)); return n ? [cx(n[0]), cz(n[1])] : [o.cx, o.cz];
  }
  function clampInside(x, z) { if (walkable(x, z)) return [x, z]; const n = nearestOpen(ci(x), cj(z)); return n ? [cx(n[0]), cz(n[1])] : [o.cx, o.cz]; }
  const open = grid.reduce((a, v) => a + v, 0);
  return { cols, rows, cell, walkable, path, randomPoint, clampInside, inside, open, center: [o.cx, o.cz], radius: R, inner };
}

/** Stuck detector: update(dt, x, z, wantsToMove) → true once the agent has not moved 0.25 m in `timeout` s while moving. */
function createStuck(timeout = 4) {
  let ax = null, az = null, t = 0;
  return {
    update(dt, x, z, moving) {
      if (!moving) { ax = x; az = z; t = 0; return false; }
      if (ax == null || Math.hypot(x - ax, z - az) > 0.25) { ax = x; az = z; t = 0; return false; }
      t += dt; if (t > timeout) { t = 0; ax = x; az = z; return true; }
      return false;
    },
  };
}

module.exports = { STATES, MOVING, createBrain, personality, isAsleepHour, boidsStep, vFormation, createNavGrid, createStuck, mulberry, hash };
