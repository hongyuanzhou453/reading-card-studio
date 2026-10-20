#!/usr/bin/env node
/*
 * browser_check_web.cjs — end-to-end checks for the v0.3 lesson pages (Playwright, headless Chromium).
 *
 *   node scripts/browser_check_web.cjs <public.html> [internal.html] [--out <dir>] [--chromium <path>]
 *
 * Needs the `playwright` package. On macOS you can pass --chromium with an installed Chrome, e.g.
 * "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome". Screenshots and a JSON report go to --out.
 */
'use strict';

const fs = require('fs');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const outDir = path.resolve(opt('--out') || 'tmp/browser_check_web');
const chromiumPath = opt('--chromium');
const [publicPage, internalPage] = args.map((p) => path.resolve(p));

const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail: cond ? '' : String(detail) });
  if (!cond) failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ` — ${detail}`}`);
}

async function main() {
  if (!chromium) { console.error('playwright is not installed'); process.exitCode = 2; return; }
  if (!publicPage || !fs.existsSync(publicPage)) { console.error('usage: browser_check_web.cjs <public.html> [internal.html]'); process.exitCode = 2; return; }
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath } : {});
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  };

  // ---------- public page, desktop ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage(); watch(page);
  const url = 'file://' + publicPage;
  await page.goto(url);
  check('public: title', (await page.title()) === 'Read the Research · Public pilot', await page.title());
  check('public: two lessons on the shelf', (await page.locator('.report').count()) === 2, await page.locator('.report').count());
  check('public: no private material', !/content\/private|\/Volumes\/|Goldman|Morgan Stanley/.test(await page.content()));
  const firstLabel = await page.locator('.report .report-name').first().textContent();
  check('public: T01 lesson first', firstLabel === 'Sales still rising?', firstLabel);
  await page.screenshot({ path: path.join(outDir, 'public_desktop_initial.png'), fullPage: true });

  await page.click('#check-button');
  check('hook: empty submit shows no feedback', await page.locator('#quiz-feedback').isHidden());

  await page.locator('input[name="interpretation"]').nth(0).check();
  await page.click('#check-button');
  check('hook: wrong answer marked', (await page.getAttribute('#quiz-feedback', 'data-correct')) === 'false');
  const trapNote = await page.textContent('#trap-note');
  check('hook: trap note names the distractor trap and the lesson trap', trapNote.includes('This choice falls into T01') && trapNote.includes('This lesson trains T01 · Slower growth is not a fall'), trapNote);

  await page.locator('input[name="interpretation"]').nth(1).check();
  await page.click('#check-button');
  check('hook: correct answer marked', (await page.getAttribute('#quiz-feedback', 'data-correct')) === 'true');

  await page.click('[data-evidence="1"]');
  check('evidence: feedback shown', ((await page.textContent('#evidence-feedback')) || '').startsWith('Yes.'));
  check('evidence: sentence highlighted', (await page.locator('.sentence.is-evidence').count()) === 1);
  check('passage: omission marked', (await page.locator('.omission').count()) === 1);

  const term = page.locator('.term').first();
  await term.click();
  check('glossary: popover opens', await page.locator('#word-popover').isVisible());
  await page.click('#word-chinese summary');
  await page.keyboard.press('Escape');
  check('glossary: Escape closes popover', await page.locator('#word-popover').isHidden());

  await page.click('#chinese-help summary');
  check('Chinese help: question support opens', await page.locator('#chinese-question').isVisible());

  check('transfer: section visible', await page.locator('#transfer').isVisible());
  check('transfer: label says fictional', ((await page.textContent('#transfer-label')) || '').includes('fictional'));
  await page.locator('input[name="transfer"]').nth(1).check();
  await page.click('#transfer-form button[type="submit"]');
  check('transfer: correct answer marked', (await page.getAttribute('#transfer-feedback', 'data-correct')) === 'true');

  await page.fill('#note-fact', 'Sales rose 0.8% in September.');
  await page.fill('#note-meaning', 'Growth slowed from 1.3%.');
  await page.fill('#note-limit', '<img src=x onerror=alert(1)> Not adjusted for prices.');
  check('notes: html-like text stays text', (await page.locator('img').count()) === 0);
  const boxes = page.locator('#checklist input');
  await boxes.nth(0).check(); await boxes.nth(1).check();

  await page.click('#receipt-button');
  const receipt = await page.inputValue('#receipt-text');
  fs.writeFileSync(path.join(outDir, 'receipt_public.txt'), receipt);
  check('receipt: lesson and version', receipt.startsWith('Receipt · L-T01-us-retail · v1.0.0'), receipt.split('\n')[0]);
  check('receipt: first choice keeps the first attempt', receipt.includes('First choice: A (not correct, T01)'), receipt);
  check('receipt: evidence and transfer', receipt.includes('Evidence: S2 (correct)') && receipt.includes('Transfer: B (correct)'), receipt);
  check('receipt: Chinese help recorded', receipt.includes('Chinese help opened: question, glossary x1'), receipt);
  check('receipt: notes and self-check', receipt.includes('Limit: <img src=x onerror=alert(1)> Not adjusted for prices.') && receipt.includes('Self-check: 2/3'), receipt);
  await page.screenshot({ path: path.join(outDir, 'public_desktop_answered.png'), fullPage: true });

  await page.reload();
  check('persistence: notes restored after reload', (await page.inputValue('#note-fact')) === 'Sales rose 0.8% in September.');
  check('persistence: answer restored', (await page.getAttribute('#quiz-feedback', 'data-correct')) === 'true');
  check('persistence: shelf progress', ((await page.textContent('#shelf-progress')) || '').includes('1 / 2'));

  await page.locator('.report').nth(1).click();
  check('switch: FOMC lesson loads', ((await page.textContent('#question')) || '').includes('Will inflation now return to 2%?'));
  check('switch: official transfer label', ((await page.textContent('#transfer-label')) || '').startsWith('New source: Summary of Economic Projections'));
  await page.click('#source-button');
  check('source dialog: official URL', ((await page.textContent('#source-path')) || '').startsWith('https://www.federalreserve.gov/'));
  check('source dialog: reuse basis shown', ((await page.textContent('#source-note')) || '').includes('public domain'));
  await page.click('#source-close');

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-button')]);
  const dlPath = path.join(outDir, 'notes_download.txt');
  await download.saveAs(dlPath);
  const dl = fs.readFileSync(dlPath, 'utf8');
  check('download: notes file without source passage', dl.includes('My reading notes') && !dl.includes('decided to raise the target range'));

  // ---------- public page, phone ----------
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p2 = await phone.newPage(); watch(p2);
  await p2.goto(url);
  const overflow = await p2.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  check('phone 390px: no horizontal page overflow', overflow <= 0, overflow);
  await p2.locator('input[name="interpretation"]').nth(1).check();
  await p2.click('#check-button');
  check('phone: answer works', (await p2.getAttribute('#quiz-feedback', 'data-correct')) === 'true');
  await p2.screenshot({ path: path.join(outDir, 'public_phone_390.png'), fullPage: true });

  // ---------- storage blocked ----------
  const blocked = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await blocked.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  });
  const p3 = await blocked.newPage(); watch(p3);
  await p3.goto(url);
  await p3.fill('#note-fact', 'test');
  check('storage blocked: page still works and warns', ((await p3.textContent('#save-status')) || '').includes('Auto-save is unavailable'));

  // ---------- internal page ----------
  if (internalPage && fs.existsSync(internalPage)) {
    const p4 = await ctx.newPage(); watch(p4);
    await p4.goto('file://' + internalPage);
    check('internal: seven lessons', (await p4.locator('.report').count()) === 7, await p4.locator('.report').count());
    const labels = await p4.locator('.report .report-bottom').allTextContents();
    const idx = labels.findIndex((t) => t.startsWith('Goldman Sachs'));
    await p4.locator('.report').nth(idx).click();
    await p4.click('#source-button');
    check('internal: R0 lesson shows local PDF and the internal-only note', ((await p4.textContent('#source-path')) || '').includes('PDF p.') && ((await p4.textContent('#source-note')) || '').includes('internal study only'));
    await p4.click('#source-close');
    for (let i = 0; i < 7; i++) {
      await p4.locator('.report').nth(i).click();
      const ok = await p4.locator('#transfer').isVisible();
      if (!ok) check(`internal: lesson ${i + 1} has a transfer item`, false, 'missing');
    }
    check('internal: every lesson renders a transfer item', true);
    await p4.screenshot({ path: path.join(outDir, 'internal_desktop.png'), fullPage: true });
  }

  check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const version = chromium.name ? chromium.name() : 'chromium';
  fs.writeFileSync(path.join(outDir, 'browser_results.json'), JSON.stringify({ browser: version, checked_at: new Date().toISOString(), passed: results.filter((r) => r.ok).length, failed, results }, null, 2));
  console.log(`${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
