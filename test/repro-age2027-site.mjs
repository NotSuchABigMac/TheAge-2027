/* REGRESSION TEST - the real A.G.E. 2027 homepage and Info page.
   Guards the itinerary facts (dates, tee times, carts, suites), that no
   pricing leaked onto the public pages, that the 2027 calendar links
   resolve, and that the pages load with zero console errors.

   Run: node test/repro-age2027-site.mjs   (needs Playwright, not part of CI) */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function loadChromium() {
  const require = createRequire(import.meta.url);
  const candidates = [];
  try { candidates.push(require.resolve('playwright')); } catch {}
  try { candidates.push(`${execSync('npm root -g', { encoding: 'utf8' }).trim()}/playwright/index.js`); } catch {}
  for (const c of candidates) {
    try { const m = await import(c); const r = m.chromium ? m : m.default; if (r?.chromium) return r.chromium; } catch {}
  }
  throw new Error('Could not resolve Playwright.');
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ics': 'text/calendar' };
const server = await new Promise(r => {
  const s = http.createServer(async (req, res) => {
    try {
      const p = new URL(req.url, 'http://x').pathname;
      const f = path.join(ROOT, p === '/' ? '/index.html' : p);
      const b = await readFile(f);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      res.end(b);
    } catch { res.writeHead(404); res.end('nf'); }
  });
  s.listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const fail = (m) => { throw new Error(m); };

const chromium = await loadChromium();
const opts = { args: ['--no-sandbox', '--disable-dev-shm-usage'] };
if (process.env.PLAYWRIGHT_CHROMIUM_PATH) opts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch(opts);
let ok = true;
try {
  const ctx = await browser.newContext();
  await ctx.route('**fonts.googleapis.com**', r => r.abort());
  await ctx.route('**fonts.gstatic.com**', r => r.abort());
  for (const pagePath of ['/index.html', '/practical.html']) {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(base + pagePath, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const text = (await page.textContent('body')) || '';
    for (const needle of ['11:07', '7:47', 'James Maiden Bistro', 'Seven', '10:00 AM']) {
      if (!text.includes(needle)) fail(`${pagePath}: expected "${needle}" on the page`);
    }
    if (/\$\s?\d/.test(text)) fail(`${pagePath}: found a dollar amount; pricing must not be published`);
    if (errors.length) fail(`${pagePath}: console errors ${JSON.stringify(errors)}`);
    for (const href of await page.$$eval('a[href^="calendar/"]', as => as.map(a => a.getAttribute('href')))) {
      const r = await ctx.request.get(`${base}/${href}`);
      if (!r.ok()) fail(`${pagePath}: ${href} returned ${r.status()}`);
    }
    await page.close();
  }
  console.log('All A.G.E. 2027 site assertions passed.');
} catch (e) { console.log('FAIL:', e.message); ok = false; }
finally { await browser.close(); server.close(); }
process.exit(ok ? 0 : 1);
