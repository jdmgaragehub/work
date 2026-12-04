'use strict';
/**
 * The Commercial District outside the perimeter wall (B4, WS3.2). Built from the shared layout data
 * (layout.ROADS / ROUNDABOUT / DISTRICT / WALL_RADIUS) so B5's traffic lines up with every kerb and marking.
 *
 *   const d = buildDistrict(sim, engine, world, { progress(f, text) })   // time-sliced; await d.ready
 *   d.signals        createSignals(layout) — {junctions, list:[{id, pos:[x,z], heading, group, phase(t)}]}; t = engine time
 *   d.roads          {segments, crossings, sidewalkLines, inRoad(x,z,m), inSidewalk(x,z), laneOffset(road, i)}
 *   d.lots           [{x, z, w, d, ry, storeys, kind}]   d.interiors [{id, rect, name}]
 *   d.update(dt, t)  d.setTimeOfDay('day'|'dusk'|'night')  d.setWeather(state)  d.dispose()
 * Also sets world.district = d, world.signals = d.signals.list, world.handles.district = d.
 *
 * Content: asphalt roads with markings and wear, painted kerbs, paved sidewalks with tactile strips, zebra crossings,
 * working traffic lights, street lamps (lit at night, with light pools), concrete utility poles with sagging wires and
 * transformers, bus shelters, billboards and shop signs with FICTIONAL names (Urdu / Sindhi / English), 3–6 storey
 * commercial facades (balconies, jharokas, chajjas, AC units, water tanks, rooftop clutter, lit windows at night),
 * the chowk monument and fountain, fruit carts, a distant skyline ring closing the district edge, and three small
 * enterable interiors (chai stall, bakery, bookshop) with shopkeepers.
 */
const THREE = require('three');
const layout = require('./layout.js');
const { buildRoads, CURB_H } = require('./roads.js');
const { createSignals } = require('../traffic/signals.js');
let TX = null; try { TX = require('../engine/textures.js'); } catch (e) { TX = null; }

/* ------------------------------------------------------------------ rng */
function mkRng(seed) {
  let a = 0x811c9dc5; const s = String(seed); for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { random, range: (x, y) => x + (y - x) * random(), int: (x, y) => x + Math.floor(random() * (y - x + 1)), pick: (arr) => arr[Math.floor(random() * arr.length)], chance: (p) => random() < p };
}

/* ------------------------------------------------------------------ fictional names (no real brands) */
const SHOPS = [
  ['Sukoon Chai Khana', 'سکون چائے خانہ'], ['Indus Book Depot', 'سنڌو ڪتاب گهر'], ['Shama Bakers', 'شمع بیکرز'], ['Noor Cloth House', 'نور کلاتھ ہاؤس'],
  ['Mehran Mobile Point', 'مہران موبائل'], ['Rangoli Bangles', 'رنگولی چوڑیاں'], ['Sitara Sweets', 'ستارہ مٹھائی'], ['Al-Shifa Dawakhana', 'الشفا دواخانہ'],
  ['Bhitt Shah Ajrak Emporium', 'ڀٽ شاهه اجرڪ'], ['Kohinoor Tailors', 'کوہ نور ٹیلرز'], ['Sabz Bagh Fruit', 'سبز باغ فروٹ'], ['Chandni Optics', 'چاندنی آپٹکس'],
  ['Saeed Hardware', 'سعید ہارڈویئر'], ['Lal Qila Biryani', 'لال قلعہ بریانی'], ['Hala Pottery', 'هالا جا ٿانوَ'], ['Moti Jewellers', 'موتی جیولرز'],
  ['Kainat Stationers', 'کائنات اسٹیشنرز'], ['Raunaq Footwear', 'رونق فٹ ویئر'], ['Bismillah Kiryana', 'بسم اللہ کریانہ'], ['Sindhu Electronics', 'سنڌو اليڪٽرانڪس'],
  ['Gul Mohar Florist', 'گل مہر پھول'], ['Taj Paan House', 'تاج پان ہاؤس'], ['Mashal Photocopy', 'مشعل فوٹو کاپی'], ['Pehli Kiran Pharmacy', 'پہلی کرن فارمیسی'],
  ['Barkat Hotel', 'برکت ہوٹل'], ['Zaiqa Tikka', 'ذائقہ تکہ'], ['Shalimar Cycle Works', 'شالیمار سائیکل'], ['Roshan Lights', 'روشن لائٹس'],
  ['Kashi Tiles', 'ڪاشي ٽائلس'], ['Yaar Juice Corner', 'یار جوس کارنر'], ['Daastan Books', 'داستان کتب'], ['Naya Daur Travels', 'نیا دور ٹریولز'],
];
const BILLBOARDS = [
  { en: 'It’s OK to ask for help', ur: 'مدد مانگنا ٹھیک ہے', sub: 'Talk to someone you trust · Public wellbeing message (simulated)', bg: ['#0f766e', '#134e4a'], art: 'hands' },
  { en: 'SUKOON CHAI', ur: 'ہر گھونٹ میں سکون', sub: 'Fictional brand · Hyderabad', bg: ['#9f1239', '#4c0519'], art: 'cup' },
  { en: 'Read 20 minutes a day', ur: 'روزانہ بیس منٹ پڑھیں', sub: 'Community Library & Reading Garden · IIBS', bg: ['#1e3a8a', '#172554'], art: 'book' },
  { en: 'MEHRAN TEXTILES', ur: 'اجرک — سنڌ جي سڃاڻپ', sub: 'Fictional brand · handmade block prints', bg: ['#7c2d12', '#431407'], art: 'ajrak' },
  { en: 'Sleep is a superpower', ur: 'نیند بھی صحت ہے', sub: 'Sleep & Consciousness Lab open day (simulated)', bg: ['#312e81', '#1e1b4b'], art: 'moon' },
  { en: 'Walk. Breathe. Notice.', ur: 'چلیں، سانس لیں، محسوس کریں', sub: 'Activity & Wellbeing Pavilion · IIBS', bg: ['#365314', '#1a2e05'], art: 'leaf' },
];

/* ------------------------------------------------------------------ canvas painters */
const hasDOM = () => typeof document !== 'undefined' && !!document.createElement;
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function lumHeight(c) { const s = c.width, d = c.getContext('2d').getImageData(0, 0, s, s).data, h = new Float32Array(s * s); for (let i = 0; i < h.length; i++) h[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255; return h; }
function roughCanvas(h, s, base, vary) { const c = cv(s, s), g = c.getContext('2d'), im = g.createImageData(s, s); for (let i = 0; i < s * s; i++) { const v = Math.max(0, Math.min(1, base + (h[i] - 0.5) * vary)) * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); return c; }

const PAINT = {
  asphalt(g, S, r) {
    g.fillStyle = '#56555a'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < S * S / 10; i++) { const v = 60 + r.random() * 90 | 0; g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r.random() * 0.4})`; const s = 0.6 + r.random() * 1.8; g.fillRect(r.random() * S, r.random() * S, s, s); }
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(20,20,22,${0.05 + r.random() * 0.09})`; g.beginPath(); g.ellipse(r.random() * S, r.random() * S, 10 + r.random() * 60, 6 + r.random() * 40, r.random() * 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(18,18,20,0.75)'; g.lineCap = 'round';
    for (let i = 0; i < 9; i++) { let x = r.random() * S, y = r.random() * S; g.lineWidth = 0.6 + r.random() * 1.4; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { x += (r.random() - 0.5) * 22; y += (r.random() - 0.3) * 18; g.lineTo(x, y); } g.stroke(); }
    return { rough: [0.86, 0.3], normal: 2.2 };
  },
  pavers(g, S, r) {
    g.fillStyle = '#5b554d'; g.fillRect(0, 0, S, S); const n = 8, bw = S / n, bh = S / (n * 2);
    for (let y = 0; y < n * 2; y++) for (let x = -1; x < n; x++) { const ox = (y % 2) * bw / 2; const v = 0.82 + r.random() * 0.2; g.fillStyle = `rgb(${200 * v | 0},${188 * v | 0},${170 * v | 0})`; g.fillRect(x * bw + ox + 1.5, y * bh + 1.5, bw - 3, bh - 3); if (r.random() < 0.08) { g.fillStyle = 'rgba(60,50,40,0.25)'; g.fillRect(x * bw + ox + 2, y * bh + 2, bw - 4, bh - 4); } }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(40,35,30,${r.random() * 0.15})`; g.fillRect(r.random() * S, r.random() * S, 2, 2); }
    return { rough: [0.8, 0.3], normal: 1.6 };
  },
  tactile(g, S) {
    g.fillStyle = '#d9a514'; g.fillRect(0, 0, S, S); const n = 8, cs = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const gr = g.createRadialGradient(i * cs + cs / 2 - 2, j * cs + cs / 2 - 2, 1, i * cs + cs / 2, j * cs + cs / 2, cs * 0.32); gr.addColorStop(0, '#ffe27a'); gr.addColorStop(1, '#b8860b'); g.fillStyle = gr; g.beginPath(); g.arc(i * cs + cs / 2, j * cs + cs / 2, cs * 0.3, 0, 7); g.fill(); }
    return { rough: [0.6, 0.2], normal: 3 };
  },
  dust(g, S, r) {
    g.fillStyle = '#9b8a70'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${r.random() < 0.5 ? '80,70,55' : '190,175,150'},${0.05 + r.random() * 0.12})`; g.beginPath(); g.ellipse(r.random() * S, r.random() * S, 8 + r.random() * 50, 6 + r.random() * 30, r.random() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < S * S / 14; i++) { const v = 90 + r.random() * 100 | 0; g.fillStyle = `rgba(${v},${v * 0.92 | 0},${v * 0.8 | 0},0.35)`; g.fillRect(r.random() * S, r.random() * S, 1.5, 1.5); }
    return { rough: [0.92, 0.15], normal: 1.4 };
  },
};

/* facade atlas: 4 × 4 cells, each one storey-bay (≈ 3.4 m wide × 3.3 m tall). Rows 0–2 = upper-floor window styles,
 * row 3 = ground-floor shop fronts. Greyscale-ish base so the per-building vertex colour tints the plaster. */
function paintFacade(S, lit) {
  const c = cv(S, S), g = c.getContext('2d'); const cs = S / 4; const r = mkRng('facade' + (lit ? 'L' : 'D'));
  g.fillStyle = lit ? '#000' : '#e9e4da'; g.fillRect(0, 0, S, S);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x0 = col * cs, y0 = row * cs; g.save(); g.beginPath(); g.rect(x0, y0, cs, cs); g.clip();
    if (!lit) { // plaster mottling + grime streaks
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${r.random() < 0.5 ? '120,110,95' : '255,250,240'},${r.random() * 0.08})`; g.beginPath(); g.ellipse(x0 + r.random() * cs, y0 + r.random() * cs, 4 + r.random() * 26, 3 + r.random() * 16, 0, 0, 7); g.fill(); }
      const gr = g.createLinearGradient(0, y0 + cs * 0.55, 0, y0 + cs); gr.addColorStop(0, 'rgba(70,60,50,0)'); gr.addColorStop(1, 'rgba(70,60,50,0.22)'); g.fillStyle = gr; g.fillRect(x0, y0, cs, cs);
      g.fillStyle = 'rgba(60,52,44,0.5)'; g.fillRect(x0, y0 + cs - 5, cs, 5); // floor band shadow
    }
    if (row < 3) {
      const wx = x0 + cs * (row === 2 ? 0.14 : 0.2), ww = cs * (row === 2 ? 0.72 : 0.6), wy = y0 + cs * 0.2, wh = cs * (row === 1 ? 0.6 : 0.52);
      const on = lit && r.random() < 0.5;
      if (!lit) {
        g.fillStyle = '#5b4a3a'; g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10); // frame
        const gg = g.createLinearGradient(wx, wy, wx + ww, wy + wh); gg.addColorStop(0, '#5f7180'); gg.addColorStop(0.5, '#2b3640'); gg.addColorStop(1, '#46535e'); g.fillStyle = gg; g.fillRect(wx, wy, ww, wh);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(wx, wy + wh * 0.6); g.lineTo(wx + ww * 0.5, wy); g.lineTo(wx + ww * 0.65, wy); g.lineTo(wx, wy + wh * 0.85); g.fill();
        if (r.random() < 0.6) { g.fillStyle = ['#b33a3a', '#e7d7b0', '#3f6f8f', '#7a5a8a', '#c98a2e'][col]; g.globalAlpha = 0.85; g.fillRect(wx, wy, ww * 0.3, wh); g.fillRect(wx + ww * 0.72, wy, ww * 0.28, wh); g.globalAlpha = 1; } // curtains
        g.strokeStyle = '#3a2e24'; g.lineWidth = 3; g.beginPath(); g.moveTo(wx + ww / 2, wy); g.lineTo(wx + ww / 2, wy + wh); g.moveTo(wx, wy + wh * 0.32); g.lineTo(wx + ww, wy + wh * 0.32); g.stroke();
        if (row === 1 || col % 2) { g.strokeStyle = '#2a2a2c'; g.lineWidth = 2; for (let k = 1; k < 7; k++) { g.beginPath(); g.moveTo(wx + ww * k / 7, wy); g.lineTo(wx + ww * k / 7, wy + wh); g.stroke(); } } // iron grille
        if (row === 2) { g.fillStyle = 'rgba(40,30,20,0.35)'; g.fillRect(wx - 8, wy + wh + 6, ww + 16, 6); }
        // rust / stain streak below sill
        const sg = g.createLinearGradient(0, wy + wh, 0, wy + wh + cs * 0.25); sg.addColorStop(0, 'rgba(90,70,50,0.35)'); sg.addColorStop(1, 'rgba(90,70,50,0)'); g.fillStyle = sg; g.fillRect(wx + ww * 0.1, wy + wh + 5, ww * 0.8, cs * 0.25);
      } else if (on) {
        const gg = g.createRadialGradient(wx + ww / 2, wy + wh / 2, 2, wx + ww / 2, wy + wh / 2, ww * 0.7); gg.addColorStop(0, r.random() < 0.3 ? '#dff2ff' : '#ffe2a8'); gg.addColorStop(1, '#b0783a'); g.fillStyle = gg; g.fillRect(wx, wy, ww, wh);
        if (r.random() < 0.6) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(wx, wy, ww * 0.3, wh); g.fillRect(wx + ww * 0.72, wy, ww * 0.28, wh); }
        g.fillStyle = '#000'; g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); g.fillRect(wx, wy + wh * 0.32 - 1.5, ww, 3);
      }
    } else {
      // shop fronts: 0 shutter closed, 1 open shop shelves, 2 glass front, 3 half shutter
      const sx = x0 + 8, sw = cs - 16, sy = y0 + cs * 0.12, sh = cs * 0.88;
      if (!lit) {
        if (col === 0 || col === 3) { const top = col === 3 ? sh * 0.45 : sh; for (let k = 0; k < top; k += 6) { g.fillStyle = k % 12 ? '#8d9196' : '#a6abb0'; g.fillRect(sx, sy + k, sw, 6); } g.fillStyle = 'rgba(90,60,40,0.25)'; g.fillRect(sx, sy + top - 20, sw, 20); }
        if (col === 1 || col === 3) { const y1 = col === 3 ? sy + sh * 0.45 : sy; g.fillStyle = '#2e241c'; g.fillRect(sx, y1, sw, sy + sh - y1); for (let s = 0; s < 4; s++) { const yy = y1 + 10 + s * (sy + sh - y1 - 10) / 4; g.fillStyle = '#6b4a2e'; g.fillRect(sx + 4, yy + 18, sw - 8, 4); for (let k = 0; k < 14; k++) { g.fillStyle = `hsl(${r.random() * 360},${40 + r.random() * 40}%,${35 + r.random() * 30}%)`; g.fillRect(sx + 6 + k * (sw - 12) / 14, yy + 4 + r.random() * 4, (sw - 12) / 16, 14 - r.random() * 4); } } }
        if (col === 2) { const gg = g.createLinearGradient(sx, sy, sx + sw, sy + sh); gg.addColorStop(0, '#6d8796'); gg.addColorStop(1, '#283642'); g.fillStyle = gg; g.fillRect(sx, sy, sw, sh); g.fillStyle = '#c0c4c8'; g.fillRect(sx + sw / 2 - 2, sy, 4, sh); g.fillRect(sx, sy, sw, 5); for (let k = 0; k < 6; k++) { g.fillStyle = `hsl(${r.random() * 360},50%,55%)`; g.fillRect(sx + 10 + k * 26, sy + sh * 0.55, 18, 30); } }
        g.fillStyle = '#4a4038'; g.fillRect(x0, y0, cs, cs * 0.12);
      } else if (col === 1 || col === 2 || col === 3) {
        const y1 = col === 3 ? sy + sh * 0.45 : sy; const gg = g.createLinearGradient(0, y1, 0, sy + sh); gg.addColorStop(0, '#fff3c8'); gg.addColorStop(1, '#a0682c'); g.fillStyle = gg; g.fillRect(sx, y1, sw, sy + sh - y1);
      }
    }
    g.restore();
  }
  return c;
}

function paintSigns(W, H) {
  const c = cv(W, H), g = c.getContext('2d'); const cols = 4, rows = 8, cw = W / cols, ch = H / rows;
  const BG = ['#8f1d2c', '#26346b', '#0f766e', '#b45309', '#14532d', '#f1e6cf', '#1f2937', '#7c2d12'];
  SHOPS.forEach(([en, ur], i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch; const bg = BG[i % BG.length]; const light = bg === '#f1e6cf';
    g.fillStyle = bg; g.fillRect(x, y, cw, ch); g.strokeStyle = light ? '#8f1d2c' : '#f3e7cf'; g.lineWidth = 6; g.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
    g.fillStyle = light ? '#1f2937' : '#fff8e7'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${Math.round(ch * 0.3)}px "Segoe UI","Noto Sans",Arial,sans-serif`; g.fillText(en, x + cw / 2, y + ch * 0.32, cw - 30);
    g.font = `600 ${Math.round(ch * 0.3)}px "Noto Nastaliq Urdu","Noto Naskh Arabic","Segoe UI",Tahoma,serif`; g.direction = 'rtl'; g.fillText(ur, x + cw / 2, y + ch * 0.7, cw - 30); g.direction = 'ltr';
  });
  return c;
}
function paintBillboards(W, H) {
  const c = cv(W, H), g = c.getContext('2d'); const cols = 2, rows = 3, cw = W / cols, ch = H / rows;
  BILLBOARDS.forEach((b, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    const gr = g.createLinearGradient(x, y, x + cw, y + ch); gr.addColorStop(0, b.bg[0]); gr.addColorStop(1, b.bg[1]); g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    g.save(); g.translate(x + cw * 0.82, y + ch * 0.5); g.fillStyle = 'rgba(255,248,231,0.9)'; g.strokeStyle = 'rgba(255,248,231,0.9)'; g.lineWidth = 8;
    if (b.art === 'cup') { g.beginPath(); g.moveTo(-50, -30); g.lineTo(50, -30); g.lineTo(38, 60); g.lineTo(-38, 60); g.closePath(); g.fill(); g.beginPath(); g.arc(58, 10, 22, -1.4, 1.4); g.stroke(); for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(k * 22, -45); g.bezierCurveTo(k * 22 - 14, -65, k * 22 + 14, -80, k * 22, -100); g.stroke(); } }
    else if (b.art === 'book') { g.beginPath(); g.moveTo(0, -40); g.quadraticCurveTo(-50, -60, -90, -40); g.lineTo(-90, 50); g.quadraticCurveTo(-50, 30, 0, 50); g.quadraticCurveTo(50, 30, 90, 50); g.lineTo(90, -40); g.quadraticCurveTo(50, -60, 0, -40); g.fill(); }
    else if (b.art === 'moon') { g.beginPath(); g.arc(0, 0, 70, 0, 7); g.fill(); g.fillStyle = b.bg[1]; g.beginPath(); g.arc(30, -20, 64, 0, 7); g.fill(); }
    else if (b.art === 'leaf') { g.beginPath(); g.ellipse(0, 0, 40, 85, 0.6, 0, 7); g.fill(); g.strokeStyle = b.bg[0]; g.lineWidth = 5; g.beginPath(); g.moveTo(-50, 70); g.lineTo(40, -60); g.stroke(); }
    else if (b.art === 'ajrak') { for (let k = 0; k < 9; k++) { const px = (k % 3 - 1) * 60, py = (Math.floor(k / 3) - 1) * 60; g.fillStyle = k % 2 ? '#1f2a5c' : '#f3e7cf'; g.beginPath(); g.moveTo(px, py - 26); g.lineTo(px + 26, py); g.lineTo(px, py + 26); g.lineTo(px - 26, py); g.fill(); } }
    else { g.beginPath(); g.arc(-30, 10, 40, 0, 7); g.arc(30, 10, 40, 0, 7); g.fill(); }
    g.restore();
    g.fillStyle = '#fff8e7'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = `800 ${Math.round(ch * 0.16)}px "Segoe UI","Noto Sans",Arial,sans-serif`; g.fillText(b.en, x + 40, y + ch * 0.27, cw * 0.62);
    g.font = `600 ${Math.round(ch * 0.15)}px "Noto Nastaliq Urdu","Noto Naskh Arabic",Tahoma,serif`; g.fillText(b.ur, x + 40, y + ch * 0.56, cw * 0.62);
    g.font = `500 ${Math.round(ch * 0.065)}px "Segoe UI",Arial,sans-serif`; g.globalAlpha = 0.85; g.fillText(b.sub, x + 40, y + ch * 0.82, cw * 0.66); g.globalAlpha = 1;
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 10; g.strokeRect(x + 5, y + 5, cw - 10, ch - 10);
  });
  return c;
}

/* ------------------------------------------------------------------ lots (pure planning) */
const PASTEL = [0xe8d8b8, 0xe9c9a8, 0xd9c7a0, 0xf0e4cc, 0xc9d8c8, 0xd8c8d8, 0xc8d4e0, 0xe0b89a, 0xf2efe6, 0xd4b48c, 0xb8c8b0, 0xe6d2b0];
function planLots(roads, rng) {
  const WR = layout.WALL_RADIUS || 240, B = layout.DISTRICT.bounds; const lots = [];
  const gateZ = layout.ZONES.gatehouse ? layout.ZONES.gatehouse.center : [0, 0, 226], exitZ = layout.ZONES.exitgate ? layout.ZONES.exitgate.center : [226, 0, 0];
  const free = (x0, x1, z0, z1) => {
    if (x0 < B.minX - 20 || x1 > B.maxX + 20 || z0 < B.minZ - 20 || z1 > B.maxZ + 30) return false;
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, z0], [(x0 + x1) / 2, z1], [x0, (z0 + z1) / 2], [x1, (z0 + z1) / 2]]) {
      if (Math.hypot(x, z) < WR + 4) return false;
      if (roads.inRoad(x, z, 4.2)) return false;
    }
    if (Math.abs((x0 + x1) / 2 - gateZ[0]) < 30 + (x1 - x0) / 2 && z0 < gateZ[2] + 34) return false; // main-gate forecourt
    if (Math.abs((z0 + z1) / 2 - exitZ[2]) < 26 + (z1 - z0) / 2 && x0 < exitZ[0] + 34) return false;  // exit forecourt
    for (const L of lots) if (x0 < L.x1 + 0.2 && x1 > L.x0 - 0.2 && z0 < L.z1 + 0.2 && z1 > L.z0 - 0.2) return false;
    return true;
  };
  for (const line of roads.sidewalkLines) {
    const s = line.seg; const sd = line.side; const nx = -s.uz * sd, nz = s.ux * sd; // outward (away from the road)
    const main = s.road.id === 'main';
    let t = line.t0 + 1;
    while (t < line.t1 - 6) {
      const w = rng.range(9, main ? 17 : 15), d = rng.range(12, 17);
      const a = [s.a[0] + s.ux * t - s.uz * sd * (s.hw + 4.3), s.a[1] + s.uz * t + s.ux * sd * (s.hw + 4.3)];
      const fx = a[0] + s.ux * w + nx * d, fz = a[1] + s.uz * w + nz * d;
      const x0 = Math.min(a[0], fx), x1 = Math.max(a[0], fx), z0 = Math.min(a[1], fz), z1 = Math.max(a[1], fz);
      if (t + w <= line.t1 && free(x0, x1, z0, z1)) {
        const cx = a[0] + s.ux * w / 2, cz = a[1] + s.uz * w / 2;
        lots.push({ x0, x1, z0, z1, fx: cx, fz: cz, w, d, ry: Math.atan2(-nx, -nz), storeys: main ? rng.int(3, 6) : rng.int(3, 5), color: rng.pick(PASTEL), kind: 'shop', sign: lots.length % SHOPS.length, road: s.road.id });
        t += w + (rng.chance(0.18) ? rng.range(2.5, 4) : 0);
      } else t += 2;
    }
  }
  return lots;
}

/* ------------------------------------------------------------------ build */
function buildDistrict(sim, engine, world, opts = {}) {
  sim = sim || { bus: { on() { return () => {}; }, emit() {} }, settings: {}, state: {}, services: {} };
  const scene = (engine && engine.scene) || null;
  const tier = (engine && engine.tier) || 'medium';
  const LOW = tier === 'low';
  const root = new THREE.Group(); root.name = 'ZEHN.district'; if (scene) scene.add(root);
  const detail = new THREE.Group(); detail.name = 'district:detail'; root.add(detail);
  const GB = (world && world.GeoBuilder) || require('./campus.js').GeoBuilder; const PAL = (world && world.PAL) || require('./campus.js').PAL;
  const rng = mkRng('district:' + ((sim.params && sim.params.get && sim.params.get('seed')) || 'zehn'));
  const ownedMats = new Set(), ownedTex = new Set(), ownedGeo = new Set(), lights = [], people = [], offs = [], updaters = [];
  const track = (m) => { ownedMats.add(m); return m; };
  const trackTex = (t) => { ownedTex.add(t); return t; };
  const report = (f, t) => { try { if (opts.progress) opts.progress(f, t); } catch (e) { /* ignore */ } };
  const anis = (engine && engine.quality && engine.quality.anisotropy) || 4;
  const TS = LOW ? 256 : 512;

  const libGet = (name) => { try { return world && world.mats ? world.mats.get(name) : null; } catch (e) { return null; } };
  const vcCache = new Map();
  function vc(name, extra) {
    const key = name + JSON.stringify(extra || {}); if (vcCache.has(key)) return vcCache.get(key);
    const base = libGet(name); const m = base ? base.clone() : new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.85 });
    m.vertexColors = true; if (name === 'metal' || name === 'brass') { /* keep */ } else m.metalness = Math.min(m.metalness || 0, 0.05);
    if (extra) for (const k of Object.keys(extra)) { if (k === 'color' || k === 'emissive') m[k] = new THREE.Color(extra[k]); else m[k] = extra[k]; }
    m.needsUpdate = true; track(m); vcCache.set(key, m); return m;
  }
  function wrapTex(c, srgb, rep) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = rep === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = anis; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return trackTex(t); }
  function surfaceMat(name, o = {}) {
    if (!hasDOM()) return track(new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x777777, roughness: 0.9 }));
    const c = cv(TS, TS), g = c.getContext('2d'); const res = PAINT[name](g, TS, mkRng('tex:' + name));
    const h = lumHeight(c);
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: wrapTex(c, true), roughnessMap: wrapTex(roughCanvas(h, TS, res.rough[0], res.rough[1]), false), roughness: 1, metalness: 0 });
    if (TX && TX.normalFromHeight && !LOW) { m.normalMap = wrapTex(TX.normalFromHeight(h, TS, res.normal), false); m.normalScale = new THREE.Vector2(0.8, 0.8); }
    if (o.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; }
    m.name = 'district:' + name; return track(m);
  }
  const meshes = [];
  function addMesh(gb, mat, o = {}) { const m = gb.mesh(mat, o); if (!m) return null; if (o.name) m.name = o.name; (o.parent || root).add(m); meshes.push(m); return m; }
  const colliders = [];
  function addCollider(min, max) { const b = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)); if (world && world.colliders) world.colliders.push(b); colliders.push(b); return b; }
  const interactables = [];
  function addInteractable(it) { const rec = Object.assign({ zone: 'district', radius: 2 }, it); rec.pos = Array.isArray(it.pos) ? new THREE.Vector3(...it.pos) : it.pos; if (world && world.interactables) world.interactables.push(rec); interactables.push(rec); return rec; }
  const label3d = world && world.label3d ? world.label3d : null;

  const dk = { THREE, GB, PAL, rng, vc, track, surfaceMat, addMesh, addCollider, soil: new GB({ uvScale: 0.5 }), tactile: new GB({ uvScale: 0.9 }), shrubSpots: [] };

  const handle = {
    root, ready: null, lots: [], interiors: [], signals: null, roads: null, stats: () => ({ meshes: meshes.length, colliders: colliders.length, lots: handle.lots.length, interactables: interactables.length }),
    update(dt, t) { for (const u of updaters) { try { u(dt, t); } catch (e) { /* keep running */ } } },
    setTimeOfDay(tod) { night = tod === 'night' ? 1 : tod === 'dusk' ? 0.6 : 0; applyNight(); },
    setWeather(s) { if (!s) return; wet = s.wetness || 0; if (s.lampsOn != null) { night = s.lampsOn ? Math.max(night, (s.sunElevDeg != null && s.sunElevDeg > -4) ? 0.6 : 1) : 0; applyNight(); } },
    dispose,
  };
  let night = 0, wet = 0; const nightMats = [];
  function nightGlow(mat, day, full) { nightMats.push({ mat, day, full }); return mat; }
  const nightVis = [];
  function applyNight() {
    for (const n of nightMats) n.mat.emissiveIntensity = n.day + (n.full - n.day) * night;
    for (const o of nightVis) o.visible = night > 0.3;
    for (const L of lights) L.intensity = night > 0.3 ? L.userData.on : 0;
  }
  if (world) { world.district = handle; if (world.handles) world.handles.district = handle; }

  // walking bounds: the controls clamp to a square (V1: ±230 m) — widen it to the district bounds
  try { const c = sim.services && sim.services.controls; const B = layout.DISTRICT.bounds; if (c && typeof c.bounds === 'number') c.bounds = Math.max(c.bounds, Math.abs(B.minX), Math.abs(B.maxX), Math.abs(B.minZ), Math.abs(B.maxZ) - 5); } catch (e) { /* ignore */ }
  const signals = createSignals(layout); handle.signals = signals; if (world) world.signals = signals.list;

  let lastYield = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const yieldIf = async () => { if (now() - lastYield > 24) { await new Promise((r) => setTimeout(r, 0)); lastYield = now(); } };

  async function build() {
    report(0, 'Paving the commercial district…');
    /* ---------- ground beyond the wall (dusty urban to the south/east, scrubland north/west) */
    {
      const WR = layout.WALL_RADIUS || 240;
      const g = new THREE.RingGeometry(WR - 1.5, 1400, 96, 6); g.rotateX(-Math.PI / 2);
      const pos = g.attributes.position, uv = g.attributes.uv; const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i); uv.setXY(i, x / 9, z / 9);
        const urb = Math.max(0, Math.min(1, (Math.max(z, x) - 150) / 80)); const n = 0.92 + 0.08 * Math.sin(x * 0.05) * Math.cos(z * 0.043);
        col[i * 3] = (0.62 + 0.25 * urb) * n; col[i * 3 + 1] = (0.66 + 0.18 * urb) * n; col[i * 3 + 2] = (0.46 + 0.22 * urb) * n;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.Mesh(g, surfaceMat('dust')); m.position.y = -0.012; m.receiveShadow = true; m.name = 'district:ground'; m.userData.floor = true; root.add(m); meshes.push(m);
    }
    await yieldIf();
    /* ---------- roads */
    const roads = buildRoads(dk); handle.roads = roads;
    report(0.2, 'Painting zebra crossings…'); await yieldIf();
    if (world && world.flora && world.flora.clearArea) for (const s of roads.segments) for (let t = 0; t <= s.L; t += 12) world.flora.clearArea(s.a[0] + s.ux * t, s.a[1] + s.uz * t, s.hw + 6);

    /* ---------- materials for the buildings */
    let facadeMat, signMat, bbMat;
    if (hasDOM()) {
      const fs = LOW ? 512 : 1024;
      const fd = wrapTex(paintFacade(fs, false), true, false), fl = wrapTex(paintFacade(fs, true), true, false);
      facadeMat = track(new THREE.MeshStandardMaterial({ map: fd, emissiveMap: fl, emissive: new THREE.Color(0xffd7a0), emissiveIntensity: 0, vertexColors: true, roughness: 0.82, metalness: 0 }));
      nightGlow(facadeMat, 0, 1.4);
      signMat = track(new THREE.MeshStandardMaterial({ map: wrapTex(paintSigns(LOW ? 1024 : 2048, LOW ? 512 : 1024), true, false), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5 }));
      signMat.emissiveMap = signMat.map; nightGlow(signMat, 0, 0.75);
      bbMat = track(new THREE.MeshStandardMaterial({ map: wrapTex(paintBillboards(LOW ? 1024 : 2048, LOW ? 768 : 1536), true, false), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 }));
      bbMat.emissiveMap = bbMat.map; nightGlow(bbMat, 0, 0.6);
    } else { facadeMat = vc('plaster'); signMat = vc('plaster'); bbMat = vc('plaster'); }

    /* ---------- lots + buildings */
    const lots = planLots(roads, rng); handle.lots = lots;
    // the three enterable shops: nearest suitable south-side lots facing the main road around the chowk connector
    const pickShop = (pred) => { let best = null, bd = 1e9; for (const L of lots) { if (L.kind !== 'shop' || L.road !== 'main' || L.w < 9.5 || !pred(L)) continue; const d = Math.abs(L.fx) + (L.fz < 268 ? 1000 : 0); if (d < bd) { bd = d; best = L; } } return best; };
    const chai = pickShop((L) => L.fx < 0); if (chai) { chai.kind = 'chai'; chai.sign = 0; }
    const bakery = pickShop((L) => L.fx < 0); if (bakery) { bakery.kind = 'bakery'; bakery.sign = 2; }
    const books = pickShop((L) => L.fx > 0); if (books) { books.kind = 'bookshop'; books.sign = 1; }
    report(0.3, 'Raising shopfronts and jharokas…');

    const plaster = new GB({ uvScale: 0.4 }), facade = new GB(), metal = new GB({ uvScale: 1 }), dark = new GB(), wood = new GB({ uvScale: 0.8 }), jaali = new GB({ uvScale: 0.7 }), fabric = new GB({ uvScale: 0.5 }), signs = new GB(), glassG = new GB(), bb = new GB(), tank = new GB(), litBox = new GB();
    const C = (h) => new THREE.Color(h);
    const STY = 3.3, GF = 4.2;
    let bi = 0;
    for (const L of lots) {
      bi++;
      const H = GF + (L.storeys - 1) * STY; const col = C(L.color).multiplyScalar(0.92 + rng.random() * 0.1);
      const c = Math.cos(L.ry), s = Math.sin(L.ry);
      const W = (lx, y, lz) => [L.fx + lx * c + lz * s, y, L.fz - lx * s + lz * c]; // local (x across facade, z toward the road)
      const cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2;
      const interior = L.kind !== 'shop';
      // body (an enterable shop keeps its ground floor hollow)
      if (interior) {
        plaster.box(L.x1 - L.x0, H - GF + 0.3, L.z1 - L.z0, cx, GF - 0.3, cz, col);
      } else plaster.box(L.x1 - L.x0, H, L.z1 - L.z0, cx, 0, cz, col);
      // party-wall pilasters + floor bands + chajjas
      const bays = Math.max(2, Math.round(L.w / 3.4)); const bw = L.w / bays;
      for (let f = 1; f < L.storeys; f++) {
        const y = GF + (f - 1) * STY;
        const p0 = W(0, 0, 0.18); plaster.box(L.w + 0.3, 0.22, 0.36, p0[0], y - 0.11, p0[2], col.clone().multiplyScalar(1.08), L.ry);
        const p1 = W(0, 0, 0.42); plaster.box(L.w + 0.1, 0.08, 0.84, p1[0], y + 2.55, p1[2], col.clone().multiplyScalar(0.9), L.ry); // chajja (sun shade)
      }
      for (const sx of [-1, 1]) { const p = W(sx * (L.w / 2 - 0.2), 0, 0.12); plaster.box(0.4, H, 0.26, p[0], 0, p[2], col.clone().multiplyScalar(1.05), L.ry); }
      // facade quads (atlas cells)
      const cell = (row, colI) => { const u0 = colI / 4, v0 = 1 - (row + 1) / 4; return [[u0 + 0.004, v0 + 0.004], [u0 + 0.246, v0 + 0.004], [u0 + 0.246, v0 + 0.246], [u0 + 0.004, v0 + 0.246]]; };
      const styleRow = rng.int(0, 2);
      for (let f = 1; f < L.storeys; f++) for (let b = 0; b < bays; b++) {
        const x0 = -L.w / 2 + b * bw, x1 = x0 + bw, y0 = GF + (f - 1) * STY, y1 = y0 + STY;
        facade.quad(W(x0, y0, 0.02), W(x1, y0, 0.02), W(x1, y1, 0.02), W(x0, y1, 0.02), col, cell(styleRow, (b * 7 + f * 3 + bi) % 4));
      }
      if (!interior) {
        const shopCol = [0, 1, 2, 3][(bi * 5) % 4];
        for (let b = 0; b < Math.max(1, Math.round(L.w / 4.5)); b++) { const n = Math.max(1, Math.round(L.w / 4.5)); const x0 = -L.w / 2 + 0.4 + b * (L.w - 0.8) / n, x1 = x0 + (L.w - 0.8) / n; facade.quad(W(x0, 0.0, 0.02), W(x1, 0.0, 0.02), W(x1, GF - 0.6, 0.02), W(x0, GF - 0.6, 0.02), C(0xffffff), cell(3, (shopCol + b) % 4)); }
      }
      // shop sign board + awning
      {
        const si = L.sign % SHOPS.length, u0 = (si % 4) / 4, v1 = 1 - Math.floor(si / 4) / 8, v0 = v1 - 1 / 8;
        const sw = Math.min(L.w - 1, 8.5), sh = sw / 4 * 0.75 > 1.5 ? 1.5 : sw / 4 * 0.75 + 0.3;
        const y0 = GF - 0.55 - sh + 0.45;
        signs.quad(W(-sw / 2, y0, 0.32), W(sw / 2, y0, 0.32), W(sw / 2, y0 + sh, 0.32), W(-sw / 2, y0 + sh, 0.32), 0xffffff, [[u0 + 0.003, v0 + 0.003], [u0 + 0.247, v0 + 0.003], [u0 + 0.247, v1 - 0.003], [u0 + 0.003, v1 - 0.003]]);
        const pb = W(0, 0, 0.22); metal.box(sw + 0.2, sh + 0.2, 0.18, pb[0], y0 - 0.1, pb[2], C(0x2b2b2e), L.ry);
        if (rng.chance(0.7) || interior) { const aw = W(0, 0, 1.0); const aCol = [PAL.crimson, PAL.teal, PAL.saffron, PAL.indigo, 0x2f6b3a][bi % 5]; fabric.boxC(L.w - 0.8, 0.05, 1.7, aw[0], y0 - 0.35, aw[2], C(aCol), 0, L.ry, 0); const fp = W(0, 0, 1.84); fabric.boxC(L.w - 0.8, 0.28, 0.03, fp[0], y0 - 0.62, fp[2], C(0xf6eedd), 0, L.ry, 0); fabric.boxC(L.w - 0.8, 0.05, 1.7, aw[0], y0 - 0.35, aw[2], C(aCol), -0.25, L.ry, 0); }
      }
      // balconies / jharokas / AC units
      for (let f = 2; f < L.storeys + 1 && f <= L.storeys - 0; f++) {
        if (f >= L.storeys) break;
        const y = GF + (f - 1) * STY;
        for (let b = 0; b < bays; b++) {
          const xm = -L.w / 2 + (b + 0.5) * bw; const roll = rng.random() + (LOW && (b + f) % 2 ? 1 : 0);
          if (roll < 0.1 && !LOW) { // jharoka: carved wooden oriel with jaali and a little chhatri
            const p = W(xm, 0, 0.55); wood.box(bw * 0.62, 0.18, 1.1, p[0], y - 0.1, p[2], C(PAL.woodDark), L.ry); wood.box(bw * 0.62, 0.25, 1.1, p[0], y + 2.05, p[2], C(PAL.woodDark), L.ry);
            const jp = W(xm, 0, 1.08); jaali.box(bw * 0.58, 1.9, 0.06, jp[0], y + 0.1, jp[2], 0xffffff, L.ry);
            for (const sx of [-1, 1]) { const q = W(xm + sx * bw * 0.3, 0, 0.6); wood.box(0.1, 1.95, 1.0, q[0], y + 0.1, q[2], C(PAL.wood), L.ry); }
            const dm = W(xm, 0, 0.55); wood.sphere(bw * 0.3, dm[0], y + 2.3, dm[2], C(0xd8c8a8), 8, 0.5); wood.cone(0.06, 0.4, dm[0], y + 2.4, dm[2], C(PAL.saffron), 6);
            for (let k = 0; k < 3; k++) { const br = W(xm - bw * 0.2 + k * bw * 0.2, 0, 0.3); wood.boxC(0.08, 0.5, 0.08, br[0], y - 0.35, br[2], C(PAL.woodDark), 0.6, L.ry, 0); }
          } else if (roll < 0.42) { // balcony with iron railing, plants and washing
            const p = W(xm, 0, 0.6); plaster.box(bw * 0.92, 0.14, 1.2, p[0], y - 0.05, p[2], col.clone().multiplyScalar(0.95), L.ry);
            const r0 = W(xm, 0, 1.17); metal.box(bw * 0.92, 0.05, 0.06, r0[0], y + 1.0, r0[2], C(0x2a2c30), L.ry); jaali.box(bw * 0.9, 0.9, 0.04, r0[0], y + 0.1, r0[2], C(0x34363a), L.ry);
            if (rng.chance(0.6)) { const q = W(xm - bw * 0.3, 0, 0.9); dark.cyl(0.14, 0.11, 0.25, q[0], y + 0.09, q[2], C(0x9a5a3a), 8); dk.shrubSpots.push([q[0], q[2], y + 0.34, 0.35]); }
            if (rng.chance(0.35)) { for (let k = 0; k < 4; k++) { const q = W(xm - bw * 0.3 + k * bw * 0.2, 0, 1.05); fabric.box(0.35, 0.6, 0.02, q[0], y + 0.42, q[2], C([0xb33a3a, 0x2f7d7a, 0xe3c070, 0xf2f2f2, 0x6a4a9a][(k + bi) % 5]), L.ry); } }
          } else if (roll < 0.62) { // split AC outdoor unit with a drip stain
            const p = W(xm + bw * 0.25, 0, 0.3); metal.box(0.82, 0.55, 0.3, p[0], y + 0.25, p[2], C(0xdedfe0), L.ry);
            const fan = W(xm + bw * 0.25 - 0.12, 0, 0.46); dark.box(0.4, 0.4, 0.02, fan[0], y + 0.3, fan[2], C(0x3a3c40), L.ry);
            const pipe = W(xm + bw * 0.25 + 0.3, 0, 0.18); metal.box(0.04, 1.2, 0.04, pipe[0], y - 0.9, pipe[2], C(0x8f8f8f), L.ry);
          }
        }
      }
      // roof: parapet, mumty, water tanks, dish, antenna, solar panel
      {
        const yR = H; const w = L.x1 - L.x0, d = L.z1 - L.z0;
        plaster.box(w + 0.1, 0.9, 0.22, cx, yR, L.z0 + 0.11, col); plaster.box(w + 0.1, 0.9, 0.22, cx, yR, L.z1 - 0.11, col);
        plaster.box(0.22, 0.9, d, L.x0 + 0.11, yR, cz, col); plaster.box(0.22, 0.9, d, L.x1 - 0.11, yR, cz, col);
        const fr = W(0, 0, 0.1); if (rng.chance(0.45)) { const q = W(0, 0, 0.1); jaali.box(L.w - 0.6, 0.6, 0.08, q[0], yR + 0.15, q[2], 0xffffff, L.ry); }
        void fr;
        if (!LOW || bi % 2) {
          const mlx = rng.range(-L.w / 4, L.w / 4); const mp = W(mlx, 0, -d * 0.6); plaster.box(3, 2.6, 3.2, mp[0], yR, mp[2], col.clone().multiplyScalar(0.94), L.ry); const md = W(mlx, 0, -d * 0.6 + 1.62); dark.box(0.9, 2.0, 0.05, md[0], yR, md[2], C(0x3a2e24), L.ry);
          const nt = rng.int(1, 3);
          for (let k = 0; k < nt; k++) { const tp = W(-L.w / 2 + 1.4 + k * 1.6, 0, -d * 0.25 - rng.random() * 2); metal.box(1.3, 0.8, 1.3, tp[0], yR, tp[2], C(0x55575c), L.ry); tank.cyl(0.62, 0.62, 1.35, tp[0], yR + 0.8, tp[2], C(k % 2 ? 0x1b1c1f : 0x2a2f45), 10); tank.cyl(0.25, 0.3, 0.12, tp[0], yR + 2.15, tp[2], C(0x1b1c1f), 6); }
          if (rng.chance(0.5)) { const dp = W(L.w / 2 - 1.5, 0, -2); metal.box(0.06, 1.1, 0.06, dp[0], yR, dp[2], C(0x8a8a8a)); metal.cyl(0.4, 0.05, 0.25, dp[0], yR + 1.05, dp[2], C(0xd8d8d8), 8); }
          if (rng.chance(0.5)) { const ap = W(-L.w / 2 + 1, 0, -1.5); metal.box(0.05, 3.2, 0.05, ap[0], yR, ap[2], C(0x777777)); for (let k = 0; k < 2; k++) metal.box(1.2, 0.025, 0.025, ap[0], yR + 2.3 + k * 0.4, ap[2], C(0x777777)); }
          if (rng.chance(0.3)) { const sp = W(0, 0, -d * 0.35); dark.boxC(2.2, 0.06, 1.2, sp[0], yR + 0.9, sp[2], C(0x1c2a4a), -0.35, L.ry, 0); metal.box(0.05, 0.8, 0.05, sp[0], yR, sp[2], C(0x777777)); }
          if (rng.chance(0.35)) { const a = W(-L.w / 2 + 0.6, 0, -d + 1), b2 = W(L.w / 2 - 0.6, 0, -d + 1); for (let k = 0; k < 3; k++) fabric.box(0.45, 0.65, 0.02, a[0] + (b2[0] - a[0]) * (0.25 + k * 0.22), yR + 1.1, a[2] + (b2[2] - a[2]) * (0.25 + k * 0.22), C([0xc84b4b, 0x3b6fa0, 0xe8d8a0][k]), L.ry); metal.rod([a[0], yR + 1.8, a[2]], [b2[0], yR + 1.8, b2[2]], 0.008, C(0x444444)); }
        }
      }
      // billboard on some tall corner roofs
      if (L.storeys >= 5 && bi % 7 === 3) {
        const k = (bi >> 3) % BILLBOARDS.length; const u0 = (k % 2) / 2, v1 = 1 - Math.floor(k / 2) / 3, v0 = v1 - 1 / 3;
        const yb = H + 2.4, bwid = Math.min(12, L.w - 1), bh = bwid / 2;
        bb.quad(W(-bwid / 2, yb, -1.5), W(bwid / 2, yb, -1.5), W(bwid / 2, yb + bh, -1.5), W(-bwid / 2, yb + bh, -1.5), 0xffffff, [[u0 + 0.004, v0 + 0.004], [u0 + 0.496, v0 + 0.004], [u0 + 0.496, v1 - 0.004], [u0 + 0.004, v1 - 0.004]]);
        const back = W(0, 0, -1.62); metal.box(bwid + 0.3, bh + 0.3, 0.2, back[0], yb - 0.15, back[2], C(0x3a3c40), L.ry);
        for (const sx of [-0.35, 0.35]) { const p = W(sx * bwid, 0, -2.2); metal.box(0.2, 2.6 + bh * 0.5, 0.2, p[0], H, p[2], C(0x4a4c50), L.ry); }
        for (let q = 0; q < 3; q++) { const lp = W(-bwid / 3 + q * bwid / 3, 0, -0.9); litBox.box(0.5, 0.12, 0.3, lp[0], yb - 0.35, lp[2], C(0xffffff), L.ry); }
      }
      // collider (enterable shops get walls instead)
      if (!interior) addCollider([L.x0, 0, L.z0], [L.x1, 4, L.z1]);
      else buildInterior(L, { plaster, wood, metal, dark, fabric, glassG, litBox, col, W, GF });
      if (world && world.flora && world.flora.clearArea && bi % 2 === 0) world.flora.clearArea(cx, cz, Math.max(L.w, L.d) * 0.75);
      if (bi % 6 === 0) { report(0.3 + 0.4 * bi / lots.length, 'Raising shopfronts and jharokas…'); await yieldIf(); }
    }
    addMesh(plaster, vc('plaster', { roughness: 0.93 }), { name: 'district:plaster' }); await yieldIf();
    addMesh(facade, facadeMat, { cast: false, name: 'district:facades' });
    addMesh(signs, signMat, { cast: false, name: 'district:signs' });
    addMesh(bb, bbMat, { cast: false, name: 'district:billboards' });
    addMesh(metal, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55 })), { name: 'district:metal' });
    addMesh(dark, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 })), { name: 'district:dark' });
    addMesh(tank, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 })), { name: 'district:tanks' });
    addMesh(wood, vc('wood'), { name: 'district:wood' }); addMesh(jaali, vc('jaali'), { name: 'district:jaali' });
    addMesh(fabric, vc('fabric', { side: THREE.DoubleSide, roughness: 0.95 }), { name: 'district:fabric' });
    addMesh(glassG, vc('glass'), { cast: false });
    const litMat = nightGlow(track(new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 0.1, roughness: 0.4 })), 0.1, 3);
    addMesh(litBox, litMat, { cast: false, name: 'district:litboxes' });
    report(0.72, 'Stringing the wires…'); await yieldIf();

    /* ---------- street furniture */
    buildFurniture(roads, lots); await yieldIf();
    buildChowk(); await yieldIf();
    buildForecourts();
    buildSkyline(); await yieldIf();
    buildShrubs();
    addMesh(dk.soil, vc('concrete', { color: 0xffffff, roughness: 1 }), { cast: false });
    const tm = surfaceMat('tactile', { polygonOffset: true }); addMesh(dk.tactile, tm, { cast: false, name: 'district:tactile' });
    applyNight();
    // initial lamps follow the current time of day
    try { const tod = (world && world.timeOfDay) || (sim.state && sim.state.timeOfDay) || 'day'; handle.setTimeOfDay(tod); } catch (e) { /* ignore */ }
    if (engine && engine.addUpdate) offs.push(engine.addUpdate((dt, t) => handle.update(dt, t)));
    report(1, 'District ready');
    return handle;
  }

  /* ---------- interiors */
  function buildInterior(L, g) {
    const { plaster, wood, metal, dark, fabric, litBox, W, GF } = g;
    const C = (h) => new THREE.Color(h);
    const w = L.w, d = Math.min(L.d - 0.6, 9.5), wallC = C(L.kind === 'bakery' ? 0xf3e2c4 : L.kind === 'bookshop' ? 0xe6dccb : 0xd9c19a);
    const floorC = C(L.kind === 'chai' ? 0x8a7a68 : 0xc9b49a);
    // floor, side walls, back wall, ceiling, front piers (open front)
    const fp = W(0, 0, -d / 2); plaster.box(w - 0.2, 0.06, d, fp[0], 0, fp[2], floorC, L.ry);
    for (const sx of [-1, 1]) { const p = W(sx * (w / 2 - 0.15), 0, -d / 2); plaster.box(0.3, GF, d, p[0], 0, p[2], wallC, L.ry); }
    const bp = W(0, 0, -d - 0.15); plaster.box(w, GF, 0.3, bp[0], 0, bp[2], wallC, L.ry);
    if (L.d - 0.6 > d + 0.4) { const rest = W(0, 0, -(d + L.d - 0.3) / 2 - 0.15); plaster.box(w, GF, L.d - d - 0.6, rest[0], 0, rest[2], C(L.color), L.ry); }
    const cp = W(0, 0, -d / 2); plaster.box(w, 0.3, d + 0.3, cp[0], GF - 0.3, cp[2], C(0xf4efe4), L.ry);
    for (const sx of [-1, 1]) { const p = W(sx * (w / 2 - 0.5), 0, 0.05); plaster.box(1.0, GF, 0.35, p[0], 0, p[2], C(L.color), L.ry); }
    // rolled-up shutter drum
    const sd = W(0, 0, 0.12); metal.box(w - 2, 0.45, 0.4, sd[0], GF - 0.75, sd[2], C(0x8d9196), L.ry);
    // colliders: walls (local boxes → world AABBs)
    const box = (lx0, lx1, lz0, lz1) => { const pts = [W(lx0, 0, lz0), W(lx1, 0, lz0), W(lx0, 0, lz1), W(lx1, 0, lz1)]; addCollider([Math.min(...pts.map((p) => p[0])), 0, Math.min(...pts.map((p) => p[2]))], [Math.max(...pts.map((p) => p[0])), 3.2, Math.max(...pts.map((p) => p[2]))]); };
    box(-w / 2, -w / 2 + 0.3, -d - 0.3, 0.2); box(w / 2 - 0.3, w / 2, -d - 0.3, 0.2); box(-w / 2, w / 2, -L.d + 0.3, -d); box(-w / 2, -w / 2 + 1.0, -0.15, 0.25); box(w / 2 - 1.0, w / 2, -0.15, 0.25);
    // ceiling light panels
    for (const lz of [-d * 0.3, -d * 0.7]) { const p = W(0, 0, lz); litBox.box(1.6, 0.06, 0.4, p[0], GF - 0.36, p[2], C(0xffffff), L.ry); }
    const lp = W(0, 0, -d * 0.5); const pl = new THREE.PointLight(0xffd8a0, 0, 12, 1.8); pl.position.set(lp[0], GF - 0.8, lp[2]); pl.userData.on = 6; root.add(pl); lights.push(pl);
    let label = '', ur = '', icon = '🚪', use = null, keeperOutfit = 'kurta';
    if (L.kind === 'chai') {
      label = 'Sukoon Chai Khana'; ur = 'سکون چائے خانہ'; icon = '🫖'; keeperOutfit = 'waistcoat';
      const ct = W(0, 0, -d + 1.6); wood.box(w - 2, 1.0, 0.8, ct[0], 0, ct[2], C(PAL.woodDark), L.ry);
      const st = W(-1.2, 0, -d + 1.6); metal.cyl(0.35, 0.4, 0.25, st[0], 1.0, st[2], C(0x2b2b2e), 12);
      for (let k = 0; k < 3; k++) { const kp = W(-1.6 + k * 0.5, 0, -d + 1.5); metal.cyl(0.14, 0.18, 0.32, kp[0], 1.25, kp[2], C(0xc9a227), 10); metal.cone(0.05, 0.12, kp[0], 1.57, kp[2], C(0xc9a227), 6); }
      for (let k = 0; k < 8; k++) { const kp = W(0.6 + (k % 4) * 0.22, 0, -d + 1.4 + Math.floor(k / 4) * 0.2); dark.cyl(0.04, 0.035, 0.09, kp[0], 1.0, kp[2], C(0xf4efe4), 8); }
      // charpais and benches inside and on the sidewalk
      for (const [lx, lz] of [[-w / 2 + 1.6, -d * 0.45], [w / 2 - 1.6, -d * 0.45], [-2.2, 2.6], [2.2, 2.6]]) {
        const cpo = W(lx, 0, lz); wood.box(1.0, 0.08, 1.9, cpo[0], 0.42, cpo[2], C(PAL.wood), L.ry); fabric.box(0.9, 0.04, 1.8, cpo[0], 0.5, cpo[2], C(0xe8dcc0), L.ry);
        for (const [ax, az] of [[-0.45, -0.9], [0.45, -0.9], [-0.45, 0.9], [0.45, 0.9]]) { const q = W(lx + ax, 0, lz + az); wood.box(0.08, 0.42, 0.08, q[0], 0, q[2], C(PAL.woodDark), L.ry); }
      }
      const menu = W(1.6, 0, -d + 0.05); if (label3d) { const lab = label3d('MENU (simulated prices)\nDoodh patti chai · Rs 60\nKashmiri chai · Rs 90\nRusk & biscuits · Rs 40', { size: 0.13, maxWidth: 1.6, bg: 'rgba(40,24,12,0.92)', border: '#e39b2d' }); lab.position.set(menu[0], 2.2, menu[2]); lab.rotation.y = L.ry; detail.add(lab); }
      use = () => serveChai();
    } else if (L.kind === 'bakery') {
      label = 'Shama Bakers'; ur = 'شمع بیکرز'; icon = '🥐'; keeperOutfit = 'shalwar';
      for (let k = 0; k < 2; k++) { const cp2 = W(-w / 4 + k * w / 2, 0, -d + 2.2); wood.box(w / 2 - 1, 0.95, 0.7, cp2[0], 0, cp2[2], C(0xe8dcc8), L.ry); g.glassG.box(w / 2 - 1, 0.45, 0.7, cp2[0], 0.95, cp2[2], 0xffffff, L.ry); }
      for (let s = 0; s < 3; s++) { const sh = W(0, 0, -d + 0.35); wood.box(w - 1.4, 0.05, 0.5, sh[0], 1.3 + s * 0.55, sh[2], C(PAL.wood), L.ry); for (let k = 0; k < 10; k++) { const bp2 = W(-w / 2 + 1.2 + k * (w - 2.4) / 9, 0, -d + 0.35); dark.sphere(0.13, bp2[0], 1.42 + s * 0.55, bp2[2], C([0xc8863a, 0xe0b070, 0xa8642a, 0xf0d8a0][(k + s) % 4]), 8, 0.6); } }
      for (let k = 0; k < 12; k++) { const bp2 = W(-w / 4 - 1 + (k % 6) * 0.35, 0, -d + 2.1 + Math.floor(k / 6) * 0.25); dark.sphere(0.09, bp2[0], 1.0, bp2[2], C([0xd89a50, 0xf3e0b0, 0x9a5028][k % 3]), 8, 0.7); }
      use = () => buyBread();
    } else {
      label = 'Indus Book Depot'; ur = 'سنڌو ڪتاب گهر'; icon = '📚'; keeperOutfit = 'kurta';
      for (const sx of [-1, 1]) for (let s = 0; s < 5; s++) {
        const sp = W(sx * (w / 2 - 0.55), 0, -d / 2); wood.box(0.5, 0.04, d - 1.5, sp[0], 0.3 + s * 0.62, sp[2], C(PAL.woodDark), L.ry);
        for (let k = 0; k < Math.floor((d - 1.6) / 0.09); k += 1) { const bp2 = W(sx * (w / 2 - 0.55), 0, -d + 0.8 + k * 0.09); const hh = 0.3 + ((k * 7 + s * 3) % 5) * 0.04; dark.box(0.32, hh, 0.07, bp2[0], 0.34 + s * 0.62, bp2[2], C([0x8f1d2c, 0x26346b, 0x2f7d7a, 0xe39b2d, 0x5b3a22, 0xd8d0c2, 0x3b4252][(k + s * 2) % 7]), L.ry); }
      }
      const tb = W(0, 0, -d * 0.45); wood.box(2.2, 0.85, 1.2, tb[0], 0, tb[2], C(PAL.wood), L.ry);
      for (let k = 0; k < 9; k++) { const bp2 = W(-0.8 + (k % 3) * 0.6, 0, -d * 0.45 - 0.35 + Math.floor(k / 3) * 0.35); dark.box(0.42, 0.06 + (k % 2) * 0.04, 0.3, bp2[0], 0.86, bp2[2], C([0x8f1d2c, 0x26346b, 0x2f7d7a][k % 3]), L.ry + (k % 3 - 1) * 0.2); }
      use = () => readBook();
    }
    // shopkeeper (humanoid if available)
    try {
      const hm = require('../people/humanoid.js');
      const p = hm.createHumanoid(THREE, { lookIndex: 30 + bi3(L), height: 1.7, outfit: keeperOutfit, tier, name: label + ' keeper', sim });
      const kp = W(0.8, 0, -d + 0.8); p.group.position.set(kp[0], L.kind === 'chai' ? 0 : 0, kp[2]); p.group.rotation.y = L.ry; if (p.setPose) p.setPose('idle');
      detail.add(p.group); people.push({ p, pos: new THREE.Vector3(kp[0], 1.6, kp[2]) });
    } catch (e) { /* humanoid optional */ }
    const ip = W(0, 0, -d * 0.45); const it = addInteractable({ id: 'district:' + L.kind, pos: [ip[0], 1.3, ip[2]], radius: 3.2, label: label + ' — ' + (L.kind === 'chai' ? 'order a chai' : L.kind === 'bakery' ? 'buy fresh bread' : 'browse a book'), onUse: use, kind: 'shop' });
    void it;
    const pts = [W(-w / 2, 0, -d - 0.2), W(w / 2, 0, -d - 0.2), W(-w / 2, 0, 0.2), W(w / 2, 0, 0.2)];
    const rect = { minX: Math.min(...pts.map((q) => q[0])) + 0.2, maxX: Math.max(...pts.map((q) => q[0])) - 0.2, minZ: Math.min(...pts.map((q) => q[2])) + 0.2, maxZ: Math.max(...pts.map((q) => q[2])) - 0.2 };
    handle.interiors.push({ id: L.kind, rect, name: label, ur, icon, entry: W(0, 1.65, 2.2), yaw: L.ry + Math.PI });
    const areas = sim.services && sim.services.areas; if (areas && areas.addInterior) areas.addInterior(L.kind, rect, { name: label, ur, icon, outdoor: 'district' });
  }
  function bi3(L) { return Math.abs(Math.round(L.fx * 7 + L.fz * 3)) % 40; }

  /* shop interactions (simulated purchases; nothing is recorded but the event) */
  const ui = () => (sim.services && sim.services.ui) || null;
  const toast = (m) => { const u = ui(); if (u && u.toast) u.toast(m); };
  const cap = (text) => { try { sim.bus.emit('caption', { text, speaker: 'Shopkeeper' }); } catch (e) { /* ignore */ } };
  function serveChai() {
    cap('Shopkeeper: “Doodh patti, garam garam — please sit, take your time.”');
    toast('☕ You order a doodh patti chai (simulated Rs 60). Sit on a charpai and enjoy it.');
    sim.bus.emit('activity:done', { id: 'district:chai', area: 'district' }); sim.bus.emit('shop:visit', { shop: 'chai' });
  }
  function buyBread() {
    cap('Shopkeeper: “Fresh naan-khatai and bun from the morning batch.”');
    toast('🥐 You buy a warm naan-khatai (simulated Rs 50).');
    sim.bus.emit('activity:done', { id: 'district:bakery', area: 'district' }); sim.bus.emit('shop:visit', { shop: 'bakery' });
  }
  function readBook() {
    const g = (sim.data && sim.data.glossary) || null; let entry = null;
    if (Array.isArray(g) && g.length) entry = g[Math.floor(Math.random() * g.length)];
    const u = ui();
    if (u && u.modal && entry) {
      u.modal({ title: '📚 Indus Book Depot — a page from a psychology primer', body: `<p><b>${esc(entry.term)}</b>${entry.ur ? ` <span lang="ur" dir="rtl">(${esc(entry.ur)})</span>` : ''}</p><p>${esc(entry.def)}</p><p class="note">From the IIBS glossary · browsing is free.</p>`, actions: [{ label: 'Put it back', value: null }] });
    } else toast('📚 You browse a well-thumbed psychology primer.');
    sim.bus.emit('activity:done', { id: 'district:bookshop', area: 'district' }); sim.bus.emit('shop:visit', { shop: 'bookshop' });
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  /* ---------- lamps, utility poles + wires, traffic lights, bus shelters, carts */
  function buildFurniture(roads, lots) {
    const C = (h) => new THREE.Color(h);
    const steel = new GB(), conc = new GB({ uvScale: 0.6 }), wire = [], shelter = new GB(), glass = new GB(), red = new GB();
    // street lamps (sidewalk + median double-arm)
    const heads = [];
    const lamp = (x, z, ry, dbl) => {
      steel.cyl(0.07, 0.12, 8.5, x, 0.18, z, C(0x6b6e73), 8); steel.cyl(0.18, 0.22, 0.6, x, 0.18, z, C(0x55585c), 8);
      for (const sgn of dbl ? [-1, 1] : [1]) { const ax = Math.sin(ry) * sgn, az = Math.cos(ry) * sgn; steel.rod([x, 8.4, z], [x + ax * 1.8, 8.75, z + az * 1.8], 0.045, C(0x6b6e73)); heads.push([x + ax * 1.95, 8.62, z + az * 1.95, ry + (sgn < 0 ? Math.PI : 0)]); }
      addCollider([x - 0.18, 0, z - 0.18], [x + 0.18, 3, z + 0.18]);
    };
    for (const [x, z, ry] of roads.lampSpots) lamp(x, z, ry, false);
    for (const [x, z, ry] of roads.medianSpots) lamp(x, z, ry + Math.PI / 2, true);
    const headGeo = new THREE.BoxGeometry(0.7, 0.14, 0.32); ownedGeo.add(headGeo);
    const headMat = nightGlow(track(new THREE.MeshStandardMaterial({ color: 0xf4f1e8, emissive: 0xfff1d0, emissiveIntensity: 0.05, roughness: 0.4 })), 0.05, 5);
    const headIM = new THREE.InstancedMesh(headGeo, headMat, Math.max(1, heads.length)); const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
    heads.forEach(([x, y, z, ry], i) => { _q.setFromEuler(new THREE.Euler(0, ry + Math.PI / 2, 0)); headIM.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q, _s)); }); headIM.count = heads.length; headIM.castShadow = false; root.add(headIM); meshes.push(headIM);
    // light pools on the ground at night (soft additive decals)
    if (hasDOM()) {
      const c = cv(128, 128), g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.55)'); gr.addColorStop(0.5, 'rgba(255,190,120,0.18)'); gr.addColorStop(1, 'rgba(255,180,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const poolMat = track(new THREE.MeshBasicMaterial({ map: wrapTex(c, true, false), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      const pg = new THREE.PlaneGeometry(14, 14); pg.rotateX(-Math.PI / 2); ownedGeo.add(pg);
      const pools = new THREE.InstancedMesh(pg, poolMat, Math.max(1, heads.length)); heads.forEach(([x, , z], i) => { pools.setMatrixAt(i, _m.makeTranslation(x, 0.21, z)); }); pools.count = heads.length; pools.renderOrder = 2; pools.visible = false; root.add(pools); nightVis.push(pools); meshes.push(pools);
    }
    // a few real lights near the gate forecourt and the chowk
    for (const [x, z] of [[-14, 258], [14, 258], [0, 312], [262, -14], [262, 14]]) { const pl = new THREE.PointLight(0xffd6a0, 0, 26, 1.6); pl.position.set(x, 7.5, z); pl.userData.on = 40; root.add(pl); lights.push(pl); }

    // utility poles along the building side of sidewalks + catenary wires + service drops
    for (const line of roads.sidewalkLines) {
      const s = line.seg, sd = line.side; const off = sd * (s.hw + 0.3 + 3.6);
      const poles = []; for (let t = line.t0 + 8; t < line.t1 - 4; t += 34) poles.push([s.a[0] + s.ux * t - s.uz * off, s.a[1] + s.uz * t + s.ux * off]);
      poles.forEach(([x, z], i) => {
        conc.cyl(0.11, 0.17, 10, x, 0.18, z, C(0xb8b2a6), 6);
        const ax = -s.uz, az = s.ux; conc.box(0.12, 0.12, 2.4, x, 9.2, z, C(0x9a958c), Math.atan2(ax, az));
        for (const k of [-1, 0, 1]) dark3(x + ax * k * 1.0, 9.35, z + az * k * 1.0);
        if (i % 5 === 2) { steel.box(0.9, 1.1, 0.7, x + s.ux * 0.6, 6.4, z + s.uz * 0.6, C(0x7a7f73)); steel.cyl(0.08, 0.08, 0.5, x + s.ux * 0.6, 7.5, z + s.uz * 0.6, C(0x5a5f55), 6); steel.box(1.6, 0.1, 0.1, x, 6.3, z, C(0x55585c), Math.atan2(s.ux, s.uz)); }
        addCollider([x - 0.2, 0, z - 0.2], [x + 0.2, 3, z + 0.2]);
        if (i > 0) { const [px, pz] = poles[i - 1]; for (const k of [-1, 0, 1]) sag(wire, [px + ax * k, 9.35, pz + az * k], [x + ax * k, 9.35, z + az * k], 0.55 + Math.abs(k) * 0.08); sag(wire, [px, 7.2, pz], [x, 7.2, z], 0.9); sag(wire, [px, 7.0, pz], [x, 7.0, z], 1.1); }
        // service drops to the nearest facade
        if (!LOW) { let best = null, bd = 30; for (const L of lots) { const d = Math.hypot(L.fx - x, L.fz - z); if (d < bd) { bd = d; best = L; } } if (best && i % 2 === 0) { const sy = 4.2 + 3.3 * Math.min(2, best.storeys - 1) - 0.4; sag(wire, [x, 7.2, z], [best.fx + Math.sin(best.ry) * 0.05, sy, best.fz + Math.cos(best.ry) * 0.05], 0.5); } }
      });
    }
    function dark3(x, y, z) { red.cyl(0.05, 0.07, 0.18, x, y - 0.05, z, C(0x7c4a3a), 6); }
    // traffic lights from the shared signal list
    const bulbs = [];
    for (const sg of signals.list) {
      const [x, z] = sg.pos; const face = sg.heading + Math.PI; // the lamps face the oncoming traffic
      steel.cyl(0.07, 0.09, 3.0, x, 0.18, z, C(0x2b2d31), 8);
      const fx = Math.sin(face), fz = Math.cos(face);
      steel.box(0.38, 1.05, 0.28, x, 2.4, z, C(0x1d1f22), face);
      steel.box(0.5, 1.2, 0.04, x - fx * 0.16, 2.33, z - fz * 0.16, C(0x111214), face);
      for (let k = 0; k < 3; k++) { steel.cyl(0.13, 0.13, 0.09, x + fx * 0.13, 3.18 - k * 0.32, z + fz * 0.13, C(0x1a1b1d), 8); bulbs.push({ x: x + fx * 0.17, y: 3.15 - k * 0.32, z: z + fz * 0.17, sg, k }); }
      // pedestrian head (walk / don't walk) on the same pole, facing across the road
      const px = Math.sin(sg.heading + Math.PI / 2), pz = Math.cos(sg.heading + Math.PI / 2);
      steel.box(0.3, 0.55, 0.22, x + px * 0.2, 1.7, z + pz * 0.2, C(0x1d1f22), sg.heading + Math.PI / 2);
      for (let k = 0; k < 2; k++) bulbs.push({ x: x + px * 0.32, y: 2.1 - k * 0.24, z: z + pz * 0.32, sg, k: 3 + k, ped: true });
      addCollider([x - 0.2, 0, z - 0.2], [x + 0.2, 3, z + 0.2]);
    }
    const bulbGeo = new THREE.SphereGeometry(0.1, 10, 6); ownedGeo.add(bulbGeo);
    const bulbMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    const bulbIM = new THREE.InstancedMesh(bulbGeo, bulbMat, Math.max(1, bulbs.length)); bulbIM.castShadow = false;
    bulbs.forEach((b, i) => { bulbIM.setMatrixAt(i, _m.makeTranslation(b.x, b.y, b.z)); bulbIM.setColorAt(i, C(0x222222)); }); bulbIM.count = bulbs.length; root.add(bulbIM); meshes.push(bulbIM);
    const ON = { 0: C(0xff2a1a).multiplyScalar(2.2), 1: C(0xffa500).multiplyScalar(2.2), 2: C(0x22ff66).multiplyScalar(2.0), 3: C(0xff3b2a).multiplyScalar(1.8), 4: C(0xe8fff0).multiplyScalar(1.8) };
    const OFF = [C(0x3a0d0a), C(0x3a2a08), C(0x0b2a14), C(0x2a0b08), C(0x1e2a22)];
    let acc = 1;
    updaters.push((dt, t) => {
      acc += dt; if (acc < 0.2) return; acc = 0;
      bulbs.forEach((b, i) => {
        let on;
        if (b.ped) { const walk = signals.walk(b.sg.junction, t); on = b.k === 4 ? walk : !walk; }
        else { const ph = b.sg.phase(t); on = (b.k === 0 && ph === 'red') || (b.k === 1 && ph === 'amber') || (b.k === 2 && ph === 'green'); }
        bulbIM.setColorAt(i, on ? ON[b.k] : OFF[b.k]);
      });
      if (bulbIM.instanceColor) bulbIM.instanceColor.needsUpdate = true;
    });
    // bus shelters on the main road
    const main = roads.segments.filter((s) => s.road.id === 'main');
    const shelterAt = (x, side) => {
      const s = main.find((q) => (x - q.a[0]) * q.ux >= 0 && (x - q.a[0]) * q.ux <= q.L); if (!s) return;
      const z = s.a[1] + side * (s.hw + 0.3 + 2.6); const ry = side > 0 ? Math.PI : 0;
      const C2 = C(0x2f7d7a);
      for (const sx of [-1.6, 1.6]) { shelter.box(0.1, 2.6, 0.1, x + sx, 0.18, z - side * 1.0, C2); shelter.box(0.1, 2.4, 0.1, x + sx, 0.18, z + side * 0.4, C2); }
      shelter.boxC(3.6, 0.08, 1.8, x, 2.85, z - side * 0.3, C(0xe8e0d0), side * 0.08, 0, 0);
      glass.box(3.3, 1.8, 0.03, x, 0.7, z - side * 1.02, 0xffffff); shelter.box(3.0, 0.06, 0.4, x, 0.62, z - side * 0.8, C(0x9a9ea3));
      if (label3d) { const lab = label3d('BUS STOP · بس اسٹاپ\nIIBS Main Gate · Chowk · Saddar (fictional route 7)', { size: 0.12, maxWidth: 2.2, bg: 'rgba(15,118,110,0.95)', border: '#f3e7cf' }); lab.position.set(x, 2.45, z + side * 0.5); lab.rotation.y = ry; detail.add(lab); }
      addCollider([x - 1.7, 0, z - side * 1.1 - 0.15], [x + 1.7, 2.9, z - side * 1.1 + 0.15].map((v, i) => v)); addCollider([Math.min(x - 1.5, x + 1.5), 0, Math.min(z - side * 1.0, z - side * 0.6)], [x + 1.5, 0.66, Math.max(z - side * 1.0, z - side * 0.6)]);
    };
    shelterAt(-62, -1); shelterAt(62, -1); shelterAt(-96, 1); shelterAt(96, 1);
    // fruit carts (thela) and a paan kiosk near the gate forecourt and the chowk
    const cart = (x, z, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry); const P2 = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
      const [a0, a1] = P2(0, 0); shelter.box(2.2, 0.1, 1.1, a0, 0.85, a1, C(PAL.wood), ry);
      for (const [lx, lz] of [[-0.9, -0.45], [0.9, -0.45], [-0.9, 0.45], [0.9, 0.45]]) { const [q0, q1] = P2(lx, lz); shelter.box(0.06, 0.65, 0.06, q0, 0.2, q1, C(PAL.woodDark), ry); }
      for (const lx of [-0.6, 0.6]) { const [q0, q1] = P2(lx, 0.62); shelter.rod([q0, 0.42, q1], [q0, 0.42, q1 + 0.001], 0.32, C(0x222222)); }
      const fruitC = [0xe8a93a, 0xd9381e, 0x7fb03a, 0xf2d24a, 0xb0233a];
      for (let k = 0; k < 18; k++) { const [q0, q1] = P2(-0.9 + (k % 6) * 0.36, -0.35 + Math.floor(k / 6) * 0.35); red.sphere(0.1, q0, 1.0 + (k % 3) * 0.02, q1, C(fruitC[(k + Math.round(x)) % 5]), 8); }
      const [u0, u1] = P2(0, 0); shelter.rod([u0, 0.9, u1], [u0, 2.5, u1], 0.025, C(0x666666)); shelter.cone(1.25, 0.45, u0, 2.3, u1, C([PAL.crimson, PAL.teal, PAL.saffron][Math.abs(Math.round(x)) % 3]), 10);
      addCollider([x - 1.2, 0, z - 1.2], [x + 1.2, 1.1, z + 1.2]);
    };
    cart(-20, 253.5, 0); cart(22, 253.5, 0.2); cart(-12, 287, Math.PI / 2); cart(253, 22, Math.PI / 2);
    addMesh(steel, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 })), { name: 'district:steel' });
    addMesh(conc, vc('concrete', { roughness: 0.9 }), { name: 'district:poles' });
    if (wire.length) { const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); wg.computeBoundingSphere(); const wl = new THREE.LineSegments(wg, track(new THREE.LineBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.85 }))); wl.name = 'district:wires'; root.add(wl); meshes.push(wl); }
    addMesh(shelter, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 })), { name: 'district:shelters' });
    addMesh(glass, vc('glass'), { cast: false }); addMesh(red, track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), {});
  }
  function sag(arr, a, b, depth) {
    const n = 10; let prev = a;
    for (let i = 1; i <= n; i++) { const t = i / n; const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - depth * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; arr.push(prev[0], prev[1], prev[2], p[0], p[1], p[2]); prev = p; }
  }

  /* ---------- the chowk: island, fountain, fictional monument "Yadgar-e-Ilm" (Monument to Learning) */
  let jets = null;
  function buildChowk() {
    const RB = layout.ROUNDABOUT; if (!RB) return; const [cx, cz] = RB.center; const C = (h) => new THREE.Color(h);
    const stone = new GB({ uvScale: 0.5 }), bronze = new GB(), grass = new GB({ uvScale: 0.3 });
    const rIn = RB.radius - 9 - 0.3;
    grass.cyl(rIn, rIn, 0.22, cx, 0, cz, C(0x6f8f45), 40);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8, R = 5.2; const L = 2 * R * Math.tan(Math.PI / 8) + 0.05; stone.box(L, 0.7, 0.5, cx + Math.sin(a) * R, 0.2, cz + Math.cos(a) * R, C(0xe8dfcf), a); }
    stone.cyl(1.6, 2.2, 0.8, cx, 0.2, cz, C(0xd6cbb8), 8); stone.cyl(1.2, 1.5, 0.6, cx, 1.0, cz, C(0xc9a77a), 8);
    stone.cyl(0.42, 0.55, 7.5, cx, 1.6, cz, C(0xe8dfcf), 12); for (let k = 0; k < 4; k++) stone.cyl(0.62, 0.62, 0.22, cx, 2.6 + k * 1.6, cz, C(PAL.brick), 12);
    // lotus capital + open bronze book
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; bronze.boxC(0.28, 0.9, 0.06, cx + Math.sin(a) * 0.55, 9.5, cz + Math.cos(a) * 0.55, C(0xb8862b), 0.55, a, 0); }
    bronze.boxC(1.3, 0.05, 0.9, cx - 0.62, 10.2, cz, C(0xc9a227), 0, 0, 0.25); bronze.boxC(1.3, 0.05, 0.9, cx + 0.62, 10.2, cz, C(0xc9a227), 0, 0, -0.25);
    bronze.sphere(0.18, cx, 10.75, cz, C(0xffd27a), 10);
    addCollider([cx - 5.6, 0, cz - 5.6], [cx + 5.6, 0.9, cz + 5.6]);
    if (label3d) for (const ry of [0, Math.PI]) { const lab = label3d('Yadgar-e-Ilm · یادگارِ علم · يادگار علم\nMonument to Learning (fictional)', { size: 0.2, maxWidth: 2.9, bg: 'rgba(38,52,107,0.95)' }); lab.position.set(cx + Math.sin(ry) * 1.52, 1.3, cz + Math.cos(ry) * 1.52); lab.rotation.y = ry; detail.add(lab); }
    addMesh(stone, vc('marble', { roughness: 0.45 }), { name: 'district:monument' }); addMesh(bronze, vc('brass', { metalness: 0.9, roughness: 0.35 }), {}); addMesh(grass, vc('grass'), { cast: false });
    const water = new THREE.Mesh(new THREE.CircleGeometry(5.0, 8).rotateX(-Math.PI / 2).rotateY(Math.PI / 8), libGet('water') || vc('glass')); water.position.set(cx, 0.72, cz); root.add(water); meshes.push(water);
    const jm = track(new THREE.MeshStandardMaterial({ color: 0xd8f0f8, transparent: true, opacity: 0.5, roughness: 0.05, emissive: 0x4f8fa0, emissiveIntensity: 0.25, depthWrite: false }));
    const jg = new THREE.CylinderGeometry(0.03, 0.09, 1, 6, 1, true); ownedGeo.add(jg);
    jets = new THREE.InstancedMesh(jg, jm, 8); jets.castShadow = false; detail.add(jets); meshes.push(jets);
    const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
    const set = (t) => { const calm = sim.settings && (sim.settings.reducedMotion || sim.settings.photosafe); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const h = 1.6 * (calm ? 1 : 0.8 + 0.2 * Math.sin(t * 2 + i)); _q.setFromEuler(new THREE.Euler(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35)); jets.setMatrixAt(i, _m.compose(_p.set(cx + Math.sin(a) * 3.6, 0.72 + h / 2, cz + Math.cos(a) * 3.6), _q, _s.set(1, h, 1))); } jets.instanceMatrix.needsUpdate = true; };
    set(0); updaters.push((dt, t) => { if (detail.visible) set(t); });
  }

  /* ---------- forecourts in front of the two gates (paved, planters, benches, rickshaw stand) */
  function buildForecourts() {
    const C = (h) => new THREE.Color(h); const pave = new GB({ uvScale: 0.5 }), brick = new GB();
    const G = layout.ZONES.gatehouse, E = layout.ZONES.exitgate;
    if (G) { const z0 = G.center[2] + G.size / 2, z1 = 256.5; pave.box(60, 0.1, z1 - z0, G.center[0], 0, (z0 + z1) / 2, C(0xd8cbb4)); for (const sx of [-1, 1]) { pave.box(6, 0.1, z0 - 238, sx * 27, 0, (z0 + 238) / 2, C(0xd8cbb4)); brick.box(2.2, 0.55, 2.2, sx * 27, 0.1, 252, C(PAL.brick)); dk.shrubSpots.push([sx * 27, 252, 0.65, 0.9]); } if (label3d) { const lab = label3d('Auto-rickshaw & taxi stand · رکشہ اسٹینڈ', { size: 0.16, maxWidth: 3, bg: 'rgba(143,29,44,0.94)', border: '#f3e7cf' }); lab.position.set(-28.6, 2.0, 254.5); detail.add(lab); brick.box(0.12, 2.3, 0.12, -28.6, 0, 254.4, C(0x333333)); } addCollider([-29.1, 0, 250.9], [-24.9, 0.7, 253.1]); addCollider([24.9, 0, 250.9], [29.1, 0.7, 253.1]); }
    if (E) { const x0 = E.center[0] + E.size / 2, x1 = 259.5; pave.box(x1 - x0, 0.1, 44, (x0 + x1) / 2, 0, E.center[2], C(0xd8cbb4)); }
    addMesh(pave, surfaceMat('pavers'), { cast: false, name: 'district:forecourt' }); addMesh(brick, vc('brick'), {});
  }

  /* ---------- skyline ring + haze closing the district edge */
  function buildSkyline() {
    const far = (engine && engine.camera && engine.camera.far) || 600; const r0 = Math.min(560, Math.max(420, far - 140)), r1 = Math.min(far - 20, r0 + 150);
    const n = LOW ? 110 : 220; const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0); ownedGeo.add(geo);
    let winTex = null;
    if (hasDOM()) { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); const r = mkRng('sky'); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (r.random() < 0.4) { g.fillStyle = r.random() < 0.3 ? '#cfe6ff' : '#ffd28a'; g.fillRect(x * 8 + 2, y * 8 + 3, 4, 3); } winTex = wrapTex(c, true); winTex.repeat.set(3, 4); }
    const mat = nightGlow(track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0 })), 0, 0.9);
    const im = new THREE.InstancedMesh(geo, mat, n); const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(); const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.random() * 0.02; const r = rng.range(r0, r1);
      const urban = Math.max(0, Math.cos(a - Math.PI * 0.25)); // denser/taller towards the south-east (the city)
      const h = rng.range(8, 22) + urban * rng.range(0, 38) * (rng.chance(0.15) ? 1.8 : 1);
      _q.setFromEuler(new THREE.Euler(0, a + rng.random() * 0.3, 0));
      im.setMatrixAt(i, _m.compose(_p.set(Math.sin(a) * r, 0, Math.cos(a) * r), _q, _s.set(rng.range(14, 34), h, rng.range(12, 26))));
      col.setHSL(0.08 + rng.random() * 0.05, 0.12, 0.62 + rng.random() * 0.14); im.setColorAt(i, col);
    }
    im.castShadow = false; im.receiveShadow = false; im.name = 'district:skyline'; root.add(im); meshes.push(im);
    // minarets / water towers punctuating the skyline
    const tw = new GB(); for (let i = 0; i < 10; i++) { const a = rng.random() * Math.PI * 2, r = rng.range(r0, r1); const x = Math.sin(a) * r, z = Math.cos(a) * r; if (i % 2) { tw.cyl(1.2, 1.6, 34, x, 0, z, 0xe6dccb, 10); tw.cyl(2.0, 2.0, 1.2, x, 26, z, 0xd8cbb4, 10); tw.sphere(1.6, x, 35.5, z, 0xd8cbb4, 10, 1.3); } else { tw.cyl(0.9, 0.9, 20, x, 0, z, 0x8a8f96, 8); tw.cyl(5, 5, 6, x, 20, z, 0xb8bcc2, 12); } }
    addMesh(tw, vc('plaster'), { cast: false, name: 'district:towers' });
  }

  /* ---------- shrubs in the median / balcony pots / forecourt planters (instanced blobs) */
  function buildShrubs() {
    const spots = dk.shrubSpots; if (!spots.length) return;
    const g = new THREE.IcosahedronGeometry(0.5, 1); ownedGeo.add(g);
    const leaf = libGet('grass'); const m = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, map: leaf && leaf.map ? leaf.map : null }));
    const im = new THREE.InstancedMesh(g, m, spots.length); const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(); const col = new THREE.Color();
    spots.forEach(([x, z, y, sc], i) => { const s = (sc || 0.8) * (0.8 + rng.random() * 0.5); _q.setFromEuler(new THREE.Euler(0, rng.random() * 6, 0)); im.setMatrixAt(i, _m.compose(_p.set(x, (y || 0.2) + s * 0.35, z), _q, _s.set(s * 1.2, s, s * 1.2))); col.setHSL(0.24 + rng.random() * 0.08, 0.45, 0.24 + rng.random() * 0.1); if (rng.chance(0.15)) col.setHSL(0.95, 0.6, 0.55); im.setColorAt(i, col); });
    im.castShadow = true; root.add(im); meshes.push(im);
  }

  /* ---------- per-frame: shopkeepers, detail streaming */
  const _cp = new THREE.Vector3();
  updaters.push((dt, t) => {
    const cam = engine && engine.camera; if (!cam) return; cam.getWorldPosition(_cp);
    const r = Math.hypot(_cp.x, _cp.z);
    detail.visible = r > 150 || _cp.y > 40;
    for (const q of people) { const near = _cp.distanceTo(q.pos) < 30; q.p.group.visible = near; if (near && q.p.update) q.p.update(dt, t, cam); }
  });

  function dispose() {
    for (const o of offs) if (typeof o === 'function') o();
    for (const q of people) { try { if (q.p.dispose) q.p.dispose(); } catch (e) { /* ignore */ } }
    root.traverse((o) => { if (o.geometry && !(world && world.GeoBuilder && false)) { try { o.geometry.dispose(); } catch (e) { /* ignore */ } } });
    for (const g of ownedGeo) g.dispose(); for (const m of ownedMats) m.dispose(); for (const t of ownedTex) t.dispose();
    if (world && world.colliders) for (const b of colliders) { const i = world.colliders.indexOf(b); if (i >= 0) world.colliders.splice(i, 1); }
    if (world && world.interactables) for (const it of interactables) { const i = world.interactables.indexOf(it); if (i >= 0) world.interactables.splice(i, 1); }
    const areas = sim.services && sim.services.areas; if (areas && areas.removeInterior) for (const it of handle.interiors) areas.removeInterior(it.id);
    if (root.parent) root.parent.remove(root);
    if (world && world.district === handle) world.district = null;
    if (world && world.handles && world.handles.district === handle) delete world.handles.district;
  }

  handle.ready = build().catch((e) => { if (typeof console !== 'undefined') console.warn('[ZEHN] district build failed (disabled):', e); try { dispose(); } catch (er) { /* ignore */ } return handle; });
  return handle;
}

module.exports = { buildDistrict, planLots, SHOPS, BILLBOARDS };
