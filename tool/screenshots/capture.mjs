// Screenshot capture for a Flutter web build, driven by steps.json.
//
// Why Playwright clicks by coordinates: a Flutter web app renders to a
// canvas, so there are no DOM elements per widget. After enabling the
// semantics tree (the flt-semantics-placeholder click below), every widget
// gets a <flt-semantics> node with an aria-label. We locate the label,
// read its bounding box and click the center - the same approach a human
// would use, and the only reliable one for canvas apps.
//
// Usage: node capture.mjs <webBuildDir> <steps.json> <outDir> [baseUrlPath]
// Example: node capture.mjs build/web steps.json docs/screenshots

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const [webDir, stepsPath, outDir] = process.argv.slice(2);
if (!webDir || !stepsPath || !outDir) {
  console.error('usage: node capture.mjs <webBuildDir> <steps.json> <outDir>');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream', '.txt': 'text/plain',
};

// Minimal static file server (no extra dependency).
const root = resolve(webDir);
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    let file = join(root, p);
    if (!existsSync(file)) file = join(root, 'index.html'); // SPA fallback
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch (e) {
    res.writeHead(404); res.end('nf');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
console.log('serving', root, 'on', port);

const steps = JSON.parse(await readFile(stepsPath, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
const errors = [];
let failed = 0;
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`http://127.0.0.1:${port}/`);
await sleep(6000); // Flutter engine boot
// Enable the semantics tree so widgets are findable by label.
await page.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
await sleep(1500);

const rect = (label, contains) => page.evaluate(([t, c]) => {
  // Text fields keep their label on the inner <input aria-label>, so look at
  // both the semantics nodes and the inputs.
  const nodes = [...document.querySelectorAll('flt-semantics, flt-semantics input, flt-semantics textarea, input, textarea')];
  const els = nodes.filter((e) => {
    const s = (e.getAttribute('aria-label') || e.textContent || '').trim();
    return c ? s.includes(t) : s === t;
  });
  els.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length);
  const e = els[0];
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, [label, !!contains]);

async function runAction(a) {
  if (a.wait) return sleep(a.wait);
  if (a.scroll) { await page.mouse.wheel(0, a.scroll); return sleep(700); }
  if (a.tapXY) { await page.mouse.click(a.tapXY[0], a.tapXY[1]); return sleep(a.settle ?? 1000); }
  const label = a.tap || a.tapContains;
  if (label) {
    const r = await rect(label, !!a.tapContains);
    if (!r) {
      const all = await page.evaluate(() =>
        [...document.querySelectorAll('flt-semantics, input, textarea')]
          .map((e) => e.tagName.toLowerCase() + ':' + (e.getAttribute('aria-label') || e.textContent || '').trim())
          .filter(Boolean));
      throw new Error(`label not found: "${label}" - visible: ${all.slice(0, 40).join(' | ')}`);
    }
    await page.mouse.click(r.x, r.y);
    return sleep(a.settle ?? 1000);
  }
  if (a.type) { // { "type": { "into": "label", "text": "..." } }
    const r = await rect(a.type.into, true);
    if (!r) throw new Error(`field not found: ${a.type.into}`);
    await page.mouse.click(r.x, r.y);
    await sleep(400);
    await page.keyboard.type(a.type.text);
    return sleep(400);
  }
}

for (const step of steps.steps) {
  try {
    for (const a of step.actions || []) await runAction(a);
    await sleep(step.settle ?? 800);
    await page.screenshot({ path: join(outDir, step.shot) });
    console.log('shot', step.shot);
  } catch (e) {
    failed++;
    console.log('FAILED', step.shot, '-', e.message);
    await page.screenshot({ path: join(outDir, 'FAILED-' + step.shot) });
    if (steps.stopOnFailure !== false) break;
  }
}

console.log('console/page errors:', JSON.stringify(errors));
await browser.close();
server.close();
process.exit(failed ? 3 : 0);
