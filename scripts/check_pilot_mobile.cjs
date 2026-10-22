#!/usr/bin/env node
'use strict';
// Offline Chromium simulation. User agents do not emulate Safari or the WeChat engine.
const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const B = require('./check_shelf_browser.cjs');
const P = require('./build_pilot.cjs');
const WIDTHS = [320, 375, 390, 430];
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const AGENTS = {iphone: IPHONE, wechat: IPHONE + ' MicroMessenger/8.0.50(0x18003230) NetType/WIFI Language/en'};
function options(argv) {
  const opt = {out: path.join(P.ROOT, 'tmp/codex_runs/E-030'), executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!['--out', '--chromium'].includes(key) || !argv[i + 1]) throw Error('Usage: node scripts/check_pilot_mobile.cjs [--out DIR] [--chromium PATH]');
    opt[key === '--out' ? 'out' : 'executablePath'] = path.resolve(argv[++i]);
  }
  return opt;
}
function preflight(check, gaps) {
  const expected = P.prepare();
  for (const output of expected.outputs) {
    const file = path.join(P.OUT, output.file);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== output.html) throw Error('Missing or stale pilot page: ' + file);
    check('current build: ' + output.file, true);
  }
  for (const shelf of expected.shelves) {
    if (shelf.lessons.length < 2) gaps.push(`${shelf.shelf}: only ${shelf.lessons.length} public lesson; cannot check 2 distinct lessons without changing course data`);
  }
  const html = expected.outputs[0].html;
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(m => m[1]);
  for (const href of links) {
    const [file, hash] = href.split('#');
    if (!file) {
      if (hash !== 'start') throw Error('Unknown index anchor: ' + href);
    } else {
      const shelf = expected.shelves.find(p => p.file === file);
      if (!shelf || (hash !== 'shelf' && !shelf.lessons.some(l => l.id === hash))) throw Error('Invalid index course link: ' + href);
    }
    check('local index link: ' + href, true);
  }
  check('3 recommended lessons in the requested order', [...html.matchAll(/data-start="([^"]+)"/g)].map(m => m[1]).join(',') === P.START_IDS.join(','));
  return expected;
}
// A radio/checkbox uses its clickable label as its effective touch target.
// Text is checked at its owning element, including feedback, glossary and Chinese disclosures.
async function audit(page) {
  return page.evaluate(() => {
    const visible = e => {
      const s = getComputedStyle(e), r = e.getBoundingClientRect();
      return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0;
    };
    const describe = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className ? '.' + String(e.className).trim().replace(/\s+/g, '.') : '') + ': ' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 90);
    const targets = [], text = [], scroll = [], seen = new Set();
    for (let e of document.querySelectorAll('a[href],button,input,select,textarea,summary,[role="button"],[contenteditable="true"]')) {
      if (!visible(e) || e.disabled) continue;
      if (e.matches('input[type="radio"],input[type="checkbox"]') && e.labels && e.labels.length) e = e.labels[0];
      if (seen.has(e)) continue;
      seen.add(e);
      const r = e.getBoundingClientRect();
      if (r.width < 39.99 || r.height < 39.99) targets.push({element: describe(e), width: +r.width.toFixed(2), height: +r.height.toFixed(2)});
    }
    for (const e of document.querySelectorAll('body,body *')) {
      if (!visible(e) || e.matches('script,style,option')) continue;
      const hasText = [...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
      if ((hasText || e.matches('textarea,input,select')) && parseFloat(getComputedStyle(e).fontSize) < 14) text.push({element: describe(e), fontSize: getComputedStyle(e).fontSize});
      if (e.clientWidth > 0 && e.scrollWidth - e.clientWidth > 1 && /^(auto|scroll)$/.test(getComputedStyle(e).overflowX)) scroll.push({element: describe(e), overflow: e.scrollWidth - e.clientWidth});
    }
    return {pageOverflow: document.scrollingElement.scrollWidth - innerWidth, targets, text, scroll};
  });
}
async function main(argv = process.argv.slice(2)) {
  const opt = options(argv);
  const screens = path.join(opt.out, 'screens');
  fs.mkdirSync(screens, {recursive: true});
  const report = {task: 'E-030',checked_at: new Date().toISOString(),status: 'BLOCKED',simulation: 'Chromium mobile viewports with iPhone/WeChat UA strings; not real Safari or WeChat',widths: WIDTHS,user_agents: AGENTS,checks: [],gaps: [],errors: [],external: [],screenshots: [],coverage: []};
  const check = (name, ok, detail = '') => {
    report.checks.push({name,ok: !!ok,detail: ok ? '' : detail});
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' — ' + JSON.stringify(detail)));
  };
  let browser;
  try {
    const prepared = preflight(check, report.gaps);
    const installed = B.playwright(); // Same existing-module lookup as the shelf browser checks; no installation.
    report.playwright = installed.installation;
    try { browser = await installed.api.chromium.launch({headless: true, executablePath: opt.executablePath}); }
    catch (e) { report.reason = e.message; report.status = 'BLOCKED_BROWSER'; throw e; }
    report.browser = browser.version();
    for (const [agent, userAgent] of Object.entries(AGENTS)) for (const width of WIDTHS) {
      const ctx = await browser.newContext({viewport: {width, height: 844},deviceScaleFactor: 2,isMobile: true,hasTouch: true,userAgent,offline: true,serviceWorkers: 'block'});
      const prefix = `${agent}/${width}`;
      // Abort every non-file request, and record attempts rather than silently hiding them.
      await ctx.route('**/*', route => {
        const url = route.request().url();
        if (/^file:/i.test(url)) return route.continue();
        report.external.push({where: prefix,url});
        return route.abort();
      });
      const page = await ctx.newPage();
      page.on('request', r => { if (!/^(file|data|blob):/i.test(r.url())) report.external.push({where: prefix,url: r.url()}); });
      page.on('pageerror', e => report.errors.push({where: prefix,error: e.message}));
      page.on('console', m => { if (m.type() === 'error') report.errors.push({where: prefix,error: m.text()}); });
      page.on('websocket', socket => report.external.push({where: prefix,url: socket.url()}));
      const inspect = async (name, screenshot = false) => {
        const result = await audit(page);
        check(`${prefix} ${name}: no horizontal scroll`, result.pageOverflow <= 1 && result.scroll.length === 0, result);
        check(`${prefix} ${name}: touch targets >= 40x40`, result.targets.length === 0, result.targets);
        check(`${prefix} ${name}: text >= 14px`, result.text.length === 0, result.text);
        if (screenshot) {
          const file = `${agent}_${width}_${name.replace(/[^a-z0-9-]/gi, '_')}.png`;
          await page.screenshot({path: path.join(screens, file), fullPage: true});
          report.screenshots.push(path.join(screens, file));
        }
      };
      const openIndex = async () => { await page.goto(pathToFileURL(path.join(P.OUT, 'index.html')).href); await page.waitForSelector('#pilot-title'); };
      await openIndex();
      check(`${prefix} index: Chinese defaults closed`, await page.locator('details[open]').count() === 0);
      await inspect('index', true);
      const hrefs = await page.locator('a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href')));
      for (const href of hrefs) {
        await openIndex();
        await page.locator(`a[href="${href}"]`).click();
        const [file, hash] = href.split('#');
        if (!file) check(`${prefix} ${href}: opens index section`, await page.locator('#start').isVisible());
        else if (hash === 'shelf') {
          await page.waitForSelector('#shelf-title');
          const shelf = prepared.shelves.find(p => p.file === file);
          check(`${prefix} ${href}: opens shelf`, await page.locator('.lcard').count() === shelf.lessons.length);
        } else {
          await page.waitForSelector('#lesson-title');
          const lesson = prepared.shelves.flatMap(p => p.lessons).find(l => l.id === hash);
          check(`${prefix} ${href}: opens exact lesson`, await page.locator('#lesson-title').textContent() === lesson.title && new URL(page.url()).hash === '#' + hash);
        }
      }
      await openIndex();
      for (const summary of await page.locator('main details > summary').all()) await summary.click();
      await inspect('index-chinese');
      for (const shelf of prepared.shelves) {
        const url = pathToFileURL(path.join(P.OUT, shelf.file)).href;
        await page.goto(url + '#shelf');
        await page.waitForSelector('#shelf-title');
        await inspect(shelf.shelf + '-shelf', true);
        for (const lesson of shelf.lessons) {
          await page.goto(url + '#' + lesson.id);
          await page.waitForSelector('#lesson-title');
          await inspect(lesson.id, true);
          for (const summary of await page.locator('#app details > summary').all()) await summary.click();
          await inspect(lesson.id + '-expanded');
          const data = B.payload(path.join(P.OUT, shelf.file)).lessons.find(l => l.id === lesson.id);
          for (const q of data.questions) {
            const box = page.locator(`[data-q="${q.id}"]`);
            await box.locator('input').nth(q.answer).check();
            await box.locator('button.primary').click();
          }
          for (let i = 0; i < data.cloze.items.length; i++) await page.selectOption(`#${data.id}-cz-${i}`, data.cloze.items[i].answer);
          await page.locator('.cloze button.primary').click();
          for (const i of data.build.accept[0].map(x => typeof x === 'number' ? x : data.build.pieces.indexOf(x))) await page.locator(`[data-piece="${i}"]`).click();
          await page.locator('.build button.primary').click();
          await page.getByRole('button', {name: 'Make my receipt',exact: true}).click();
          check(`${prefix} ${lesson.id}: receipt can be made`, (await page.locator('textarea.receipt').inputValue()).startsWith('Receipt · ' + lesson.id));
          await page.getByRole('button', {name: 'Copy receipt',exact: true}).click();
          await inspect(lesson.id + '-receipt', true);
          const terms = page.locator('.term');
          if (await terms.count()) {
            await terms.first().click();
            check(`${prefix} ${lesson.id}: glossary opens`, await page.locator('#popover').isVisible());
            await inspect(lesson.id + '-glossary');
            await page.keyboard.press('Escape');
          }
          report.coverage.push({agent,width,shelf: shelf.shelf,lesson: lesson.id});
        }
        await page.goto(url + '#book');
        await page.waitForSelector('#book-title');
        await inspect(shelf.shelf + '-phrasebook');
      }
      await ctx.close();
    }
    check('no external request attempts', report.external.length === 0, report.external);
    check('no JavaScript or console errors', report.errors.length === 0, report.errors);
    report.status = report.checks.some(c => !c.ok) ? 'FAIL' : report.gaps.length ? 'PARTIAL' : 'PASS';
    process.exitCode = report.status === 'PASS' ? 0 : 1;
  } catch (e) {
    report.reason = e.message;
    console.error(report.status + ': ' + e.message.split('\n')[0]);
    process.exitCode = 2;
  } finally {
    if (browser) await browser.close();
    report.passed = report.checks.filter(c => c.ok).length;
    report.failed = report.checks.filter(c => !c.ok).length;
    fs.writeFileSync(path.join(opt.out, 'mobile_results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`${report.status}: ${report.passed} checks passed, ${report.failed} failed, ${report.coverage.length} lesson/device/width combinations, ${report.gaps.length} gaps`);
  }
  return report;
}
module.exports = {main, preflight, audit, WIDTHS, AGENTS};
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 2; });
