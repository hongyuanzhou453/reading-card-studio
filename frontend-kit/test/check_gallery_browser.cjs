#!/usr/bin/env node
'use strict';

// Offline Playwright + Chrome verification for frontend-kit/gallery.html.
// Checks: 0 external requests, 0 console/page errors, Light/Dark & Macro/Company token switching,
// interactive bar-line / table / waterfall exhibits, timeline replay, glossary popover,
// and desktop (1280x800) + mobile (390x844, 320x640) layout & typography invariants.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');

const KIT_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(KIT_ROOT, '..');
const GALLERY = path.join(KIT_ROOT, 'gallery.html');

function parseArgs(argv) {
  const args = [...argv];
  const take = (k, fb) => {
    const i = args.indexOf(k);
    return i < 0 ? fb : args.splice(i, 2)[1];
  };
  return {
    out: path.resolve(take('--out', path.join(REPO_ROOT, 'tmp/rtr_ui_kit_check'))),
    executablePath: take('--chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  };
}

function findPlaywright() {
  const candidates = [
    'playwright',
    path.join(REPO_ROOT, 'tmp/browser_check_web/node_modules/playwright'),
    '/private/tmp/node_modules/playwright'
  ];
  const cache = path.join(os.homedir(), '.npm/_npx');
  if (fs.existsSync(cache)) {
    for (const dir of fs.readdirSync(cache).sort()) {
      candidates.push(path.join(cache, dir, 'node_modules/playwright'));
    }
  }
  for (const name of candidates) {
    try {
      return { api: require(name), installation: require.resolve(name) };
    } catch {}
  }
  throw new Error('No existing Playwright installation found.');
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opt.out, { recursive: true });
  const checks = [];
  const errors = [];
  const external = [];
  let failed = 0;

  const check = (name, cond, detail = '') => {
    if (!cond) failed++;
    checks.push({ name, ok: Boolean(cond), detail: cond ? '' : String(detail) });
    console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ` — ${detail}`));
  };

  let browser;
  try {
    const pw = findPlaywright();
    browser = await pw.api.chromium.launch({
      headless: true,
      executablePath: opt.executablePath
    });

    const url = pathToFileURL(GALLERY).href;

    const openPage = async (viewport) => {
      const ctx = await browser.newContext({ viewport });
      await ctx.route(/^https?:\/\//, (r) => {
        external.push(r.request().url());
        return r.abort();
      });
      const page = await ctx.newPage();
      page.on('request', (r) => {
        if (/^https?:/i.test(r.url())) external.push(r.url());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`);
      });
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForTimeout(250);
      return { ctx, page };
    };

    // 1. Desktop 1280x800 checks
    const desk = await openPage({ width: 1280, height: 800 });
    const p = desk.page;

    const overflowDesk = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('desktop: no horizontal overflow', !overflowDesk);

    const lightBg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('desktop: light surface background (#f3f5f7)', lightBg === 'rgb(243, 245, 247)', lightBg);

    await p.click('[data-theme-btn="dark"]');
    await p.waitForTimeout(80);
    const darkBg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('desktop: dark mode switches background (#12171d)', darkBg === 'rgb(18, 23, 29)', darkBg);
    await p.screenshot({ path: path.join(opt.out, 'desktop_dark.png'), fullPage: false });

    await p.click('[data-theme-btn="light"]');
    await p.waitForTimeout(80);
    const backLightBg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('desktop: light mode restores background (#f3f5f7)', backLightBg === 'rgb(243, 245, 247)', backLightBg);

    await p.click('[data-fam-btn="company"]');
    const famCompany = await p.evaluate(() => getComputedStyle(document.getElementById('gal-ex1')).borderTopColor);
    check('desktop: company family accent (#6b2d5c)', famCompany === 'rgb(107, 45, 92)', famCompany);
    await p.click('[data-fam-btn="macro"]');
    const famMacro = await p.evaluate(() => getComputedStyle(document.getElementById('gal-ex1')).borderTopColor);
    check('desktop: macro family accent (#1d4f7a)', famMacro === 'rgb(29, 79, 122)', famMacro);

    // Glossary popover open & Esc close
    await p.click('#slot-macro .term');
    const popVisible = await p.evaluate(() => !document.getElementById('rtr-popover').hidden);
    check('desktop: glossary popover opens on term click', popVisible);
    await p.keyboard.press('Escape');
    const popClosed = await p.evaluate(() => document.getElementById('rtr-popover').hidden);
    check('desktop: glossary popover closes on Escape', popClosed);

    // Timeline check
    const tlCount = await p.locator('#slot-timeline .tl-pt').count();
    const hasTwoEdges = await p.locator('#slot-timeline .tl-pt[data-stance="two"]').count();
    check('desktop: timeline renders 4 points incl. two-edges', tlCount === 4 && hasTwoEdges === 1, `pts=${tlCount}, two=${hasTwoEdges}`);
    await p.click('#slot-timeline .tl-replay');
    const tlPlay = await p.evaluate(() => document.querySelector('#slot-timeline .tl').classList.contains('play'));
    check('desktop: timeline replay sets .play', tlPlay);

    // Exhibit 1 (bar-line): frame chips + find-it + table toggle
    const ex1 = p.locator('#gal-ex1');
    for (const part of ['title', 'units', 'key', 'note', 'source']) {
      await ex1.locator(`.ex-chip[data-for="${part}"]`).click();
    }
    const frameDone = await ex1.locator('.ex-frame-label.is-done').count();
    check('desktop: ex1 5-step frame reader marks done', frameDone === 1);
    await ex1.locator('.ex-chip[data-for="source"]').click(); // toggle off focus
    await ex1.locator('.ex-col[data-i="4"] .ex-hit').click({ force: true }); // Coastal
    const ex1FindOk = await ex1.locator('.ex-find-fb[data-ok="true"]').count();
    check('desktop: ex1 bar click solves Find-it task', ex1FindOk === 1);
    await ex1.locator('.ex-views button', { hasText: 'Table' }).click();
    const ex1TableRows = await ex1.locator('table.ex-table tbody tr').count();
    check('desktop: ex1 switches to Table view (5 rows)', ex1TableRows === 5, `rows=${ex1TableRows}`);
    await ex1.locator('.ex-views button', { hasText: 'Chart' }).click();

    // Exhibit 2 (table): Show change + unit slip + column highlight
    const ex2 = p.locator('#gal-ex2');
    await ex2.locator('.ex-chip[data-for="units"]').click();
    const slipCount = await ex2.locator('.ex-u.is-slip').count();
    check('desktop: ex2 highlights printed unit slip (MW vs GW)', slipCount >= 1, `slip=${slipCount}`);
    await ex2.locator('.ex-views button', { hasText: 'Show change' }).click();
    const chgActive = await ex2.evaluate((el) => el.classList.contains('is-chg'));
    check('desktop: ex2 Show change reveals deltas', chgActive);

    // Exhibit 3 (waterfall): Show what is left + Table toggle
    const ex3 = p.locator('#gal-ex3');
    await ex3.locator('.ex-left-btn').click();
    const leftActive = await ex3.evaluate((el) => el.classList.contains('is-left'));
    check('desktop: ex3 Show what is left activates running totals', leftActive);
    await ex3.locator('.ex-views button', { hasText: 'Table' }).click();
    const ex3TableRows = await ex3.locator('table.ex-wtable tbody tr').count();
    check('desktop: ex3 switches to Table view (7 rows)', ex3TableRows === 7, `rows=${ex3TableRows}`);
    await ex3.locator('.ex-views button', { hasText: 'Chart' }).click();

    // Desktop screenshot before width toggle
    await p.screenshot({ path: path.join(opt.out, 'desktop_light.png'), fullPage: true });

    // Container narrow simulation (375px)
    await p.click('[data-width-btn="375px"]');
    await p.waitForTimeout(350);
    const ex1Narrow = await ex1.locator('.ex-plot').getAttribute('data-layout');
    const ex2Narrow = await ex2.locator('.ex-plot').getAttribute('data-layout');
    const ex3Narrow = await ex3.locator('.ex-plot').getAttribute('data-layout');
    check(
      'desktop 375px stage: exhibits adapt to rows/cards',
      ex1Narrow === 'rows' && ex2Narrow === 'cards' && ex3Narrow === 'rows',
      `ex1=${ex1Narrow}, ex2=${ex2Narrow}, ex3=${ex3Narrow}`
    );

    await desk.ctx.close();

    // 2. Mobile 390x844 checks
    const mob390 = await openPage({ width: 390, height: 844 });
    const m3 = mob390.page;
    const overflow390 = await m3.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('mobile 390px: no horizontal overflow', !overflow390);
    const ex2Cards390 = await m3.locator('#gal-ex2 .ex-plot').getAttribute('data-layout');
    check('mobile 390px: table exhibit switches to cards', ex2Cards390 === 'cards', ex2Cards390);
    const minFont390 = await m3.evaluate(() => {
      const sels = ['.rtr-eyebrow', '.rtr-sheet .sheet-band', '.ex-frame-label', '.ex-note', '.ex-src'];
      const sizes = sels.map((s) => {
        const node = document.querySelector(s);
        return node ? parseFloat(getComputedStyle(node).fontSize) : 99;
      });
      return Math.min(...sizes);
    });
    check('mobile 390px: key small text >= 14px', minFont390 >= 14, `min=${minFont390}px`);
    await m3.screenshot({ path: path.join(opt.out, 'mobile_390.png'), fullPage: false });
    await mob390.ctx.close();

    // 3. Mobile 320x640 checks
    const mob320 = await openPage({ width: 320, height: 640 });
    const overflow320 = await mob320.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('mobile 320px: no horizontal overflow', !overflow320);
    await mob320.ctx.close();

    check('offline: 0 external HTTP(S) requests', external.length === 0, external.join(', '));
    check('runtime: 0 pageerror and console.error', errors.length === 0, errors.join(' | '));

    const report = {
      checked_at: new Date().toISOString(),
      playwright: pw.installation,
      browser: browser.version(),
      total: checks.length,
      failed,
      external,
      errors,
      checks
    };
    fs.writeFileSync(path.join(opt.out, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nBrowser verification complete: ${checks.length - failed}/${checks.length} passed. Report: ${path.join(opt.out, 'report.json')}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
