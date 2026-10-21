/* Browser checks for the built shelf page (rules v1.1: official texts now, research guides to follow).
   Usage: node check_shelf_browser.cjs [preview.html]   Screenshots are written next to the preview file. */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const preview = process.argv[2] || [path.resolve(__dirname, 'preview.html'), path.resolve(__dirname, '..', 'build', 'shelf', 'preview.html')].find(p => fs.existsSync(p));
  const out = name => path.join(path.dirname(preview), name);
  const file = 'file://' + preview;
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(async () => chromium.launch());
  let n = 0, failed = 0;
  const check = (name, cond, detail = '') => { n++; if (!cond) failed++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' — ' + detail)); };
  const errors = [];
  async function open(opts, init, hash = '') {
    const ctx = await browser.newContext(opts);
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(file + hash);
    return { ctx, page };
  }
  const noFiction = async (page, where) => { const t = await page.innerText('body'); check(where + ': no fictional wording', !/fictional|practice note|虚构/i.test(t), (t.match(/.{0,40}(fictional|practice note|虚构).{0,40}/i) || [''])[0]); };

  const { page } = await open({ viewport: { width: 1280, height: 900 } });
  check('title', (await page.title()) === 'Macro & Markets Shelf');
  check('shelf: three lesson cards in two pairs', (await page.locator('.lcard').count()) === 3 && (await page.locator('.pair').count()) === 2);
  check('shelf: progress line', (await page.textContent('#shelf-progress')).startsWith('0 of 3 lessons done · 3 of 20 planned'), await page.textContent('#shelf-progress'));
  const chips = await page.locator('.filters .chip').evaluateAll(b => b.map(x => x.dataset.filter).join(','));
  check('filters: only kinds on the shelf (all, official, todo)', chips === 'all,official,todo', chips);
  await page.click('[data-filter="official"]');
  check('filter: official texts', (await page.locator('.lcard.k-official').count()) === 3);
  await page.click('[data-filter="all"]');
  check('shelf intro and coming-next line', (await page.textContent('#app')).includes('two original texts on the same event') && (await page.textContent('.planned')).startsWith('Coming next on this shelf'));
  await noFiction(page, 'shelf');
  await page.screenshot({ path: out('shelf_desktop.png'), fullPage: true });

  await page.click('[data-lesson="m01-fomc"]');
  await page.waitForSelector('#lesson-title');
  check('lesson 1 opens from the card', (await page.textContent('#lesson-title')) === 'Decided, or expected?');
  check('lesson 1: nine sentences, six cards, seven highlights (remains elevated appears twice)', (await page.locator('.s').count()) === 9 && (await page.locator('.card').count()) === 6 && (await page.locator('.ph').count()) === 7, [await page.locator('.s').count(), await page.locator('.card').count(), await page.locator('.ph').count()].join(','));
  const q = id => page.locator(`[data-q="${id}"]`);
  await q('q1').locator('button.primary').click();
  check('q1 empty submit asks to pick', (await q('q1').locator('.hint').textContent()) === 'Pick an answer first.');
  await q('q1').locator('input').nth(0).check(); await q('q1').locator('button.primary').click();
  check('q1 A names T08', (await q('q1').locator('.feedback').textContent()).includes('This choice falls into T08'));
  await q('q1').locator('input').nth(1).check(); await q('q1').locator('button.primary').click();
  check('q1 B correct, S1 and S8 highlighted', (await q('q1').locator('.feedback').getAttribute('data-correct')) === 'true' && (await page.locator('.s.is-evidence').count()) === 2);
  await q('q2').locator('input').nth(1).check(); await q('q2').locator('button.primary').click();
  check('q2 B names T07', (await q('q2').locator('.feedback').textContent()).includes('This choice falls into T07'));
  await q('q3').locator('input').nth(0).check(); await q('q3').locator('button.primary').click();
  const fb3 = await q('q3').locator('.feedback').textContent();
  check('q3 "although" correct with no trap line', (await q('q3').locator('.feedback').getAttribute('data-correct')) === 'true' && !fb3.includes('trains'), fb3);
  await page.locator('.term[data-term="range"]').click();
  check('glossary opens for this lesson', await page.locator('#popover').isVisible() && (await page.textContent('#popover')).includes('目标区间'));
  await page.keyboard.press('Escape');
  await page.click('[data-save="m01-fomc:byto"]'); await page.click('[data-save="m01-fomc:little"]');
  check('two phrases saved, nav count updates', (await page.textContent('#nav-book')) === 'My phrasebook (2)');
  check('cloze title has no fictional framing', (await page.textContent('.cloze')).includes('Practice: the same phrases in new sentences'));
  const answers = ['by', 'to', 'remains', 'pace', 'at', 'little'];
  for (let i = 0; i < 6; i++) await page.selectOption('#m01-fomc-cz-' + i, answers[i]);
  await page.locator('.cloze button.primary').click();
  check('cloze 6 of 6', (await page.locator('.cloze .hint').textContent()).startsWith('6 of 6'));
  for (const t of ['The central bank', 'raised', 'its policy rate', 'by 0.5 percentage point', 'to 5%.']) await page.click(`.piece:has-text("${t}")`);
  check('built sentence text', (await page.textContent('.answer-line')) === 'The central bank raised its policy rate by 0.5 percentage point to 5%.');
  await page.locator('.build button.primary').click();
  check('build correct', (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
  await page.fill('#m01-fomc-say-0', 'On 16 September 2026, the Fed raised its target range by a quarter point to 3.75–4%.');
  await page.click('text=Make my receipt');
  const receipt = await page.inputValue('.receipt');
  check('receipt for lesson 1', receipt.startsWith('Receipt · m01-fomc · Decided, or expected?') && receipt.includes('Q1: first choice A (not correct, T08)') && receipt.includes('Q3: first choice A (correct)') && receipt.includes('Phrase practice: 6/6 on the first check') && receipt.includes('Build the sentence: right first time') && receipt.includes('Phrases saved from this lesson: 2/6'), receipt);
  check('next-lesson link points to lesson 2 (projections)', (await page.getAttribute('.lesson-nav a.primary', 'href')) === '#m02-sep');
  const foot1 = await page.textContent('footer.foot');
  check('lesson 1 footer: source quoted word for word, trap names filled in', foot1.includes('Text: Federal Reserve') && foot1.includes('Quoted word for word') && !foot1.includes('undefined'), foot1);
  await noFiction(page, 'lesson 1');
  await page.screenshot({ path: out('lesson1_desktop.png'), fullPage: true });

  await page.click('.lesson-nav a.ghost');
  await page.waitForSelector('#shelf-progress');
  check('shelf shows lesson 1 done', (await page.textContent('#shelf-progress')).startsWith('1 of 3 lessons done') && (await page.locator('[data-lesson="m01-fomc"] .status-done').count()) === 1);
  await page.click('[data-filter="todo"]');
  check('filter: not done yet', (await page.locator('.lcard').count()) === 2);

  await page.goto(file + '#m02-sep');
  await page.waitForSelector('#lesson-title');
  check('lesson 2 opens: whose projection', (await page.textContent('#lesson-title')) === 'Whose projection is it?');
  await q('q1').locator('input').nth(2).check(); await q('q1').locator('button.primary').click();
  check('lesson 2 q1 C names T09', (await q('q1').locator('.feedback').textContent()).includes('This choice falls into T09'));
  check('lesson 2 key figures box shows the medians', (await page.textContent('.rating')).includes('4.1% (June: 3.8%)'));
  await noFiction(page, 'lesson 2');

  await page.goto(file + '#m03-retail');
  await page.waitForSelector('#lesson-title');
  check('direct link opens lesson 3', (await page.textContent('#lesson-title')) === 'Sales still rising?');
  await q('q2').locator('input').nth(2).check(); await q('q2').locator('button.primary').click();
  check('lesson 3 q2 C names T04', (await q('q2').locator('.feedback').textContent()).includes('This choice falls into T04'));
  for (const t of ['Sales in September were', 'up 0.8%', 'from the previous month', 'and up 6.3%', 'from a year earlier.']) await page.click(`.piece:has-text("${t}")`);
  await page.locator('.build button.primary').click();
  check('lesson 3 build correct', (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
  check('lesson 3 is last: no next link', (await page.locator('.lesson-nav a.primary').count()) === 0);
  await page.click('details.bg summary');
  check('optional background opens', (await page.textContent('details.bg')).includes('advance estimate'));
  const foot2 = await page.textContent('footer.foot');
  check('lesson 3 footer lists T01, T04, T05 by name', foot2.includes('T01 Slower growth is not a fall') && foot2.includes('T05 Nominal is not real') && !foot2.includes('undefined'), foot2);
  await noFiction(page, 'lesson 3');

  await page.goto(file + '#book');
  await page.waitForSelector('#book-title');
  check('phrasebook lists the two saved phrases', (await page.locator('#book-list li').count()) === 2 && (await page.textContent('#book-list')).includes('by [size] to [level]'));
  await page.reload();
  check('phrasebook persists after reload', (await page.locator('#book-list li').count()) === 2);

  const phone = (await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).page;
  const ov1 = await phone.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  await phone.screenshot({ path: out('shelf_phone.png'), fullPage: true });
  await phone.click('[data-lesson="m03-retail"]');
  await phone.waitForSelector('#lesson-title');
  const ov2 = await phone.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  check('phone 390px: shelf and lesson without horizontal overflow', ov1 <= 0 && ov2 <= 0, ov1 + ',' + ov2);
  await phone.screenshot({ path: out('lesson2_phone.png'), fullPage: true });

  const blocked = (await open({ viewport: { width: 1000, height: 800 } }, () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); }, '#m01-fomc')).page;
  await blocked.waitForSelector('#lesson-title');
  await blocked.click('[data-save="m01-fomc:little"]');
  check('storage blocked: lesson works and saving works for the visit', (await blocked.textContent('#nav-book')) === 'My phrasebook (1)');

  check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  console.log(`${n - failed} passed, ${failed} failed`);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
