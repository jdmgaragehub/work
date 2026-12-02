// Shared boot smoke test for agents (V2). Boots the built game headless, optionally runs a JS snippet,
// takes screenshots, and prints console errors + engine stats. Each agent passes its own --out dir.
// Usage: node tools/smoke.mjs --out=<dir> [--q="&quality=medium"] [--js="<code run in page, may await>"] [--shots=name1,name2] [--wait=3000] [--size=1280x720]
// In --js you can use window.__zehnTest (see src/main.js) and window.ZEHN (the sim). Call `await shot("name")` to capture.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const out = path.resolve(arg('out', path.join(root, 'e2e', 'out', 'smoke')));
const [W, H] = arg('size', '1280x720').split('x').map(Number);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [], warns = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack || e).slice(0, 600)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); else if (m.type() === 'warning') warns.push(m.text().slice(0, 200)); });
page.on('crash', () => errors.push('PAGE CRASH'));
const url = pathToFileURL(path.join(root, 'dist', 'ZEHN_Psychology_Lab_Simulator.html')).href + '?e2e=1' + arg('q', '&quality=low');
const t0 = Date.now();
await page.goto(url);
await page.waitForFunction(() => document.getElementById('boot').classList.contains('done') || !document.getElementById('boot-error').hidden, null, { timeout: 240000 });
const bootMs = Date.now() - t0;
await page.waitForTimeout(+arg('wait', 2500));
await page.exposeFunction('__smokeShot', async (name) => { await page.screenshot({ path: path.join(out, name + '.png'), timeout: 120000 }).catch((e) => errors.push('shot failed ' + name)); });
const js = arg('js', '');
let jsResult = null;
if (js) jsResult = await page.evaluate(`(async () => { const shot = (n) => window.__smokeShot(n); ${js} })()`).catch((e) => { errors.push('JS ERROR ' + e.message.split('\n')[0]); return null; });
for (const s of arg('shots', 'smoke').split(',').filter(Boolean)) await page.screenshot({ path: path.join(out, s + '.png'), timeout: 120000 }).catch(() => {});
const stats = await page.evaluate(() => window.__zehnTest && window.__zehnTest.engineStats()).catch(() => null);
const services = await page.evaluate(() => window.__zehnTest && window.__zehnTest.services()).catch(() => null);
console.log(JSON.stringify({ bootMs, errors, warnings: warns.slice(0, 10), stats: stats && { fps: stats.fps, drawCalls: stats.drawCalls, triangles: stats.triangles, tier: stats.tier }, services, jsResult }, null, 1));
await browser.close();
process.exitCode = errors.length ? 1 : 0;
