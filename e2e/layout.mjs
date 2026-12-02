// Layout gate (V2 G22): at each viewport, every HUD/dock control is fully on-screen, no two controls overlap,
// every panel is reachable through the dock flyouts (scrolling the flyout if needed) and the launcher,
// and the dock never covers the crosshair. Browser zoom 125%/150% is covered by the smaller CSS viewports.
// Usage: node e2e/layout.mjs  → e2e/out/layout.json ; exit 1 on any violation.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = pathToFileURL(path.join(root, 'dist', 'ZEHN_Psychology_Lab_Simulator.html')).href + '?e2e=1&quality=low&skipzones=all';
const VIEWPORTS = [
  [1920, 1080, '1080p'], [1536, 864, '1536@125%=1920'], [1366, 768, 'laptop'], [1280, 720, '720p'],
  [1152, 648, '1440@125%'], [1024, 600, 'netbook'], [1024, 576, '1536@150%'], [853, 480, '1280@150%'], [390, 844, 'phone portrait'],
];
const out = { file: FILE, results: [] };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failures = 0;
for (const [W, H, name] of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await page.goto(FILE);
  await page.waitForFunction(() => document.getElementById('boot').classList.contains('done'), null, { timeout: 120000 });
  await page.waitForTimeout(300);
  const res = await page.evaluate(async () => {
    const W = innerWidth, H = innerHeight, v = [];
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden]'); };
    const controls = () => Array.from(document.querySelectorAll('.hud-top button, .hud-bottom button, .dock button')).filter(visible);
    const rect = (el) => el.getBoundingClientRect();
    const inside = (r, pad = 0) => r.left >= -pad && r.top >= -pad && r.right <= W + pad && r.bottom <= H + pad;
    const label = (el) => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 40);
    const cs = controls();
    for (const el of cs) if (!inside(rect(el), 0.5)) v.push('clipped: ' + label(el) + ' ' + JSON.stringify(rect(el)));
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      if (cs[i].contains(cs[j]) || cs[j].contains(cs[i])) continue;
      const a = rect(cs[i]), b = rect(cs[j]);
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 1 && iy > 1) v.push('overlap: ' + label(cs[i]) + ' × ' + label(cs[j]));
    }
    // bars must not overlap each other
    const bars = ['.hud-top', '.hud-bottom', '.dock'].map((s) => document.querySelector(s)).filter((e) => e && visible(e));
    for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) { const a = rect(bars[i]), b = rect(bars[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) v.push('bar overlap: ' + bars[i].className + ' × ' + bars[j].className); }
    // dock never covers the crosshair
    const d = rect(document.querySelector('.dock')); if (W / 2 >= d.left && W / 2 <= d.right && H / 2 >= d.top && H / 2 <= d.bottom) v.push('dock covers crosshair');
    // every panel reachable via flyouts
    const reached = new Set();
    for (const g of Array.from(document.querySelectorAll('.dock-btn[data-group]'))) {
      g.click(); await new Promise((r) => setTimeout(r, 30));
      const fly = document.querySelector('.flyout');
      if (!fly || fly.hidden) { v.push('flyout did not open: ' + g.dataset.group); continue; }
      const fr = rect(fly); if (!inside(fr, 0.5)) v.push('flyout clipped: ' + g.dataset.group + ' ' + JSON.stringify(fr));
      for (const it of fly.querySelectorAll('[data-panel]')) {
        it.scrollIntoView({ block: 'nearest' });
        const r = rect(it), f2 = rect(fly);
        if (r.top >= f2.top - 1 && r.bottom <= f2.bottom + 1 && inside(r, 0.5)) reached.add(it.dataset.panel); else v.push('panel not reachable: ' + it.dataset.panel);
      }
      g.click(); await new Promise((r) => setTimeout(r, 10));
    }
    const total = window.__zehnTest.panels().length;
    if (reached.size !== total) v.push(`only ${reached.size}/${total} panels reachable via dock`);
    // open a panel: drawer on-screen, dock still visible and not covered
    window.__zehnTest.openPanel('stats'); await new Promise((r) => setTimeout(r, 50));
    const dr = rect(document.querySelector('.drawer'));
    if (!inside(dr, 0.5)) v.push('drawer clipped ' + JSON.stringify(dr));
    const dk = rect(document.querySelector('.dock'));
    if (Math.min(dr.right, dk.right) - Math.max(dr.left, dk.left) > 1 && Math.min(dr.bottom, dk.bottom) - Math.max(dr.top, dk.top) > 1) v.push('drawer covers dock');
    window.__zehnTest.closePanel();
    // more menu on-screen
    const mb = Array.from(document.querySelectorAll('.hud-bottom button')).find((b) => /More/.test(b.title || ''));
    if (mb) { mb.click(); await new Promise((r) => setTimeout(r, 20)); const mm = document.querySelector('.more-menu'); if (!inside(rect(mm), 0.5)) v.push('more menu clipped'); for (const it of mm.querySelectorAll('button')) if (!inside(rect(it), 0.5)) v.push('more item clipped: ' + label(it)); mb.click(); }
    return { controls: cs.length, reached: reached.size, total, violations: v };
  });
  if (res.violations.length || errs.length) failures++;
  out.results.push({ viewport: `${W}x${H}`, name, ...res, errors: errs });
  await page.screenshot({ path: path.join(root, 'e2e', 'out', `layout_${W}x${H}.png`) }).catch(() => {});
  console.log(`[layout] ${W}x${H} ${name}: controls ${res.controls}, panels ${res.reached}/${res.total}, violations ${res.violations.length}${res.violations.length ? ' → ' + res.violations.slice(0, 4).join(' | ') : ''}`);
  await page.close();
}
await browser.close();
fs.mkdirSync(path.join(root, 'e2e', 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'e2e', 'out', 'layout.json'), JSON.stringify(out, null, 1));
console.log(failures ? `LAYOUT FAIL (${failures} viewports)` : 'LAYOUT PASS');
process.exitCode = failures ? 1 : 0;
