#!/usr/bin/env node
'use strict';
// Z-005 browser check for the hub: open index.html and three entity pages at desktop 1280 and
// phone 390, assert zero console errors and no horizontal scroll, and save screenshots to --out.
// Uses whatever Playwright is already installed (same lookup as scripts/check_shelf_browser.cjs).
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '../..');
const HUB_DIR = path.join(ROOT, 'content/private/build/hub');
const PAGES = ['index', 'MU', 'NVDA', 'MSFT'];

function playwright() {
  const candidates = ['playwright',
    path.join(ROOT, 'tmp/browser_check_web/node_modules/playwright'),
    '/private/tmp/node_modules/playwright'];
  const cache = path.join(os.homedir(), '.npm/_npx');
  if (fs.existsSync(cache)) for (const dir of fs.readdirSync(cache).sort())
    candidates.push(path.join(cache, dir, 'node_modules/playwright'));
  for (const name of candidates) try { return { api: require(name), installation: require.resolve(name) }; } catch {}
  throw Error('No existing Playwright found; nothing installed');
}

function options(argv) {
  const args = [...argv];
  const take = (key, fallback) => {
    const i = args.indexOf(key);
    return i < 0 ? fallback : args.splice(i, 2)[1];
  };
  return {
    out: path.resolve(take('--out', path.join(ROOT, 'tmp/hub_checks'))),
    chromium: take('--chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    pages: (args.length ? args : PAGES),
  };
}

async function main() {
  const opt = options(process.argv.slice(2));
  fs.mkdirSync(opt.out, { recursive: true });
  const installed = playwright();
  console.log('playwright: ' + installed.installation);
  const browser = await installed.api.chromium.launch({ headless: true, executablePath: opt.chromium });
  const errors = [];
  let n = 0, failed = 0;
  const check = (name, ok, detail = '') => {
    n++;
    if (!ok) failed++;
    console.log(`${ok ? 'ok   ' : 'FAIL '}${name}${ok ? '' : ' — ' + detail}`);
  };
  for (const id of opt.pages) {
    const file = path.join(HUB_DIR, `${id}.html`);
    check(`page exists: ${id}.html`, fs.existsSync(file));
    if (!fs.existsSync(file)) continue;
    for (const [label, viewport] of [
      ['desktop', { width: 1280, height: 900 }],
      ['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
    ]) {
      const ctx = await browser.newContext(viewport);
      await ctx.route(/^https?:\/\//, (r) => r.abort());
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${id} ${label}: pageerror ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${id} ${label}: console ${m.text()}`); });
      await page.goto(pathToFileURL(file).href);
      const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
      check(`${id} ${label} ${viewport.width}px: no horizontal scroll`, overflow <= 0, String(overflow));
      const shot = path.join(opt.out, `${id}_${label}.png`);
      try {
        await page.screenshot({ path: shot, fullPage: true });
      } catch (e) {
        // A page taller than Chrome's bitmap limit still gets its top captured.
        await page.screenshot({ path: shot });
      }
      check(`${id} ${label}: screenshot written`, fs.existsSync(shot), shot);
      await ctx.close();
    }
  }
  check('no console or page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`${n - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(e.message); process.exitCode = 2; });
