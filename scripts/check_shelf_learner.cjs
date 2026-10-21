/* Generic learner walk-through for any built shelf page: opens every lesson by its #link and does what a student does.
   For each lesson: sentences and phrase cards render; every question accepts its right answer, and a wrong answer
   with a trap names that trap; the phrase practice scores 6 of 6; the sentence builds in an accepted order;
   the footer has no gaps; no fictional wording; no horizontal scroll at 390px. Fails on any JavaScript error.
   Usage: node check_shelf_learner.cjs path/to/preview.html */
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2]);
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(async () => chromium.launch());
  let n = 0, failed = 0;
  const check = (name, cond, detail = '') => { n++; if (!cond) failed++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' — ' + detail)); };
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(file);
  const data = await page.evaluate(() => JSON.parse(document.getElementById('lesson-data').textContent));
  check(`shelf lists ${data.lessons.length} lessons`, (await page.locator('.lcard').count()) === data.lessons.length);

  for (const l of data.lessons) {
    await page.goto(file + '#' + l.id);
    await page.waitForSelector('#lesson-title');
    const tag = l.id + ':';
    check(`${tag} opens by link`, (await page.textContent('#lesson-title')) === l.title);
    check(`${tag} ${l.doc.sentences.length} sentences, 6 phrase cards`, (await page.locator('.s').count()) === l.doc.sentences.length && (await page.locator('.card').count()) === 6);
    for (const q of l.questions) {
      const box = page.locator(`[data-q="${q.id}"]`);
      const wrong = q.traps.findIndex((t, i) => t && i !== q.answer);
      if (wrong >= 0) {
        await box.locator('input').nth(wrong).check(); await box.locator('button.primary').click();
        const fb = await box.locator('.feedback').textContent();
        check(`${tag} ${q.id} wrong choice names ${q.traps[wrong]}`, fb.includes('This choice falls into ' + q.traps[wrong]) && !fb.includes('undefined'), fb);
      }
      await box.locator('input').nth(q.answer).check(); await box.locator('button.primary').click();
      const ok = (await box.locator('.feedback').getAttribute('data-correct')) === 'true';
      check(`${tag} ${q.id} right answer accepted`, ok && !(await box.locator('.feedback').textContent()).includes('undefined'));
    }
    for (let i = 0; i < l.cloze.items.length; i++) await page.selectOption(`#${l.id}-cz-${i}`, l.cloze.items[i].answer);
    await page.locator('.cloze button.primary').click();
    check(`${tag} phrase practice ${l.cloze.items.length} of ${l.cloze.items.length}`, (await page.locator('.cloze .hint').textContent()).startsWith(`${l.cloze.items.length} of ${l.cloze.items.length}`));
    for (const i of l.build.accept[0]) await page.click(`.build [data-piece="${i}"]`);
    await page.locator('.build button.primary').click();
    check(`${tag} sentence builds`, (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
    const chunks = l.sentence.chunks.map(c => c.t).join(' ');
    const plain = s => s.replace(/\[\[[a-z0-9]+\|([^\]]+)\]\]|\{\{([^}]+)\}\}/g, (m, a, b) => a || b);
    check(`${tag} sentence chunks rebuild a sentence from the text`, l.doc.sentences.some(s => plain(s.text) === chunks), chunks);
    const foot = await page.textContent('footer.foot');
    check(`${tag} footer names the source, no gaps`, foot.includes(l.source.institution) && !foot.includes('undefined'), foot);
    const text = await page.innerText('body');
    check(`${tag} no fictional wording`, !/fictional|practice note|虚构/i.test(text));
  }
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const p2 = await phone.newPage();
  p2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  for (const hash of ['', ...data.lessons.map(l => '#' + l.id)]) {
    await p2.goto(file + hash);
    await p2.waitForTimeout(150);
    const ov = await p2.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    check(`phone 390px ${hash || '#shelf'}: no horizontal scroll`, ov <= 0, String(ov));
  }
  check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  console.log(`${n - failed} passed, ${failed} failed`);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
